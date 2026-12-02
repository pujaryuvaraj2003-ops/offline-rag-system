import asyncio
import csv
import io
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Awaitable, Callable, Dict, List, Optional, Tuple

ProgressCb = Optional[Callable[[str], Awaitable[None]]]

from bs4 import BeautifulSoup
from docx import Document as DocxDocument
import pymupdf
from PIL import Image
import pytesseract

from app.core.config import AUDIO_EXTENSIONS, VIDEO_EXTENSIONS, settings
from app.core.logging import logger
from app.ingestion.media import (
    extract_video_keyframes_sync,
    probe_media_sync,
    transcribe_media,
)
from app.rag.llm import ollama_client

_OCR_ENGINE_CACHE: Optional[Tuple[str, str]] = None  # ("tesseract" | "winrt" | "none", detail)

_WINRT_OCR_PS = r"""
param([string]$ImgPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($WinRtTask, $ResultType) {
    $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    $netTask.Result
}
$fs = [System.IO.File]::OpenRead($ImgPath)
try {
    $ras = [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($fs)
    try {
        $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $rawBitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $bitmap = [Windows.Graphics.Imaging.SoftwareBitmap]::Convert(
            $rawBitmap,
            [Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,
            [Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied
        )
        $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
        $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        Write-Output $result.Text
    } finally {
        $ras.Dispose()
    }
} finally {
    $fs.Dispose()
}
"""


def _check_winrt_ocr_sync() -> Tuple[bool, str]:
    if sys.platform != "win32":
        return False, ""
    try:
        res = subprocess.run(
            [
                "powershell",
                "-NoProfile",
                "-Command",
                "Add-Type -AssemblyName System.Runtime.WindowsRuntime; "
                "[Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime] | Out-Null; "
                "$e = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages(); "
                "if ($e) { Write-Output $e.RecognizerLanguage.LanguageTag }",
            ],
            capture_output=True,
            text=True,
            timeout=10,
        )
        lang = res.stdout.strip()
        if res.returncode == 0 and lang:
            return True, f"Windows Built-in OCR ({lang})"
    except Exception:
        pass
    return False, ""


def detect_ocr_availability() -> Tuple[bool, str]:
    """Check if Tesseract OCR or native Windows WinRT OCR is available."""
    global _OCR_ENGINE_CACHE
    if _OCR_ENGINE_CACHE is not None:
        kind, detail = _OCR_ENGINE_CACHE
        return kind != "none", detail

    exe = shutil.which("tesseract")
    if not exe:
        for candidate in (
            r"C:\Program Files\Tesseract-OCR\tesseract.exe",
            r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
        ):
            if Path(candidate).exists():
                exe = candidate
                break
    if exe:
        pytesseract.pytesseract.tesseract_cmd = exe
        try:
            version = pytesseract.get_tesseract_version()
            _OCR_ENGINE_CACHE = ("tesseract", f"Tesseract v{version} ({exe})")
            return True, _OCR_ENGINE_CACHE[1]
        except Exception as exc:
            logger.warning("Tesseract binary found at %s but failed: %s", exe, exc)

    winrt_ok, winrt_detail = _check_winrt_ocr_sync()
    if winrt_ok:
        _OCR_ENGINE_CACHE = ("winrt", winrt_detail)
        return True, winrt_detail

    _OCR_ENGINE_CACHE = ("none", "Neither Tesseract OCR nor Windows OCR is available")
    return False, _OCR_ENGINE_CACHE[1]


@dataclass
class ExtractedSegment:
    text: str
    page_number: Optional[int] = None
    section_heading: Optional[str] = None
    content_type: str = "text"  # text | ocr | vision | table


@dataclass
class ExtractionResult:
    segments: List[ExtractedSegment] = field(default_factory=list)
    page_count: Optional[int] = None
    has_ocr: bool = False
    has_vision: bool = False
    metadata: Dict[str, Any] = field(default_factory=dict)
    notes: List[str] = field(default_factory=list)


def _clean_text(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _read_text_file(path: Path) -> str:
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "utf-8", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _run_ocr_on_image(img: Image.Image) -> str:
    if img.mode not in ("RGB", "L"):
        img = img.convert("RGB")
    detect_ocr_availability()
    kind = _OCR_ENGINE_CACHE[0] if _OCR_ENGINE_CACHE else "none"
    if kind == "tesseract":
        return _clean_text(pytesseract.image_to_string(img))
    if kind == "winrt":
        tmp_img_path = None
        tmp_ps_path = None
        try:
            with tempfile.NamedTemporaryFile(suffix=".png", delete=False) as tf:
                tmp_img_path = tf.name
            img.save(tmp_img_path, format="PNG")
            with tempfile.NamedTemporaryFile(suffix=".ps1", delete=False, mode="w", encoding="utf-8") as psf:
                psf.write(_WINRT_OCR_PS)
                tmp_ps_path = psf.name
            res = subprocess.run(
                ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", tmp_ps_path, "-ImgPath", tmp_img_path],
                capture_output=True,
                text=True,
                timeout=25,
            )
            if res.returncode == 0:
                return _clean_text(res.stdout)
            logger.warning("Windows OCR exited with code %d: %s", res.returncode, res.stderr.strip())
        finally:
            if tmp_img_path and os.path.exists(tmp_img_path):
                os.unlink(tmp_img_path)
            if tmp_ps_path and os.path.exists(tmp_ps_path):
                os.unlink(tmp_ps_path)
    return ""


async def _emit_progress(progress_cb: ProgressCb, detail: str) -> None:
    if progress_cb is not None:
        try:
            await progress_cb(detail)
        except Exception:
            pass


async def extract_document(
    file_path: Path,
    file_type: str,
    vision_model: Optional[str] = None,
    modality: Optional[str] = None,
    initial_metadata: Optional[Dict[str, Any]] = None,
    enable_vision: Optional[bool] = None,
    vision_ocr_skip_chars: Optional[int] = None,
    video_max_keyframes: Optional[int] = None,
    video_frame_max_width: Optional[int] = None,
    progress_cb: ProgressCb = None,
) -> ExtractionResult:
    ext = file_type.lower().lstrip(".")
    ocr_ok, ocr_detail = detect_ocr_availability()
    use_vision = settings.ENABLE_VISION_CAPTIONING if enable_vision is None else bool(enable_vision)
    skip_chars = (
        settings.VISION_OCR_SKIP_CHARS
        if vision_ocr_skip_chars is None
        else int(vision_ocr_skip_chars)
    )
    vision_ok = False
    if use_vision and vision_model:
        vision_ok = await ollama_client.is_model_installed(vision_model)

    if ext == "pdf":
        return await _extract_pdf(
            file_path, ocr_ok, vision_ok, vision_model, skip_chars, progress_cb
        )
    if ext == "docx":
        await _emit_progress(progress_cb, "Extracting DOCX paragraphs and tables...")
        return _extract_docx(file_path)
    if ext in ("txt",):
        await _emit_progress(progress_cb, "Reading plain text...")
        return _extract_txt(file_path)
    if ext in ("md", "markdown"):
        await _emit_progress(progress_cb, "Parsing Markdown sections...")
        return _extract_markdown(file_path)
    if ext in ("html", "htm"):
        await _emit_progress(progress_cb, "Extracting clean HTML content...")
        return _extract_html(file_path)
    if ext == "csv":
        await _emit_progress(progress_cb, "Parsing CSV rows and columns...")
        return _extract_csv(file_path)
    if ext in ("jpg", "jpeg", "png", "webp"):
        return await _extract_image(
            file_path,
            ocr_ok,
            ocr_detail,
            vision_ok,
            vision_model,
            use_vision,
            skip_chars,
            progress_cb,
        )
    if (modality == "voice" and (f".{ext}" in AUDIO_EXTENSIONS or ext == "webm")) or f".{ext}" in AUDIO_EXTENSIONS:
        return await _extract_audio(
            file_path,
            modality=modality or "audio",
            initial_metadata=initial_metadata,
            progress_cb=progress_cb,
        )
    if f".{ext}" in VIDEO_EXTENSIONS:
        max_kf = settings.VIDEO_MAX_KEYFRAMES if video_max_keyframes is None else int(video_max_keyframes)
        kf_w = settings.VIDEO_FRAME_MAX_WIDTH if video_frame_max_width is None else int(video_frame_max_width)
        return await _extract_video(
            file_path, ocr_ok, vision_ok, vision_model, use_vision, skip_chars, max_kf, kf_w, progress_cb
        )

    raise ValueError(f"Unsupported file format: .{ext}")


async def _extract_pdf(
    file_path: Path,
    ocr_ok: bool,
    vision_ok: bool,
    vision_model: Optional[str],
    skip_chars: int = 40,
    progress_cb: ProgressCb = None,
) -> ExtractionResult:
    result = ExtractionResult()
    doc = pymupdf.open(str(file_path))
    vision_pages_processed = 0
    max_vision_pages = 3

    try:
        result.page_count = len(doc)
        pdf_meta = doc.metadata or {}
        result.metadata = {
            "title": pdf_meta.get("title") or "",
            "author": pdf_meta.get("author") or "",
            "pages": len(doc),
        }

        for idx, page in enumerate(doc):
            page_num = idx + 1
            if page_num == 1 or page_num % 5 == 0 or page_num == len(doc):
                await _emit_progress(progress_cb, f"Extracting PDF page {page_num}/{len(doc)}...")
            text = _clean_text(page.get_text("text"))
            images_on_page = page.get_images(full=False)

            if text:
                result.segments.append(
                    ExtractedSegment(
                        text=text,
                        page_number=page_num,
                        content_type="text",
                    )
                )

            # Sparse or scanned page detection: run fast OCR first
            is_sparse = len(text) < skip_chars
            ocr_text = ""
            if is_sparse and ocr_ok:
                await _emit_progress(progress_cb, f"Running OCR on scanned PDF page {page_num}/{len(doc)}...")
                try:
                    pix = page.get_pixmap(dpi=200)
                    img = Image.open(io.BytesIO(pix.tobytes("png")))
                    ocr_text = await asyncio.to_thread(_run_ocr_on_image, img)
                    if ocr_text and ocr_text != text:
                        result.has_ocr = True
                        result.segments.append(
                            ExtractedSegment(
                                text=f"[OCR Page {page_num}]\n{ocr_text}",
                                page_number=page_num,
                                content_type="ocr",
                            )
                        )
                except Exception as exc:
                    result.notes.append(f"OCR failed on page {page_num}: {exc}")

            # Skip heavy vision inference when native text or OCR already captured meaningful text
            combined_len = len(text) + len(ocr_text)
            if (
                vision_ok
                and vision_model
                and (is_sparse or images_on_page)
                and combined_len < skip_chars
                and vision_pages_processed < max_vision_pages
            ):
                await _emit_progress(progress_cb, f"Analyzing visual PDF page {page_num} with {vision_model}...")
                try:
                    pix = page.get_pixmap(dpi=150)
                    img_bytes = pix.tobytes("png")
                    prompt = (
                        "Concisely transcribe visible text, tables, chart values, and describe key visual elements."
                    )
                    v_timeout = float(settings.VISION_TIMEOUT_SECONDS)
                    vis_text = await asyncio.wait_for(
                        ollama_client.analyze_image(
                            vision_model,
                            img_bytes,
                            prompt,
                            timeout_seconds=v_timeout,
                        ),
                        timeout=v_timeout + 1.0,
                    )
                    vis_text = _clean_text(vis_text)
                    if vis_text:
                        vision_pages_processed += 1
                        result.has_vision = True
                        result.segments.append(
                            ExtractedSegment(
                                text=f"[Visual Analysis Page {page_num}]\n{vis_text}",
                                page_number=page_num,
                                content_type="vision",
                            )
                        )
                except (asyncio.TimeoutError, Exception) as exc:
                    err_label = "Timeout" if isinstance(exc, asyncio.TimeoutError) else (str(exc) or type(exc).__name__)
                    logger.warning("Vision analysis skipped on PDF page %d: %s", page_num, err_label)
                    result.notes.append(f"Vision analysis skipped on page {page_num} ({err_label}); using text/OCR.")
                    if isinstance(exc, asyncio.TimeoutError) or "Timeout" in err_label:
                        vision_pages_processed = max_vision_pages

        if not result.segments:
            hint = []
            if not ocr_ok:
                hint.append("Tesseract OCR is not installed")
            if not vision_ok:
                hint.append("no local vision model is active in Ollama")
            detail = f" ({'; '.join(hint)})" if hint else ""
            raise ValueError(f"No extractable text or visual content found in PDF{detail}.")

        return result
    finally:
        doc.close()


def _extract_docx(file_path: Path) -> ExtractionResult:
    doc = DocxDocument(str(file_path))
    result = ExtractionResult()
    current_heading: Optional[str] = None
    buffer: List[str] = []

    def flush_buffer():
        nonlocal buffer
        if buffer:
            joined = _clean_text("\n".join(buffer))
            if joined:
                result.segments.append(
                    ExtractedSegment(
                        text=joined,
                        section_heading=current_heading,
                        content_type="text",
                    )
                )
            buffer = []

    # Preserve order of paragraphs and tables using underlying XML body
    from docx.oxml.text.paragraph import CT_P
    from docx.oxml.table import CT_Tbl
    from docx.table import Table
    from docx.text.paragraph import Paragraph

    for child in doc.element.body:
        if isinstance(child, CT_P):
            para = Paragraph(child, doc)
            txt = para.text.strip()
            if not txt:
                continue
            style_name = (para.style.name or "").lower() if para.style else ""
            if "heading" in style_name or style_name == "title":
                flush_buffer()
                current_heading = txt
                buffer.append(txt)
            else:
                buffer.append(txt)
        elif isinstance(child, CT_Tbl):
            flush_buffer()
            table = Table(child, doc)
            rows_txt = []
            for r_idx, row in enumerate(table.rows):
                cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                if any(cells):
                    rows_txt.append(" | ".join(cells))
            if rows_txt:
                result.segments.append(
                    ExtractedSegment(
                        text="\n".join(rows_txt),
                        section_heading=current_heading,
                        content_type="table",
                    )
                )

    flush_buffer()
    if not result.segments:
        raise ValueError("The DOCX file contains no extractable text or tables.")
    result.metadata = {"paragraphs": len(doc.paragraphs), "tables": len(doc.tables)}
    return result


def _extract_txt(file_path: Path) -> ExtractionResult:
    text = _clean_text(_read_text_file(file_path))
    if not text:
        raise ValueError("The text file is empty.")
    return ExtractionResult(
        segments=[ExtractedSegment(text=text, content_type="text")],
        metadata={"characters": len(text)},
    )


def _extract_markdown(file_path: Path) -> ExtractionResult:
    raw = _read_text_file(file_path)
    lines = raw.replace("\r\n", "\n").split("\n")
    result = ExtractionResult()
    current_heading: Optional[str] = None
    buf: List[str] = []

    for line in lines:
        m = re.match(r"^(#{1,4})\s+(.+)$", line.strip())
        if m:
            content = _clean_text("\n".join(buf))
            if content:
                result.segments.append(
                    ExtractedSegment(text=content, section_heading=current_heading, content_type="text")
                )
            buf = [line]
            current_heading = m.group(2).strip()
        else:
            buf.append(line)

    tail = _clean_text("\n".join(buf))
    if tail:
        result.segments.append(
            ExtractedSegment(text=tail, section_heading=current_heading, content_type="text")
        )

    if not result.segments:
        raise ValueError("The Markdown file is empty.")
    return result


def _extract_html(file_path: Path) -> ExtractionResult:
    raw = _read_text_file(file_path)
    soup = BeautifulSoup(raw, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg"]):
        tag.decompose()

    title = soup.title.string.strip() if soup.title and soup.title.string else None
    result = ExtractionResult(metadata={"title": title or ""})

    current_heading: Optional[str] = title
    buf: List[str] = []

    for el in soup.find_all(["h1", "h2", "h3", "h4", "p", "li", "pre", "td", "th"]):
        txt = el.get_text(" ", strip=True)
        if not txt:
            continue
        if el.name in ("h1", "h2", "h3", "h4"):
            joined = _clean_text("\n".join(buf))
            if joined:
                result.segments.append(
                    ExtractedSegment(text=joined, section_heading=current_heading, content_type="text")
                )
            current_heading = txt
            buf = [txt]
        else:
            buf.append(txt)

    if not buf and not result.segments:
        fallback = _clean_text(soup.get_text("\n", strip=True))
        if fallback:
            result.segments.append(ExtractedSegment(text=fallback, section_heading=title, content_type="text"))
    elif buf:
        joined = _clean_text("\n".join(buf))
        if joined:
            result.segments.append(
                ExtractedSegment(text=joined, section_heading=current_heading, content_type="text")
            )

    if not result.segments:
        raise ValueError("No readable text content found in HTML document.")
    return result


def _extract_csv(file_path: Path) -> ExtractionResult:
    raw = _read_text_file(file_path)
    reader = csv.reader(io.StringIO(raw))
    rows = [r for r in reader if any(cell.strip() for cell in r)]
    if not rows:
        raise ValueError("The CSV file is empty.")

    headers = [h.strip() or f"col_{i+1}" for i, h in enumerate(rows[0])]
    data_rows = rows[1:] if len(rows) > 1 else []
    result = ExtractionResult(metadata={"columns": headers, "row_count": len(data_rows)})

    if not data_rows:
        result.segments.append(
            ExtractedSegment(text="CSV Columns: " + ", ".join(headers), content_type="table")
        )
        return result

    batch_size = 15
    for start in range(0, len(data_rows), batch_size):
        batch = data_rows[start : start + batch_size]
        lines = [f"Columns: {', '.join(headers)}"]
        for offset, row in enumerate(batch):
            row_num = start + offset + 1
            pairs = []
            for idx, col_name in enumerate(headers):
                val = row[idx].strip() if idx < len(row) else ""
                if val:
                    pairs.append(f"{col_name}: {val}")
            if pairs:
                lines.append(f"Row {row_num}: " + " | ".join(pairs))
        result.segments.append(
            ExtractedSegment(
                text="\n".join(lines),
                section_heading=f"Rows {start + 1}-{start + len(batch)}",
                content_type="table",
            )
        )
    return result


async def _extract_image(
    file_path: Path,
    ocr_ok: bool,
    ocr_detail: str,
    vision_ok: bool,
    vision_model: Optional[str],
    use_vision: bool = True,
    skip_chars: int = 40,
    progress_cb: ProgressCb = None,
) -> ExtractionResult:
    result = ExtractionResult()
    ocr_text = ""
    with Image.open(file_path) as img:
        width, height = img.size
        fmt = img.format or file_path.suffix.lstrip(".").upper()
        color_mode = img.mode
        result.metadata = {
            "width": width,
            "height": height,
            "format": fmt,
            "mode": color_mode,
        }

        if ocr_ok:
            await _emit_progress(progress_cb, "Running fast local OCR...")
            try:
                ocr_text = await asyncio.to_thread(_run_ocr_on_image, img)
                if ocr_text:
                    result.has_ocr = True
                    result.segments.append(
                        ExtractedSegment(
                            text=f"[Image OCR Text]\n{ocr_text}",
                            section_heading="OCR Text",
                            content_type="ocr",
                        )
                    )
            except Exception as exc:
                result.notes.append(f"OCR failed: {exc}")
        else:
            result.notes.append(f"OCR unavailable: {ocr_detail}")

    vision_error: Optional[str] = None
    vision_timed_out = False
    ocr_len = len(ocr_text.strip())

    if not use_vision:
        await _emit_progress(progress_cb, "Vision captioning disabled; indexing OCR & metadata...")
        result.notes.append("Vision captioning disabled in settings; indexed OCR text and metadata.")
    elif ocr_len >= skip_chars:
        await _emit_progress(
            progress_cb,
            f"OCR extracted {ocr_len} chars — skipping heavy vision inference",
        )
        result.notes.append(
            f"Skipped vision model inference because fast OCR already extracted {ocr_len} characters."
        )
    elif vision_ok and vision_model:
        await _emit_progress(
            progress_cb,
            f"Running local vision model ({vision_model}, max {int(settings.VISION_TIMEOUT_SECONDS)}s)...",
        )
        try:
            with Image.open(file_path) as vis_img:
                if vis_img.mode not in ("RGB", "L"):
                    vis_img = vis_img.convert("RGB")
                vis_img.thumbnail((640, 640))
                buf = io.BytesIO()
                vis_img.save(buf, format="PNG", optimize=True)
                image_bytes = buf.getvalue()
            prompt = (
                "Concisely describe what is shown in this image and transcribe key labels or text."
            )
            vision_timeout = float(settings.VISION_TIMEOUT_SECONDS)
            vision_text = _clean_text(
                await asyncio.wait_for(
                    ollama_client.analyze_image(
                        vision_model,
                        image_bytes,
                        prompt,
                        timeout_seconds=vision_timeout,
                    ),
                    timeout=vision_timeout + 1.0,
                )
            )
            if vision_text:
                result.has_vision = True
                result.segments.append(
                    ExtractedSegment(
                        text=f"[Image Vision Description ({vision_model})]\n{vision_text}",
                        section_heading="Visual Understanding",
                        content_type="vision",
                    )
                )
        except (asyncio.TimeoutError, Exception) as exc:
            is_timeout = isinstance(exc, asyncio.TimeoutError) or "Timeout" in type(exc).__name__
            vision_timed_out = is_timeout
            vision_error = (
                f"exceeded {int(settings.VISION_TIMEOUT_SECONDS)}s CPU timeout"
                if is_timeout
                else (str(exc) or type(exc).__name__)
            )
            await _emit_progress(
                progress_cb,
                f"Vision {vision_error}; falling back to OCR + image metadata",
            )
            logger.warning("Image vision analysis skipped/failed for %s: %s", file_path.name, vision_error)
            result.notes.append(
                f"Vision model '{vision_model}' {vision_error}; falling back to OCR text and image metadata."
            )
    else:
        result.notes.append(
            f"Vision model '{vision_model or 'none'}' is unavailable in Ollama."
        )

    metadata_text = (
        f"[Image Metadata]\n"
        f"Filename: {file_path.name} | Format: {fmt} | Dimensions: {width}x{height} px | Color Mode: {color_mode}"
    )
    if result.has_ocr and not result.has_vision:
        result.segments.append(
            ExtractedSegment(
                text=metadata_text,
                section_heading="Image Metadata",
                content_type="text",
            )
        )
    elif not result.segments and (vision_timed_out or not use_vision):
        note_reason = (
            "vision captioning is disabled in settings"
            if not use_vision
            else f"vision model '{vision_model}' timed out on CPU"
        )
        result.segments.append(
            ExtractedSegment(
                text=f"{metadata_text}\nNote: No readable OCR text detected and {note_reason}.",
                section_heading="Image Metadata Fallback",
                content_type="text",
            )
        )

    if not result.segments:
        reasons = []
        if not ocr_ok:
            reasons.append("OCR is unavailable")
        else:
            reasons.append("no readable text was detected via OCR")
        if not vision_ok:
            reasons.append(f"local vision model ({vision_model or 'not configured'}) is unavailable in Ollama")
        elif vision_error:
            reasons.append(f"vision model '{vision_model}' failed ({vision_error})")
        reason_str = " and ".join(reasons)
        raise ValueError(
            f"Cannot index image '{file_path.name}' because {reason_str}."
        )

    return result


async def _extract_audio(
    file_path: Path,
    modality: str = "audio",
    initial_metadata: Optional[Dict[str, Any]] = None,
    progress_cb: ProgressCb = None,
) -> ExtractionResult:
    result = ExtractionResult()
    await _emit_progress(progress_cb, "Probing audio stream metadata...")
    media_meta = await asyncio.to_thread(probe_media_sync, file_path)
    init_meta = dict(initial_metadata or {})
    transcript_hint = _clean_text(str(init_meta.pop("transcript_hint", "") or ""))
    result.metadata = {**init_meta, **media_meta}

    transcript = ""
    whisper_meta: Dict[str, Any] = {}
    await _emit_progress(progress_cb, "Transcribing audio locally with Whisper...")
    try:
        transcript, whisper_meta = await asyncio.wait_for(
            transcribe_media(file_path),
            timeout=float(settings.AUDIO_TRANSCRIPTION_TIMEOUT_SECONDS),
        )
        result.metadata.update(whisper_meta)
    except asyncio.TimeoutError:
        err = f"exceeded {int(settings.AUDIO_TRANSCRIPTION_TIMEOUT_SECONDS)}s transcription timeout"
        logger.warning("Audio transcription timed out for %s", file_path.name)
        result.notes.append(f"Offline transcription {err}; indexing metadata/hint.")
    except Exception as exc:
        err = str(exc) or type(exc).__name__
        logger.warning("Audio transcription failed for %s: %s", file_path.name, err)
        result.notes.append(f"Offline speech transcription failed ({err}).")

    label = "Voice Recording" if modality == "voice" else "Audio File"
    if transcript:
        result.segments.append(
            ExtractedSegment(
                text=f"[{label} Transcript]\n{transcript}",
                section_heading="Audio Transcript",
                content_type="transcript",
            )
        )
    elif transcript_hint:
        result.segments.append(
            ExtractedSegment(
                text=f"[{label} Live Speech Transcript]\n{transcript_hint}",
                section_heading="Voice Transcript",
                content_type="transcript",
            )
        )

    dur = media_meta.get("duration_seconds")
    codec = media_meta.get("audio_codec") or file_path.suffix.lstrip(".")
    sr = media_meta.get("sample_rate")
    meta_parts = [f"Filename: {file_path.name}", f"Codec: {codec}"]
    if dur is not None:
        meta_parts.append(f"Duration: {dur}s")
    if sr:
        meta_parts.append(f"Sample Rate: {sr} Hz")
    if whisper_meta.get("detected_language"):
        meta_parts.append(f"Detected Language: {whisper_meta['detected_language']}")
    if not result.segments:
        meta_parts.append("Note: No spoken speech detected in audio stream; indexed audio metadata.")
    result.segments.append(
        ExtractedSegment(
            text=f"[{label} Metadata]\n" + " | ".join(meta_parts),
            section_heading="Audio Metadata",
            content_type="text",
        )
    )
    return result


async def _extract_video(
    file_path: Path,
    ocr_ok: bool,
    vision_ok: bool,
    vision_model: Optional[str],
    use_vision: bool = True,
    skip_chars: int = 40,
    max_keyframes: int = 3,
    frame_max_width: int = 512,
    progress_cb: ProgressCb = None,
) -> ExtractionResult:
    result = ExtractionResult()
    await _emit_progress(progress_cb, "Probing video metadata...")
    media_meta = await asyncio.to_thread(probe_media_sync, file_path)
    result.metadata = dict(media_meta)

    has_audio_stream = ("container" not in media_meta) or bool(media_meta.get("audio_codec"))
    if has_audio_stream:
        await _emit_progress(progress_cb, "Extracting audio & lyrics...")
        try:
            transcript, whisper_meta = await asyncio.wait_for(
                transcribe_media(file_path),
                timeout=float(settings.AUDIO_TRANSCRIPTION_TIMEOUT_SECONDS),
            )
            result.metadata.update(whisper_meta)
            if transcript:
                result.segments.append(
                    ExtractedSegment(
                        text=f"[Video Audio & Lyrics Transcript]\n{transcript}",
                        section_heading="Audio & Lyrics Transcript",
                        content_type="transcript",
                    )
                )
            else:
                result.notes.append("No vocals or spoken speech detected in video audio track.")
        except asyncio.TimeoutError:
            logger.warning("Video audio transcription timed out for %s", file_path.name)
            result.notes.append("Video audio transcription timed out; continuing with keyframe OCR & metadata.")
        except Exception as exc:
            err = str(exc) or type(exc).__name__
            logger.warning("Video audio transcription skipped for %s: %s", file_path.name, err)
            result.notes.append(f"Video audio transcription skipped ({err}).")
    else:
        result.notes.append("Video contains no audio track; skipping audio/lyrics transcription.")

    kf_cap = max(1, min(int(max_keyframes or 3), 5))
    kf_width = max(256, min(int(frame_max_width or 512), 1024))
    await _emit_progress(progress_cb, f"Analyzing keyframes (up to {kf_cap} frames @ {kf_width}px)...")
    frames = await asyncio.to_thread(
        extract_video_keyframes_sync,
        file_path,
        media_meta.get("duration_seconds"),
        kf_cap,
        kf_width,
    )

    frame_ocr_texts: Dict[int, str] = {}
    if ocr_ok and frames:
        await _emit_progress(progress_cb, f"Running OCR on {len(frames)} keyframe(s)...")
        sem = asyncio.Semaphore(max(1, int(settings.VIDEO_OCR_CONCURRENCY)))

        async def _ocr_frame(idx: int, ts: float, png_bytes: bytes) -> Tuple[int, float, str, Optional[str]]:
            async with sem:
                try:
                    def _do_ocr() -> str:
                        with Image.open(io.BytesIO(png_bytes)) as fimg:
                            return _run_ocr_on_image(fimg)
                    txt = await asyncio.to_thread(_do_ocr)
                    return idx, ts, txt, None
                except Exception as exc:
                    return idx, ts, "", str(exc)

        ocr_results = await asyncio.gather(
            *(_ocr_frame(idx, ts, png_bytes) for idx, (ts, png_bytes) in enumerate(frames, start=1))
        )
        for idx, ts, ocr_txt, err in sorted(ocr_results, key=lambda x: x[0]):
            frame_ocr_texts[idx] = ocr_txt
            if err:
                result.notes.append(f"Keyframe {idx} OCR failed: {err}")
            elif ocr_txt:
                result.has_ocr = True
                result.segments.append(
                    ExtractedSegment(
                        text=f"[Video Frame {idx} @ {ts}s OCR]\n{ocr_txt}",
                        section_heading=f"Keyframe {idx} ({ts}s)",
                        content_type="ocr",
                    )
                )

    vision_timed_out = False
    if frames:
        ts, png_bytes = frames[0]
        first_ocr = frame_ocr_texts.get(1, "")
        if (
            use_vision
            and vision_ok
            and vision_model
            and not vision_timed_out
            and len(first_ocr.strip()) < skip_chars
        ):
            await _emit_progress(progress_cb, f"Analyzing keyframe 1 with {vision_model} ({kf_width}px)...")
            try:
                v_timeout = float(settings.VISION_TIMEOUT_SECONDS)
                vis_txt = _clean_text(
                    await asyncio.wait_for(
                        ollama_client.analyze_image(
                            vision_model,
                            png_bytes,
                            "Concisely describe this video frame and any visible text or scene.",
                            timeout_seconds=v_timeout,
                        ),
                        timeout=v_timeout + 1.0,
                    )
                )
                if vis_txt:
                    result.has_vision = True
                    result.segments.append(
                        ExtractedSegment(
                            text=f"[Video Frame 1 @ {ts}s Visual Description]\n{vis_txt}",
                            section_heading=f"Keyframe 1 ({ts}s)",
                            content_type="vision",
                        )
                    )
            except (asyncio.TimeoutError, Exception) as exc:
                is_timeout = isinstance(exc, asyncio.TimeoutError) or "Timeout" in type(exc).__name__
                err_label = (
                    f"exceeded {int(settings.VISION_TIMEOUT_SECONDS)}s CPU timeout"
                    if is_timeout
                    else (str(exc) or type(exc).__name__)
                )
                logger.warning("Video frame vision skipped for %s frame 1: %s", file_path.name, err_label)
                result.notes.append(f"Keyframe vision analysis skipped ({err_label}); using transcript/OCR/metadata.")
        elif len(first_ocr.strip()) >= skip_chars:
            result.notes.append(
                f"Skipped keyframe vision analysis because OCR already extracted {len(first_ocr.strip())} chars."
            )

    meta_parts = [f"Filename: {file_path.name}"]
    if media_meta.get("duration_seconds") is not None:
        meta_parts.append(f"Duration: {media_meta['duration_seconds']}s")
    if media_meta.get("width") and media_meta.get("height"):
        meta_parts.append(f"Resolution: {media_meta['width']}x{media_meta['height']}")
    if media_meta.get("fps"):
        meta_parts.append(f"FPS: {media_meta['fps']}")
    if media_meta.get("video_codec"):
        meta_parts.append(f"Video Codec: {media_meta['video_codec']}")
    if media_meta.get("audio_codec"):
        meta_parts.append(f"Audio Codec: {media_meta['audio_codec']}")
    if result.metadata.get("detected_language"):
        meta_parts.append(f"Detected Language: {result.metadata['detected_language']}")
    if frames:
        meta_parts.append(f"Keyframes Sampled: {len(frames)} (max {kf_width}px)")
    result.segments.append(
        ExtractedSegment(
            text="[Video Metadata]\n" + " | ".join(meta_parts),
            section_heading="Video Metadata",
            content_type="text",
        )
    )
    return result

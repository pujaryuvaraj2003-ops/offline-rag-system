import asyncio
from concurrent.futures import ThreadPoolExecutor
import json
import os
import shutil
import subprocess
import tempfile
import wave
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

from app.core.config import settings
from app.core.logging import logger

_WHISPER_MODEL = None
_WHISPER_MODEL_NAME: Optional[str] = None
_WHISPER_LOCK = asyncio.Lock()


def find_ffmpeg() -> Tuple[Optional[str], Optional[str]]:
    return shutil.which("ffmpeg"), shutil.which("ffprobe")


def detect_speech_availability() -> Tuple[bool, str]:
    ffmpeg_exe, _ = find_ffmpeg()
    try:
        import faster_whisper  # noqa: F401
        model_name = settings.WHISPER_MODEL
        if ffmpeg_exe:
            return True, f"faster-whisper ({model_name}, local CPU) + ffmpeg"
        return True, f"faster-whisper ({model_name}, local CPU via PyAV)"
    except Exception as exc:
        return False, f"faster-whisper unavailable: {exc}"


def _load_whisper_sync():
    global _WHISPER_MODEL, _WHISPER_MODEL_NAME
    model_name = settings.WHISPER_MODEL
    if _WHISPER_MODEL is not None and _WHISPER_MODEL_NAME == model_name:
        return _WHISPER_MODEL
    from faster_whisper import WhisperModel

    try:
        _WHISPER_MODEL = WhisperModel(model_name, device="cpu", compute_type="int8", local_files_only=True)
        _WHISPER_MODEL_NAME = model_name
    except Exception:
        try:
            logger.info("Whisper model '%s' not cached locally; downloading once...", model_name)
            _WHISPER_MODEL = WhisperModel(model_name, device="cpu", compute_type="int8")
            _WHISPER_MODEL_NAME = model_name
        except Exception as dl_exc:
            if model_name != "tiny":
                logger.warning(
                    "Whisper model '%s' unavailable (%s); falling back to cached 'tiny'.",
                    model_name,
                    dl_exc,
                )
                _WHISPER_MODEL = WhisperModel("tiny", device="cpu", compute_type="int8", local_files_only=True)
                _WHISPER_MODEL_NAME = "tiny"
            else:
                raise
    logger.info("Loaded faster-whisper model '%s' (CPU int8)", _WHISPER_MODEL_NAME)
    return _WHISPER_MODEL


def probe_media_sync(file_path: Path) -> Dict[str, Any]:
    _, ffprobe_exe = find_ffmpeg()
    meta: Dict[str, Any] = {}
    if not ffprobe_exe:
        return meta
    try:
        res = subprocess.run(
            [
                ffprobe_exe,
                "-v",
                "quiet",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                str(file_path),
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        if res.returncode == 0 and res.stdout.strip():
            data = json.loads(res.stdout)
            fmt = data.get("format") or {}
            if fmt.get("duration"):
                meta["duration_seconds"] = round(float(fmt["duration"]), 2)
            if fmt.get("format_name"):
                meta["container"] = fmt["format_name"]
            for s in data.get("streams") or []:
                ctype = s.get("codec_type")
                if ctype == "audio" and "audio_codec" not in meta:
                    meta["audio_codec"] = s.get("codec_name", "")
                    if s.get("sample_rate"):
                        meta["sample_rate"] = int(s["sample_rate"])
                    if s.get("channels"):
                        meta["channels"] = int(s["channels"])
                elif ctype == "video" and "video_codec" not in meta:
                    meta["video_codec"] = s.get("codec_name", "")
                    if s.get("width") and s.get("height"):
                        meta["width"] = int(s["width"])
                        meta["height"] = int(s["height"])
                    fps_raw = s.get("r_frame_rate") or ""
                    if "/" in fps_raw:
                        try:
                            num, den = fps_raw.split("/", 1)
                            if float(den) > 0:
                                meta["fps"] = round(float(num) / float(den), 2)
                        except Exception:
                            pass
    except Exception as exc:
        logger.warning("ffprobe failed for %s: %s", file_path.name, exc)
    return meta


def convert_to_wav_sync(input_path: Path) -> Optional[Path]:
    ffmpeg_exe, _ = find_ffmpeg()
    if not ffmpeg_exe:
        return None
    tmp = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    tmp_path = Path(tmp.name)
    tmp.close()
    try:
        res = subprocess.run(
            [
                ffmpeg_exe,
                "-y",
                "-i",
                str(input_path),
                "-vn",
                "-acodec",
                "pcm_s16le",
                "-ar",
                "16000",
                "-ac",
                "1",
                str(tmp_path),
            ],
            capture_output=True,
            text=True,
            timeout=60,
        )
        if res.returncode == 0 and tmp_path.exists() and tmp_path.stat().st_size > 44:
            return tmp_path
        tmp_path.unlink(missing_ok=True)
        return None
    except Exception as exc:
        logger.warning("ffmpeg audio conversion failed for %s: %s", input_path.name, exc)
        tmp_path.unlink(missing_ok=True)
        return None


def _load_wav_float32_sync(wav_path: Path) -> np.ndarray:
    with wave.open(str(wav_path), "rb") as wf:
        n_frames = wf.getnframes()
        if n_frames <= 0:
            return np.zeros(0, dtype=np.float32)
        raw = wf.readframes(n_frames)
    samples = np.frombuffer(raw, dtype=np.int16)
    if samples.size == 0:
        return np.zeros(0, dtype=np.float32)
    return samples.astype(np.float32) / 32768.0


def _decode_audio_pyav_sync(audio_path: Path) -> np.ndarray:
    """Fallback decoder compatible with PyAV >= 19 (avoids metadata_errors kwarg bug)."""
    import av

    resampler = av.audio.resampler.AudioResampler(format="s16", layout="mono", rate=16000)
    chunks: List[np.ndarray] = []
    with av.open(str(audio_path), mode="r") as container:
        audio_streams = [s for s in container.streams if s.type == "audio"]
        if not audio_streams:
            return np.zeros(0, dtype=np.float32)
        for frame in container.decode(audio_streams[0]):
            for resampled in resampler.resample(frame):
                arr = resampled.to_ndarray()
                chunks.append(arr.reshape(-1))
        for resampled in resampler.resample(None):
            arr = resampled.to_ndarray()
            chunks.append(arr.reshape(-1))
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    pcm = np.concatenate(chunks).astype(np.float32) / 32768.0
    return pcm


def _transcribe_sync(audio_path: Path) -> Tuple[str, Dict[str, Any]]:
    model = _load_whisper_sync()
    wav_path = convert_to_wav_sync(audio_path)
    try:
        if wav_path is not None:
            audio_input = _load_wav_float32_sync(wav_path)
        else:
            audio_input = _decode_audio_pyav_sync(audio_path)

        if audio_input.size < 800:
            return "", {"whisper_model": _WHISPER_MODEL_NAME or settings.WHISPER_MODEL}

        # Disable VAD when vad_filter=False so singing/lyrics over background music are preserved.
        segments, info = model.transcribe(
            audio_input,
            beam_size=1,
            vad_filter=settings.WHISPER_VAD_FILTER,
            condition_on_previous_text=False,
            no_speech_threshold=0.75,
        )
        lines: List[str] = []
        for seg in segments:
            text = seg.text.strip()
            if text:
                start_m, start_s = divmod(int(seg.start), 60)
                lines.append(f"[{start_m:02d}:{start_s:02d}] {text}")
        transcript = "\n".join(lines).strip()
        extra = {
            "detected_language": getattr(info, "language", None),
            "language_probability": round(float(getattr(info, "language_probability", 0.0)), 3),
            "whisper_model": _WHISPER_MODEL_NAME or settings.WHISPER_MODEL,
        }
        return transcript, extra
    finally:
        if wav_path is not None and wav_path.exists():
            wav_path.unlink(missing_ok=True)


async def transcribe_media(audio_path: Path) -> Tuple[str, Dict[str, Any]]:
    async with _WHISPER_LOCK:
        return await asyncio.to_thread(_transcribe_sync, audio_path)


def _compute_keyframe_timestamps(duration: Optional[float], max_frames: int) -> List[float]:
    cap = max(1, min(int(max_frames or 3), 5))
    dur = float(duration) if duration and duration > 0.5 else 3.0
    if dur < 6.0:
        cap = min(cap, 2)
    if cap == 1:
        fractions = [0.25]
    elif cap == 2:
        fractions = [0.2, 0.7]
    elif cap == 3:
        fractions = [0.15, 0.5, 0.85]
    elif cap == 4:
        fractions = [0.12, 0.38, 0.64, 0.88]
    else:
        fractions = [0.1, 0.3, 0.5, 0.7, 0.9]
    return [round(dur * frac, 2) for frac in fractions[:cap]]


def extract_video_keyframes_sync(
    video_path: Path,
    duration: Optional[float],
    max_frames: int = 3,
    max_width: int = 512,
) -> List[Tuple[float, bytes]]:
    ffmpeg_exe, _ = find_ffmpeg()
    if not ffmpeg_exe:
        return []
    timestamps = _compute_keyframe_timestamps(duration, max_frames)
    target_width = max(256, min(int(max_width or 512), 1024))
    tmp_dir = Path(tempfile.mkdtemp(prefix="lm_frames_"))

    def _grab_one(item: Tuple[int, float]) -> Optional[Tuple[int, float, bytes]]:
        idx, ts = item
        out_png = tmp_dir / f"frame_{idx}.png"
        res = subprocess.run(
            [
                ffmpeg_exe,
                "-y",
                "-ss",
                str(ts),
                "-i",
                str(video_path),
                "-frames:v",
                "1",
                "-vf",
                f"scale='min({target_width},iw)':-1",
                str(out_png),
            ],
            capture_output=True,
            timeout=20,
        )
        if res.returncode == 0 and out_png.exists() and out_png.stat().st_size > 0:
            return (idx, ts, out_png.read_bytes())
        return None

    frames: List[Tuple[float, bytes]] = []
    try:
        workers = min(len(timestamps), 3) or 1
        with ThreadPoolExecutor(max_workers=workers) as pool:
            results = list(pool.map(_grab_one, enumerate(timestamps)))
        valid = [r for r in results if r is not None]
        valid.sort(key=lambda x: x[0])
        frames = [(ts, data) for _, ts, data in valid]
    except Exception as exc:
        logger.warning("Keyframe extraction failed for %s: %s", video_path.name, exc)
    finally:
        for f in tmp_dir.glob("*"):
            f.unlink(missing_ok=True)
        try:
            os.rmdir(tmp_dir)
        except OSError:
            pass
    return frames

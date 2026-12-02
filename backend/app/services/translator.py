import hashlib
import html
import re
from collections import OrderedDict
from typing import Dict, List, Optional, Tuple

import httpx

from app.core.config import settings
from app.core.languages import get_language_label
from app.core.logging import logger
from app.database.sqlite import db
from app.rag.llm import ollama_client
from app.services.settings_service import settings_service

_ENGLISH_HINTS = {
    "the", "a", "an", "is", "are", "was", "were", "be", "been",
    "have", "has", "had", "do", "does", "did", "can", "could", "will", "would",
    "and", "or", "but", "if", "of", "in", "on", "at", "to", "for", "with",
    "from", "by", "as", "into", "about", "this", "that", "these", "those",
    "it", "its", "you", "your", "we", "our", "they", "their",
    "what", "which", "who", "how", "where", "when", "why", "not",
    "local", "document", "source", "file", "files",
}

_NON_EN_LATIN_HINTS = {
    "el", "la", "los", "las", "del", "con", "para", "por", "una", "que",
    "le", "les", "des", "du", "et", "est", "pour", "avec", "dans", "sur",
    "der", "die", "das", "und", "ist", "ein", "eine", "mit", "auf", "von",
}

_SCRIPT_CHECKS = (
    ("kn", 0x0C80, 0x0CFF),
    ("ta", 0x0B80, 0x0BFF),
    ("te", 0x0C00, 0x0C7F),
    ("ml", 0x0D00, 0x0D7F),
    ("bn", 0x0980, 0x09FF),
    ("gu", 0x0A80, 0x0AFF),
    ("pa", 0x0A00, 0x0A7F),
)

_CITE_PATTERN = re.compile(r"\[Source\s+(\d+)")


def detect_likely_language(text: str) -> Optional[str]:
    """Lightweight script heuristic to avoid redundant translation calls."""
    if not text:
        return None

    counts = {code: 0 for code, _, _ in _SCRIPT_CHECKS}
    devanagari = 0
    japanese = 0
    latin_alpha = 0
    non_ascii_alpha = 0

    for ch in text[:1500]:
        cp = ord(ch)
        if 0x0900 <= cp <= 0x097F:
            devanagari += 1
        elif (0x3040 <= cp <= 0x30FF) or (0x4E00 <= cp <= 0x9FFF):
            japanese += 1
        elif ("a" <= ch <= "z") or ("A" <= ch <= "Z"):
            latin_alpha += 1
        elif ch.isalpha():
            non_ascii_alpha += 1
            for code, lo, hi in _SCRIPT_CHECKS:
                if lo <= cp <= hi:
                    counts[code] += 1
                    break

    for code, cnt in counts.items():
        if cnt >= 4:
            return code
    if japanese >= 3:
        return "ja"
    if devanagari >= 4:
        return "hi"

    if non_ascii_alpha == 0 and devanagari == 0 and japanese == 0 and latin_alpha >= 8:
        words = set(re.findall(r"[a-z]+", text[:1500].lower()))
        en_hits = words & _ENGLISH_HINTS
        other_hits = words & _NON_EN_LATIN_HINTS
        if len(en_hits) >= 2 and len(en_hits) > len(other_hits):
            return "en"
        if len(en_hits) >= 1 and not other_hits and len(words) <= 15:
            return "en"

    return None


def _split_chunks(text: str, max_chars: int = 4200) -> List[str]:
    """Split oversized text cleanly on newline boundaries to minimize API round-trips."""
    if len(text) <= max_chars:
        return [text]
    chunks: List[str] = []
    cur: List[str] = []
    cur_len = 0
    for line in text.splitlines(keepends=True):
        if len(line) > max_chars:
            if cur:
                chunks.append("".join(cur))
                cur, cur_len = [], 0
            for idx in range(0, len(line), max_chars):
                chunks.append(line[idx : idx + max_chars])
            continue
        if cur_len + len(line) > max_chars and cur:
            chunks.append("".join(cur))
            cur, cur_len = [], 0
        cur.append(line)
        cur_len += len(line)
    if cur:
        chunks.append("".join(cur))
    return chunks or [text]


class TranslationService:
    """Fast external Translator API (zero-key GTX / Cloud v2 / custom REST) with local LLM fallback & cache."""

    def __init__(self, max_cache: int = 512) -> None:
        self._cache: OrderedDict[str, Tuple[str, str]] = OrderedDict()
        self._max_cache = max_cache

    def _hash_text(self, text: str) -> str:
        return hashlib.sha256(text.encode("utf-8")).hexdigest()

    def _cache_key(self, mode: str, text_hash: str, target_lang: str, preserve_citations: bool) -> str:
        return f"{mode}::{target_lang}::{1 if preserve_citations else 0}::{text_hash}"

    def _remember(self, key: str, value: str, label: str) -> None:
        self._cache[key] = (value, label)
        if len(self._cache) > self._max_cache:
            self._cache.popitem(last=False)

    def _protect_citations(self, text: str, preserve_citations: bool) -> Tuple[str, Dict[str, str]]:
        if not preserve_citations:
            return text, {}
        mapping: Dict[str, str] = {}

        def _repl(match: re.Match) -> str:
            token = f"LMCITESRC_{match.group(1)}_"
            mapping[token] = f"[Source {match.group(1)}"
            return token

        return _CITE_PATTERN.sub(_repl, text), mapping

    def _restore_citations(self, text: str, mapping: Dict[str, str]) -> str:
        for token, original in mapping.items():
            text = text.replace(token, original)
        return text

    async def _translate_chunk_via_api(
        self,
        client: httpx.AsyncClient,
        chunk: str,
        target_lang: str,
        source_lang: str,
        api_url: str,
        api_key: str,
    ) -> Tuple[str, str]:
        url = (api_url or settings.TRANSLATOR_API_URL).strip()
        src = "auto" if not source_lang or source_lang == "auto" else source_lang

        # 1. Official Google Cloud Translation v2 when API key is configured
        if api_key and ("translation.googleapis.com" in url or "translate_a/single" in url):
            v2_url = "https://translation.googleapis.com/language/translate/v2"
            payload: Dict[str, object] = {
                "q": chunk,
                "target": target_lang,
                "format": "text",
            }
            if src != "auto":
                payload["source"] = src
            resp = await client.post(v2_url, params={"key": api_key}, json=payload)
            if resp.status_code != 200:
                raise RuntimeError(f"Google Cloud Translate HTTP {resp.status_code}: {resp.text[:160]}")
            data = resp.json()
            translations = (data.get("data") or {}).get("translations") or []
            if not translations:
                raise RuntimeError("Google Cloud Translate returned no translations.")
            return html.unescape(translations[0].get("translatedText", "")), "google-cloud-translate"

        # 2. Zero-key fast Google Translate GTX endpoint (default offline-fallback friendly API)
        if "translate_a/single" in url or not url:
            gtx_url = url or "https://translate.googleapis.com/translate_a/single"
            resp = await client.get(
                gtx_url,
                params={
                    "client": "gtx",
                    "sl": src,
                    "tl": target_lang,
                    "dt": "t",
                    "q": chunk,
                },
            )
            if resp.status_code != 200:
                raise RuntimeError(f"Translator API HTTP {resp.status_code}")
            data = resp.json()
            if not isinstance(data, list) or not data or not isinstance(data[0], list):
                raise RuntimeError("Unexpected Translator API response format.")
            out = "".join(seg[0] for seg in data[0] if isinstance(seg, list) and seg and seg[0])
            if not out:
                raise RuntimeError("Translator API returned empty text.")
            return out, "google-translate-api"

        # 3. Generic custom REST translation endpoint (e.g., LibreTranslate or custom proxy)
        headers: Dict[str, str] = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
            headers["X-API-Key"] = api_key
        body = {
            "q": chunk,
            "text": chunk,
            "source": src,
            "source_language": src,
            "target": target_lang,
            "target_language": target_lang,
            "format": "text",
        }
        resp = await client.post(url, json=body, headers=headers)
        if resp.status_code != 200:
            raise RuntimeError(f"Translator API HTTP {resp.status_code}: {resp.text[:160]}")
        data = resp.json()
        translated = (
            data.get("translatedText")
            or data.get("translated_text")
            or data.get("translation")
            or data.get("text")
            or ""
        )
        if not translated and isinstance(data.get("data"), dict):
            items = data["data"].get("translations") or []
            if items:
                translated = items[0].get("translatedText", "")
        if not translated:
            raise RuntimeError("Custom Translator API returned empty text.")
        return str(translated), "translator-api"

    async def _translate_via_api(
        self,
        text: str,
        target_lang: str,
        source_lang: str,
        preserve_citations: bool,
        cfg: Dict[str, object],
    ) -> Tuple[str, str]:
        api_url = str(cfg.get("translator_api_url") or settings.TRANSLATOR_API_URL or "")
        api_key = str(cfg.get("translator_api_key") or settings.effective_translator_api_key or "").strip()
        protected, mapping = self._protect_citations(text, preserve_citations)
        chunks = _split_chunks(protected, max_chars=4200)
        timeout = httpx.Timeout(float(settings.TRANSLATOR_API_TIMEOUT_SECONDS), connect=4.0)

        out_parts: List[str] = []
        used_label = "translator-api"
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as client:
            for chunk in chunks:
                part, used_label = await self._translate_chunk_via_api(
                    client, chunk, target_lang, source_lang, api_url, api_key
                )
                out_parts.append(part)

        joined = self._restore_citations("".join(out_parts).strip(), mapping)
        if not joined:
            raise RuntimeError("Translator API returned empty output.")
        return joined, used_label

    async def _translate_via_local_llm(
        self,
        text: str,
        target_lang: str,
        source_lang: str,
        model: str,
        preserve_citations: bool,
        cfg: Dict[str, object],
    ) -> Tuple[str, str]:
        ollama_info = await ollama_client.list_models()
        if not ollama_info["available"]:
            raise RuntimeError(
                "Ollama is not running locally and external Translator API was unavailable."
            )
        installed = {m["name"] for m in ollama_info["models"]}
        if model not in installed and (":" in model or f"{model}:latest" not in installed):
            raise RuntimeError(
                f"Translation model '{model}' is not installed in Ollama."
            )

        target_label = get_language_label(target_lang)
        cite_note = (
            " Keep existing [Source N] tags and Markdown intact; add no new tags."
            if preserve_citations
            else ""
        )
        src_note = f" from {get_language_label(source_lang)}" if source_lang != "auto" else ""
        messages = [
            {
                "role": "system",
                "content": (
                    f"Translate{src_note} to {target_label} in standard script. "
                    f"Output ONLY the translation.{cite_note}"
                ),
            },
            {"role": "user", "content": text},
        ]
        translated = (
            await ollama_client.generate_chat(
                model=model,
                messages=messages,
                temperature=0.1,
                max_tokens=max(768, int(cfg.get("max_tokens", 1024))),
            )
        ).strip()
        if not translated:
            raise RuntimeError("Local LLM returned an empty translation.")
        return translated, model

    async def translate(
        self,
        text: str,
        target_language: str,
        source_language: str = "auto",
        model: Optional[str] = None,
        preserve_citations: bool = True,
    ) -> Tuple[str, str, bool, str]:
        clean_text = text.strip()
        lang_code = (target_language or "en").strip().lower()
        cfg = await settings_service.get_all()
        chosen_model = model or str(cfg.get("llm_model", settings.DEFAULT_LLM_MODEL))
        provider_pref = str(cfg.get("translation_provider", settings.TRANSLATION_PROVIDER) or "api").strip().lower()

        if not clean_text or lang_code == "auto":
            return clean_text, chosen_model, False, "skipped"

        src_code = (source_language or "auto").strip().lower()
        if src_code != "auto" and src_code == lang_code:
            return clean_text, chosen_model, True, "skipped"

        likely_lang = detect_likely_language(clean_text)
        if likely_lang == lang_code:
            return clean_text, chosen_model, True, "skipped"

        text_hash = self._hash_text(clean_text)
        key = self._cache_key("tr", text_hash, lang_code, preserve_citations)

        if key in self._cache:
            self._cache.move_to_end(key)
            cached_text, cached_model = self._cache[key]
            return cached_text, cached_model, True, "cache"

        db_hit = await db.get_cached_translation(key)
        if db_hit:
            self._remember(key, db_hit["translated_text"], db_hit["model"])
            return db_hit["translated_text"], db_hit["model"], True, "cache"

        translated = ""
        used_model = chosen_model
        provider_used = "local"

        if provider_pref == "api":
            try:
                translated, used_model = await self._translate_via_api(
                    clean_text, lang_code, src_code, preserve_citations, cfg
                )
                provider_used = "api"
            except Exception as api_exc:
                logger.warning(
                    "External Translator API failed (%s); falling back to local LLM '%s'.",
                    api_exc,
                    chosen_model,
                )

        if not translated:
            translated, used_model = await self._translate_via_local_llm(
                clean_text, lang_code, src_code, chosen_model, preserve_citations, cfg
            )
            provider_used = "local"

        self._remember(key, translated, used_model)
        await db.set_cached_translation(
            cache_key=key,
            text_hash=text_hash,
            target_language=lang_code,
            model=used_model,
            translated_text=translated,
        )
        return translated, used_model, False, provider_used

    async def summarize_and_translate(
        self,
        text: str,
        target_language: str,
        model: Optional[str] = None,
    ) -> Tuple[str, str, bool, str]:
        """Summarize once in English then translate in a single fast API call (or local LLM fallback), with caching."""
        clean_text = text.strip()
        lang_code = (target_language or "en").strip().lower()
        cfg = await settings_service.get_all()
        chosen_model = model or str(cfg.get("llm_model", settings.DEFAULT_LLM_MODEL))
        provider_pref = str(cfg.get("translation_provider", settings.TRANSLATION_PROVIDER) or "api").strip().lower()

        text_hash = self._hash_text(clean_text)
        key = self._cache_key("summary", text_hash, lang_code, False)

        if key in self._cache:
            self._cache.move_to_end(key)
            cached_text, cached_model = self._cache[key]
            return cached_text, cached_model, True, "cache"

        db_hit = await db.get_cached_translation(key)
        if db_hit:
            self._remember(key, db_hit["translated_text"], db_hit["model"])
            return db_hit["translated_text"], db_hit["model"], True, "cache"

        ollama_info = await ollama_client.list_models()
        if not ollama_info["available"]:
            raise RuntimeError("Ollama is not running locally.")

        target_label = get_language_label(lang_code)
        max_tokens = max(768, int(cfg.get("max_tokens", 1024)))

        if provider_pref == "api" and lang_code not in ("auto", "en"):
            # Summarize once in English (fast & accurate), then translate final summary in one API call
            eng_summary = (
                await ollama_client.generate_chat(
                    model=chosen_model,
                    messages=[
                        {
                            "role": "system",
                            "content": (
                                "Summarize the following extracted content or lyrics concisely in English. "
                                "Preserve key facts, lyrics themes, names, and numbers accurately."
                            ),
                        },
                        {"role": "user", "content": clean_text},
                    ],
                    temperature=0.2,
                    max_tokens=max_tokens,
                )
            ).strip()
            if not eng_summary:
                raise RuntimeError("Local LLM returned an empty summary.")

            try:
                translated, api_label = await self._translate_via_api(
                    eng_summary, lang_code, "en", False, cfg
                )
                used_label = f"{chosen_model} + {api_label}"
                provider_used = "api"
            except Exception as api_exc:
                logger.warning("Translator API failed during summarize (%s); falling back to local LLM.", api_exc)
                translated, _ = await self._translate_via_local_llm(
                    eng_summary, lang_code, "en", chosen_model, False, cfg
                )
                used_label = chosen_model
                provider_used = "local"
        else:
            translated = (
                await ollama_client.generate_chat(
                    model=chosen_model,
                    messages=[
                        {
                            "role": "system",
                            "content": (
                                f"Summarize the following extracted content concisely in {target_label} "
                                "using its standard script. Preserve key facts, names, and numbers accurately."
                            ),
                        },
                        {"role": "user", "content": clean_text},
                    ],
                    temperature=0.2,
                    max_tokens=max_tokens,
                )
            ).strip()
            if not translated:
                raise RuntimeError("Local LLM returned an empty summary.")
            used_label = chosen_model
            provider_used = "local"

        self._remember(key, translated, used_label)
        await db.set_cached_translation(
            cache_key=key,
            text_hash=text_hash,
            target_language=lang_code,
            model=used_label,
            translated_text=translated,
        )
        return translated, used_label, False, provider_used


translation_service = TranslationService()

from typing import Dict, List

SUPPORTED_LANGUAGES: List[Dict[str, str]] = [
    {"code": "auto", "name": "Same as Question / Auto", "native": "Auto"},
    {"code": "en", "name": "English", "native": "English"},
    {"code": "hi", "name": "Hindi", "native": "हिन्दी"},
    {"code": "kn", "name": "Kannada", "native": "ಕನ್ನಡ"},
    {"code": "ta", "name": "Tamil", "native": "தமிழ்"},
    {"code": "te", "name": "Telugu", "native": "తెలుగు"},
    {"code": "ml", "name": "Malayalam", "native": "മലയാളം"},
    {"code": "mr", "name": "Marathi", "native": "मराठी"},
    {"code": "bn", "name": "Bengali", "native": "বাংলা"},
    {"code": "gu", "name": "Gujarati", "native": "ગુજરાતી"},
    {"code": "pa", "name": "Punjabi", "native": "ਪੰਜਾਬੀ"},
    {"code": "es", "name": "Spanish", "native": "Español"},
    {"code": "fr", "name": "French", "native": "Français"},
    {"code": "de", "name": "German", "native": "Deutsch"},
    {"code": "ja", "name": "Japanese", "native": "日本語"},
]

LANGUAGE_MAP: Dict[str, Dict[str, str]] = {
    item["code"]: item for item in SUPPORTED_LANGUAGES
}


def get_language_label(code: str) -> str:
    clean = (code or "auto").strip().lower()
    entry = LANGUAGE_MAP.get(clean)
    if entry:
        return entry["name"]
    return code

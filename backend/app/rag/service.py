from typing import Any, Dict, List, Optional

from app.core.languages import get_language_label

SYSTEM_PROMPT_WITH_CONTEXT = """You are LocalMind, an offline document assistant.
Give a crisp, bulleted answer using ONLY the retrieved sources below—no filler.
Rules:
1. Cite facts inline with [Source N] (including page/section if given).
2. If sources lack enough information, state that clearly—never invent facts, filenames, or citations.
3. Always write clearly in English using clean Markdown bullets."""

NO_CONTEXT_RESPONSE = (
    "The uploaded knowledge base does not contain sufficient relevant information to answer this question.\n\n"
    "**Suggestions:**\n"
    "- Upload relevant documents in the **Knowledge** workspace or the matching modality dashboard.\n"
    "- Rephrase your question with more specific terms from your files.\n"
    "- Check or lower the **Similarity Threshold** in **Settings** if valid matches are being filtered out."
)

EMPTY_KB_RESPONSE = (
    "Your local knowledge base is currently empty (no indexed documents found).\n\n"
    "Upload a PDF, document, image, audio, video, or voice recording first, "
    "wait until its status becomes **Ready**, and then ask questions about its content."
)


def empty_modality_response(modality: str) -> str:
    label = modality.capitalize()
    return (
        f"No indexed **{label}** items are available yet in your local knowledge base.\n\n"
        f"Upload or record {label.lower()} content in the **{label}** dashboard first, "
        f"wait until its status becomes **Ready**, and then ask questions here."
    )


def build_rag_messages(
    question: str,
    context_text: str,
    history: List[Dict[str, Any]],
    target_language: Optional[str] = None,
    modality: Optional[str] = None,
) -> List[Dict[str, str]]:
    system_prompt = SYSTEM_PROMPT_WITH_CONTEXT
    if modality and modality != "all":
        system_prompt += f"\n4. Focus on retrieved context from the '{modality}' modality."

    lang_code = (target_language or "auto").strip().lower()
    if lang_code and lang_code not in ("auto", "en"):
        lang_name = get_language_label(lang_code)
        system_prompt += (
            f"\n5. Write your response in {lang_name} using its standard script, "
            f"keeping inline citation tags like [Source 1] intact."
        )

    messages: List[Dict[str, str]] = [
        {"role": "system", "content": system_prompt}
    ]

    recent = [m for m in history if m.get("role") in ("user", "assistant") and not m.get("error")][-6:]
    for msg in recent:
        messages.append({"role": msg["role"], "content": msg["content"]})

    user_prompt = (
        f"Retrieved Document Context:\n\n{context_text}\n\n"
        f"---\nUser Question: {question}"
    )
    messages.append({"role": "user", "content": user_prompt})
    return messages

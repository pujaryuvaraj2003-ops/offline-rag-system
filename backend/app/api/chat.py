import json
from typing import Any, AsyncGenerator, Dict, List
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse

from app.core.config import settings
from app.core.languages import get_language_label
from app.core.logging import logger
from app.database.sqlite import db
from app.rag.llm import ollama_client
from app.rag.retriever import retrieve_relevant_chunks
from app.rag.service import (
    EMPTY_KB_RESPONSE,
    NO_CONTEXT_RESPONSE,
    build_rag_messages,
    empty_modality_response,
)
from app.schemas.chat import (
    ChatMessageOut,
    ChatRequest,
    ChatSessionDetailOut,
    ChatSessionOut,
    RenameSessionRequest,
)
from app.services.settings_service import settings_service
from app.services.translator import translation_service

router = APIRouter(prefix="/api/chat", tags=["chat"])


def _auto_title(text: str) -> str:
    clean = " ".join(text.strip().split())
    return clean[:52] + ("..." if len(clean) > 52 else "") or "New Conversation"


def _sse(event: str, data: Dict[str, Any]) -> str:
    return f"event: {event}\ndata: {json.dumps(data)}\n\n"


async def _maybe_translate_notice(text: str, target_language: str, model: str) -> str:
    lang = (target_language or "auto").strip().lower()
    if not lang or lang in ("auto", "en"):
        return text
    try:
        translated, _, _, _ = await translation_service.translate(
            text=text,
            target_language=lang,
            model=model,
            preserve_citations=False,
        )
        return translated
    except Exception:
        return text


@router.get("/sessions", response_model=List[ChatSessionOut])
async def list_sessions():
    rows = await db.list_sessions()
    return [ChatSessionOut(**r) for r in rows]


@router.post("/sessions", response_model=ChatSessionOut)
async def create_session():
    cfg = await settings_service.get_all()
    model = cfg.get("llm_model", settings.DEFAULT_LLM_MODEL)
    target_lang = cfg.get("target_language", settings.DEFAULT_TARGET_LANGUAGE)
    session = await db.create_session(
        title="New Conversation",
        model_used=model,
        target_language=target_lang,
    )
    return ChatSessionOut(**session)


@router.get("/sessions/{session_id}", response_model=ChatSessionDetailOut)
async def get_session(session_id: str):
    session = await db.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    msgs = await db.get_messages(session_id)
    return ChatSessionDetailOut(
        **session,
        messages=[ChatMessageOut(**m) for m in msgs],
    )


@router.patch("/sessions/{session_id}", response_model=ChatSessionOut)
async def rename_session(session_id: str, payload: RenameSessionRequest):
    session = await db.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    updated = await db.update_session(session_id, title=payload.title.strip())
    return ChatSessionOut(**updated)


@router.delete("/sessions/{session_id}")
async def delete_session(session_id: str):
    deleted = await db.delete_session(session_id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Chat session not found")
    return {"deleted": True, "id": session_id}


@router.post("/sessions/{session_id}/clear")
async def clear_session(session_id: str):
    session = await db.get_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Chat session not found")
    await db.clear_session_messages(session_id)
    return {"cleared": True, "id": session_id}


@router.post("/stream")
async def chat_stream(request: Request, payload: ChatRequest):
    question = payload.message.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    cfg = await settings_service.get_all()
    model = payload.model or cfg.get("llm_model", settings.DEFAULT_LLM_MODEL)
    target_language = payload.target_language or cfg.get("target_language", settings.DEFAULT_TARGET_LANGUAGE)
    active_modality = payload.modality.strip().lower() if payload.modality and payload.modality != "all" else None
    temperature = payload.temperature if payload.temperature is not None else float(cfg.get("temperature", 0.2))
    max_tokens = payload.max_tokens if payload.max_tokens is not None else int(cfg.get("max_tokens", 1024))

    if payload.session_id:
        session = await db.get_session(payload.session_id)
        if not session:
            raise HTTPException(status_code=404, detail="Chat session not found")
    else:
        session = await db.create_session(
            title=_auto_title(question),
            model_used=model,
            target_language=target_language,
            modality_filter=active_modality,
        )

    session_id = session["id"]
    existing_msgs = await db.get_messages(session_id)
    if len(existing_msgs) == 0 or session["title"] == "New Conversation":
        await db.update_session(
            session_id,
            title=_auto_title(question),
            model_used=model,
            target_language=target_language,
            modality_filter=active_modality,
        )
        session = await db.get_session(session_id)

    await db.add_message(
        session_id=session_id,
        role="user",
        content=question,
        target_language=target_language,
    )

    async def event_generator() -> AsyncGenerator[str, None]:
        yield _sse("session", {"session": session})
        yield _sse("status", {"status": "Retrieving top chunks..."})

        try:
            retrieval = await retrieve_relevant_chunks(
                query=question,
                top_k=payload.top_k,
                similarity_threshold=payload.similarity_threshold,
                document_ids=payload.document_ids,
                modality=active_modality,
            )
        except Exception as exc:
            logger.exception("Retrieval failed")
            err_msg = f"Failed to search local vector database: {exc}"
            saved = await db.add_message(
                session_id=session_id,
                role="assistant",
                content=err_msg,
                sources=[],
                model_used=model,
                target_language=target_language,
                error=err_msg,
            )
            yield _sse("error", {"error": err_msg, "message": saved})
            return

        total_vectors = retrieval["total_vectors"]
        scope_empty = retrieval.get("scope_empty", False)
        sources = retrieval["sources"]

        if total_vectors == 0 or scope_empty:
            base_notice = empty_modality_response(active_modality) if active_modality else EMPTY_KB_RESPONSE
            notice = await _maybe_translate_notice(base_notice, target_language, model)
            saved = await db.add_message(
                session_id=session_id,
                role="assistant",
                content=notice,
                sources=[],
                model_used=model,
                target_language=target_language,
            )
            yield _sse("sources", {"sources": []})
            yield _sse("delta", {"content": notice})
            yield _sse("done", {"message": saved})
            return

        if not sources:
            notice = await _maybe_translate_notice(NO_CONTEXT_RESPONSE, target_language, model)
            saved = await db.add_message(
                session_id=session_id,
                role="assistant",
                content=notice,
                sources=[],
                model_used=model,
                target_language=target_language,
            )
            yield _sse("sources", {"sources": []})
            yield _sse("delta", {"content": notice})
            yield _sse("done", {"message": saved})
            return

        ollama_info = await ollama_client.list_models()
        if not ollama_info["available"]:
            err_msg = (
                "Ollama is not running locally. Start Ollama (e.g. run `ollama serve` or launch the Ollama app) "
                "and try again."
            )
            saved = await db.add_message(
                session_id=session_id,
                role="assistant",
                content=err_msg,
                sources=sources,
                model_used=model,
                target_language=target_language,
                error="Ollama unavailable",
            )
            yield _sse("sources", {"sources": sources})
            yield _sse("error", {"error": err_msg, "message": saved})
            return

        installed_names = {m["name"] for m in ollama_info["models"]}
        if model not in installed_names and (":" in model or f"{model}:latest" not in installed_names):
            err_msg = (
                f"Local model `{model}` is not installed in Ollama.\n\n"
                f"Install it locally with:\n```bash\nollama pull {model}\n```\nor pick an installed model in **Settings**."
            )
            saved = await db.add_message(
                session_id=session_id,
                role="assistant",
                content=err_msg,
                sources=sources,
                model_used=model,
                target_language=target_language,
                error=f"Model '{model}' missing",
            )
            yield _sse("sources", {"sources": sources})
            yield _sse("error", {"error": f"Model '{model}' is not installed.", "message": saved})
            return

        yield _sse("sources", {"sources": sources})
        clean_lang = (target_language or "auto").strip().lower()
        needs_translation = clean_lang not in ("auto", "en")

        # Always generate concisely in English first (3x-5x faster on local LLMs),
        # streaming tokens live, then translate the final answer in one fast API request.
        messages = build_rag_messages(
            question,
            retrieval["context_text"],
            existing_msgs,
            target_language="en" if needs_translation else target_language,
            modality=active_modality,
        )
        rag_predict_cap = min(max_tokens, settings.RAG_MAX_PREDICT_TOKENS)

        yield _sse("status", {"status": "Generating answer..."})
        chunks_acc: List[str] = []
        try:
            async for delta in ollama_client.generate_chat_stream(
                model=model,
                messages=messages,
                temperature=temperature,
                max_tokens=rag_predict_cap,
            ):
                if await request.is_disconnected():
                    logger.info("Client disconnected during streaming for session %s", session_id)
                    break
                chunks_acc.append(delta)
                yield _sse("delta", {"content": delta})

            full_text = "".join(chunks_acc).strip()
            if not full_text:
                full_text = "_Generation stopped before any output was produced._"
            elif needs_translation and not await request.is_disconnected():
                target_label = get_language_label(clean_lang)
                yield _sse("status", {"status": f"Translating to {target_label}..."})
                full_text, _, _, _ = await translation_service.translate(
                    text=full_text,
                    target_language=clean_lang,
                    source_language="en",
                    model=model,
                    preserve_citations=True,
                )
                yield _sse("replace", {"content": full_text})

            saved = await db.add_message(
                session_id=session_id,
                role="assistant",
                content=full_text,
                sources=sources,
                model_used=model,
                target_language=target_language,
            )
            yield _sse("done", {"message": saved})

        except Exception as exc:
            logger.exception("Ollama generation failed")
            partial = "".join(chunks_acc).strip()
            err_text = f"Local generation error: {exc}"
            final_content = f"{partial}\n\n> **Error:** {err_text}" if partial else err_text
            saved = await db.add_message(
                session_id=session_id,
                role="assistant",
                content=final_content,
                sources=sources,
                model_used=model,
                target_language=target_language,
                error=err_text,
            )
            yield _sse("error", {"error": err_text, "message": saved})

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("", response_model=ChatMessageOut)
async def chat_sync(payload: ChatRequest):
    question = payload.message.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Message cannot be empty.")

    cfg = await settings_service.get_all()
    model = payload.model or cfg.get("llm_model", settings.DEFAULT_LLM_MODEL)
    target_language = payload.target_language or cfg.get("target_language", settings.DEFAULT_TARGET_LANGUAGE)
    active_modality = payload.modality.strip().lower() if payload.modality and payload.modality != "all" else None
    temperature = payload.temperature if payload.temperature is not None else float(cfg.get("temperature", 0.2))
    max_tokens = payload.max_tokens if payload.max_tokens is not None else int(cfg.get("max_tokens", 1024))

    if payload.session_id:
        session = await db.get_session(payload.session_id)
        if not session:
            raise HTTPException(status_code=404, detail="Chat session not found")
    else:
        session = await db.create_session(
            title=_auto_title(question),
            model_used=model,
            target_language=target_language,
            modality_filter=active_modality,
        )

    session_id = session["id"]
    existing_msgs = await db.get_messages(session_id)
    if len(existing_msgs) == 0 or session["title"] == "New Conversation":
        await db.update_session(
            session_id,
            title=_auto_title(question),
            model_used=model,
            target_language=target_language,
            modality_filter=active_modality,
        )

    await db.add_message(
        session_id=session_id,
        role="user",
        content=question,
        target_language=target_language,
    )

    retrieval = await retrieve_relevant_chunks(
        query=question,
        top_k=payload.top_k,
        similarity_threshold=payload.similarity_threshold,
        document_ids=payload.document_ids,
        modality=active_modality,
    )

    if retrieval["total_vectors"] == 0 or retrieval.get("scope_empty"):
        base_notice = empty_modality_response(active_modality) if active_modality else EMPTY_KB_RESPONSE
        notice = await _maybe_translate_notice(base_notice, target_language, model)
        saved = await db.add_message(
            session_id=session_id,
            role="assistant",
            content=notice,
            sources=[],
            model_used=model,
            target_language=target_language,
        )
        return ChatMessageOut(**saved)

    if not retrieval["sources"]:
        notice = await _maybe_translate_notice(NO_CONTEXT_RESPONSE, target_language, model)
        saved = await db.add_message(
            session_id=session_id,
            role="assistant",
            content=notice,
            sources=[],
            model_used=model,
            target_language=target_language,
        )
        return ChatMessageOut(**saved)

    if not await ollama_client.is_model_installed(model):
        raise HTTPException(
            status_code=503,
            detail=f"Local model '{model}' is unavailable in Ollama.",
        )

    clean_lang = (target_language or "auto").strip().lower()
    needs_translation = clean_lang not in ("auto", "en")
    messages = build_rag_messages(
        question,
        retrieval["context_text"],
        existing_msgs,
        target_language="en" if needs_translation else target_language,
        modality=active_modality,
    )
    answer = (
        await ollama_client.generate_chat(
            model=model,
            messages=messages,
            temperature=temperature,
            max_tokens=min(max_tokens, settings.RAG_MAX_PREDICT_TOKENS),
        )
    ).strip()
    if answer and needs_translation:
        answer, _, _, _ = await translation_service.translate(
            text=answer,
            target_language=clean_lang,
            source_language="en",
            model=model,
            preserve_citations=True,
        )
    saved = await db.add_message(
        session_id=session_id,
        role="assistant",
        content=answer,
        sources=retrieval["sources"],
        model_used=model,
        target_language=target_language,
    )
    return ChatMessageOut(**saved)

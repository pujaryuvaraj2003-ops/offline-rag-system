import os
import sys

if sys.platform == "win32":
    for _dll_dir in (sys.prefix, os.path.join(sys.prefix, "Scripts")):
        if os.path.isdir(_dll_dir):
            os.add_dll_directory(_dll_dir)
            if _dll_dir not in os.environ.get("PATH", ""):
                os.environ["PATH"] = _dll_dir + os.pathsep + os.environ.get("PATH", "")

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import chat, documents, health, models, settings as settings_router, translate
from app.core.config import settings
from app.core.logging import logger
from app.database.sqlite import db
from app.database.vector_store import vector_store
from app.rag.embeddings import embedding_service
from app.services.settings_service import settings_service


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("Starting %s v%s...", settings.APP_NAME, settings.APP_VERSION)
    settings.ensure_directories()
    await db.init()
    await db.recover_interrupted_documents()
    await settings_service.load()
    vector_store.initialize()
    await embedding_service.initialize()
    logger.info("%s backend startup complete.", settings.APP_NAME)
    yield
    logger.info("Shutting down %s backend...", settings.APP_NAME)


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Offline Multimodal RAG AI Backend powered by FastAPI, ChromaDB, SentenceTransformers, and Ollama.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5173",
        "http://localhost:5173",
        "http://127.0.0.1:4173",
        "http://localhost:4173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(documents.router)
app.include_router(chat.router)
app.include_router(models.router)
app.include_router(settings_router.router)
app.include_router(translate.router)


@app.get("/")
async def root():
    return {
        "name": settings.APP_NAME,
        "tagline": "Your documents. Your AI. Your privacy.",
        "version": settings.APP_VERSION,
        "docs": "/docs",
        "health": "/api/health",
    }

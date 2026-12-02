import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import aiosqlite

from app.core.config import VALID_MODALITIES, infer_modality, settings
from app.core.logging import logger


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Database:
    def __init__(self) -> None:
        self.db_path = str(settings.db_path)

    async def _ensure_column(self, db: aiosqlite.Connection, table: str, column: str, definition: str) -> None:
        cur = await db.execute(f"PRAGMA table_info({table})")
        cols = {row[1] for row in await cur.fetchall()}
        if column not in cols:
            await db.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
            logger.info("Migrated table '%s': added column '%s'", table, column)

    async def init(self) -> None:
        settings.ensure_directories()
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute("PRAGMA journal_mode=WAL;")
            await db.execute("PRAGMA foreign_keys=ON;")

            await db.execute(
                """
                CREATE TABLE IF NOT EXISTS documents (
                    id TEXT PRIMARY KEY,
                    filename TEXT NOT NULL,
                    stored_path TEXT NOT NULL,
                    file_type TEXT NOT NULL,
                    modality TEXT NOT NULL DEFAULT 'document',
                    file_size INTEGER NOT NULL,
                    file_hash TEXT NOT NULL UNIQUE,
                    status TEXT NOT NULL,
                    status_detail TEXT,
                    error_message TEXT,
                    chunk_count INTEGER NOT NULL DEFAULT 0,
                    page_count INTEGER,
                    has_ocr INTEGER NOT NULL DEFAULT 0,
                    has_vision INTEGER NOT NULL DEFAULT 0,
                    metadata_json TEXT NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """
            )

            await db.execute(
                """
                CREATE TABLE IF NOT EXISTS processing_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    document_id TEXT NOT NULL,
                    stage TEXT NOT NULL,
                    level TEXT NOT NULL,
                    message TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
                );
                """
            )

            await db.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_sessions (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    model_used TEXT,
                    target_language TEXT DEFAULT 'auto',
                    modality_filter TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                """
            )

            await db.execute(
                """
                CREATE TABLE IF NOT EXISTS chat_messages (
                    id TEXT PRIMARY KEY,
                    session_id TEXT NOT NULL,
                    role TEXT NOT NULL,
                    content TEXT NOT NULL,
                    sources_json TEXT NOT NULL DEFAULT '[]',
                    model_used TEXT,
                    target_language TEXT,
                    error TEXT,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
                );
                """
            )

            await db.execute(
                """
                CREATE TABLE IF NOT EXISTS app_settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );
                """
            )

            await db.execute(
                """
                CREATE TABLE IF NOT EXISTS translation_cache (
                    cache_key TEXT PRIMARY KEY,
                    text_hash TEXT NOT NULL,
                    target_language TEXT NOT NULL,
                    model TEXT NOT NULL,
                    translated_text TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )

            # Backwards-compatible migrations for existing localmind.db
            await self._ensure_column(db, "documents", "modality", "TEXT NOT NULL DEFAULT 'document'")
            await self._ensure_column(db, "chat_sessions", "target_language", "TEXT DEFAULT 'auto'")
            await self._ensure_column(db, "chat_sessions", "modality_filter", "TEXT")
            await self._ensure_column(db, "chat_messages", "target_language", "TEXT")

            # Backfill modality for any pre-upgrade rows while preserving 'voice'
            cur = await db.execute("SELECT id, file_type, modality FROM documents")
            for doc_id, ftype, cur_mod in await cur.fetchall():
                expected = infer_modality(ftype, cur_mod if cur_mod == "voice" else None)
                if cur_mod != "voice" and cur_mod != expected:
                    await db.execute("UPDATE documents SET modality = ? WHERE id = ?", (expected, doc_id))

            await db.commit()
        logger.info("SQLite database initialized at %s", self.db_path)

    async def recover_interrupted_documents(self) -> None:
        in_progress = ("Uploaded", "Processing", "Extracting", "Embedding", "Indexing")
        async with aiosqlite.connect(self.db_path) as db:
            cursor = await db.execute(
                f"SELECT id, status FROM documents WHERE status IN ({','.join('?' * len(in_progress))})",
                in_progress,
            )
            rows = await cursor.fetchall()
            now = utc_now()
            for doc_id, prev_status in rows:
                await db.execute(
                    """
                    UPDATE documents
                    SET status = 'Failed',
                        status_detail = 'Interrupted during server restart',
                        error_message = ?,
                        updated_at = ?
                    WHERE id = ?
                    """,
                    (
                        f"Processing was interrupted at stage '{prev_status}' when backend stopped. Click Retry to reprocess.",
                        now,
                        doc_id,
                    ),
                )
                await db.execute(
                    "INSERT INTO processing_logs (document_id, stage, level, message, created_at) VALUES (?, ?, ?, ?, ?)",
                    (doc_id, prev_status, "ERROR", "Processing interrupted by server restart.", now),
                )
            await db.commit()

    # ---------------- Documents ----------------

    def _row_to_doc(self, row: aiosqlite.Row) -> Dict[str, Any]:
        keys = row.keys()
        file_type = row["file_type"]
        raw_mod = row["modality"] if "modality" in keys else None
        modality = raw_mod if raw_mod in VALID_MODALITIES else infer_modality(file_type)
        return {
            "id": row["id"],
            "filename": row["filename"],
            "stored_path": row["stored_path"],
            "file_type": file_type,
            "modality": modality,
            "file_size": row["file_size"],
            "file_hash": row["file_hash"],
            "status": row["status"],
            "status_detail": row["status_detail"],
            "error_message": row["error_message"],
            "chunk_count": row["chunk_count"],
            "page_count": row["page_count"],
            "has_ocr": bool(row["has_ocr"]),
            "has_vision": bool(row["has_vision"]),
            "metadata": json.loads(row["metadata_json"] or "{}"),
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    async def get_document_by_hash(self, file_hash: str) -> Optional[Dict[str, Any]]:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute("SELECT * FROM documents WHERE file_hash = ?", (file_hash,))
            row = await cur.fetchone()
            return self._row_to_doc(row) if row else None

    async def get_document(self, doc_id: str) -> Optional[Dict[str, Any]]:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute("SELECT * FROM documents WHERE id = ?", (doc_id,))
            row = await cur.fetchone()
            return self._row_to_doc(row) if row else None

    async def get_document_ids_by_modality(self, modality: str) -> List[str]:
        clean = modality.strip().lower()
        async with aiosqlite.connect(self.db_path) as db:
            cur = await db.execute(
                "SELECT id FROM documents WHERE LOWER(modality) = ? AND status = 'Ready'",
                (clean,),
            )
            return [row[0] for row in await cur.fetchall()]

    async def list_documents(
        self,
        search: Optional[str] = None,
        file_type: Optional[str] = None,
        status: Optional[str] = None,
        modality: Optional[str] = None,
        sort_by: str = "created_at",
        sort_order: str = "desc",
    ) -> List[Dict[str, Any]]:
        allowed_sort = {
            "created_at": "created_at",
            "filename": "filename",
            "file_size": "file_size",
            "chunk_count": "chunk_count",
            "status": "status",
            "modality": "modality",
        }
        col = allowed_sort.get(sort_by, "created_at")
        order = "ASC" if sort_order.lower() == "asc" else "DESC"

        clauses = []
        params: List[Any] = []
        if search:
            clauses.append("LOWER(filename) LIKE ?")
            params.append(f"%{search.strip().lower()}%")
        if file_type and file_type.lower() != "all":
            clauses.append("LOWER(file_type) = ?")
            params.append(file_type.strip().lower().lstrip("."))
        if status and status.lower() != "all":
            clauses.append("LOWER(status) = ?")
            params.append(status.strip().lower())
        if modality and modality.lower() != "all":
            clauses.append("LOWER(modality) = ?")
            params.append(modality.strip().lower())

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = f"SELECT * FROM documents {where_sql} ORDER BY {col} {order}"

        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute(sql, params)
            rows = await cur.fetchall()
            return [self._row_to_doc(r) for r in rows]

    async def create_document(
        self,
        doc_id: str,
        filename: str,
        stored_path: str,
        file_type: str,
        file_size: int,
        file_hash: str,
        modality: Optional[str] = None,
        initial_metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        now = utc_now()
        resolved_modality = infer_modality(file_type, modality)
        meta_json = json.dumps(initial_metadata or {})
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(
                """
                INSERT INTO documents (
                    id, filename, stored_path, file_type, modality, file_size, file_hash,
                    status, status_detail, metadata_json, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Uploaded', 'Queued for processing', ?, ?, ?)
                """,
                (
                    doc_id,
                    filename,
                    stored_path,
                    file_type,
                    resolved_modality,
                    file_size,
                    file_hash,
                    meta_json,
                    now,
                    now,
                ),
            )
            await db.execute(
                "INSERT INTO processing_logs (document_id, stage, level, message, created_at) VALUES (?, 'Uploaded', 'INFO', ?, ?)",
                (doc_id, f"Uploaded {filename} ({file_size} bytes, modality={resolved_modality})", now),
            )
            await db.commit()
        return await self.get_document(doc_id)

    async def update_document_status(
        self,
        doc_id: str,
        status: str,
        status_detail: Optional[str] = None,
        error_message: Optional[str] = None,
        chunk_count: Optional[int] = None,
        page_count: Optional[int] = None,
        has_ocr: Optional[bool] = None,
        has_vision: Optional[bool] = None,
        metadata: Optional[Dict[str, Any]] = None,
        log_level: str = "INFO",
        log_message: Optional[str] = None,
    ) -> None:
        now = utc_now()
        fields = ["status = ?", "updated_at = ?"]
        values: List[Any] = [status, now]

        if status_detail is not None:
            fields.append("status_detail = ?")
            values.append(status_detail)
        if error_message is not None:
            fields.append("error_message = ?")
            values.append(error_message)
        elif status != "Failed":
            fields.append("error_message = NULL")
        if chunk_count is not None:
            fields.append("chunk_count = ?")
            values.append(chunk_count)
        if page_count is not None:
            fields.append("page_count = ?")
            values.append(page_count)
        if has_ocr is not None:
            fields.append("has_ocr = ?")
            values.append(1 if has_ocr else 0)
        if has_vision is not None:
            fields.append("has_vision = ?")
            values.append(1 if has_vision else 0)
        if metadata is not None:
            fields.append("metadata_json = ?")
            values.append(json.dumps(metadata))

        values.append(doc_id)
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(f"UPDATE documents SET {', '.join(fields)} WHERE id = ?", values)
            if log_message:
                await db.execute(
                    "INSERT INTO processing_logs (document_id, stage, level, message, created_at) VALUES (?, ?, ?, ?, ?)",
                    (doc_id, status, log_level, log_message, now),
                )
            await db.commit()

    async def add_processing_log(self, doc_id: str, stage: str, level: str, message: str) -> None:
        now = utc_now()
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(
                "INSERT INTO processing_logs (document_id, stage, level, message, created_at) VALUES (?, ?, ?, ?, ?)",
                (doc_id, stage, level, message, now),
            )
            await db.commit()

    async def get_processing_logs(self, doc_id: str) -> List[Dict[str, Any]]:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute(
                "SELECT * FROM processing_logs WHERE document_id = ? ORDER BY id ASC", (doc_id,)
            )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]

    async def delete_document(self, doc_id: str) -> Optional[Dict[str, Any]]:
        doc = await self.get_document(doc_id)
        if not doc:
            return None
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
            await db.commit()
        return doc

    async def get_document_stats(self) -> Dict[str, int]:
        async with aiosqlite.connect(self.db_path) as db:
            cur = await db.execute(
                """
                SELECT
                    COUNT(*) as total,
                    SUM(CASE WHEN status = 'Ready' THEN 1 ELSE 0 END) as ready_count,
                    SUM(CASE WHEN status = 'Failed' THEN 1 ELSE 0 END) as failed_count,
                    SUM(CASE WHEN status IN ('Uploaded','Processing','Extracting','Embedding','Indexing') THEN 1 ELSE 0 END) as processing_count,
                    COALESCE(SUM(chunk_count), 0) as total_chunks
                FROM documents
                """
            )
            row = await cur.fetchone()
            return {
                "total_documents": row[0] or 0,
                "indexed_documents": row[1] or 0,
                "failed_documents": row[2] or 0,
                "processing_documents": row[3] or 0,
                "total_chunks": row[4] or 0,
            }

    async def get_modality_stats(self) -> Dict[str, Dict[str, int]]:
        stats: Dict[str, Dict[str, int]] = {
            m: {"total": 0, "ready": 0, "chunks": 0} for m in VALID_MODALITIES
        }
        async with aiosqlite.connect(self.db_path) as db:
            cur = await db.execute(
                """
                SELECT
                    LOWER(modality) as mod,
                    COUNT(*) as total,
                    SUM(CASE WHEN status = 'Ready' THEN 1 ELSE 0 END) as ready_count,
                    COALESCE(SUM(chunk_count), 0) as chunks
                FROM documents
                GROUP BY LOWER(modality)
                """
            )
            for mod, total, ready_count, chunks in await cur.fetchall():
                key = mod if mod in stats else "document"
                stats[key]["total"] += total or 0
                stats[key]["ready"] += ready_count or 0
                stats[key]["chunks"] += chunks or 0
        return stats

    # ---------------- Chat Sessions & Messages ----------------

    async def create_session(
        self,
        title: str = "New Conversation",
        model_used: Optional[str] = None,
        target_language: str = "auto",
        modality_filter: Optional[str] = None,
    ) -> Dict[str, Any]:
        session_id = str(uuid.uuid4())
        now = utc_now()
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(
                """
                INSERT INTO chat_sessions (id, title, model_used, target_language, modality_filter, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (session_id, title, model_used, target_language, modality_filter, now, now),
            )
            await db.commit()
        return await self.get_session(session_id)

    async def get_session(self, session_id: str) -> Optional[Dict[str, Any]]:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute(
                """
                SELECT s.*, COUNT(m.id) as message_count
                FROM chat_sessions s
                LEFT JOIN chat_messages m ON m.session_id = s.id
                WHERE s.id = ?
                GROUP BY s.id
                """,
                (session_id,),
            )
            row = await cur.fetchone()
            return dict(row) if row else None

    async def list_sessions(self) -> List[Dict[str, Any]]:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute(
                """
                SELECT s.*, COUNT(m.id) as message_count
                FROM chat_sessions s
                LEFT JOIN chat_messages m ON m.session_id = s.id
                GROUP BY s.id
                ORDER BY s.updated_at DESC
                """
            )
            rows = await cur.fetchall()
            return [dict(r) for r in rows]

    async def update_session(
        self,
        session_id: str,
        title: Optional[str] = None,
        model_used: Optional[str] = None,
        target_language: Optional[str] = None,
        modality_filter: Optional[str] = None,
    ) -> Optional[Dict[str, Any]]:
        now = utc_now()
        fields = ["updated_at = ?"]
        values: List[Any] = [now]
        if title is not None:
            fields.append("title = ?")
            values.append(title)
        if model_used is not None:
            fields.append("model_used = ?")
            values.append(model_used)
        if target_language is not None:
            fields.append("target_language = ?")
            values.append(target_language)
        if modality_filter is not None:
            fields.append("modality_filter = ?")
            values.append(modality_filter)
        values.append(session_id)
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(f"UPDATE chat_sessions SET {', '.join(fields)} WHERE id = ?", values)
            await db.commit()
        return await self.get_session(session_id)

    async def delete_session(self, session_id: str) -> bool:
        async with aiosqlite.connect(self.db_path) as db:
            cur = await db.execute("DELETE FROM chat_sessions WHERE id = ?", (session_id,))
            await db.commit()
            return cur.rowcount > 0

    async def add_message(
        self,
        session_id: str,
        role: str,
        content: str,
        sources: Optional[List[Dict[str, Any]]] = None,
        model_used: Optional[str] = None,
        target_language: Optional[str] = None,
        error: Optional[str] = None,
    ) -> Dict[str, Any]:
        msg_id = str(uuid.uuid4())
        now = utc_now()
        sources_json = json.dumps(sources or [])
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(
                """
                INSERT INTO chat_messages (id, session_id, role, content, sources_json, model_used, target_language, error, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (msg_id, session_id, role, content, sources_json, model_used, target_language, error, now),
            )
            await db.execute("UPDATE chat_sessions SET updated_at = ? WHERE id = ?", (now, session_id))
            await db.commit()
        return {
            "id": msg_id,
            "session_id": session_id,
            "role": role,
            "content": content,
            "sources": sources or [],
            "model_used": model_used,
            "target_language": target_language,
            "error": error,
            "created_at": now,
        }

    async def get_messages(self, session_id: str) -> List[Dict[str, Any]]:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute(
                "SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC",
                (session_id,),
            )
            rows = await cur.fetchall()
            return [
                {
                    "id": r["id"],
                    "session_id": r["session_id"],
                    "role": r["role"],
                    "content": r["content"],
                    "sources": json.loads(r["sources_json"] or "[]"),
                    "model_used": r["model_used"],
                    "target_language": r["target_language"] if "target_language" in r.keys() else None,
                    "error": r["error"],
                    "created_at": r["created_at"],
                }
                for r in rows
            ]

    async def clear_session_messages(self, session_id: str) -> None:
        now = utc_now()
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute("DELETE FROM chat_messages WHERE session_id = ?", (session_id,))
            await db.execute("UPDATE chat_sessions SET updated_at = ? WHERE id = ?", (now, session_id))
            await db.commit()

    # ---------------- Persistent Settings ----------------

    async def get_all_settings(self) -> Dict[str, Any]:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute("SELECT key, value FROM app_settings")
            rows = await cur.fetchall()
            return {r["key"]: json.loads(r["value"]) for r in rows}

    async def set_settings(self, updates: Dict[str, Any]) -> None:
        async with aiosqlite.connect(self.db_path) as db:
            for k, v in updates.items():
                await db.execute(
                    "INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    (k, json.dumps(v)),
                )
            await db.commit()

    # ---------------- Translation Cache ----------------

    async def get_cached_translation(self, cache_key: str) -> Optional[Dict[str, str]]:
        async with aiosqlite.connect(self.db_path) as db:
            db.row_factory = aiosqlite.Row
            cur = await db.execute(
                "SELECT translated_text, model FROM translation_cache WHERE cache_key = ?",
                (cache_key,),
            )
            row = await cur.fetchone()
            return {"translated_text": row["translated_text"], "model": row["model"]} if row else None

    async def set_cached_translation(
        self,
        cache_key: str,
        text_hash: str,
        target_language: str,
        model: str,
        translated_text: str,
    ) -> None:
        now = utc_now()
        async with aiosqlite.connect(self.db_path) as db:
            await db.execute(
                """
                INSERT INTO translation_cache (cache_key, text_hash, target_language, model, translated_text, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(cache_key) DO UPDATE SET
                    translated_text = excluded.translated_text,
                    model = excluded.model,
                    created_at = excluded.created_at
                """,
                (cache_key, text_hash, target_language, model, translated_text, now),
            )
            await db.commit()


db = Database()

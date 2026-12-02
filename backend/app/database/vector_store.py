import asyncio
from typing import Any, Dict, List, Optional
import chromadb
from chromadb.config import Settings as ChromaSettings

from app.core.config import settings
from app.core.logging import logger


class VectorStore:
    def __init__(self) -> None:
        self._client: Optional[chromadb.PersistentClient] = None
        self._collection = None
        self._collection_name = "localmind_documents"

    def initialize(self) -> None:
        if self._client is not None:
            return
        settings.ensure_directories()
        self._client = chromadb.PersistentClient(
            path=str(settings.vector_store_path),
            settings=ChromaSettings(anonymized_telemetry=False),
        )
        self._collection = self._client.get_or_create_collection(
            name=self._collection_name,
            metadata={"hnsw:space": "cosine"},
        )
        logger.info(
            "ChromaDB initialized at %s (existing vectors: %d)",
            settings.vector_store_path,
            self._collection.count(),
        )

    @property
    def collection(self):
        if self._collection is None:
            self.initialize()
        return self._collection

    def _add_chunks_sync(
        self,
        ids: List[str],
        texts: List[str],
        embeddings: List[List[float]],
        metadatas: List[Dict[str, Any]],
    ) -> None:
        if not ids:
            return
        batch_size = 128
        for i in range(0, len(ids), batch_size):
            self.collection.upsert(
                ids=ids[i : i + batch_size],
                documents=texts[i : i + batch_size],
                embeddings=embeddings[i : i + batch_size],
                metadatas=metadatas[i : i + batch_size],
            )

    async def add_chunks(
        self,
        ids: List[str],
        texts: List[str],
        embeddings: List[List[float]],
        metadatas: List[Dict[str, Any]],
    ) -> None:
        await asyncio.to_thread(self._add_chunks_sync, ids, texts, embeddings, metadatas)

    def _delete_document_sync(self, document_id: str) -> None:
        self.collection.delete(where={"document_id": document_id})

    async def delete_document(self, document_id: str) -> None:
        await asyncio.to_thread(self._delete_document_sync, document_id)

    def _query_sync(
        self,
        query_embedding: List[float],
        top_k: int,
        document_ids: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        total_count = self.collection.count()
        if total_count == 0:
            return []

        n_results = min(top_k, total_count)
        kwargs: Dict[str, Any] = {
            "query_embeddings": [query_embedding],
            "n_results": n_results,
            "include": ["documents", "metadatas", "distances"],
        }
        if document_ids:
            if len(document_ids) == 1:
                kwargs["where"] = {"document_id": document_ids[0]}
            else:
                kwargs["where"] = {"document_id": {"$in": document_ids}}

        res = self.collection.query(**kwargs)
        docs = res.get("documents", [[]])[0]
        metas = res.get("metadatas", [[]])[0]
        dists = res.get("distances", [[]])[0]
        ids = res.get("ids", [[]])[0]

        results = []
        for chunk_id, text, meta, dist in zip(ids, docs, metas, dists):
            # Cosine distance in Chroma is 1 - cosine_similarity
            similarity = max(0.0, min(1.0, 1.0 - float(dist)))
            results.append(
                {
                    "id": chunk_id,
                    "text": text,
                    "metadata": meta or {},
                    "score": round(similarity, 4),
                }
            )
        return results

    async def query(
        self,
        query_embedding: List[float],
        top_k: int = 5,
        document_ids: Optional[List[str]] = None,
    ) -> List[Dict[str, Any]]:
        return await asyncio.to_thread(self._query_sync, query_embedding, top_k, document_ids)

    def _get_document_chunks_sync(self, document_id: str, limit: int = 8) -> List[Dict[str, Any]]:
        res = self.collection.get(
            where={"document_id": document_id},
            limit=limit,
            include=["documents", "metadatas"],
        )
        ids = res.get("ids", [])
        docs = res.get("documents", [])
        metas = res.get("metadatas", [])
        items = []
        for cid, text, meta in zip(ids, docs, metas):
            items.append({"id": cid, "text": text, "metadata": meta or {}})
        items.sort(key=lambda x: x["metadata"].get("chunk_index", 0))
        return items

    async def get_document_chunks(self, document_id: str, limit: int = 8) -> List[Dict[str, Any]]:
        return await asyncio.to_thread(self._get_document_chunks_sync, document_id, limit)

    def count_sync(self) -> int:
        return self.collection.count()

    async def count(self) -> int:
        return await asyncio.to_thread(self.count_sync)

    def health_check(self) -> Dict[str, Any]:
        try:
            cnt = self.collection.count()
            return {"status": "online", "detail": f"ChromaDB ready ({cnt} vectors)"}
        except Exception as exc:
            logger.exception("ChromaDB health check failed")
            return {"status": "offline", "detail": f"ChromaDB error: {exc}"}


vector_store = VectorStore()

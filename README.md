# LocalMind

**Your documents. Your AI. Your privacy.**

An offline-first, multimodal Retrieval-Augmented Generation (RAG) workspace built for local intelligence across **Audio, Images, PDFs, Documents, Videos, and Voice**—with **multi-language answer generation and on-demand translation** running 100% locally without cloud APIs.

---

## 1. Key Capabilities

### 6 Dedicated Modality Dashboards
- **Audio**: Upload `MP3`, `WAV`, `M4A`, `OGG`, `FLAC`, or `AAC` files; inspect duration/codec metadata; transcribe offline with local `faster-whisper`; play audio inline; and run audio-scoped Q&A.
- **Images**: Upload `PNG`, `JPG`, `JPEG`, or `WEBP` files; view image previews; extract text via **Windows Built-in OCR / Tesseract** and visual context via **Moondream** (with a strict 20-second CPU timeout fallback to OCR + metadata).
- **PDFs**: Page-aware `PDF` parsing (`PyMuPDF`), sparse/scanned-page OCR, visual fallback, and page-referenced citations.
- **Documents**: Structure-preserving extraction for `DOCX` (paragraphs + tables), `TXT`, `Markdown`, `HTML`, and `CSV`.
- **Videos**: `MP4`, `MKV`, `MOV`, `AVI`, `WEBM` ingestion using `ffmpeg`/`ffprobe` for audio-track Whisper transcription, keyframe OCR/vision extraction, inline playback, and video-scoped Q&A.
- **Voice**: Live microphone recording (`MediaRecorder` + optional browser speech preview), offline Whisper indexing into the `voice` modality, audio playback, and direct voice-to-RAG Q&A.

### Multi-Language Translation Support
- Global **Target / Display Language** selector (persisted in SQLite settings) supporting:
  - `Same as Question / Auto`, `English`, `Hindi (हिन्दी)`, `Kannada (ಕನ್ನಡ)`, `Tamil (தமிழ்)`, `Telugu (తెలుగు)`, `Malayalam (മലയാളം)`, `Marathi (मराठी)`, `Bengali (বাংলা)`, `Gujarati (ગુજરાતી)`, `Punjabi (ਪੰਜਾਬੀ)`, `Spanish`, `French`, `German`, and `Japanese`.
- Direct target-language RAG answers (preserving `[Source N]` citations) plus on-demand translation of any assistant reply, extracted transcript, OCR text, or document summary via `/api/translate` and `/api/documents/{id}/translate`.

---

## 2. System Architecture

```mermaid
flowchart LR
    U[React + Vite UI] -->|REST & SSE| API[FastAPI Backend :8001]
    API --> ING[Multimodal Ingestion Pipeline]
    ING -->|PDF/Docs| DOC[PyMuPDF / DOCX / BS4 / CSV]
    ING -->|Images & Frames| VIS[Windows OCR / Tesseract + Moondream]
    ING -->|Audio / Video / Voice| AUD[FFmpeg + faster-whisper tiny]
    DOC & VIS & AUD --> CHK[Boundary & Modality-Aware Chunker]
    CHK --> EMB[SentenceTransformers all-MiniLM-L6-v2]
    EMB --> VDB[(ChromaDB Persistent Store)]
    API --> DB[(SQLite: Docs, Modalities, Logs, Chats, Settings)]

    U -->|Ask / Translate| RAG[Modality-Scoped RAG + Translator]
    RAG --> EMB
    RAG --> VDB
    RAG --> LLM[Ollama Local LLM llama3.2]
```

---

## 3. Technology Stack

| Layer | Technology |
|---|---|
| **Frontend** | React 18, Vite, Tailwind CSS, Lucide Icons, React Markdown (`remark-gfm`), Axios, Fetch SSE |
| **Backend** | Python, FastAPI, Uvicorn, Pydantic v2, `aiosqlite`, `httpx` |
| **Local LLM & Vision** | Ollama (`llama3.2:latest`, `moondream:latest`) |
| **Local Speech-to-Text** | `faster-whisper` (`tiny`, CPU `int8`) + `ffmpeg` / `ffprobe` |
| **Local Embeddings** | SentenceTransformers (`all-MiniLM-L6-v2`, 384d) / Ollama (`nomic-embed-text`) |
| **Vector Database** | ChromaDB (`PersistentClient`, cosine distance) |
| **Metadata & Chat DB** | SQLite (`backend/data/localmind.db`) |
| **Document & Image Parsing** | PyMuPDF, `python-docx`, `BeautifulSoup4`, `Pillow`, Windows Built-in OCR / `pytesseract` |

---

## 4. Windows Setup & Running

### Prerequisites
- **Python 3.10+**
- **Node.js 18+** & **npm**
- **Ollama** for Windows (`https://ollama.com/download/windows`)
- **FFmpeg** on `PATH` (for video keyframe extraction & audio transcoding)

### Pull Local Models
```bash
ollama pull llama3.2
ollama pull moondream
```

### One-Click Setup & Start
```bat
scripts\setup.bat
scripts\start.bat
```
- **Frontend UI**: `http://127.0.0.1:5173`
- **Backend API**: `http://127.0.0.1:8001` (Docs: `http://127.0.0.1:8001/docs`)

---

## 5. API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Status of Backend, Ollama, LLM, Vision, OCR, Speech/Whisper, Embeddings, ChromaDB, and modality stats |
| `GET` | `/api/models` | Lists installed Ollama models |
| `GET` / `PUT` | `/api/settings` | Reads/updates LLM, vision, target language, chunking, retrieval, and upload settings |
| `GET` | `/api/languages` | Lists supported translation/output languages |
| `POST` | `/api/translate` | Translates any text/message into the requested target language locally via Ollama |
| `POST` | `/api/documents/upload` | Multi-file upload supporting optional `modality` (`audio`, `image`, `pdf`, `document`, `video`, `voice`) and `transcript_hint` |
| `GET` | `/api/documents` | Lists items with `modality`, `search`, `file_type`, `status`, and sorting filters |
| `GET` | `/api/documents/{id}` | Returns metadata, pipeline logs, chunk samples, and `extracted_text` |
| `GET` | `/api/documents/{id}/file` | Serves stored image/audio/video/voice file for inline preview and playback |
| `POST` | `/api/documents/{id}/translate` | Translates or summarizes & translates a document's extracted text/transcript |
| `POST` | `/api/documents/{id}/retry` | Re-queues a failed item |
| `DELETE` | `/api/documents/{id}` | Removes file, SQLite record, and ChromaDB vectors |
| `GET` / `POST` | `/api/chat/sessions` | Lists or creates persistent chat sessions |
| `POST` | `/api/chat/stream` & `/api/chat` | Modality-scoped & language-aware RAG chat with source citations |

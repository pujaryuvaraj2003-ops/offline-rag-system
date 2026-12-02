import React, { useEffect, useState } from 'react'
import {
  Cpu,
  Database,
  Sliders,
  Eye,
  HardDrive,
  ShieldCheck,
  RefreshCw,
  Save,
  CheckCircle2,
  AlertTriangle,
  Languages,
} from 'lucide-react'
import { DEFAULT_LANGUAGES } from '../constants/modalities'

export default function SettingsView({
  settingsData,
  modelsInfo,
  health,
  onSaveSettings,
  onRefreshModels,
}) {
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (settingsData) {
      setForm({
        llm_model: settingsData.llm_model,
        vision_model: settingsData.vision_model,
        target_language: settingsData.target_language || 'auto',
        translation_provider: settingsData.translation_provider || 'api',
        translator_api_url: settingsData.translator_api_url || 'https://translate.googleapis.com/translate_a/single',
        translator_api_key: '',
        enable_vision_captioning: settingsData.enable_vision_captioning ?? true,
        vision_ocr_skip_chars: settingsData.vision_ocr_skip_chars ?? 40,
        video_max_keyframes: settingsData.video_max_keyframes ?? 3,
        video_frame_max_width: settingsData.video_frame_max_width ?? 512,
        temperature: settingsData.temperature,
        max_tokens: settingsData.max_tokens,
        embedding_provider: settingsData.embedding_provider,
        chunk_size: settingsData.chunk_size,
        chunk_overlap: settingsData.chunk_overlap,
        top_k: settingsData.top_k,
        similarity_threshold: settingsData.similarity_threshold,
        max_upload_size_mb: settingsData.max_upload_size_mb,
        batch_embedding_size: settingsData.batch_embedding_size,
      })
    }
  }, [settingsData])

  const update = (key, value) => {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev))
  }

  if (!form || !settingsData) {
    return (
      <div className="p-6 text-xs text-zinc-400">Loading settings...</div>
    )
  }

  const allModels = modelsInfo?.models || []
  const chatModels = allModels.filter((m) => !m.is_embedding)
  const visionModels = allModels.filter((m) => m.is_vision)
  const languages = settingsData.supported_languages?.length
    ? settingsData.supported_languages
    : DEFAULT_LANGUAGES

  const handleSave = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const payload = { ...form }
      if (!payload.translator_api_key || !payload.translator_api_key.trim()) {
        delete payload.translator_api_key
      }
      await onSaveSettings(payload)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="h-full overflow-y-auto bg-[#090b10] p-5 sm:p-6">
      <form onSubmit={handleSave} className="mx-auto max-w-4xl space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232938] pb-4">
          <div>
            <h1 className="text-base font-semibold text-zinc-100">Settings</h1>
            <p className="text-xs text-zinc-400">
              Configure local AI models, multi-language output, embeddings, chunking, and multimodal engines
            </p>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-4 py-2 text-xs font-medium text-white transition-colors"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Saving...' : 'Save Settings'}
          </button>
        </div>

        {/* AI Models */}
        <section className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-blue-400" />
              <h2 className="text-xs font-semibold text-zinc-100">AI Models (Ollama)</h2>
            </div>
            <button
              type="button"
              onClick={onRefreshModels}
              className="inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#151923] px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-[#1b202d]"
            >
              <RefreshCw className="h-3 w-3" /> Refresh Models
            </button>
          </div>

          {!modelsInfo?.ollama_available && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="font-medium">Ollama is not reachable locally.</p>
                <p className="text-[11px] text-amber-200/80 mt-0.5">
                  Start Ollama on your machine and click Refresh Models. Install models using{' '}
                  <code className="font-mono">ollama pull llama3.2</code>.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Primary Chat & Translation LLM
              </label>
              <select
                value={form.llm_model}
                onChange={(e) => setForm({ ...form, llm_model: e.target.value })}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-2 text-xs font-mono text-zinc-100 focus:border-blue-500 focus:outline-none"
              >
                {!chatModels.some((m) => m.name === form.llm_model) && (
                  <option value={form.llm_model}>{form.llm_model} (not installed)</option>
                )}
                {chatModels.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name} ({m.size_human})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Vision-Language Model (Images & Video Frames)
              </label>
              <select
                value={form.vision_model}
                onChange={(e) => setForm({ ...form, vision_model: e.target.value })}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-2 text-xs font-mono text-zinc-100 focus:border-blue-500 focus:outline-none"
              >
                {!visionModels.some((m) => m.name === form.vision_model) && (
                  <option value={form.vision_model}>{form.vision_model} (not installed)</option>
                )}
                {visionModels.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name} ({m.size_human})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Temperature ({form.temperature})
              </label>
              <input
                type="range"
                min="0"
                max="1.5"
                step="0.05"
                value={form.temperature}
                onChange={(e) => setForm({ ...form, temperature: parseFloat(e.target.value) })}
                className="w-full accent-blue-500"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Max Output Tokens
              </label>
              <input
                type="number"
                min={64}
                max={8192}
                value={form.max_tokens}
                onChange={(e) => setForm({ ...form, max_tokens: parseInt(e.target.value, 10) || 1024 })}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* Multi-Language Support */}
        <section className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Languages className="h-4 w-4 text-blue-400" />
              <h2 className="text-xs font-semibold text-zinc-100">Multi-Language Output & Translation</h2>
            </div>
            <span className="rounded bg-[#151923] border border-[#232938] px-2 py-0.5 text-[10px] text-zinc-300">
              {form.translation_provider === 'api' ? 'Fast API + Local Fallback' : 'Offline Local LLM'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Default Target / Display Language
              </label>
              <select
                value={form.target_language}
                onChange={(e) => update('target_language', e.target.value)}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              >
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}{l.native && l.native !== l.name ? ` (${l.native})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Translation Engine
              </label>
              <select
                value={form.translation_provider || 'api'}
                onChange={(e) => update('translation_provider', e.target.value)}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="api">Fast External Translator API (auto-fallback to Local LLM)</option>
                <option value="local">Local Ollama LLM only (100% offline)</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Translator API Endpoint
              </label>
              <input
                type="text"
                value={form.translator_api_url || ''}
                onChange={(e) => update('translator_api_url', e.target.value)}
                placeholder="https://translate.googleapis.com/translate_a/single"
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Optional Translator API Key{' '}
                {settingsData.translator_api_configured && (
                  <span className="text-emerald-400">(Configured)</span>
                )}
              </label>
              <input
                type="password"
                value={form.translator_api_key || ''}
                onChange={(e) => update('translator_api_key', e.target.value)}
                placeholder={
                  settingsData.translator_api_configured
                    ? 'Leave blank to keep existing key'
                    : 'Optional for Google Cloud Translate v2'
                }
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs font-mono text-zinc-200 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
          <p className="text-[11px] text-zinc-400 leading-relaxed">
            When API mode is enabled, translations complete in ~1s with zero API key needed by default (or via Google Cloud Translate if a key is provided) and automatically fall back to Ollama offline if unreachable.
          </p>
        </section>

        {/* Embeddings */}
        <section className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-blue-400" />
            <h2 className="text-xs font-semibold text-zinc-100">Local Embeddings</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Embedding Provider
              </label>
              <select
                value={form.embedding_provider}
                onChange={(e) => setForm({ ...form, embedding_provider: e.target.value })}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-2 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              >
                <option value="sentence_transformers">SentenceTransformers (all-MiniLM-L6-v2)</option>
                <option value="ollama">Ollama (nomic-embed-text)</option>
              </select>
            </div>
            <div className="rounded-lg border border-[#232938] bg-[#151923] p-2.5">
              <p className="text-[10px] text-zinc-500">Active Model</p>
              <p className="mt-0.5 text-xs font-mono text-zinc-200 truncate">
                {settingsData.embedding_model}
              </p>
            </div>
            <div className="rounded-lg border border-[#232938] bg-[#151923] p-2.5">
              <p className="text-[10px] text-zinc-500">Status & Dimension</p>
              <p className="mt-0.5 text-xs text-zinc-200">
                {settingsData.embedding_status} • {settingsData.embedding_dimension || '—'}d
              </p>
            </div>
          </div>
        </section>

        {/* Retrieval & Chunking */}
        <section className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 space-y-4">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-blue-400" />
            <h2 className="text-xs font-semibold text-zinc-100">Chunking & Retrieval</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Chunk Size (chars)
              </label>
              <input
                type="number"
                min={150}
                max={4000}
                value={form.chunk_size}
                onChange={(e) => setForm({ ...form, chunk_size: parseInt(e.target.value, 10) || 700 })}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Chunk Overlap (chars)
              </label>
              <input
                type="number"
                min={0}
                max={1000}
                value={form.chunk_overlap}
                onChange={(e) => setForm({ ...form, chunk_overlap: parseInt(e.target.value, 10) || 120 })}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Top-K Retrieval
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={form.top_k}
                onChange={(e) => setForm({ ...form, top_k: parseInt(e.target.value, 10) || 5 })}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Min Similarity ({form.similarity_threshold})
              </label>
              <input
                type="range"
                min="0"
                max="0.9"
                step="0.05"
                value={form.similarity_threshold}
                onChange={(e) => setForm({ ...form, similarity_threshold: parseFloat(e.target.value) })}
                className="w-full accent-blue-500 mt-1.5"
              />
            </div>
          </div>
        </section>

        {/* Multimodal & Processing */}
        <section className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 space-y-4">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-violet-400" />
            <h2 className="text-xs font-semibold text-zinc-100">Processing & Multimodal Capabilities</h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-lg border border-[#232938] bg-[#151923] p-3 flex items-start gap-2.5">
              {settingsData.vision_available ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="text-xs font-medium text-zinc-200">Vision Model</p>
                <p className="text-[11px] text-zinc-400 mt-0.5">{settingsData.vision_detail}</p>
              </div>
            </div>

            <div className="rounded-lg border border-[#232938] bg-[#151923] p-3 flex items-start gap-2.5">
              {settingsData.ocr_available ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="text-xs font-medium text-zinc-200">OCR Engine</p>
                <p className="text-[11px] text-zinc-400 mt-0.5">{settingsData.ocr_detail}</p>
              </div>
            </div>

            <div className="rounded-lg border border-[#232938] bg-[#151923] p-3 flex items-start gap-2.5">
              {settingsData.speech_available ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
              )}
              <div>
                <p className="text-xs font-medium text-zinc-200">Speech / Whisper</p>
                <p className="text-[11px] text-zinc-400 mt-0.5">{settingsData.speech_detail}</p>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[#232938] bg-[#151923] p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(form.enable_vision_captioning)}
                onChange={(e) => update('enable_vision_captioning', e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-[#323a4f] bg-[#11141d] text-blue-500 focus:ring-blue-500"
              />
              <div>
                <p className="text-xs font-medium text-zinc-200">Enable Vision Captioning</p>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  Automatically skipped when fast local OCR extracts enough text, or disable to skip vision LLM completely.
                </p>
              </div>
            </label>
            <div>
              <label className="block text-xs text-zinc-400 mb-1">
                OCR Skip Vision Threshold (chars)
              </label>
              <input
                type="number"
                min={0}
                max={2000}
                step={10}
                value={form.vision_ocr_skip_chars ?? 40}
                onChange={(e) => update('vision_ocr_skip_chars', parseInt(e.target.value || '0', 10))}
                className="w-full rounded-lg border border-[#272e3f] bg-[#11141d] px-3 py-2 text-sm text-zinc-200 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Max Video Keyframes (1-5)
              </label>
              <input
                type="number"
                min={1}
                max={5}
                value={form.video_max_keyframes ?? 3}
                onChange={(e) => update('video_max_keyframes', parseInt(e.target.value || '3', 10))}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Video Frame Width (px)
              </label>
              <input
                type="number"
                min={256}
                max={1024}
                step={64}
                value={form.video_frame_max_width ?? 512}
                onChange={(e) => update('video_frame_max_width', parseInt(e.target.value || '512', 10))}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Max Upload Size (MB)
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={form.max_upload_size_mb}
                onChange={(e) => setForm({ ...form, max_upload_size_mb: parseInt(e.target.value, 10) || 50 })}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                Embedding Batch Size
              </label>
              <input
                type="number"
                min={1}
                max={128}
                value={form.batch_embedding_size}
                onChange={(e) => setForm({ ...form, batch_embedding_size: parseInt(e.target.value, 10) || 32 })}
                className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-1.5 text-xs text-zinc-100 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <p className="text-[11px] text-zinc-400">
            Supported formats:{' '}
            <span className="font-mono text-zinc-300">
              {settingsData.supported_formats.join(', ')}
            </span>
          </p>
        </section>

        {/* Storage & Application */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <section className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 space-y-2">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-blue-400" />
              <h2 className="text-xs font-semibold text-zinc-100">Persistent Vector Storage</h2>
            </div>
            <p className="text-[11px] text-zinc-400">
              Status: <span className="text-emerald-400 font-medium">{settingsData.vector_store_status}</span>
            </p>
            <p className="text-[11px] text-zinc-400">
              Indexed: {settingsData.indexed_document_count} items ({settingsData.total_chunk_count} chunks)
            </p>
            <p className="text-[10px] font-mono text-zinc-500 break-all">
              {settingsData.vector_store_path}
            </p>
          </section>

          <section className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 space-y-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-blue-400" />
              <h2 className="text-xs font-semibold text-zinc-100">Application</h2>
            </div>
            <p className="text-[11px] text-zinc-400">Theme: Enterprise Dark (LocalMind)</p>
            <p className="text-[11px] text-zinc-400">Version: v{settingsData.app_version}</p>
            <p className="text-[11px] text-zinc-400">
              Backend: <span className="text-emerald-400">{health?.backend?.status || 'checking...'}</span> • Offline First
            </p>
          </section>
        </div>
      </form>
    </div>
  )
}

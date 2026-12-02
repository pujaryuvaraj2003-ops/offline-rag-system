import React, { useEffect, useState } from 'react'
import {
  X,
  FileText,
  Layers,
  Eye,
  ScanText,
  Clock,
  AlertCircle,
  Loader2,
  Languages,
} from 'lucide-react'
import { DEFAULT_LANGUAGES } from '../constants/modalities'
import {
  documentsApi,
  translationApi,
  formatBytes,
  formatDuration,
  formatRelativeDate,
} from '../services/api'

export default function DocumentDetailsModal({
  documentId,
  onClose,
  languages = DEFAULT_LANGUAGES,
  defaultLanguage = 'hi',
  selectedModel,
}) {
  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const [translateLang, setTranslateLang] = useState(
    defaultLanguage && defaultLanguage !== 'auto' ? defaultLanguage : 'hi'
  )
  const [summarizeMode, setSummarizeMode] = useState(false)
  const [translating, setTranslating] = useState(false)
  const [translatedResult, setTranslatedResult] = useState(null)
  const [translateError, setTranslateError] = useState(null)

  useEffect(() => {
    if (!documentId) return
    let active = true
    setLoading(true)
    setError(null)
    setTranslatedResult(null)
    setTranslateError(null)
    documentsApi
      .getDetails(documentId)
      .then((data) => {
        if (active) setDetail(data)
      })
      .catch((err) => {
        if (active) setError(err?.response?.data?.detail || err.message || 'Failed to load details')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [documentId])

  if (!documentId) return null

  const selectableLangs = (languages || DEFAULT_LANGUAGES).filter((l) => l.code !== 'auto')

  const handleTranslateDoc = async () => {
    setTranslating(true)
    setTranslateError(null)
    try {
      const res = await translationApi.translateDocument(documentId, {
        target_language: translateLang,
        summarize: summarizeMode,
        model: selectedModel || undefined,
      })
      setTranslatedResult(res)
    } catch (err) {
      setTranslateError(err?.response?.data?.detail || err.message || 'Translation failed')
    } finally {
      setTranslating(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <div className="flex max-h-[88vh] w-full max-w-3xl flex-col rounded-xl border border-[#232938] bg-[#0f1219] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#232938] px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 text-blue-400">
              <FileText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-zinc-100 truncate">
                {detail?.filename || 'Document Details'}
              </h3>
              <p className="text-[11px] text-zinc-500">
                {detail
                  ? `${(detail.modality || 'document').toUpperCase()} • ${detail.file_type.toUpperCase()} • ${formatBytes(detail.file_size)}`
                  : 'Loading...'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 hover:bg-[#1b202d] hover:text-zinc-100 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-xs text-zinc-400 gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
              Loading metadata, logs, and indexed chunks...
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          ) : detail ? (
            <>
              {/* Key Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-lg border border-[#232938] bg-[#151923] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">Status</p>
                  <p className="mt-1 text-xs font-semibold text-zinc-100">{detail.status}</p>
                </div>
                <div className="rounded-lg border border-[#232938] bg-[#151923] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">Chunks</p>
                  <p className="mt-1 text-xs font-semibold text-zinc-100">{detail.chunk_count}</p>
                </div>
                <div className="rounded-lg border border-[#232938] bg-[#151923] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                    {detail.metadata?.duration_seconds != null ? 'Duration' : 'Pages'}
                  </p>
                  <p className="mt-1 text-xs font-semibold text-zinc-100">
                    {detail.metadata?.duration_seconds != null
                      ? formatDuration(detail.metadata.duration_seconds)
                      : (detail.page_count ?? 'N/A')}
                  </p>
                </div>
                <div className="rounded-lg border border-[#232938] bg-[#151923] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-zinc-500">Uploaded</p>
                  <p className="mt-1 text-xs font-semibold text-zinc-100 truncate">
                    {formatRelativeDate(detail.created_at)}
                  </p>
                </div>
              </div>

              {/* Multimodal Flags */}
              <div className="flex flex-wrap items-center gap-2">
                {detail.has_ocr && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[11px] text-blue-300">
                    <ScanText className="h-3 w-3" /> OCR Extracted
                  </span>
                )}
                {detail.has_vision && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-0.5 text-[11px] text-violet-300">
                    <Eye className="h-3 w-3" /> Vision Analyzed
                  </span>
                )}
                <span className="text-[11px] font-mono text-zinc-500">
                  SHA-256: {detail.file_hash.slice(0, 16)}...
                </span>
              </div>

              {detail.error_message && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-200">
                  <p className="font-semibold text-red-300">Processing Error</p>
                  <p className="mt-1 text-red-200/90">{detail.error_message}</p>
                </div>
              )}

              {/* Original Extracted Text / Lyrics & On-Demand Translation */}
              {detail.status === 'Ready' && detail.extracted_text && (
                <div className="rounded-xl border border-[#232938] bg-[#151923] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Languages className="h-4 w-4 text-blue-400" />
                      <span className="text-xs font-semibold text-zinc-100">
                        {detail.modality === 'video' || detail.modality === 'audio' || detail.modality === 'voice'
                          ? 'Original Lyrics / Transcript & Translation'
                          : 'Extracted Content & Translation'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={summarizeMode}
                          onChange={(e) => setSummarizeMode(e.target.checked)}
                          className="accent-blue-500"
                        />
                        Summarize
                      </label>
                      <select
                        value={translateLang}
                        onChange={(e) => setTranslateLang(e.target.value)}
                        className="rounded-md border border-[#232938] bg-[#0f1219] px-2 py-1 text-[11px] text-zinc-200 focus:outline-none"
                      >
                        {selectableLangs.map((l) => (
                          <option key={l.code} value={l.code}>
                            {l.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleTranslateDoc}
                        disabled={translating}
                        className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-3 py-1 text-[11px] font-medium text-white"
                      >
                        {translating && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>
                          {translating
                            ? summarizeMode
                              ? 'Summarizing & Translating...'
                              : 'Translating...'
                            : 'Translate'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#232938] bg-[#0b0e14] p-3 max-h-48 overflow-y-auto">
                    <p className="text-[10px] font-medium text-zinc-400 uppercase tracking-wider mb-1">
                      Original Extracted {detail.modality === 'video' || detail.modality === 'audio' ? 'Lyrics / Transcript & OCR' : 'Text'}
                    </p>
                    <p className="text-xs text-zinc-200 whitespace-pre-wrap leading-relaxed">
                      {detail.extracted_text}
                    </p>
                  </div>

                  {translating && (
                    <div className="flex items-center gap-2 rounded-lg border border-blue-500/25 bg-blue-500/10 px-3 py-2 text-[11px] text-blue-300">
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                      <span>
                        {summarizeMode ? 'Summarizing and translating' : 'Translating'} into{' '}
                        {selectableLangs.find((l) => l.code === translateLang)?.name || translateLang.toUpperCase()}...
                      </span>
                    </div>
                  )}

                  {translateError && (
                    <p className="text-[11px] text-red-400">{translateError}</p>
                  )}

                  {translatedResult && (
                    <div className="rounded-lg border border-blue-500/25 bg-[#0b101a] p-3 max-h-56 overflow-y-auto">
                      <div className="flex items-center gap-2 mb-1">
                        <p className="text-[10px] font-medium text-blue-300">
                          Translated {detail.modality === 'video' || detail.modality === 'audio' ? 'Lyrics / Content' : 'Content'} ({translatedResult.target_language_label} • {translatedResult.model_used})
                        </p>
                        {translatedResult.provider_used === 'api' && (
                          <span className="rounded bg-blue-500/15 border border-blue-500/30 px-1.5 py-0.5 text-[9px] font-medium text-blue-300">
                            API
                          </span>
                        )}
                        {translatedResult.cached && (
                          <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300">
                            Cached
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-200 whitespace-pre-wrap leading-relaxed">
                        {translatedResult.translated_text}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Processing Logs */}
              <div>
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200 mb-2">
                  <Clock className="h-3.5 w-3.5 text-zinc-400" />
                  Pipeline Processing Logs
                </h4>
                <div className="rounded-lg border border-[#232938] bg-[#0b0e14] divide-y divide-[#1b202d] max-h-48 overflow-y-auto">
                  {detail.logs.length === 0 ? (
                    <p className="p-3 text-xs text-zinc-500">No logs recorded.</p>
                  ) : (
                    detail.logs.map((log) => (
                      <div key={log.id} className="flex items-start gap-2.5 px-3 py-2 text-[11px]">
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                            log.level === 'ERROR'
                              ? 'bg-red-500/15 text-red-400'
                              : log.level === 'WARN'
                                ? 'bg-amber-500/15 text-amber-400'
                                : 'bg-blue-500/15 text-blue-400'
                          }`}
                        >
                          {log.stage}
                        </span>
                        <span className="flex-1 text-zinc-300">{log.message}</span>
                        <span className="shrink-0 text-zinc-600 font-mono">
                          {new Date(log.created_at).toLocaleTimeString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Sample Indexed Chunks */}
              <div>
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200 mb-2">
                  <Layers className="h-3.5 w-3.5 text-zinc-400" />
                  Indexed Vector Chunks Preview ({detail.sample_chunks.length} shown)
                </h4>
                {detail.sample_chunks.length === 0 ? (
                  <p className="rounded-lg border border-[#232938] bg-[#151923] p-3 text-xs text-zinc-500">
                    No indexed chunks available yet.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {detail.sample_chunks.map((chunk) => (
                      <div
                        key={chunk.id}
                        className="rounded-lg border border-[#232938] bg-[#151923] p-3"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-zinc-400 mb-1.5">
                          <span className="font-mono text-blue-400">
                            Chunk #{chunk.metadata?.chunk_index ?? 0}
                          </span>
                          {chunk.metadata?.page_number > 0 && (
                            <span>• Page {chunk.metadata.page_number}</span>
                          )}
                          {chunk.metadata?.section_heading && (
                            <span>• {chunk.metadata.section_heading}</span>
                          )}
                          <span className="ml-auto rounded bg-[#1b202d] px-1.5 py-0.5 uppercase">
                            {chunk.metadata?.content_type || 'text'}
                          </span>
                        </div>
                        <p className="text-xs text-zinc-300 whitespace-pre-wrap leading-relaxed line-clamp-4">
                          {chunk.text}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}

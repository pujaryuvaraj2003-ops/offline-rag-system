import React, { useRef, useState } from 'react'
import {
  UploadCloud,
  Search,
  RefreshCw,
  Trash2,
  RotateCcw,
  Info,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Eye,
  ScanText,
  Languages,
  Bot,
  Database,
} from 'lucide-react'
import { MODALITY_LIST, MODALITY_MAP, DEFAULT_LANGUAGES } from '../constants/modalities'
import {
  documentsApi,
  translationApi,
  formatBytes,
  formatDuration,
  formatRelativeDate,
} from '../services/api'
import ChatPanel from './ChatPanel'

const STATUS_STYLES = {
  Uploaded: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
  Processing: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  Extracting: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  Embedding: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
  Indexing: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  Ready: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  Failed: 'bg-red-500/15 text-red-300 border-red-500/30',
}

const PROCESSING_STATUSES = new Set([
  'Uploaded',
  'Processing',
  'Extracting',
  'Embedding',
  'Indexing',
])

export default function ModalityDashboard({
  modality,
  documents,
  loading,
  uploading,
  uploadProgress,
  maxUploadMb,
  onNavigateModality,
  onUploadFiles,
  onRefresh,
  onInspectDocument,
  onRetryDocument,
  onDeleteDocument,
  // Chat props
  session,
  messages,
  streaming,
  modelsInfo,
  selectedModel,
  onSelectModel,
  health,
  onSendMessage,
  onStopGeneration,
  onNewConversation,
  onClearChat,
  targetLanguage,
  onChangeLanguage,
  languages = DEFAULT_LANGUAGES,
}) {
  const mod = MODALITY_MAP[modality] || MODALITY_MAP.document
  const Icon = mod.icon

  const fileInputRef = useRef(null)
  const [dragActive, setDragActive] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [mobileTab, setMobileTab] = useState('items') // items | chat
  const [translations, setTranslations] = useState({})
  const [translatingId, setTranslatingId] = useState(null)

  const scopedDocs = documents.filter((d) => (d.modality || 'document') === modality)
  const filteredDocs = scopedDocs.filter((d) => {
    const matchSearch =
      !search.trim() ||
      d.filename.toLowerCase().includes(search.trim().toLowerCase())
    const matchStatus =
      statusFilter === 'all' ||
      d.status.toLowerCase() === statusFilter.toLowerCase()
    return matchSearch && matchStatus
  })

  const readyDocs = scopedDocs.filter((d) => d.status === 'Ready')
  const totalChunks = scopedDocs.reduce((acc, d) => acc + (d.chunk_count || 0), 0)
  const totalPages = scopedDocs.reduce((acc, d) => acc + (d.page_count || 0), 0)
  const totalDuration = scopedDocs.reduce(
    (acc, d) => acc + Number(d.metadata?.duration_seconds || 0),
    0
  )
  const ocrOrVisionCount = scopedDocs.filter((d) => d.has_ocr || d.has_vision).length

  const handleDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    if (e.dataTransfer?.files?.length) {
      onUploadFiles(Array.from(e.dataTransfer.files), modality)
    }
  }

  const handleQuickTranslate = async (doc) => {
    const lang = targetLanguage && targetLanguage !== 'auto' ? targetLanguage : 'kn'
    const isMediaTranscript = modality === 'video' || modality === 'audio' || modality === 'voice'
    setTranslatingId(doc.id)
    try {
      const res = await translationApi.translateDocument(doc.id, {
        target_language: lang,
        summarize: !isMediaTranscript,
        model: selectedModel || undefined,
      })
      setTranslations((prev) => ({
        ...prev,
        [doc.id]: {
          text: res.translated_text,
          label: res.target_language_label,
          cached: Boolean(res.cached),
          provider: res.provider_used || 'local',
          isLyrics: isMediaTranscript,
        },
      }))
    } catch (err) {
      setTranslations((prev) => ({
        ...prev,
        [doc.id]: {
          error: err?.response?.data?.detail || err.message || 'Translation failed',
        },
      }))
    } finally {
      setTranslatingId(null)
    }
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#090b10]">
      {/* Left/Center Modality Workspace */}
      <div
        className={`${
          mobileTab === 'items' ? 'flex' : 'hidden'
        } lg:flex flex-1 min-w-0 h-full flex-col overflow-hidden`}
      >
        {/* Header + Modality Switcher Pills */}
        <div className="shrink-0 border-b border-[#232938] bg-[#0f1219]/90 px-5 py-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${mod.accentBg} ${mod.accentText}`}>
                <Icon className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-semibold text-zinc-100 tracking-tight truncate">
                  {mod.label} Dashboard
                </h1>
                <p className="text-xs text-zinc-400 truncate">{mod.description}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setMobileTab('chat')}
                className="lg:hidden inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white"
              >
                <Bot className="h-3.5 w-3.5" /> Ask {mod.shortLabel}
              </button>
              <button
                onClick={onRefresh}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#232938] bg-[#151923] px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-[#1b202d] transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>
            </div>
          </div>

          {/* Quick Modality Switcher */}
          <div className="flex flex-wrap items-center gap-1.5">
            {MODALITY_LIST.map((m) => {
              const MIcon = m.icon
              const active = m.id === modality
              const count = documents.filter((d) => (d.modality || 'document') === m.id).length
              return (
                <button
                  key={m.id}
                  onClick={() => onNavigateModality(m.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? `${m.accentBg} ${m.accentText}`
                      : 'border-[#232938] bg-[#151923] text-zinc-400 hover:text-zinc-200 hover:border-[#323a4f]'
                  }`}
                >
                  <MIcon className="h-3 w-3" />
                  <span>{m.label}</span>
                  <span className="font-mono text-[10px] opacity-75">({count})</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Modality KPI Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-[#232938] bg-[#0f1219] p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">Total {mod.label}</p>
              <p className="mt-1 text-lg font-semibold text-zinc-100">{scopedDocs.length}</p>
            </div>
            <div className="rounded-xl border border-[#232938] bg-[#0f1219] p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">Indexed Ready</p>
              <p className="mt-1 text-lg font-semibold text-emerald-400">{readyDocs.length}</p>
            </div>
            <div className="rounded-xl border border-[#232938] bg-[#0f1219] p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">Vector Chunks</p>
              <p className="mt-1 text-lg font-semibold text-blue-400">{totalChunks}</p>
            </div>
            <div className="rounded-xl border border-[#232938] bg-[#0f1219] p-3">
              <p className="text-[10px] uppercase tracking-wider text-zinc-500">
                {modality === 'pdf'
                  ? 'Total Pages'
                  : modality === 'audio' || modality === 'video'
                    ? 'Total Duration'
                    : modality === 'image'
                      ? 'OCR / Vision'
                      : 'Formats'}
              </p>
              <p className="mt-1 text-lg font-semibold text-zinc-100">
                {modality === 'pdf'
                  ? totalPages
                  : modality === 'audio' || modality === 'video'
                    ? formatDuration(totalDuration)
                    : modality === 'image'
                      ? ocrOrVisionCount
                      : new Set(scopedDocs.map((d) => d.file_type.toUpperCase())).size}
              </p>
            </div>
          </div>

          {/* Scoped Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragActive(true)
            }}
            onDragLeave={(e) => {
              e.preventDefault()
              setDragActive(false)
            }}
            onDrop={handleDrop}
            className={`rounded-xl border border-dashed p-4 transition-all ${
              dragActive
                ? 'border-blue-500 bg-blue-500/10'
                : 'border-[#2b3346] bg-[#0f1219] hover:border-[#3b455e]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={mod.accept}
              onChange={(e) => {
                if (e.target.files?.length) {
                  onUploadFiles(Array.from(e.target.files), modality)
                  e.target.value = ''
                }
              }}
              className="hidden"
            />
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3 text-center sm:text-left">
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${mod.accentBg} ${mod.accentText}`}>
                  <UploadCloud className="h-4.5 w-4.5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-zinc-100">
                    Upload {mod.label} files
                  </p>
                  <p className="text-[11px] text-zinc-400">
                    Accepted: {mod.formatsLabel} • Max {maxUploadMb || 50} MB
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="shrink-0 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-3.5 py-2 text-xs font-medium text-white transition-colors"
              >
                {uploading ? `Uploading ${uploadProgress}%` : `Browse ${mod.shortLabel}`}
              </button>
            </div>
          </div>

          {/* Search & Filter */}
          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Filter ${mod.label.toLowerCase()} by filename...`}
                className="w-full rounded-lg border border-[#232938] bg-[#0f1219] pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-[#232938] bg-[#0f1219] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Status</option>
              <option value="Ready">Ready</option>
              <option value="Processing">Processing</option>
              <option value="Failed">Failed</option>
            </select>
          </div>

          {/* Modality Item Cards */}
          {filteredDocs.length === 0 ? (
            <div className="rounded-xl border border-[#232938] bg-[#0f1219] px-6 py-12 text-center">
              <div className={`mx-auto flex h-10 w-10 items-center justify-center rounded-xl border ${mod.accentBg} ${mod.accentText}`}>
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-3 text-sm font-medium text-zinc-200">
                No {mod.label.toLowerCase()} items yet
              </h3>
              <p className="mt-1 text-xs text-zinc-500 max-w-sm mx-auto">
                Upload {mod.formatsLabel} files above to index and query them in this {mod.label} workspace.
              </p>
            </div>
          ) : (
            <div className={modality === 'image' ? 'grid grid-cols-1 md:grid-cols-2 gap-3.5' : 'space-y-3'}>
              {filteredDocs.map((doc) => {
                const isProcessing = PROCESSING_STATUSES.has(doc.status)
                const isFailed = doc.status === 'Failed'
                const isReady = doc.status === 'Ready'
                const badgeCls = STATUS_STYLES[doc.status] || STATUS_STYLES.Uploaded
                const tr = translations[doc.id]

                return (
                  <div
                    key={doc.id}
                    className="rounded-xl border border-[#232938] bg-[#0f1219] p-3.5 space-y-3 hover:border-[#323a4f] transition-colors"
                  >
                    {/* Media Preview for Image / Audio / Video */}
                    {modality === 'image' && (
                      <div className="overflow-hidden rounded-lg border border-[#232938] bg-[#090b10] h-40 flex items-center justify-center">
                        <img
                          src={documentsApi.fileUrl(doc.id)}
                          alt={doc.filename}
                          className="h-full w-full object-contain"
                          loading="lazy"
                        />
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-100 truncate" title={doc.filename}>
                          {doc.filename}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-400">
                          <span className="uppercase font-mono text-[10px] text-zinc-300">
                            {doc.file_type}
                          </span>
                          <span>• {formatBytes(doc.file_size)}</span>
                          <span>• {formatRelativeDate(doc.created_at)}</span>
                          {doc.page_count != null && <span>• {doc.page_count} pg</span>}
                          {doc.metadata?.duration_seconds != null && (
                            <span>• {formatDuration(doc.metadata.duration_seconds)}</span>
                          )}
                          {doc.metadata?.width && doc.metadata?.height && (
                            <span>
                              • {doc.metadata.width}×{doc.metadata.height}
                            </span>
                          )}
                          {isReady && <span>• {doc.chunk_count} chunks</span>}
                        </div>
                      </div>

                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${badgeCls}`}
                      >
                        {isProcessing && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                        {isReady && <CheckCircle2 className="h-2.5 w-2.5" />}
                        {isFailed && <AlertCircle className="h-2.5 w-2.5" />}
                        {doc.status}
                      </span>
                    </div>

                    {modality === 'audio' && (
                      <audio
                        controls
                        preload="metadata"
                        src={documentsApi.fileUrl(doc.id)}
                        className="w-full h-8"
                      />
                    )}

                    {modality === 'video' && (
                      <video
                        controls
                        preload="metadata"
                        src={documentsApi.fileUrl(doc.id)}
                        className="w-full max-h-52 rounded-lg border border-[#232938] bg-black"
                      />
                    )}

                    {/* Badges + Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        {doc.has_ocr && (
                          <span className="inline-flex items-center gap-1 rounded bg-blue-500/10 px-1.5 py-0.5 text-[10px] text-blue-300">
                            <ScanText className="h-2.5 w-2.5" /> OCR
                          </span>
                        )}
                        {doc.has_vision && (
                          <span className="inline-flex items-center gap-1 rounded bg-violet-500/10 px-1.5 py-0.5 text-[10px] text-violet-300">
                            <Eye className="h-2.5 w-2.5" /> Vision
                          </span>
                        )}
                        {doc.metadata?.detected_language && (
                          <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300 uppercase">
                            {doc.metadata.detected_language}
                          </span>
                        )}
                        {isProcessing && (
                          <div className="w-full mt-1 flex items-center gap-2 rounded-md border border-blue-500/25 bg-blue-500/10 px-2 py-1 text-[11px] text-blue-300">
                            <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                            <span className="truncate">
                              {doc.status_detail || `${doc.status}...`}
                            </span>
                          </div>
                        )}
                        {isFailed && doc.error_message && (
                          <span className="text-[11px] text-red-400 line-clamp-1" title={doc.error_message}>
                            {doc.error_message}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isReady && (
                          <button
                            onClick={() => handleQuickTranslate(doc)}
                            disabled={translatingId === doc.id}
                            className="inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#151923] px-2 py-1 text-[11px] text-zinc-300 hover:border-blue-500/40 hover:text-blue-300 transition-colors disabled:opacity-50"
                            title="Summarize & translate extracted content"
                          >
                            {translatingId === doc.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Languages className="h-3 w-3 text-blue-400" />
                            )}
                            <span>{translatingId === doc.id ? 'Translating...' : 'Translate'}</span>
                          </button>
                        )}
                        <button
                          onClick={() => onInspectDocument(doc.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#151923] px-2 py-1 text-[11px] text-zinc-300 hover:bg-[#1b202d] transition-colors"
                        >
                          <Info className="h-3 w-3" />
                          <span>Details</span>
                        </button>
                        {isFailed && (
                          <button
                            onClick={() => onRetryDocument(doc.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-1 text-[11px] text-blue-300 hover:bg-blue-500/20 transition-colors"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Retry</span>
                          </button>
                        )}
                        <button
                          onClick={() => onDeleteDocument(doc)}
                          className="inline-flex items-center justify-center rounded-md border border-[#232938] bg-[#151923] p-1 text-zinc-400 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 transition-colors"
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {tr && (
                      <div className="rounded-lg border border-blue-500/25 bg-[#0b101a] p-2.5 text-xs">
                        {tr.error ? (
                          <p className="text-red-400 text-[11px]">{tr.error}</p>
                        ) : (
                          <>
                            <div className="flex items-center justify-between mb-1">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-medium text-blue-300">
                                  {tr.isLyrics ? 'Translated Lyrics / Transcript' : 'Translated Summary'} ({tr.label})
                                </span>
                                {tr.provider === 'api' && (
                                  <span className="rounded bg-blue-500/15 border border-blue-500/30 px-1.5 py-0.5 text-[9px] font-medium text-blue-300">
                                    API
                                  </span>
                                )}
                                {tr.cached && (
                                  <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300">
                                    Cached
                                  </span>
                                )}
                              </div>
                              <button
                                onClick={() =>
                                  setTranslations((prev) => {
                                    const copy = { ...prev }
                                    delete copy[doc.id]
                                    return copy
                                  })
                                }
                                className="text-[10px] text-zinc-500 hover:text-zinc-300"
                              >
                                Close
                              </button>
                            </div>
                            <p className="text-[11px] text-zinc-200 whitespace-pre-wrap leading-relaxed">
                              {tr.text}
                            </p>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {/* Right Contextual Modality Q&A Panel */}
      <div
        className={`${
          mobileTab === 'chat' ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-[390px] xl:w-[440px] shrink-0 h-full flex-col overflow-hidden`}
      >
        <div className="lg:hidden flex items-center justify-between border-b border-[#232938] bg-[#0f1219] px-3 py-2">
          <span className="text-xs font-medium text-zinc-200">{mod.label} Assistant</span>
          <button
            onClick={() => setMobileTab('items')}
            className="inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#151923] px-2.5 py-1 text-[11px] text-zinc-300"
          >
            <Database className="h-3 w-3" /> Back to {mod.shortLabel}
          </button>
        </div>

        <ChatPanel
          session={session}
          messages={messages}
          streaming={streaming}
          modelsInfo={modelsInfo}
          selectedModel={selectedModel}
          onSelectModel={onSelectModel}
          health={health}
          readyDocCount={readyDocs.length}
          onSendMessage={onSendMessage}
          onStopGeneration={onStopGeneration}
          onNewConversation={onNewConversation}
          onClearChat={onClearChat}
          modalityScope={modality}
          targetLanguage={targetLanguage}
          onChangeLanguage={onChangeLanguage}
          languages={languages}
        />
      </div>
    </div>
  )
}

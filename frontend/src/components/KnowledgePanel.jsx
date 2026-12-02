import React, { useRef, useState } from 'react'
import {
  UploadCloud,
  Search,
  RefreshCw,
  FileText,
  Image as ImageIcon,
  FileSpreadsheet,
  Code2,
  Headphones,
  Video,
  Mic,
  Trash2,
  RotateCcw,
  Eye,
  ScanText,
  Info,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Filter,
  ArrowUpDown,
} from 'lucide-react'
import { MODALITY_LIST } from '../constants/modalities'
import { formatBytes, formatDuration, formatRelativeDate } from '../services/api'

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

function FileTypeIcon({ fileType, modality }) {
  const ext = (fileType || '').toLowerCase()
  if (modality === 'voice') return <Mic className="h-4 w-4 text-rose-400" />
  if (modality === 'audio' || ['mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac'].includes(ext)) {
    return <Headphones className="h-4 w-4 text-cyan-400" />
  }
  if (modality === 'video' || ['mp4', 'mkv', 'mov', 'avi', 'webm'].includes(ext)) {
    return <Video className="h-4 w-4 text-amber-400" />
  }
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
    return <ImageIcon className="h-4 w-4 text-violet-400" />
  }
  if (ext === 'csv') {
    return <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
  }
  if (['html', 'htm', 'md'].includes(ext)) {
    return <Code2 className="h-4 w-4 text-amber-400" />
  }
  return <FileText className="h-4 w-4 text-blue-400" />
}

export default function KnowledgePanel({
  documents,
  loading,
  uploading,
  uploadProgress,
  supportedFormats,
  maxUploadMb,
  searchQuery,
  onSearchChange,
  typeFilter,
  onTypeFilterChange,
  statusFilter,
  onStatusFilterChange,
  modalityFilter = 'all',
  onModalityFilterChange,
  sortBy,
  onSortByChange,
  onUploadFiles,
  onRefresh,
  onInspectDocument,
  onRetryDocument,
  onDeleteDocument,
  onNavigateModality,
  fullWidth = false,
}) {
  const fileInputRef = useRef(null)
  const [dragActive, setDragActive] = useState(false)

  const acceptAttr = supportedFormats.length
    ? supportedFormats.map((f) => `.${f.toLowerCase()}`).join(',')
    : '.pdf,.txt,.docx,.md,.html,.htm,.csv,.jpg,.jpeg,.png,.webp,.mp3,.wav,.m4a,.ogg,.flac,.aac,.mp4,.mkv,.mov,.avi,.webm'

  const handleDrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    if (e.dataTransfer?.files?.length) {
      onUploadFiles(Array.from(e.dataTransfer.files))
    }
  }

  const handleFileChange = (e) => {
    if (e.target.files?.length) {
      onUploadFiles(Array.from(e.target.files))
      e.target.value = ''
    }
  }

  const readyCount = documents.filter((d) => d.status === 'Ready').length
  const totalChunks = documents.reduce((acc, d) => acc + (d.chunk_count || 0), 0)

  return (
    <div className="flex h-full flex-col bg-[#090b10] overflow-hidden">
      {/* Header */}
      <div className="shrink-0 border-b border-[#232938] bg-[#0f1219]/90 px-5 py-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-semibold text-zinc-100 tracking-tight">
              Knowledge Base
            </h1>
            <p className="text-xs text-zinc-400">
              Manage documents, PDFs, images, audio, video, and voice notes locally
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-flex items-center rounded-md border border-[#232938] bg-[#151923] px-2.5 py-1 text-[11px] text-zinc-400">
              {readyCount} ready • {totalChunks} chunks
            </span>
            <button
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232938] bg-[#151923] px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-[#1b202d] hover:text-zinc-100 transition-colors disabled:opacity-50"
              title="Refresh documents"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </div>
        </div>

        {/* Quick Jump to 6 Modality Dashboards */}
        {onNavigateModality && (
          <div className="flex flex-wrap items-center gap-1.5">
            {MODALITY_LIST.map((m) => {
              const Icon = m.icon
              return (
                <button
                  key={m.id}
                  onClick={() => onNavigateModality(m.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#232938] bg-[#151923] px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:border-[#323a4f] hover:text-zinc-100 transition-colors"
                  title={`Open dedicated ${m.label} dashboard`}
                >
                  <Icon className={`h-3 w-3 ${m.accentText}`} />
                  <span>{m.label}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Scrollable Workspace Content */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {/* Upload Dropzone */}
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
          className={`rounded-xl border border-dashed p-5 transition-all ${
            dragActive
              ? 'border-blue-500 bg-blue-500/10'
              : 'border-[#2b3346] bg-[#0f1219] hover:border-[#3b455e]'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept={acceptAttr}
            onChange={handleFileChange}
            className="hidden"
          />

          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 text-center sm:text-left">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-500/10 border border-blue-500/20 text-blue-400">
                <UploadCloud className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-medium text-zinc-100">
                  Drag and drop documents, images, audio, or video files here
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Supported: {supportedFormats.join(', ') || 'PDF, DOCX, TXT, MD, HTML, CSV, Images, Audio, Video'} • Max {maxUploadMb || 50} MB/file
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="shrink-0 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 px-4 py-2 text-xs font-medium text-white transition-colors shadow-sm"
            >
              {uploading ? 'Uploading...' : 'Browse Files'}
            </button>
          </div>

          {uploading && (
            <div className="mt-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Uploading files to local server...</span>
                <span className="font-mono">{uploadProgress}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#1b202d]">
                <div
                  className="h-full bg-blue-500 transition-all duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Search, Filter, and Sort Bar */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search knowledge items by filename..."
              className="w-full rounded-lg border border-[#232938] bg-[#0f1219] pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onModalityFilterChange && (
              <select
                value={modalityFilter}
                onChange={(e) => onModalityFilterChange(e.target.value)}
                aria-label="Filter by modality"
                className="rounded-lg border border-[#232938] bg-[#0f1219] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">All Modalities</option>
                {MODALITY_LIST.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}

            <div className="relative flex items-center">
              <Filter className="pointer-events-none absolute left-2.5 h-3 w-3 text-zinc-500" />
              <select
                value={typeFilter}
                onChange={(e) => onTypeFilterChange(e.target.value)}
                aria-label="Filter by file type"
                className="rounded-lg border border-[#232938] bg-[#0f1219] pl-7 pr-2.5 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="all">All Types</option>
                <option value="pdf">PDF</option>
                <option value="docx">DOCX</option>
                <option value="txt">TXT</option>
                <option value="md">Markdown</option>
                <option value="html">HTML</option>
                <option value="csv">CSV</option>
                <option value="png">PNG</option>
                <option value="jpg">JPG</option>
                <option value="mp3">MP3</option>
                <option value="wav">WAV</option>
                <option value="mp4">MP4</option>
                <option value="webm">WEBM</option>
              </select>
            </div>

            <select
              value={statusFilter}
              onChange={(e) => onStatusFilterChange(e.target.value)}
              aria-label="Filter by status"
              className="rounded-lg border border-[#232938] bg-[#0f1219] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
            >
              <option value="all">All Status</option>
              <option value="Ready">Ready</option>
              <option value="Processing">Processing</option>
              <option value="Failed">Failed</option>
            </select>

            <div className="relative flex items-center">
              <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3 w-3 text-zinc-500" />
              <select
                value={sortBy}
                onChange={(e) => onSortByChange(e.target.value)}
                aria-label="Sort documents"
                className="rounded-lg border border-[#232938] bg-[#0f1219] pl-7 pr-2.5 py-1.5 text-xs text-zinc-200 focus:border-blue-500 focus:outline-none"
              >
                <option value="created_at:desc">Newest first</option>
                <option value="created_at:asc">Oldest first</option>
                <option value="filename:asc">Name (A-Z)</option>
                <option value="file_size:desc">Largest size</option>
                <option value="chunk_count:desc">Most chunks</option>
              </select>
            </div>
          </div>
        </div>

        {/* Document List */}
        {loading && documents.length === 0 ? (
          <div className="flex items-center justify-center rounded-xl border border-[#232938] bg-[#0f1219] py-14 text-xs text-zinc-400 gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-blue-400" />
            Loading local knowledge base...
          </div>
        ) : documents.length === 0 ? (
          <div className="rounded-xl border border-[#232938] bg-[#0f1219] px-6 py-12 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-lg bg-[#151923] border border-[#232938] text-zinc-400">
              <FileText className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-medium text-zinc-200">No items found</h3>
            <p className="mt-1 text-xs text-zinc-500 max-w-sm mx-auto">
              Upload documents, images, audio, or videos above to index them locally.
            </p>
          </div>
        ) : (
          <div className={fullWidth ? 'grid grid-cols-1 md:grid-cols-2 gap-3' : 'space-y-2.5'}>
            {documents.map((doc) => {
              const isProcessing = PROCESSING_STATUSES.has(doc.status)
              const isFailed = doc.status === 'Failed'
              const isReady = doc.status === 'Ready'
              const badgeCls = STATUS_STYLES[doc.status] || STATUS_STYLES.Uploaded

              return (
                <div
                  key={doc.id}
                  className="group rounded-xl border border-[#232938] bg-[#0f1219] p-3.5 hover:border-[#323a4f] transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#232938] bg-[#151923]">
                        <FileTypeIcon fileType={doc.file_type} modality={doc.modality} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-100 truncate" title={doc.filename}>
                          {doc.filename}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-zinc-400">
                          <span className="rounded bg-[#151923] px-1.5 py-0.5 text-[9px] uppercase text-zinc-300 border border-[#232938]">
                            {doc.modality || 'document'}
                          </span>
                          <span className="uppercase font-mono text-[10px] text-zinc-300">
                            {doc.file_type}
                          </span>
                          <span>• {formatBytes(doc.file_size)}</span>
                          <span>• {formatRelativeDate(doc.created_at)}</span>
                          {doc.page_count != null && <span>• {doc.page_count} pg</span>}
                          {doc.metadata?.duration_seconds != null && (
                            <span>• {formatDuration(doc.metadata.duration_seconds)}</span>
                          )}
                          {isReady && <span>• {doc.chunk_count} chunks</span>}
                        </div>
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

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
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
                      <button
                        onClick={() => onInspectDocument(doc.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#151923] px-2 py-1 text-[11px] text-zinc-300 hover:bg-[#1b202d] hover:text-zinc-100 transition-colors"
                        title="View document details"
                      >
                        <Info className="h-3 w-3" />
                        <span>Details</span>
                      </button>

                      {isFailed && (
                        <button
                          onClick={() => onRetryDocument(doc.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-1 text-[11px] text-blue-300 hover:bg-blue-500/20 transition-colors"
                          title="Retry processing"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Retry</span>
                        </button>
                      )}

                      <button
                        onClick={() => onDeleteDocument(doc)}
                        className="inline-flex items-center justify-center rounded-md border border-[#232938] bg-[#151923] p-1 text-zinc-400 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 transition-colors"
                        title="Delete document"
                        aria-label={`Delete ${doc.filename}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

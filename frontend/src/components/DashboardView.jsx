import React, { useRef } from 'react'
import {
  FileText,
  CheckCircle2,
  Layers,
  Cpu,
  UploadCloud,
  MessageSquarePlus,
  Activity,
  MessageSquare,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react'
import { MODALITY_LIST } from '../constants/modalities'
import { formatBytes, formatRelativeDate } from '../services/api'

function HealthDot({ status }) {
  const cls =
    status === 'online'
      ? 'bg-emerald-400'
      : status === 'unavailable' || status === 'degraded'
        ? 'bg-amber-400'
        : 'bg-red-500'
  return <span className={`h-2 w-2 rounded-full shrink-0 ${cls}`} />
}

export default function DashboardView({
  health,
  documents,
  sessions,
  selectedModel,
  onNavigate,
  onNewChat,
  onOpenSession,
  onUploadFiles,
  onRefreshHealth,
}) {
  const quickInputRef = useRef(null)

  const stats = health?.stats || {}
  const modStats = stats.modality_stats || {}
  const totalDocs = stats.total_documents ?? documents.length
  const indexedDocs =
    stats.indexed_documents ?? documents.filter((d) => d.status === 'Ready').length
  const totalChunks = stats.total_chunks ?? 0

  const summaryCards = [
    {
      label: 'Total Indexed Items',
      value: totalDocs,
      icon: FileText,
      tone: 'text-blue-400 bg-blue-500/10',
    },
    {
      label: 'Ready for Search',
      value: indexedDocs,
      icon: CheckCircle2,
      tone: 'text-emerald-400 bg-emerald-500/10',
    },
    {
      label: 'Vector Chunks',
      value: totalChunks,
      icon: Layers,
      tone: 'text-violet-400 bg-violet-500/10',
    },
    {
      label: 'Active LLM',
      value: selectedModel || 'Not set',
      icon: Cpu,
      tone: 'text-blue-400 bg-blue-500/10',
      mono: true,
    },
  ]

  const healthItems = [
    health?.backend,
    health?.ollama,
    health?.llm,
    health?.embeddings,
    health?.vector_db,
    health?.vision,
    health?.ocr,
    health?.speech,
  ].filter(Boolean)

  const recentDocs = documents.slice(0, 5)
  const recentSessions = sessions.slice(0, 5)

  return (
    <div className="h-full overflow-y-auto bg-[#090b10] p-5 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        {/* Top Welcome & Quick Actions */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#232938] pb-5">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-zinc-100">
                Welcome to LocalMind
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[10px] font-medium text-blue-300">
                <ShieldCheck className="h-3 w-3" />
                Offline Multimodal RAG
              </span>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              Your private AI workspace for documents, PDFs, images, audio, video, and voice with multi-language answers.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={quickInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  onUploadFiles(Array.from(e.target.files))
                  e.target.value = ''
                  onNavigate('knowledge')
                }
              }}
            />
            <button
              onClick={() => quickInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#232938] bg-[#151923] hover:bg-[#1b202d] px-3.5 py-2 text-xs font-medium text-zinc-200 transition-colors"
            >
              <UploadCloud className="h-4 w-4 text-blue-400" />
              Quick Upload
            </button>
            <button
              onClick={onNewChat}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-3.5 py-2 text-xs font-medium text-white transition-colors"
            >
              <MessageSquarePlus className="h-4 w-4" />
              Start a New Chat
            </button>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {summaryCards.map((card) => {
            const Icon = card.icon
            return (
              <div
                key={card.label}
                className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-zinc-400">{card.label}</p>
                  <p
                    className={`mt-1.5 font-semibold text-zinc-100 truncate ${card.mono ? 'text-sm font-mono' : 'text-xl'
                      }`}
                    title={String(card.value)}
                  >
                    {card.value}
                  </p>
                </div>
                <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${card.tone}`}>
                  <Icon className="h-4 w-4" />
                </div>
              </div>
            )
          })}
        </div>

        {/* 6 Modality Dashboards Quick Launch */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Modality Workspaces
            </h2>
            <button
              onClick={() => onNavigate('knowledge')}
              className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300"
            >
              View All Knowledge <ArrowRight className="h-3 w-3" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {MODALITY_LIST.map((mod) => {
              const Icon = mod.icon
              const ms = modStats[mod.id] || {
                total: documents.filter((d) => (d.modality || 'document') === mod.id).length,
                ready: documents.filter((d) => (d.modality || 'document') === mod.id && d.status === 'Ready').length,
                chunks: documents
                  .filter((d) => (d.modality || 'document') === mod.id)
                  .reduce((a, b) => a + (b.chunk_count || 0), 0),
              }
              return (
                <button
                  key={mod.id}
                  onClick={() => onNavigate(`modality:${mod.id}`)}
                  className="group text-left rounded-xl border border-[#232938] bg-[#0f1219] p-4 hover:border-[#343f59] hover:bg-[#131722] transition-all"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className={`flex h-8 w-8 items-center justify-center rounded-lg border ${mod.accentBg} ${mod.accentText}`}>
                        <Icon className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-zinc-100 group-hover:text-blue-300 transition-colors">
                          {mod.label}
                        </p>
                        <p className="text-[10px] text-zinc-500">
                          {ms.total} item{ms.total === 1 ? '' : 's'} • {ms.chunks} chunks
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 text-zinc-500 group-hover:text-blue-400 transition-colors" />
                  </div>
                  <p className="mt-2.5 text-[11px] text-zinc-400 line-clamp-2 leading-relaxed">
                    {mod.description}
                  </p>
                </button>
              )
            })}
          </div>
        </section>

        {/* Main Grid: System Health + Recent Activity */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* System Health */}
          <div className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 flex flex-col">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-blue-400" />
                <h2 className="text-xs font-semibold text-zinc-100">System Health</h2>
              </div>
              <button
                onClick={onRefreshHealth}
                className="rounded p-1 text-zinc-500 hover:bg-[#1b202d] hover:text-zinc-200 transition-colors"
                title="Refresh system health"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>

            {healthItems.length === 0 ? (
              <p className="text-xs text-red-400 py-4">
                Backend unreachable. Start the FastAPI server to view live system status.
              </p>
            ) : (
              <div className="space-y-2 flex-1">
                {healthItems.map((svc) => (
                  <div
                    key={svc.name}
                    className="rounded-lg border border-[#232938] bg-[#151923] px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <HealthDot status={svc.status} />
                        <span className="text-xs font-medium text-zinc-200">{svc.name}</span>
                      </div>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-400">
                        {svc.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500 truncate" title={svc.detail}>
                      {svc.detail}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Items */}
          <div className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 flex flex-col">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-blue-400" />
                <h2 className="text-xs font-semibold text-zinc-100">Recent Knowledge Items</h2>
              </div>
              <button
                onClick={() => onNavigate('knowledge')}
                className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300"
              >
                Open <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {recentDocs.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                <p className="text-xs text-zinc-500">No items uploaded yet.</p>
                <button
                  onClick={() => onNavigate('knowledge')}
                  className="mt-2.5 text-xs text-blue-400 hover:underline"
                >
                  Upload your first file
                </button>
              </div>
            ) : (
              <div className="space-y-2 flex-1">
                {recentDocs.map((doc) => (
                  <div
                    key={doc.id}
                    onClick={() => onNavigate(`modality:${doc.modality || 'document'}`)}
                    className="cursor-pointer rounded-lg border border-[#232938] bg-[#151923] px-3 py-2.5 hover:border-[#343f59] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-200 truncate">
                        {doc.filename}
                      </span>
                      <span className="shrink-0 rounded bg-[#1b202d] px-1.5 py-0.5 text-[9px] uppercase text-zinc-400">
                        {doc.modality || 'document'}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] text-zinc-500">
                      {doc.file_type.toUpperCase()} • {formatBytes(doc.file_size)} •{' '}
                      {doc.chunk_count} chunks • {doc.status}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Conversations */}
          <div className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 flex flex-col">
            <div className="flex items-center justify-between mb-3.5">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-blue-400" />
                <h2 className="text-xs font-semibold text-zinc-100">Recent Conversations</h2>
              </div>
              <button
                onClick={() => onNavigate('history')}
                className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:text-blue-300"
              >
                All <ArrowRight className="h-3 w-3" />
              </button>
            </div>

            {recentSessions.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                <p className="text-xs text-zinc-500">No conversations yet.</p>
                <button
                  onClick={onNewChat}
                  className="mt-2.5 text-xs text-blue-400 hover:underline"
                >
                  Start chatting with your files
                </button>
              </div>
            ) : (
              <div className="space-y-2 flex-1">
                {recentSessions.map((sess) => (
                  <button
                    key={sess.id}
                    onClick={() => onOpenSession(sess.id)}
                    className="w-full text-left rounded-lg border border-[#232938] bg-[#151923] px-3 py-2.5 hover:border-[#343f59] transition-colors"
                  >
                    <p className="text-xs font-medium text-zinc-200 truncate">{sess.title}</p>
                    <p className="mt-1 text-[10px] text-zinc-500">
                      {sess.message_count} messages • {formatRelativeDate(sess.updated_at)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

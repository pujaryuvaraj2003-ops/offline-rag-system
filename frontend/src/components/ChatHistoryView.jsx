import React, { useState } from 'react'
import {
  MessageSquare,
  Plus,
  Trash2,
  Edit3,
  Check,
  X,
  Search,
  ArrowUpRight,
} from 'lucide-react'
import { formatRelativeDate } from '../services/api'

export default function ChatHistoryView({
  sessions,
  activeSessionId,
  onOpenSession,
  onNewChat,
  onRenameSession,
  onDeleteSession,
}) {
  const [search, setSearch] = useState('')
  const [editingId, setEditingId] = useState(null)
  const [draftTitle, setDraftTitle] = useState('')

  const filtered = sessions.filter((s) =>
    s.title.toLowerCase().includes(search.trim().toLowerCase())
  )

  const startEdit = (sess) => {
    setEditingId(sess.id)
    setDraftTitle(sess.title)
  }

  const submitEdit = (id) => {
    const clean = draftTitle.trim()
    if (clean) {
      onRenameSession(id, clean)
    }
    setEditingId(null)
  }

  return (
    <div className="h-full overflow-y-auto bg-[#0b0c10] p-5 sm:p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#242834] pb-4">
          <div>
            <h1 className="text-base font-semibold text-zinc-100">Chat History</h1>
            <p className="text-xs text-zinc-400">
              Persisted local conversations stored in SQLite
            </p>
          </div>
          <button
            onClick={onNewChat}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            New Chat
          </button>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search conversations..."
            className="w-full rounded-lg border border-[#242834] bg-[#111318] pl-8 pr-3 py-2 text-xs text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-[#242834] bg-[#111318] p-10 text-center">
            <MessageSquare className="mx-auto h-6 w-6 text-zinc-500" />
            <p className="mt-2.5 text-xs font-medium text-zinc-300">No conversations found</p>
            <p className="mt-1 text-[11px] text-zinc-500">
              Start a new conversation to ask questions about your documents.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filtered.map((sess) => {
              const isCurrent = sess.id === activeSessionId
              const isEditing = editingId === sess.id
              return (
                <div
                  key={sess.id}
                  className={`rounded-xl border p-3.5 transition-colors ${
                    isCurrent
                      ? 'border-blue-500/40 bg-[#141824]'
                      : 'border-[#242834] bg-[#111318] hover:border-[#32384a]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={draftTitle}
                            onChange={(e) => setDraftTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') submitEdit(sess.id)
                              if (e.key === 'Escape') setEditingId(null)
                            }}
                            autoFocus
                            className="w-full max-w-md rounded border border-blue-500 bg-[#0b0c10] px-2 py-1 text-xs text-zinc-100 focus:outline-none"
                          />
                          <button
                            onClick={() => submitEdit(sess.id)}
                            className="rounded p-1 text-emerald-400 hover:bg-[#1c202a]"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="rounded p-1 text-zinc-400 hover:bg-[#1c202a]"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          onClick={() => onOpenSession(sess.id)}
                          className="text-left group flex items-center gap-2 min-w-0"
                        >
                          <span className="text-xs font-semibold text-zinc-100 group-hover:text-blue-400 truncate">
                            {sess.title}
                          </span>
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-zinc-500 group-hover:text-blue-400" />
                        </button>
                      )}
                      <p className="mt-1 text-[11px] text-zinc-500">
                        {sess.message_count} message{sess.message_count === 1 ? '' : 's'}
                        {sess.model_used ? ` • ${sess.model_used}` : ''} • Updated{' '}
                        {formatRelativeDate(sess.updated_at)}
                      </p>
                    </div>

                    {!isEditing && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => startEdit(sess)}
                          className="rounded-md border border-[#242834] bg-[#161920] p-1.5 text-zinc-400 hover:text-zinc-100 transition-colors"
                          title="Rename conversation"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => onDeleteSession(sess)}
                          className="rounded-md border border-[#242834] bg-[#161920] p-1.5 text-zinc-400 hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-400 transition-colors"
                          title="Delete conversation"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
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

import React, { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  Bot,
  Send,
  Square,
  Trash2,
  Plus,
  ChevronDown,
  ChevronRight,
  FileText,
  Sparkles,
  AlertCircle,
  Lock,
  Loader2,
  Copy,
  Check,
  Languages,
} from 'lucide-react'
import { MODALITY_MAP, DEFAULT_LANGUAGES } from '../constants/modalities'
import { translationApi } from '../services/api'
import LanguageSelector from './LanguageSelector'

function SourceCitations({ sources }) {
  const [expanded, setExpanded] = useState(false)
  const [activeIdx, setActiveIdx] = useState(null)

  if (!sources || sources.length === 0) return null

  return (
    <div className="mt-2.5 border-t border-[#232938] pt-2">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 hover:text-zinc-200 transition-colors"
      >
        {expanded ? (
          <ChevronDown className="h-3.5 w-3.5 text-blue-400" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-blue-400" />
        )}
        <span>Sources ({sources.length})</span>
      </button>

      {expanded && (
        <div className="mt-2 space-y-1.5">
          {sources.map((src, idx) => {
            const isOpen = activeIdx === idx
            return (
              <div
                key={`${src.document_id}-${src.chunk_index}-${idx}`}
                className="rounded-lg border border-[#232938] bg-[#0b0e14] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setActiveIdx(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-[#151923] transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileText className="h-3 w-3 shrink-0 text-blue-400" />
                    <span className="text-[11px] font-medium text-zinc-200 truncate">
                      {src.filename}
                    </span>
                    {src.modality && (
                      <span className="hidden sm:inline shrink-0 rounded bg-[#1b202d] px-1.5 py-0.5 text-[9px] uppercase text-zinc-400">
                        {src.modality}
                      </span>
                    )}
                    {src.page_number != null && (
                      <span className="shrink-0 rounded bg-[#1b202d] px-1.5 py-0.5 text-[10px] text-zinc-400">
                        p. {src.page_number}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[10px] text-blue-400">
                      {Math.round((src.score || 0) * 100)}%
                    </span>
                    <ChevronDown
                      className={`h-3 w-3 text-zinc-500 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </div>
                </button>

                {isOpen && (
                  <div className="border-t border-[#1e2433] px-2.5 py-2 text-[11px] text-zinc-300 whitespace-pre-wrap leading-relaxed bg-[#090b10]">
                    <div className="flex items-center gap-2 text-[10px] text-zinc-500 mb-1">
                      <span>Chunk #{src.chunk_index}</span>
                      {src.section_heading && <span>• {src.section_heading}</span>}
                      {src.metadata?.content_type && (
                        <span className="uppercase">• {src.metadata.content_type}</span>
                      )}
                    </div>
                    {src.excerpt}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function CopyButton({ text }) {
  const [copied, setCopied] = useState(false)
  const handleCopy = () => {
    navigator.clipboard?.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }
  return (
    <button
      onClick={handleCopy}
      className="rounded p-1 text-zinc-500 hover:bg-[#1b202d] hover:text-zinc-200 transition-colors"
      title="Copy message"
    >
      {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
    </button>
  )
}

function MessageTranslateBar({ content, languages, selectedModel, defaultLang }) {
  const [open, setOpen] = useState(false)
  const [lang, setLang] = useState(defaultLang && defaultLang !== 'auto' ? defaultLang : 'hi')
  const [translating, setTranslating] = useState(false)
  const [translated, setTranslated] = useState(null)
  const [error, setError] = useState(null)

  const selectable = (languages || DEFAULT_LANGUAGES).filter((l) => l.code !== 'auto')
  const selectedLangName = selectable.find((l) => l.code === lang)?.name || lang.toUpperCase()

  const handleTranslate = async (targetCode) => {
    const code = targetCode || lang
    setLang(code)
    setTranslating(true)
    setError(null)
    try {
      const res = await translationApi.translate({
        text: content,
        target_language: code,
        model: selectedModel || undefined,
        preserve_citations: true,
      })
      setTranslated({
        text: res.translated_text,
        label: res.target_language_label,
        cached: Boolean(res.cached),
        provider: res.provider_used || 'local',
      })
    } catch (err) {
      setError(err?.response?.data?.detail || err.message || 'Translation failed')
    } finally {
      setTranslating(false)
    }
  }

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#0f1219] px-2 py-0.5 text-[10px] text-zinc-400 hover:text-blue-300 hover:border-blue-500/35 transition-colors"
        >
          <Languages className="h-3 w-3 text-blue-400" />
          <span>{translated ? 'Translation' : 'Translate'}</span>
        </button>

        {open && (
          <div className="flex items-center gap-1.5">
            <select
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              className="rounded border border-[#232938] bg-[#0b0e14] px-1.5 py-0.5 text-[10px] text-zinc-200 focus:outline-none"
            >
              {selectable.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => handleTranslate(lang)}
              disabled={translating}
              className="inline-flex items-center gap-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-2 py-0.5 text-[10px] font-medium text-white"
            >
              {translating && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
              <span>{translating ? 'Translating...' : 'Go'}</span>
            </button>
            {translated && (
              <button
                type="button"
                onClick={() => setTranslated(null)}
                className="text-[10px] text-zinc-500 hover:text-zinc-300"
              >
                Hide
              </button>
            )}
          </div>
        )}
      </div>

      {translating && (
        <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-md border border-blue-500/25 bg-blue-500/10 px-2 py-1 text-[10px] text-blue-300">
          <Loader2 className="h-3 w-3 animate-spin" />
          <span>Translating to {selectedLangName}...</span>
        </div>
      )}

      {error && (
        <p className="mt-1.5 text-[10px] text-red-400">{error}</p>
      )}

      {translated && (
        <div className="mt-2 rounded-lg border border-blue-500/25 bg-[#0d121c] p-2.5">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-medium text-blue-300">
                Translated ({translated.label})
              </span>
              {translated.provider === 'api' && (
                <span className="rounded bg-blue-500/15 border border-blue-500/30 px-1.5 py-0.5 text-[9px] font-medium text-blue-300">
                  API
                </span>
              )}
              {translated.cached && (
                <span className="rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[9px] font-medium text-emerald-300">
                  Cached
                </span>
              )}
            </div>
            <CopyButton text={translated.text} />
          </div>
          <div className="markdown-body text-xs">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>
              {translated.text}
            </ReactMarkdown>
          </div>
        </div>
      )}
    </div>
  )
}

export default function ChatPanel({
  session,
  messages,
  streaming,
  modelsInfo,
  selectedModel,
  onSelectModel,
  health,
  readyDocCount,
  onSendMessage,
  onStopGeneration,
  onNewConversation,
  onClearChat,
  modalityScope = null,
  targetLanguage = 'auto',
  onChangeLanguage,
  languages = DEFAULT_LANGUAGES,
  externalPrompt = null,
  onClearExternalPrompt,
}) {
  const [input, setInput] = useState('')
  const bottomRef = useRef(null)
  const textareaRef = useRef(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streaming])

  useEffect(() => {
    if (externalPrompt) {
      setInput(externalPrompt)
      textareaRef.current?.focus()
      onClearExternalPrompt?.()
    }
  }, [externalPrompt, onClearExternalPrompt])

  const llmModels = (modelsInfo?.models || []).filter((m) => !m.is_embedding)
  const backendOnline = health?.backend?.status === 'online'
  const ollamaOnline = modelsInfo?.ollama_available
  const scopeInfo = modalityScope && modalityScope !== 'all' ? MODALITY_MAP[modalityScope] : null

  const handleSubmit = (e) => {
    if (e) e.preventDefault()
    const trimmed = input.trim()
    if (!trimmed || streaming) return
    setInput('')
    onSendMessage(trimmed, {
      modality: modalityScope && modalityScope !== 'all' ? modalityScope : undefined,
      target_language: targetLanguage,
    })
  }

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSubmit()
    }
  }

  const suggestedPrompts = scopeInfo
    ? scopeInfo.prompts
    : [
        'Summarize the key points from my uploaded documents.',
        'What important definitions or metrics appear in the files?',
        'List the action items or conclusions mentioned in the knowledge base.',
      ]

  return (
    <div className="flex h-full flex-col bg-[#0f1219] border-l border-[#232938] overflow-hidden">
      {/* Header */}
      <div className="shrink-0 border-b border-[#232938] px-4 py-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 text-blue-400">
              <Bot className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-xs font-semibold text-zinc-100 truncate">
                  {scopeInfo ? `${scopeInfo.label} Assistant` : 'AI Assistant'}
                </h2>
                <span
                  className="inline-flex items-center gap-1 rounded bg-[#151923] border border-[#232938] px-1.5 py-0.5 text-[10px] text-zinc-400"
                  title="Local offline inference"
                >
                  <Lock className="h-2.5 w-2.5 text-emerald-400" />
                  Local
                </span>
                {scopeInfo && (
                  <span
                    className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${scopeInfo.accentBg} ${scopeInfo.accentText}`}
                  >
                    {scopeInfo.shortLabel} Scope
                  </span>
                )}
              </div>
              <p className="text-[10px] text-zinc-500 truncate">
                {session?.title && session.title !== 'New Conversation'
                  ? session.title
                  : scopeInfo
                    ? `Grounded in ${scopeInfo.label.toLowerCase()} items`
                    : 'Grounded in your local knowledge base'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`h-2 w-2 rounded-full ${
                !backendOnline
                  ? 'bg-red-500'
                  : ollamaOnline
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
              }`}
              title={
                !backendOnline
                  ? 'Backend disconnected'
                  : ollamaOnline
                    ? 'Ollama connected'
                    : 'Ollama offline'
              }
            />
            <button
              onClick={onNewConversation}
              className="rounded-md border border-[#232938] bg-[#151923] p-1.5 text-zinc-300 hover:bg-[#1b202d] hover:text-zinc-100 transition-colors"
              title="New conversation"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
            {messages.length > 0 && (
              <button
                onClick={onClearChat}
                disabled={streaming}
                className="rounded-md border border-[#232938] bg-[#151923] p-1.5 text-zinc-400 hover:bg-[#1b202d] hover:text-red-400 transition-colors disabled:opacity-40"
                title="Clear messages"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Model + Language Row */}
        <div className="flex items-center gap-2">
          <select
            value={selectedModel}
            onChange={(e) => onSelectModel(e.target.value)}
            disabled={streaming || !ollamaOnline || llmModels.length === 0}
            aria-label="Select local Ollama model"
            className="min-w-0 flex-1 rounded-lg border border-[#232938] bg-[#151923] px-2.5 py-1 text-[11px] font-mono text-zinc-200 focus:border-blue-500 focus:outline-none disabled:opacity-60"
          >
            {!ollamaOnline ? (
              <option value={selectedModel}>Ollama offline ({selectedModel})</option>
            ) : llmModels.length === 0 ? (
              <option value={selectedModel}>No models installed in Ollama</option>
            ) : (
              <>
                {!llmModels.some((m) => m.name === selectedModel) && (
                  <option value={selectedModel}>{selectedModel} (not installed)</option>
                )}
                {llmModels.map((m) => (
                  <option key={m.name} value={m.name}>
                    {m.name} {m.size_human ? `(${m.size_human})` : ''}
                  </option>
                ))}
              </>
            )}
          </select>

          {onChangeLanguage && (
            <LanguageSelector
              value={targetLanguage}
              onChange={onChangeLanguage}
              languages={languages}
              compact={true}
              disabled={streaming}
              label="Response language"
            />
          )}
        </div>
      </div>

      {/* Scrollable Chat Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-3 py-8">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <h3 className="mt-3 text-sm font-semibold text-zinc-100">
              {scopeInfo ? `Ask about ${scopeInfo.label}` : 'Ask LocalMind'}
            </h3>
            <p className="mt-1 text-xs text-zinc-400 max-w-xs leading-relaxed">
              {readyDocCount > 0
                ? `${readyDocCount} indexed ${scopeInfo ? scopeInfo.label.toLowerCase() : 'knowledge'} item${readyDocCount > 1 ? 's' : ''} ready. Ask in any language and inspect exact citations.`
                : scopeInfo
                  ? `Upload ${scopeInfo.label.toLowerCase()} items on the left to ask modality-scoped questions offline.`
                  : 'Upload documents or media in the Knowledge panel to ask grounded questions offline.'}
            </p>

            {readyDocCount > 0 && (
              <div className="mt-5 w-full space-y-2">
                {suggestedPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() =>
                      onSendMessage(prompt, {
                        modality: modalityScope && modalityScope !== 'all' ? modalityScope : undefined,
                        target_language: targetLanguage,
                      })
                    }
                    className="w-full rounded-lg border border-[#232938] bg-[#151923] px-3 py-2 text-left text-[11px] text-zinc-300 hover:border-blue-500/40 hover:bg-[#1a202d] transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isUser = msg.role === 'user'
            const isLastStreaming =
              streaming && !isUser && idx === messages.length - 1

            return (
              <div
                key={msg.id || idx}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[94%] rounded-xl px-3.5 py-2.5 ${
                    isUser
                      ? 'bg-blue-600 text-white text-xs leading-relaxed shadow-sm'
                      : 'w-full border border-[#232938] bg-[#151923] text-zinc-100'
                  }`}
                >
                  {isUser ? (
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono text-zinc-500">
                            {msg.model_used || selectedModel}
                          </span>
                          {msg.target_language && msg.target_language !== 'auto' && (
                            <span className="rounded bg-[#1b202d] px-1.5 py-0.5 text-[9px] uppercase text-blue-300">
                              {msg.target_language}
                            </span>
                          )}
                        </div>
                        {msg.content && !isLastStreaming && (
                          <CopyButton text={msg.content} />
                        )}
                      </div>

                      {msg.error && (
                        <div className="mb-2 flex items-start gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 p-2 text-[11px] text-red-300">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>{msg.error}</span>
                        </div>
                      )}

                      {msg.content ? (
                        <>
                          {isLastStreaming && msg.statusText && msg.statusText.startsWith('Translating') && (
                            <div className="mb-2 inline-flex items-center gap-1.5 rounded-md border border-blue-500/25 bg-blue-500/10 px-2 py-1 text-[10px] text-blue-300">
                              <Loader2 className="h-3 w-3 animate-spin" />
                              <span>{msg.statusText}</span>
                            </div>
                          )}
                          <div className="markdown-body">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {msg.content}
                            </ReactMarkdown>
                          </div>
                        </>
                      ) : isLastStreaming ? (
                        <div className="flex items-center gap-2 text-xs text-zinc-400 py-1">
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" />
                          <span>{msg.statusText || 'Retrieving top chunks...'}</span>
                        </div>
                      ) : null}

                      {isLastStreaming && msg.content && (
                        <span className="inline-block h-3.5 w-1.5 animate-pulse bg-blue-400 ml-0.5 align-middle" />
                      )}

                      {msg.content && !isLastStreaming && (
                        <MessageTranslateBar
                          content={msg.content}
                          languages={languages}
                          selectedModel={selectedModel}
                          defaultLang={targetLanguage}
                        />
                      )}

                      <SourceCitations sources={msg.sources} />
                    </>
                  )}
                </div>
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Fixed Bottom Composer */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-[#232938] bg-[#0f1219] p-3"
      >
        <div className="rounded-xl border border-[#232938] bg-[#151923] focus-within:border-blue-500/60 transition-colors p-2">
          <textarea
            ref={textareaRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              scopeInfo
                ? `Ask a question about ${scopeInfo.label.toLowerCase()}...`
                : 'Ask a question about your knowledge base...'
            }
            className="w-full resize-none bg-transparent px-1.5 py-1 text-xs text-zinc-100 placeholder-zinc-500 focus:outline-none max-h-36"
          />
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1">
            <span className="text-[10px] text-zinc-500">
              Enter to send • Shift+Enter for newline
            </span>

            {streaming ? (
              <button
                type="button"
                onClick={onStopGeneration}
                className="inline-flex items-center gap-1 rounded-lg bg-red-600/90 hover:bg-red-500 px-3 py-1.5 text-xs font-medium text-white transition-colors"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 disabled:hover:bg-blue-600 px-3 py-1.5 text-xs font-medium text-white transition-colors"
              >
                <Send className="h-3 w-3" />
                Send
              </button>
            )}
          </div>
        </div>
      </form>
    </div>
  )
}

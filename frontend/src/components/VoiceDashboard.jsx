import React, { useEffect, useRef, useState } from 'react'
import {
  Mic,
  Square,
  UploadCloud,
  Sparkles,
  RefreshCw,
  Trash2,
  RotateCcw,
  Info,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Volume2,
  Languages,
  Bot,
  Database,
} from 'lucide-react'
import { DEFAULT_LANGUAGES, MODALITY_MAP } from '../constants/modalities'
import {
  documentsApi,
  translationApi,
  formatBytes,
  formatDuration,
  formatRelativeDate,
} from '../services/api'
import ChatPanel from './ChatPanel'

export default function VoiceDashboard({
  documents,
  loading,
  uploading,
  uploadProgress,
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
  const mod = MODALITY_MAP.voice
  const fileInputRef = useRef(null)
  const mediaRecorderRef = useRef(null)
  const recognitionRef = useRef(null)
  const chunksRef = useRef([])
  const timerRef = useRef(null)

  const [recordingState, setRecordingState] = useState('idle') // idle | recording | recorded
  const [elapsedSec, setElapsedSec] = useState(0)
  const [recordedBlob, setRecordedBlob] = useState(null)
  const [recordedUrl, setRecordedUrl] = useState(null)
  const [liveTranscript, setLiveTranscript] = useState('')
  const [micError, setMicError] = useState(null)
  const [mobileTab, setMobileTab] = useState('voice') // voice | chat
  const [externalPrompt, setExternalPrompt] = useState(null)
  const [translations, setTranslations] = useState({})
  const [translatingId, setTranslatingId] = useState(null)

  const voiceDocs = documents.filter((d) => d.modality === 'voice')
  const readyVoiceDocs = voiceDocs.filter((d) => d.status === 'Ready')

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current)
      if (recordedUrl) URL.revokeObjectURL(recordedUrl)
      try {
        recognitionRef.current?.stop()
      } catch {
        // ignore
      }
    }
  }, [recordedUrl])

  const startRecording = async () => {
    setMicError(null)
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone recording is not supported in this browser.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : ''
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      chunksRef.current = []

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data)
      }
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop())
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
        if (recordedUrl) URL.revokeObjectURL(recordedUrl)
        setRecordedBlob(blob)
        setRecordedUrl(URL.createObjectURL(blob))
        setRecordingState('recorded')
      }

      mediaRecorderRef.current = recorder
      recorder.start(250)
      setElapsedSec(0)
      setLiveTranscript('')
      setRecordingState('recording')

      timerRef.current = setInterval(() => {
        setElapsedSec((s) => s + 1)
      }, 1000)

      // Optional live browser speech preview (Whisper also runs offline on backend)
      const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition
      if (SpeechRec) {
        try {
          const rec = new SpeechRec()
          rec.continuous = true
          rec.interimResults = true
          rec.onresult = (ev) => {
            let txt = ''
            for (let i = 0; i < ev.results.length; i++) {
              txt += ev.results[i][0].transcript + ' '
            }
            setLiveTranscript(txt.trim())
          }
          rec.onerror = () => {
            // Live SpeechRecognition is optional; backend Whisper handles offline audio
          }
          rec.start()
          recognitionRef.current = rec
        } catch {
          // ignore
        }
      }
    } catch (err) {
      setMicError(err.message || 'Microphone access denied.')
    }
  }

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current)
      timerRef.current = null
    }
    try {
      recognitionRef.current?.stop()
    } catch {
      // ignore
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
  }

  const discardRecording = () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl)
    setRecordedBlob(null)
    setRecordedUrl(null)
    setLiveTranscript('')
    setElapsedSec(0)
    setRecordingState('idle')
  }

  const handleSaveVoiceNote = async () => {
    if (!recordedBlob) return
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const ext = recordedBlob.type.includes('ogg') ? 'ogg' : 'webm'
    const file = new File([recordedBlob], `voice-note-${stamp}.${ext}`, {
      type: recordedBlob.type || 'audio/webm',
    })
    await onUploadFiles([file], 'voice', liveTranscript)
    discardRecording()
  }

  const handleAskWithVoice = () => {
    const q = liveTranscript.trim()
    if (!q) {
      setMicError('Type or record a spoken question first to ask the AI.')
      return
    }
    onSendMessage(q, {
      modality: 'voice',
      target_language: targetLanguage,
    })
    setMobileTab('chat')
  }

  const handleTranslateVoice = async (doc) => {
    const lang = targetLanguage && targetLanguage !== 'auto' ? targetLanguage : 'hi'
    setTranslatingId(doc.id)
    try {
      const res = await translationApi.translateDocument(doc.id, {
        target_language: lang,
        summarize: false,
        model: selectedModel || undefined,
      })
      setTranslations((prev) => ({
        ...prev,
        [doc.id]: { text: res.translated_text, label: res.target_language_label },
      }))
    } catch (err) {
      setTranslations((prev) => ({
        ...prev,
        [doc.id]: { error: err?.response?.data?.detail || err.message || 'Translation failed' },
      }))
    } finally {
      setTranslatingId(null)
    }
  }

  return (
    <div className="flex h-full w-full overflow-hidden bg-[#090b10]">
      {/* Left/Center Voice Studio & Recordings */}
      <div
        className={`${
          mobileTab === 'voice' ? 'flex' : 'hidden'
        } lg:flex flex-1 min-w-0 h-full flex-col overflow-hidden`}
      >
        {/* Header */}
        <div className="shrink-0 border-b border-[#232938] bg-[#0f1219]/90 px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${mod.accentBg} ${mod.accentText}`}>
                <Mic className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-semibold text-zinc-100 tracking-tight truncate">
                  Voice Studio & Q&A
                </h1>
                <p className="text-xs text-zinc-400 truncate">{mod.description}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setMobileTab('chat')}
                className="lg:hidden inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-medium text-white"
              >
                <Bot className="h-3.5 w-3.5" /> Voice Q&A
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
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Live Voice Recorder Card */}
          <div className="rounded-xl border border-[#232938] bg-[#0f1219] p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    recordingState === 'recording'
                      ? 'bg-rose-500 animate-pulse'
                      : recordingState === 'recorded'
                        ? 'bg-emerald-400'
                        : 'bg-zinc-500'
                  }`}
                />
                <span className="text-xs font-semibold text-zinc-100">
                  {recordingState === 'recording'
                    ? `Recording... (${formatDuration(elapsedSec)})`
                    : recordingState === 'recorded'
                      ? `Recorded Voice Note (${formatDuration(elapsedSec)})`
                      : 'Microphone Capture Ready'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {recordingState === 'idle' && (
                  <>
                    <button
                      type="button"
                      onClick={startRecording}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
                    >
                      <Mic className="h-3.5 w-3.5" /> Start Recording
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      accept={mod.accept}
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          onUploadFiles(Array.from(e.target.files), 'voice')
                          e.target.value = ''
                        }
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={uploading}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#232938] bg-[#151923] hover:bg-[#1b202d] px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors"
                    >
                      <UploadCloud className="h-3.5 w-3.5 text-blue-400" /> Upload Voice File
                    </button>
                  </>
                )}

                {recordingState === 'recording' && (
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-500 px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" /> Stop Recording
                  </button>
                )}

                {recordingState === 'recorded' && (
                  <button
                    type="button"
                    onClick={discardRecording}
                    className="rounded-lg border border-[#232938] bg-[#151923] hover:bg-[#1b202d] px-3 py-1.5 text-xs text-zinc-300"
                  >
                    Discard
                  </button>
                )}
              </div>
            </div>

            {micError && (
              <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{micError}</span>
              </div>
            )}

            {recordedUrl && (
              <audio controls src={recordedUrl} className="w-full h-9" />
            )}

            <div>
              <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                Voice Transcript / Spoken Question (auto-filled during speech, or editable before saving/asking)
              </label>
              <textarea
                rows={3}
                value={liveTranscript}
                onChange={(e) => setLiveTranscript(e.target.value)}
                placeholder="Speak into your microphone or type a transcript/question here..."
                className="w-full rounded-lg border border-[#232938] bg-[#151923] p-2.5 text-xs text-zinc-100 placeholder-zinc-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-zinc-500">
                Saved voice notes are transcribed offline via local Whisper (`tiny`) and indexed in ChromaDB.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {recordedBlob && (
                  <button
                    type="button"
                    onClick={handleSaveVoiceNote}
                    disabled={uploading}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-1.5 text-xs font-medium text-white transition-colors"
                  >
                    <UploadCloud className="h-3.5 w-3.5" />
                    {uploading ? `Indexing (${uploadProgress}%)` : 'Save & Index Voice Note'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleAskWithVoice}
                  disabled={!liveTranscript.trim() || streaming}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 px-3 py-1.5 text-xs font-medium text-white transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Ask AI with Voice
                </button>
              </div>
            </div>
          </div>

          {/* Indexed Voice Recordings List */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
                <Volume2 className="h-3.5 w-3.5 text-rose-400" />
                Saved Voice Notes ({voiceDocs.length})
              </h2>
              <span className="text-[11px] text-zinc-500">
                {readyVoiceDocs.length} indexed ready
              </span>
            </div>

            {voiceDocs.length === 0 ? (
              <div className="rounded-xl border border-[#232938] bg-[#0f1219] p-8 text-center text-xs text-zinc-500">
                No voice recordings saved yet. Record a note above to index it into your private voice knowledge base.
              </div>
            ) : (
              voiceDocs.map((doc) => {
                const isReady = doc.status === 'Ready'
                const isFailed = doc.status === 'Failed'
                const isProcessing = !isReady && !isFailed
                const tr = translations[doc.id]

                return (
                  <div
                    key={doc.id}
                    className="rounded-xl border border-[#232938] bg-[#0f1219] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-zinc-100 truncate">
                          {doc.filename}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-400">
                          {formatBytes(doc.file_size)} • {formatRelativeDate(doc.created_at)}
                          {doc.metadata?.duration_seconds != null &&
                            ` • ${formatDuration(doc.metadata.duration_seconds)}`}
                          {isReady && ` • ${doc.chunk_count} chunks`}
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                          isReady
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : isFailed
                              ? 'bg-red-500/15 text-red-300 border-red-500/30'
                              : 'bg-blue-500/15 text-blue-300 border-blue-500/30'
                        }`}
                      >
                        {isProcessing && <Loader2 className="h-2.5 w-2.5 animate-spin" />}
                        {isReady && <CheckCircle2 className="h-2.5 w-2.5" />}
                        {isFailed && <AlertCircle className="h-2.5 w-2.5" />}
                        {doc.status}
                      </span>
                    </div>

                    <audio
                      controls
                      preload="metadata"
                      src={documentsApi.fileUrl(doc.id)}
                      className="w-full h-8"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] text-zinc-400">
                        {isFailed && doc.error_message && (
                          <span className="text-red-400">{doc.error_message}</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1">
                        {isReady && (
                          <button
                            onClick={() => handleTranslateVoice(doc)}
                            disabled={translatingId === doc.id}
                            className="inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#151923] px-2 py-1 text-[11px] text-zinc-300 hover:text-blue-300"
                          >
                            {translatingId === doc.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Languages className="h-3 w-3 text-blue-400" />
                            )}
                            <span>Translate</span>
                          </button>
                        )}
                        <button
                          onClick={() => onInspectDocument(doc.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#151923] px-2 py-1 text-[11px] text-zinc-300 hover:bg-[#1b202d]"
                        >
                          <Info className="h-3 w-3" /> Details
                        </button>
                        {isFailed && (
                          <button
                            onClick={() => onRetryDocument(doc.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-blue-500/30 bg-blue-500/10 px-2 py-1 text-[11px] text-blue-300"
                          >
                            <RotateCcw className="h-3 w-3" /> Retry
                          </button>
                        )}
                        <button
                          onClick={() => onDeleteDocument(doc)}
                          className="inline-flex items-center justify-center rounded-md border border-[#232938] bg-[#151923] p-1 text-zinc-400 hover:text-red-400"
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
                              <span className="text-[10px] font-medium text-blue-300">
                                Translated Transcript ({tr.label})
                              </span>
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
              })
            )}
          </div>
        </div>
      </div>

      {/* Right Voice Q&A Panel */}
      <div
        className={`${
          mobileTab === 'chat' ? 'flex' : 'hidden'
        } lg:flex w-full lg:w-[390px] xl:w-[440px] shrink-0 h-full flex-col overflow-hidden`}
      >
        <div className="lg:hidden flex items-center justify-between border-b border-[#232938] bg-[#0f1219] px-3 py-2">
          <span className="text-xs font-medium text-zinc-200">Voice Assistant</span>
          <button
            onClick={() => setMobileTab('voice')}
            className="inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#151923] px-2.5 py-1 text-[11px] text-zinc-300"
          >
            <Database className="h-3 w-3" /> Back to Studio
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
          readyDocCount={readyVoiceDocs.length}
          onSendMessage={onSendMessage}
          onStopGeneration={onStopGeneration}
          onNewConversation={onNewConversation}
          onClearChat={onClearChat}
          modalityScope="voice"
          targetLanguage={targetLanguage}
          onChangeLanguage={onChangeLanguage}
          languages={languages}
          externalPrompt={externalPrompt}
          onClearExternalPrompt={() => setExternalPrompt(null)}
        />
      </div>
    </div>
  )
}

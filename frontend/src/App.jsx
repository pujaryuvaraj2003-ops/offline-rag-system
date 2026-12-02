import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Menu, Database, Bot, ShieldCheck } from 'lucide-react'

import { DEFAULT_LANGUAGES, MODALITY_MAP } from './constants/modalities'
import { chatApi, documentsApi, systemApi } from './services/api'
import Sidebar from './components/Sidebar'
import KnowledgePanel from './components/KnowledgePanel'
import ChatPanel from './components/ChatPanel'
import DashboardView from './components/DashboardView'
import ModalityDashboard from './components/ModalityDashboard'
import VoiceDashboard from './components/VoiceDashboard'
import ChatHistoryView from './components/ChatHistoryView'
import SettingsView from './components/SettingsView'
import DocumentDetailsModal from './components/DocumentDetailsModal'
import ToastContainer from './components/ToastContainer'
import ConfirmModal from './components/ConfirmModal'
import LanguageSelector from './components/LanguageSelector'

const ACTIVE_DOC_STATES = new Set([
  'Uploaded',
  'Processing',
  'Extracting',
  'Embedding',
  'Indexing',
])

const VIEW_LABELS = {
  dashboard: 'Overview',
  knowledge: 'Knowledge Base',
  history: 'Chat History',
  settings: 'Settings',
}

export default function App() {
  const [activeView, setActiveView] = useState('dashboard') // dashboard | knowledge | modality:<id> | history | settings
  const [mobileTab, setMobileTab] = useState('knowledge') // knowledge | chat
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)

  // System & language state
  const [health, setHealth] = useState(null)
  const [modelsInfo, setModelsInfo] = useState(null)
  const [settingsData, setSettingsData] = useState(null)
  const [selectedModel, setSelectedModel] = useState('')
  const [targetLanguage, setTargetLanguage] = useState('auto')
  const [languages, setLanguages] = useState(DEFAULT_LANGUAGES)

  // Documents state
  const [documents, setDocuments] = useState([])
  const [modalityCounts, setModalityCounts] = useState({})
  const [docsLoading, setDocsLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [searchQuery, setSearchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [modalityFilter, setModalityFilter] = useState('all')
  const [sortBy, setSortBy] = useState('created_at:desc')
  const [inspectDocId, setInspectDocId] = useState(null)

  // Chat state
  const [sessions, setSessions] = useState([])
  const [activeSession, setActiveSession] = useState(null)
  const [messages, setMessages] = useState([])
  const [streaming, setStreaming] = useState(false)
  const abortControllerRef = useRef(null)

  // UI feedback state
  const [toasts, setToasts] = useState([])
  const [confirmState, setConfirmState] = useState({ open: false })

  const addToast = useCallback((type, message, title = '') => {
    const id = `${Date.now()}-${Math.random()}`
    setToasts((prev) => [...prev, { id, type, title, message }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4500)
  }, [])

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const fetchSystemData = useCallback(async () => {
    try {
      const [h, m, s] = await Promise.all([
        systemApi.getHealth(),
        systemApi.getModels(),
        systemApi.getSettings(),
      ])
      setHealth(h)
      setModelsInfo(m)
      setSettingsData(s)
      setSelectedModel((prev) => prev || s.llm_model || m.selected_llm)
      if (s.target_language) {
        setTargetLanguage((prev) => (prev === 'auto' ? s.target_language : prev))
      }
      if (s.supported_languages?.length) {
        setLanguages(s.supported_languages)
      }
    } catch {
      setHealth({
        status: 'degraded',
        version: '1.1.0',
        backend: { name: 'Backend API', status: 'offline', detail: 'FastAPI server unreachable' },
      })
    }
  }, [])

  const isModalityView = activeView.startsWith('modality:')
  const activeModality = isModalityView ? activeView.split(':')[1] : null

  const fetchDocuments = useCallback(async () => {
    setDocsLoading(true)
    try {
      const [sortCol, sortDir] = sortBy.split(':')
      // Inside modality views, fetch unfiltered list so counts and modality views stay responsive
      const useFilters = activeView === 'knowledge'
      const res = await documentsApi.list({
        search: useFilters && searchQuery ? searchQuery : undefined,
        file_type: useFilters && typeFilter !== 'all' ? typeFilter : undefined,
        status: useFilters && statusFilter !== 'all' ? statusFilter : undefined,
        modality: useFilters && modalityFilter !== 'all' ? modalityFilter : undefined,
        sort_by: sortCol,
        sort_order: sortDir,
      })
      setDocuments(res.documents || [])
      if (res.modality_counts) {
        setModalityCounts(res.modality_counts)
      }
    } catch {
      // handled silently if backend is starting up
    } finally {
      setDocsLoading(false)
    }
  }, [activeView, searchQuery, typeFilter, statusFilter, modalityFilter, sortBy])

  const fetchSessions = useCallback(async () => {
    try {
      const list = await chatApi.listSessions()
      setSessions(list)
    } catch {
      // ignore if backend offline
    }
  }, [])

  useEffect(() => {
    fetchSystemData()
    fetchSessions()
  }, [fetchSystemData, fetchSessions])

  useEffect(() => {
    fetchDocuments()
  }, [fetchDocuments])

  // Poll document processing status automatically while any job is active
  useEffect(() => {
    const hasActive = documents.some((d) => ACTIVE_DOC_STATES.has(d.status))
    if (!hasActive) return
    const timer = setInterval(() => {
      fetchDocuments()
      fetchSystemData()
    }, 2000)
    return () => clearInterval(timer)
  }, [documents, fetchDocuments, fetchSystemData])

  // Periodic health refresh
  useEffect(() => {
    const timer = setInterval(() => {
      fetchSystemData()
    }, 20000)
    return () => clearInterval(timer)
  }, [fetchSystemData])

  // Upload Handler (supports optional modality + transcriptHint)
  const handleUploadFiles = async (files, modality = null, transcriptHint = '') => {
    if (!files || files.length === 0) return
    setUploading(true)
    setUploadProgress(0)
    try {
      const res = await documentsApi.upload(files, setUploadProgress, {
        modality,
        transcriptHint,
      })
      for (const item of res.results) {
        if (item.status === 'queued') {
          addToast('success', item.message, item.filename)
        } else if (item.status === 'duplicate') {
          addToast('info', item.message, item.filename)
        } else {
          addToast('error', item.message, item.filename)
        }
      }
      await fetchDocuments()
      await fetchSystemData()
    } catch (err) {
      addToast('error', err?.response?.data?.detail || err.message || 'Upload failed')
    } finally {
      setUploading(false)
      setUploadProgress(0)
    }
  }

  const handleRetryDocument = async (docId) => {
    try {
      await documentsApi.retry(docId)
      addToast('info', 'Re-queued item for local processing.')
      await fetchDocuments()
    } catch (err) {
      addToast('error', err?.response?.data?.detail || 'Retry failed')
    }
  }

  const requestDeleteDocument = (doc) => {
    setConfirmState({
      open: true,
      title: 'Delete Item',
      description: `Permanently delete "${doc.filename}" and remove all of its indexed vectors from ChromaDB?`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setConfirmState({ open: false })
        try {
          await documentsApi.delete(doc.id)
          addToast('success', `Deleted "${doc.filename}"`)
          await fetchDocuments()
          await fetchSystemData()
        } catch (err) {
          addToast('error', err?.response?.data?.detail || 'Failed to delete item')
        }
      },
    })
  }

  // Chat Handlers
  const handleNewChat = () => {
    if (streaming && abortControllerRef.current) {
      abortControllerRef.current.abort()
    }
    setActiveSession(null)
    setMessages([])
    if (!isModalityView) {
      setActiveView('knowledge')
    }
    setMobileTab('chat')
  }

  const handleOpenSession = async (sessionId) => {
    try {
      const detail = await chatApi.getSession(sessionId)
      setActiveSession(detail)
      setMessages(detail.messages || [])
      if (detail.modality_filter && MODALITY_MAP[detail.modality_filter]) {
        setActiveView(`modality:${detail.modality_filter}`)
      } else {
        setActiveView('knowledge')
      }
      setMobileTab('chat')
    } catch (err) {
      addToast('error', err?.response?.data?.detail || 'Failed to load conversation')
    }
  }

  const handleRenameSession = async (sessionId, title) => {
    try {
      const updated = await chatApi.renameSession(sessionId, title)
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? updated : s)))
      if (activeSession?.id === sessionId) {
        setActiveSession(updated)
      }
      addToast('success', 'Conversation renamed')
    } catch {
      addToast('error', 'Failed to rename conversation')
    }
  }

  const requestDeleteSession = (sess) => {
    setConfirmState({
      open: true,
      title: 'Delete Conversation',
      description: `Delete conversation "${sess.title}"? This cannot be undone.`,
      confirmLabel: 'Delete',
      onConfirm: async () => {
        setConfirmState({ open: false })
        try {
          await chatApi.deleteSession(sess.id)
          setSessions((prev) => prev.filter((s) => s.id !== sess.id))
          if (activeSession?.id === sess.id) {
            setActiveSession(null)
            setMessages([])
          }
          addToast('success', 'Conversation deleted')
        } catch {
          addToast('error', 'Failed to delete conversation')
        }
      },
    })
  }

  const handleClearChat = async () => {
    if (!activeSession) {
      setMessages([])
      return
    }
    try {
      await chatApi.clearSession(activeSession.id)
      setMessages([])
      fetchSessions()
    } catch {
      addToast('error', 'Failed to clear messages')
    }
  }

  const handleSelectModel = async (modelName) => {
    setSelectedModel(modelName)
    try {
      const updated = await systemApi.updateSettings({ llm_model: modelName })
      setSettingsData(updated)
      fetchSystemData()
    } catch {
      addToast('error', 'Failed to switch default model')
    }
  }

  const handleChangeLanguage = async (langCode) => {
    setTargetLanguage(langCode)
    try {
      const updated = await systemApi.updateSettings({ target_language: langCode })
      setSettingsData(updated)
    } catch {
      // keep local selection even if backend save temporarily fails
    }
  }

  const handleSaveSettings = async (updates) => {
    try {
      const updated = await systemApi.updateSettings(updates)
      setSettingsData(updated)
      setSelectedModel(updated.llm_model)
      if (updated.target_language) {
        setTargetLanguage(updated.target_language)
      }
      await fetchSystemData()
      addToast('success', 'Settings saved locally')
    } catch (err) {
      addToast('error', err?.response?.data?.detail || 'Failed to save settings')
    }
  }

  const handleSendMessage = async (text, options = {}) => {
    const tempUserId = `u-${Date.now()}`
    const tempAiId = `a-${Date.now()}`
    const chosenLang = options.target_language || targetLanguage
    const chosenModality = options.modality || activeModality || undefined

    setMessages((prev) => [
      ...prev,
      { id: tempUserId, role: 'user', content: text },
      {
        id: tempAiId,
        role: 'assistant',
        content: '',
        statusText: 'Retrieving top chunks...',
        sources: [],
        model_used: selectedModel,
        target_language: chosenLang,
      },
    ])
    setStreaming(true)

    const controller = new AbortController()
    abortControllerRef.current = controller

    let currentSessionId = activeSession?.id || null

    try {
      await chatApi.streamMessage({
        payload: {
          session_id: currentSessionId,
          message: text,
          model: selectedModel || undefined,
          modality: chosenModality,
          target_language: chosenLang,
        },
        signal: controller.signal,
        onEvent: (eventName, data) => {
          if (eventName === 'session' && data.session) {
            currentSessionId = data.session.id
            setActiveSession(data.session)
          } else if (eventName === 'status' && data.status) {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAiId ? { ...m, statusText: data.status } : m))
            )
          } else if (eventName === 'sources') {
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAiId ? { ...m, sources: data.sources || [] } : m))
            )
          } else if (eventName === 'delta') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAiId ? { ...m, content: (m.content || '') + (data.content || '') } : m
              )
            )
          } else if (eventName === 'replace') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempAiId ? { ...m, content: data.content || '' } : m
              )
            )
          } else if (eventName === 'done' && data.message) {
            setMessages((prev) => prev.map((m) => (m.id === tempAiId ? data.message : m)))
          } else if (eventName === 'error') {
            if (data.message) {
              setMessages((prev) => prev.map((m) => (m.id === tempAiId ? data.message : m)))
            } else {
              setMessages((prev) =>
                prev.map((m) => (m.id === tempAiId ? { ...m, error: data.error } : m))
              )
            }
          }
        },
      })
      fetchSessions()
    } catch (err) {
      if (err.name === 'AbortError') {
        addToast('info', 'Generation stopped')
      } else {
        const msg = err.message || 'Failed to communicate with local AI backend'
        setMessages((prev) =>
          prev.map((m) =>
            m.id === tempAiId
              ? { ...m, error: msg, content: m.content || '' }
              : m
          )
        )
        addToast('error', msg)
      }
    } finally {
      setStreaming(false)
      abortControllerRef.current = null
    }
  }

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort()
  }

  const navigateToModality = (modId) => {
    setActiveView(`modality:${modId}`)
  }

  const readyDocCount = documents.filter((d) => d.status === 'Ready').length
  const currentTitle = isModalityView
    ? `${MODALITY_MAP[activeModality]?.label || activeModality} Workspace`
    : VIEW_LABELS[activeView] || 'LocalMind'

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#090b10] text-zinc-100">
      {/* Left Navigation Sidebar */}
      <Sidebar
        activeView={activeView}
        onNavigate={setActiveView}
        onNewChat={handleNewChat}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        health={health}
        selectedModel={selectedModel}
        modalityCounts={modalityCounts}
      />

      {/* Main Content Wrapper */}
      <div className="flex flex-1 flex-col min-w-0 h-full overflow-hidden">
        {/* Global Workspace Header Bar */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#232938] bg-[#0f1219] px-3 sm:px-5 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden rounded-lg border border-[#232938] bg-[#151923] p-1.5 text-zinc-300"
              aria-label="Open menu"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs sm:text-sm font-semibold text-zinc-100 truncate">
                {currentTitle}
              </span>
              <span className="hidden md:inline-flex items-center gap-1 rounded-md border border-[#232938] bg-[#151923] px-2 py-0.5 text-[10px] text-zinc-400">
                <ShieldCheck className="h-3 w-3 text-emerald-400" />
                100% Local
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {activeView === 'knowledge' && (
              <div className="flex lg:hidden rounded-lg border border-[#232938] bg-[#151923] p-0.5 text-[11px]">
                <button
                  onClick={() => setMobileTab('knowledge')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
                    mobileTab === 'knowledge' ? 'bg-blue-600 text-white' : 'text-zinc-400'
                  }`}
                >
                  <Database className="h-3 w-3" /> Files
                </button>
                <button
                  onClick={() => setMobileTab('chat')}
                  className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium transition-colors ${
                    mobileTab === 'chat' ? 'bg-blue-600 text-white' : 'text-zinc-400'
                  }`}
                >
                  <Bot className="h-3 w-3" /> Chat
                </button>
              </div>
            )}

            <LanguageSelector
              value={targetLanguage}
              onChange={handleChangeLanguage}
              languages={languages}
              label="Global response & display language"
            />
          </div>
        </header>

        {/* Active View Body */}
        <main className="flex-1 min-h-0 overflow-hidden">
          {activeView === 'dashboard' && (
            <DashboardView
              health={health}
              documents={documents}
              sessions={sessions}
              selectedModel={selectedModel}
              onNavigate={setActiveView}
              onNewChat={handleNewChat}
              onOpenSession={handleOpenSession}
              onUploadFiles={handleUploadFiles}
              onRefreshHealth={fetchSystemData}
            />
          )}

          {activeView === 'history' && (
            <ChatHistoryView
              sessions={sessions}
              activeSessionId={activeSession?.id}
              onOpenSession={handleOpenSession}
              onNewChat={handleNewChat}
              onRenameSession={handleRenameSession}
              onDeleteSession={requestDeleteSession}
            />
          )}

          {activeView === 'settings' && (
            <SettingsView
              settingsData={settingsData}
              modelsInfo={modelsInfo}
              health={health}
              onSaveSettings={handleSaveSettings}
              onRefreshModels={fetchSystemData}
            />
          )}

          {isModalityView && activeModality === 'voice' && (
            <VoiceDashboard
              documents={documents}
              loading={docsLoading}
              uploading={uploading}
              uploadProgress={uploadProgress}
              onUploadFiles={handleUploadFiles}
              onRefresh={fetchDocuments}
              onInspectDocument={setInspectDocId}
              onRetryDocument={handleRetryDocument}
              onDeleteDocument={requestDeleteDocument}
              session={activeSession}
              messages={messages}
              streaming={streaming}
              modelsInfo={modelsInfo}
              selectedModel={selectedModel}
              onSelectModel={handleSelectModel}
              health={health}
              onSendMessage={handleSendMessage}
              onStopGeneration={handleStopGeneration}
              onNewConversation={handleNewChat}
              onClearChat={handleClearChat}
              targetLanguage={targetLanguage}
              onChangeLanguage={handleChangeLanguage}
              languages={languages}
            />
          )}

          {isModalityView && activeModality !== 'voice' && (
            <ModalityDashboard
              modality={activeModality}
              documents={documents}
              loading={docsLoading}
              uploading={uploading}
              uploadProgress={uploadProgress}
              maxUploadMb={settingsData?.max_upload_size_mb || 50}
              onNavigateModality={navigateToModality}
              onUploadFiles={handleUploadFiles}
              onRefresh={fetchDocuments}
              onInspectDocument={setInspectDocId}
              onRetryDocument={handleRetryDocument}
              onDeleteDocument={requestDeleteDocument}
              session={activeSession}
              messages={messages}
              streaming={streaming}
              modelsInfo={modelsInfo}
              selectedModel={selectedModel}
              onSelectModel={handleSelectModel}
              health={health}
              onSendMessage={handleSendMessage}
              onStopGeneration={handleStopGeneration}
              onNewConversation={handleNewChat}
              onClearChat={handleClearChat}
              targetLanguage={targetLanguage}
              onChangeLanguage={handleChangeLanguage}
              languages={languages}
            />
          )}

          {activeView === 'knowledge' && (
            <div className="flex h-full w-full overflow-hidden">
              <div
                className={`${
                  mobileTab === 'knowledge' ? 'flex' : 'hidden'
                } lg:flex flex-1 min-w-0 h-full flex-col overflow-hidden`}
              >
                <KnowledgePanel
                  documents={documents}
                  loading={docsLoading}
                  uploading={uploading}
                  uploadProgress={uploadProgress}
                  supportedFormats={settingsData?.supported_formats || []}
                  maxUploadMb={settingsData?.max_upload_size_mb || 50}
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
                  typeFilter={typeFilter}
                  onTypeFilterChange={setTypeFilter}
                  statusFilter={statusFilter}
                  onStatusFilterChange={setStatusFilter}
                  modalityFilter={modalityFilter}
                  onModalityFilterChange={setModalityFilter}
                  sortBy={sortBy}
                  onSortByChange={setSortBy}
                  onUploadFiles={handleUploadFiles}
                  onRefresh={fetchDocuments}
                  onInspectDocument={setInspectDocId}
                  onRetryDocument={handleRetryDocument}
                  onDeleteDocument={requestDeleteDocument}
                  onNavigateModality={navigateToModality}
                  fullWidth={false}
                />
              </div>

              <div
                className={`${
                  mobileTab === 'chat' ? 'flex' : 'hidden'
                } lg:flex w-full lg:w-[400px] xl:w-[450px] shrink-0 h-full flex-col overflow-hidden`}
              >
                <ChatPanel
                  session={activeSession}
                  messages={messages}
                  streaming={streaming}
                  modelsInfo={modelsInfo}
                  selectedModel={selectedModel}
                  onSelectModel={handleSelectModel}
                  health={health}
                  readyDocCount={readyDocCount}
                  onSendMessage={handleSendMessage}
                  onStopGeneration={handleStopGeneration}
                  onNewConversation={handleNewChat}
                  onClearChat={handleClearChat}
                  targetLanguage={targetLanguage}
                  onChangeLanguage={handleChangeLanguage}
                  languages={languages}
                />
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Modals & Toasts */}
      <DocumentDetailsModal
        documentId={inspectDocId}
        onClose={() => setInspectDocId(null)}
        languages={languages}
        defaultLanguage={targetLanguage}
        selectedModel={selectedModel}
      />

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel={confirmState.confirmLabel}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState({ open: false })}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}

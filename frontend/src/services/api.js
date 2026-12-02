import axios from 'axios'

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
})

export const systemApi = {
  getHealth: async () => (await api.get('/health')).data,
  getModels: async () => (await api.get('/models')).data,
  getSettings: async () => (await api.get('/settings')).data,
  updateSettings: async (payload) => (await api.put('/settings', payload)).data,
  getLanguages: async () => (await api.get('/languages')).data,
}

export const translationApi = {
  translate: async ({
    text,
    target_language,
    source_language = 'auto',
    model,
    preserve_citations = true,
  }) =>
    (
      await api.post(
        '/translate',
        { text, target_language, source_language, model, preserve_citations },
        { timeout: 120000 }
      )
    ).data,

  translateDocument: async (docId, { target_language, summarize = false, model }) =>
    (
      await api.post(
        `/documents/${docId}/translate`,
        { target_language, summarize, model },
        { timeout: 120000 }
      )
    ).data,
}

export const documentsApi = {
  list: async (params = {}) => (await api.get('/documents', { params })).data,
  getDetails: async (id) => (await api.get(`/documents/${id}`)).data,
  fileUrl: (id) => `/api/documents/${id}/file`,
  retry: async (id) => (await api.post(`/documents/${id}/retry`)).data,
  delete: async (id) => (await api.delete(`/documents/${id}`)).data,
  upload: async (files, onProgress, options = {}) => {
    const formData = new FormData()
    for (const file of files) {
      formData.append('files', file)
    }
    if (options.modality) {
      formData.append('modality', options.modality)
    }
    if (options.transcriptHint) {
      formData.append('transcript_hint', options.transcriptHint)
    }
    const res = await api.post('/documents/upload', formData, {
      timeout: 300000,
      headers: { 'Content-Type': 'multipart/form-data' },
      onUploadProgress: (evt) => {
        if (onProgress && evt.total) {
          onProgress(Math.round((evt.loaded * 100) / evt.total))
        }
      },
    })
    return res.data
  },
}

export const chatApi = {
  listSessions: async () => (await api.get('/chat/sessions')).data,
  createSession: async () => (await api.post('/chat/sessions')).data,
  getSession: async (id) => (await api.get(`/chat/sessions/${id}`)).data,
  renameSession: async (id, title) =>
    (await api.patch(`/chat/sessions/${id}`, { title })).data,
  deleteSession: async (id) => (await api.delete(`/chat/sessions/${id}`)).data,
  clearSession: async (id) => (await api.post(`/chat/sessions/${id}/clear`)).data,

  streamMessage: async ({ payload, signal, onEvent }) => {
    const response = await fetch('/api/chat/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    })

    if (!response.ok) {
      let detail = `Request failed (${response.status})`
      try {
        const errBody = await response.json()
        detail = errBody.detail || detail
      } catch {
        // ignore JSON parse error
      }
      throw new Error(detail)
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder('utf-8')
    let buffer = ''

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      const events = buffer.split('\n\n')
      buffer = events.pop() || ''

      for (const rawEvent of events) {
        const lines = rawEvent.split('\n')
        let eventName = 'message'
        let dataStr = ''
        for (const line of lines) {
          if (line.startsWith('event:')) {
            eventName = line.slice(6).trim()
          } else if (line.startsWith('data:')) {
            dataStr += line.slice(5).trim()
          }
        }
        if (dataStr) {
          try {
            const parsed = JSON.parse(dataStr)
            onEvent(eventName, parsed)
          } catch {
            // ignore malformed frame
          }
        }
      }
    }
  },
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${kb.toFixed(1)} KB`
  const mb = kb / 1024
  return `${mb.toFixed(2)} MB`
}

export function formatDuration(seconds) {
  if (seconds == null || Number.isNaN(Number(seconds))) return '—'
  const total = Math.max(0, Math.round(Number(seconds)))
  const mins = Math.floor(total / 60)
  const secs = total % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export function formatRelativeDate(isoStr) {
  if (!isoStr) return '—'
  try {
    const d = new Date(isoStr)
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return isoStr
  }
}

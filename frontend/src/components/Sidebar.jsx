import React from 'react'
import {
  LayoutDashboard,
  MessageSquarePlus,
  Database,
  History,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  X,
} from 'lucide-react'
import { MODALITY_LIST } from '../constants/modalities'

function LocalMindLogo({ compact = false }) {
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 border border-blue-500/30 text-blue-400">
        <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 3a7 7 0 0 0-7 7c0 2.5 1.3 4.7 3.2 5.9.5.3.8.9.8 1.5V19a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-1.6c0-.6.3-1.2.8-1.5A7 7 0 0 0 12 3Z" />
          <path d="M9.5 10.5h5M12 8v5" strokeLinecap="round" />
        </svg>
      </div>
      {!compact && (
        <div className="min-w-0">
          <span className="block text-sm font-semibold tracking-tight text-zinc-100 truncate">
            LocalMind
          </span>
          <span className="block text-[10px] text-zinc-500 truncate">
            Offline Multimodal RAG
          </span>
        </div>
      )}
    </div>
  )
}

export default function Sidebar({
  activeView,
  onNavigate,
  onNewChat,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  health,
  selectedModel,
  modalityCounts = {},
}) {
  const workspaceItems = [
    { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { id: 'knowledge', label: 'Knowledge Base', icon: Database },
    { id: 'new_chat', label: 'New Chat', icon: MessageSquarePlus, action: onNewChat },
    { id: 'history', label: 'Chat History', icon: History },
  ]

  const llmOnline = health?.llm?.status === 'online'
  const backendOnline = health?.backend?.status === 'online'

  const statusColor = !backendOnline
    ? 'bg-red-500'
    : llmOnline
      ? 'bg-emerald-400'
      : 'bg-amber-400'

  const statusText = !backendOnline
    ? 'Backend Offline'
    : llmOnline
      ? 'Local AI Ready'
      : 'LLM Unavailable'

  const renderNavBtn = (item, isCompact, isMobile, badge = null, accentCls = '') => {
    const Icon = item.icon
    const isActive = activeView === item.id
    return (
      <button
        key={item.id}
        onClick={() => {
          if (item.action) {
            item.action()
          } else {
            onNavigate(item.id)
          }
          if (isMobile) onCloseMobile()
        }}
        title={isCompact ? item.label : undefined}
        className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
          isActive
            ? 'bg-blue-500/15 text-blue-300 border border-blue-500/30'
            : 'text-zinc-400 hover:bg-[#171c28] hover:text-zinc-100 border border-transparent'
        } ${isCompact ? 'justify-center px-0 py-2' : ''}`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-400' : accentCls}`} />
          {!isCompact && <span className="truncate">{item.label}</span>}
        </div>
        {!isCompact && badge !== null && badge > 0 && (
          <span className="shrink-0 rounded-md bg-[#1b202d] border border-[#283044] px-1.5 py-0.5 text-[10px] font-mono text-zinc-300">
            {badge}
          </span>
        )}
      </button>
    )
  }

  const content = (isMobile = false) => {
    const isCompact = !isMobile && collapsed
    return (
      <div className="flex h-full flex-col bg-[#0f1219] border-r border-[#232938] select-none">
        {/* Brand Header */}
        <div className="flex h-14 items-center justify-between px-3 border-b border-[#232938]">
          <LocalMindLogo compact={isCompact} />
          {isMobile ? (
            <button
              onClick={onCloseMobile}
              className="rounded-md p-1.5 text-zinc-400 hover:bg-[#1b202d] hover:text-zinc-100 transition-colors"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              onClick={onToggleCollapse}
              className="rounded-md p-1.5 text-zinc-500 hover:bg-[#1b202d] hover:text-zinc-200 transition-colors"
              title={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {isCompact ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
          <div>
            {!isCompact && (
              <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Workspace
              </p>
            )}
            <div className="space-y-0.5">
              {workspaceItems.map((item) => renderNavBtn(item, isCompact, isMobile))}
            </div>
          </div>

          <div>
            {!isCompact && (
              <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                Modalities
              </p>
            )}
            <div className="space-y-0.5">
              {MODALITY_LIST.map((mod) =>
                renderNavBtn(
                  { id: `modality:${mod.id}`, label: mod.label, icon: mod.icon },
                  isCompact,
                  isMobile,
                  modalityCounts[mod.id] ?? 0,
                  mod.accentText
                )
              )}
            </div>
          </div>

          <div>
            {!isCompact && (
              <p className="px-2.5 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                System
              </p>
            )}
            <div className="space-y-0.5">
              {renderNavBtn(
                { id: 'settings', label: 'Settings', icon: Settings },
                isCompact,
                isMobile
              )}
            </div>
          </div>
        </nav>

        {/* Bottom Status & Version */}
        <div className="border-t border-[#232938] p-2.5 space-y-2">
          {!isCompact ? (
            <div className="rounded-lg border border-[#232938] bg-[#151923] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className={`h-2 w-2 rounded-full shrink-0 ${statusColor}`} />
                  <span className="text-[11px] font-medium text-zinc-200 truncate">
                    {statusText}
                  </span>
                </div>
                <ShieldCheck className="h-3.5 w-3.5 text-blue-400 shrink-0" title="100% Local Offline Mode" />
              </div>
              <p className="mt-1 text-[10px] text-zinc-500 truncate font-mono">
                {selectedModel || 'No model selected'}
              </p>
            </div>
          ) : (
            <div className="flex justify-center py-1" title={`${statusText} (${selectedModel || 'None'})`}>
              <span className={`h-2.5 w-2.5 rounded-full ${statusColor}`} />
            </div>
          )}

          <div
            className={`flex items-center ${
              isCompact ? 'justify-center' : 'justify-between px-1'
            } text-[10px] text-zinc-500`}
          >
            {!isCompact && <span>v{health?.version || '1.1.0'} • Local</span>}
            <button
              onClick={() => {
                onNavigate('settings')
                if (isMobile) onCloseMobile()
              }}
              className="rounded p-1 hover:bg-[#1b202d] hover:text-zinc-200 transition-colors"
              title="Settings"
              aria-label="Open Settings"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-200 ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        {content(false)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-black/65 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">
            {content(true)}
          </aside>
        </div>
      )}
    </>
  )
}

import React from 'react'
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react'

export default function ToastContainer({ toasts, onDismiss }) {
  if (!toasts.length) return null

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      {toasts.map((toast) => {
        const isError = toast.type === 'error'
        const isSuccess = toast.type === 'success'
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 shadow-xl backdrop-blur-md transition-all ${
              isError
                ? 'bg-[#1a1215]/95 border-red-500/40 text-red-100'
                : isSuccess
                  ? 'bg-[#111916]/95 border-emerald-500/35 text-emerald-100'
                  : 'bg-[#141720]/95 border-blue-500/35 text-zinc-100'
            }`}
          >
            <div className="mt-0.5 shrink-0">
              {isError ? (
                <AlertCircle className="w-4 h-4 text-red-400" />
              ) : isSuccess ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <Info className="w-4 h-4 text-blue-400" />
              )}
            </div>
            <div className="flex-1 text-xs leading-relaxed">
              {toast.title && <p className="font-semibold text-zinc-100">{toast.title}</p>}
              <p className="text-zinc-300">{toast.message}</p>
            </div>
            <button
              onClick={() => onDismiss(toast.id)}
              className="text-zinc-500 hover:text-zinc-200 transition-colors p-0.5"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

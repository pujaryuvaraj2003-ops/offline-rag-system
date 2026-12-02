import React from 'react'
import { Languages } from 'lucide-react'
import { DEFAULT_LANGUAGES } from '../constants/modalities'

export default function LanguageSelector({
  value = 'auto',
  onChange,
  languages = DEFAULT_LANGUAGES,
  includeAuto = true,
  compact = false,
  disabled = false,
  label = 'Target language',
}) {
  const list = (languages && languages.length ? languages : DEFAULT_LANGUAGES).filter(
    (l) => includeAuto || l.code !== 'auto'
  )

  return (
    <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#232938] bg-[#151923] px-2 py-1">
      <Languages className="h-3.5 w-3.5 shrink-0 text-blue-400" />
      {!compact && (
        <span className="hidden sm:inline text-[10px] font-medium uppercase tracking-wider text-zinc-400">
          Lang
        </span>
      )}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-label={label}
        title={label}
        className="bg-transparent text-[11px] font-medium text-zinc-100 focus:outline-none disabled:opacity-50 pr-1 cursor-pointer"
      >
        {list.map((lang) => (
          <option key={lang.code} value={lang.code}>
            {lang.code === 'auto'
              ? 'Auto (Question Lang)'
              : `${lang.name}${lang.native && lang.native !== lang.name ? ` (${lang.native})` : ''}`}
          </option>
        ))}
      </select>
    </div>
  )
}

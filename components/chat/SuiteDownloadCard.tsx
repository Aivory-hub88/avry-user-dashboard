'use client'

import { useMemo } from 'react'

export interface SuiteDownloadRef {
  url: string
  label: string
  ext: string
}

const SUITE_DOWNLOAD_RE =
  /https?:\/\/suite\.aivory\.uk\/api\/v1\/suite\/agent-downloads\/[A-Za-z0-9_-]+(?:\?[^\s)\]]*)?/gi

const MD_LINK_RE =
  /\[([^\]]+)\]\((https?:\/\/suite\.aivory\.uk\/api\/v1\/suite\/agent-downloads\/[A-Za-z0-9_-]+(?:\?[^\s)]*)?)\)/gi

function inferExt(label: string): string {
  const m = label.match(/\.(xlsx|docx|pdf|csv|tsv|html|rtf|md|txt|json)(?:$|\b)/i)
  return m ? m[1].toUpperCase() : 'FILE'
}

export function extractSuiteDownloads(content: string): SuiteDownloadRef[] {
  if (!content || !content.includes('agent-downloads/')) return []
  const byUrl = new Map<string, SuiteDownloadRef>()

  let m: RegExpExecArray | null
  MD_LINK_RE.lastIndex = 0
  while ((m = MD_LINK_RE.exec(content)) !== null) {
    const label = m[1].trim()
    const url = m[2].trim()
    byUrl.set(url, { url, label, ext: inferExt(label) })
  }

  SUITE_DOWNLOAD_RE.lastIndex = 0
  while ((m = SUITE_DOWNLOAD_RE.exec(content)) !== null) {
    const url = m[0].trim()
    if (!byUrl.has(url)) {
      byUrl.set(url, { url, label: 'Download document', ext: 'FILE' })
    }
  }
  return Array.from(byUrl.values())
}

export default function SuiteDownloadCard({ content }: { content: string }) {
  const items = useMemo(() => extractSuiteDownloads(content), [content])
  if (items.length === 0) return null

  return (
    <div className="mt-3 flex flex-col gap-2 max-w-[420px]" data-testid="suite-download-cards">
      {items.map((item) => (
        <a
          key={item.url}
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#27272a]/90 px-3.5 py-2.5 text-left transition-colors hover:bg-[#323236] hover:border-white/[0.14]"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181b] text-[10px] font-semibold tracking-wide text-zinc-200">
              {item.ext}
            </div>
            <div className="min-w-0">
              <div className="truncate text-[13px] font-medium text-zinc-100">{item.label}</div>
              <div className="text-[11px] text-zinc-400">Direct download · valid 7 days</div>
            </div>
          </div>
          <svg
            className="h-4 w-4 shrink-0 text-zinc-400 transition-colors group-hover:text-zinc-100"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <path d="M8 2.5v8m0 0-3-3m3 3 3-3M3 13.5h10" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </a>
      ))}
    </div>
  )
}

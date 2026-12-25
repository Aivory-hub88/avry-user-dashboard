'use client'

import { useEffect, useMemo, useState } from 'react'
import type { ActivityStep } from '@/lib/agentActivity'
import { authedFetch } from '@/lib/deployAuth'
import { extractSandboxRefs, type SandboxRef } from '@/lib/sandboxArtifacts'

const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || 'https://backend.aivory.id').replace(/\/$/, '')

interface SandboxArtifactCardProps {
  content: string
  isStreaming?: boolean
  activity?: ActivityStep[]
  agentName?: string
}

function BrowserIcon() {
  return (
    <svg className="h-3.5 w-3.5 shrink-0 text-[#9cc7d6]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <circle cx="8" cy="8" r="5.75" />
      <path d="M2.5 8h11M8 2.25c1.6 1.7 2.4 3.6 2.4 5.75S9.6 12.05 8 13.75C6.4 12.05 5.6 10.15 5.6 8S6.4 3.95 8 2.25Z" />
    </svg>
  )
}

function FileIcon({ isSheet }: { isSheet: boolean }) {
  if (isSheet) {
    return (
      <svg className="h-3.5 w-3.5 shrink-0 text-[#9cc7d6]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
        <rect x="2" y="2.5" width="12" height="11" rx="2" />
        <path d="M2 6.5h12M6.5 6.5v7" />
      </svg>
    )
  }
  return (
    <svg className="h-3.5 w-3.5 shrink-0 text-[#9cc7d6]" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M4 2.5h5.5L13 6v7.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z" />
      <path d="M9.5 2.5V6H13" />
    </svg>
  )
}

function ExpandIcon() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      <path d="M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5 9.5 6.5M2.5 13.5l4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function DownloadIcon() {
  return (
    <svg className="h-3.5 w-3.5" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M8 2.5v8m0 0-3-3m3 3 3-3M3 13.5h10" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function PreparingCard({
  agentName,
  taskLabel,
}: {
  agentName?: string
  taskLabel: string
}) {
  const isSheet = taskLabel.toLowerCase().includes('sheet')
  const isBrowser = taskLabel.toLowerCase().includes('browser')
  const title = agentName ? `${agentName} · Computer` : 'Aivory Computer'

  return (
    <div className="mt-3 max-w-[380px] overflow-hidden rounded-xl border border-white/[0.06] bg-[#27272a]">
      <div className="flex h-9 items-center justify-between gap-2 border-b border-white/[0.06] px-3">
        <div className="flex min-w-0 items-center gap-2">
          {isBrowser ? <BrowserIcon /> : <FileIcon isSheet={isSheet} />}
          <span className="truncate text-xs font-medium text-zinc-200">{title}</span>
        </div>
        <span className="text-[11px] text-zinc-400">{isBrowser ? 'Browsing…' : 'Rendering…'}</span>
      </div>
      <div className="bg-[#101013] p-3">
        <div className="flex aspect-[16/10] flex-col justify-between rounded-lg border border-white/[0.05] bg-[#18181b] p-4">
          <div className="space-y-2.5 animate-pulse">
            <div className="h-2.5 w-1/3 rounded bg-white/[0.08]" />
            <div className="h-2 w-2/3 rounded bg-white/[0.05]" />
          </div>
          <div className="space-y-2 animate-pulse">
            <div className="h-2 w-full rounded bg-white/[0.05]" />
            <div className="h-2 w-5/6 rounded bg-white/[0.05]" />
            <div className="h-2 w-1/2 rounded bg-white/[0.04]" />
          </div>
        </div>
      </div>
    </div>
  )
}

function SandboxItemCard({
  item,
  agentName,
}: {
  item: SandboxRef
  agentName?: string
}) {
  const [thumbSrc, setThumbSrc] = useState<string | null>(null)
  const [filename, setFilename] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!item.thumbnailUrl) return
    let active = true
    let objectUrl: string | null = null
    authedFetch(`${BACKEND_URL}${item.thumbnailUrl}`)
      .then((res) => {
        if (!res.ok) return Promise.reject(new Error(`HTTP ${res.status}`))
        const disp = res.headers.get('content-disposition') || ''
        const match = disp.match(/filename="?([^"]+)"?/i)
        if (match?.[1] && active) setFilename(match[1])
        return res.blob()
      })
      .then((blob) => {
        if (!active) return
        objectUrl = URL.createObjectURL(blob)
        setThumbSrc(objectUrl)
      })
      .catch(() => {
        if (active) setError('Preview expired or unavailable')
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [item.thumbnailUrl])

  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  const download = async () => {
    if (!item.artifactUrl || downloading) return
    setDownloading(true)
    setError(null)
    try {
      const res = await authedFetch(`${BACKEND_URL}${item.artifactUrl}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const disp = res.headers.get('content-disposition') || ''
      const match = disp.match(/filename="?([^"]+)"?/i)
      const blob = await res.blob()
      // The browser hides Content-Disposition across origins, so name it from its type.
      const resolvedName =
        match?.[1] || filename || (blob.type === 'application/pdf' ? 'aivory-document.pdf' : 'aivory-artifact')
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = resolvedName
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch {
      setError('Could not download file (it may have expired)')
    } finally {
      setDownloading(false)
    }
  }

  const isSheet = Boolean(filename?.endsWith('.xlsx') || filename?.endsWith('.svg'))
  const isBrowser = !item.artifactUrl && !isSheet && !filename?.endsWith('.pdf')
  const headerTitle = agentName ? `${agentName} · Computer` : 'Aivory Computer'
  const footerLabel = error || filename || (isBrowser ? 'Browser Preview' : isSheet ? 'Excel Workbook' : 'PDF Document')

  return (
    <>
      <div className="mt-3 max-w-[380px] overflow-hidden rounded-xl border border-white/[0.06] bg-[#27272a] shadow-[0_8px_24px_-12px_rgba(0,0,0,0.5)]">
        <div className="flex h-9 items-center justify-between gap-2 border-b border-white/[0.06] px-3">
          <div className="flex min-w-0 items-center gap-2">
            {isBrowser ? <BrowserIcon /> : <FileIcon isSheet={isSheet} />}
            <span className="truncate text-xs font-medium text-zinc-200">
              {headerTitle}
            </span>
          </div>
          {thumbSrc && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-label="Expand preview"
              title="Expand preview"
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-zinc-400 transition hover:bg-[#3f3f46] hover:text-zinc-100"
            >
              <ExpandIcon />
            </button>
          )}
        </div>

        {thumbSrc ? (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="group block w-full bg-[#101013] p-2.5 text-left focus:outline-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumbSrc}
              alt={headerTitle}
              className="aspect-[16/10] w-full rounded-lg object-contain transition duration-200 group-hover:scale-[1.01]"
            />
          </button>
        ) : item.thumbnailUrl && !error ? (
          <div className="bg-[#101013] p-2.5">
            <div className="flex aspect-[16/10] items-center justify-center rounded-lg border border-white/[0.05] bg-[#18181b]">
              <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/15 border-t-[#9cc7d6]" />
            </div>
          </div>
        ) : null}

        {(item.artifactUrl || error) && (
          <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] bg-[#18181b]/70 px-3 py-2">
            <span className="truncate text-[11px] text-zinc-400">
              {footerLabel}
            </span>
            {item.artifactUrl && (
              <button
                type="button"
                onClick={() => void download()}
                disabled={downloading}
                className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg bg-[#3f3f46] px-2.5 text-[11px] font-medium text-zinc-100 transition hover:bg-zinc-600 active:scale-[0.98] disabled:opacity-50"
              >
                <DownloadIcon />
                {downloading ? 'Downloading…' : 'Download'}
              </button>
            )}
          </div>
        )}
      </div>

      {expanded && thumbSrc && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setExpanded(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl overflow-hidden rounded-xl border border-white/[0.08] bg-[#18181b] shadow-2xl"
          >
            <div className="flex h-11 items-center justify-between border-b border-white/[0.06] bg-[#27272a] px-4">
              <div className="flex min-w-0 items-center gap-2">
                {isBrowser ? <BrowserIcon /> : <FileIcon isSheet={isSheet} />}
                <span className="truncate text-xs font-medium text-zinc-200">
                  {headerTitle}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {item.artifactUrl && (
                  <button
                    type="button"
                    onClick={() => void download()}
                    disabled={downloading}
                    className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#9cc7d6] px-3 text-xs font-semibold text-zinc-950 transition hover:bg-[#b5d9e6] disabled:opacity-50"
                  >
                    <DownloadIcon />
                    {downloading ? 'Downloading…' : 'Download'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="h-7 rounded-lg border border-white/[0.08] bg-[#3f3f46]/60 px-2.5 text-xs text-zinc-200 transition hover:bg-[#3f3f46]"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="bg-[#101013] p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbSrc}
                alt={headerTitle}
                className="max-h-[75vh] w-full rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default function SandboxArtifactCard({
  content,
  isStreaming = false,
  activity,
  agentName,
}: SandboxArtifactCardProps) {
  const refs = useMemo(() => extractSandboxRefs(content), [content])
  const runningSandbox = isStreaming
    ? activity?.find(
        (s) =>
          (s.status === 'running' &&
            (s.label.toLowerCase().includes('sandbox') ||
              s.label.toLowerCase().includes('browser'))) ||
          s.label.toLowerCase().includes('browser capture')
      )
    : undefined

  if (refs.length === 0 && runningSandbox) {
    return (
      <PreparingCard
        agentName={agentName}
        taskLabel={runningSandbox.label}
      />
    )
  }

  if (refs.length === 0) return null

  return (
    <>
      {refs.map((item, idx) => (
        <SandboxItemCard
          key={item.thumbnailUrl || item.artifactUrl || idx}
          item={item}
          agentName={agentName}
        />
      ))}
    </>
  )
}

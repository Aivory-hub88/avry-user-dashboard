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

function WindowHeader({
  title,
  subtitle,
  live = false,
  onExpand,
}: {
  title: string
  subtitle?: string | null
  live?: boolean
  onExpand?: () => void
}) {
  return (
    <div className="flex h-8 items-center justify-between gap-2 border-b border-white/[0.07] bg-white/[0.03] px-3">
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-2 w-2 rounded-full bg-white/15" />
          <span className="h-2 w-2 rounded-full bg-white/15" />
          <span className="h-2 w-2 rounded-full bg-white/15" />
        </span>
        <span className="truncate text-[11px] font-medium tracking-tight text-white/75">
          {title}
        </span>
        {subtitle && (
          <span className="truncate text-[11px] text-white/40">
            · {subtitle}
          </span>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {live && (
          <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-emerald-400/90">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            Working
          </span>
        )}
        {onExpand && (
          <button
            type="button"
            onClick={onExpand}
            aria-label="Expand sandbox preview"
            className="rounded px-1.5 py-0.5 text-[10px] font-medium text-white/55 transition hover:bg-white/[0.08] hover:text-white/90"
          >
            Expand
          </button>
        )}
      </div>
    </div>
  )
}

function WorkingComputerPlaceholder({
  agentName,
  taskLabel,
}: {
  agentName?: string
  taskLabel: string
}) {
  const cleanTask = taskLabel.replace(/^sandbox\s+/i, '').trim() || 'task'
  const title = agentName ? `${agentName} · Computer` : 'Aivory Computer'
  return (
    <div className="ios-glass mt-3 max-w-[360px] overflow-hidden rounded-2xl border border-[rgb(214_234_240/0.14)] bg-[rgb(20_26_29/0.72)] backdrop-blur-xl shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_12px_30px_-14px_rgb(0_0_0/0.55)]">
      <WindowHeader title={title} live />
      <div className="flex aspect-[16/10] flex-col items-center justify-center gap-2 bg-[#0b0f11] px-4 text-center">
        <div className="h-5 w-5 rounded-full border border-white/15 border-t-white/70 animate-spin" />
        <p className="font-mono text-[11px] text-white/60">
          Running {cleanTask}…
        </p>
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
      const resolvedName = match?.[1] || filename || 'aivory-artifact'
      const blob = await res.blob()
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

  const title = agentName ? `${agentName} · Computer` : 'Aivory Computer'

  return (
    <>
      <div className="ios-glass mt-3 max-w-[360px] overflow-hidden rounded-2xl border border-[rgb(214_234_240/0.14)] bg-[rgb(20_26_29/0.72)] backdrop-blur-xl shadow-[inset_0_1px_0_rgb(255_255_255/0.14),0_12px_30px_-14px_rgb(0_0_0/0.55)]">
        <WindowHeader
          title={title}
          subtitle={filename}
          onExpand={thumbSrc ? () => setExpanded(true) : undefined}
        />
        {thumbSrc && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="group block w-full border-b border-white/[0.07] bg-[#0b0f11] p-2.5 text-left focus:outline-none"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumbSrc}
              alt={filename || 'Agent sandbox output preview'}
              className="aspect-[16/10] w-full rounded-lg object-contain transition duration-200 group-hover:scale-[1.01]"
            />
          </button>
        )}
        {(item.artifactUrl || error) && (
          <div className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="truncate text-[11px] text-[#9aabb1]">
              {error || filename || 'Sandbox output'}
            </span>
            {item.artifactUrl && (
              <button
                type="button"
                onClick={() => void download()}
                disabled={downloading}
                className="h-7 shrink-0 rounded-lg bg-white/90 px-2.5 text-[11px] font-semibold text-black transition hover:bg-white active:scale-[0.97] disabled:opacity-50"
              >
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
            className="w-full max-w-3xl overflow-hidden rounded-2xl border border-white/15 bg-[#11171a] shadow-2xl"
          >
            <div className="flex h-10 items-center justify-between border-b border-white/10 px-4">
              <span className="truncate text-xs font-medium text-white/80">
                {title}{filename ? ` · ${filename}` : ''}
              </span>
              <div className="flex items-center gap-2">
                {item.artifactUrl && (
                  <button
                    type="button"
                    onClick={() => void download()}
                    disabled={downloading}
                    className="h-7 rounded-lg bg-white/90 px-3 text-xs font-semibold text-black hover:bg-white disabled:opacity-50"
                  >
                    {downloading ? 'Downloading…' : 'Download'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  className="h-7 rounded-lg border border-white/15 px-2.5 text-xs text-white/75 hover:bg-white/10"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="bg-[#0b0f11] p-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={thumbSrc}
                alt={filename || 'Agent sandbox output preview'}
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
    ? activity?.find((s) => s.status === 'running' && s.label.toLowerCase().includes('sandbox'))
    : undefined

  if (refs.length === 0 && runningSandbox) {
    return (
      <WorkingComputerPlaceholder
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

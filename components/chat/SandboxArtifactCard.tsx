'use client'

import { useEffect, useMemo, useState } from 'react'
import { authedFetch } from '@/lib/deployAuth'
import { extractSandboxRefs, type SandboxRef } from '@/lib/sandboxArtifacts'

const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || 'https://backend.aivory.id').replace(/\/$/, '')

function SandboxItemCard({ item }: { item: SandboxRef }) {
  const [thumbSrc, setThumbSrc] = useState<string | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!item.thumbnailUrl) return
    let active = true
    let objectUrl: string | null = null
    authedFetch(`${BACKEND_URL}${item.thumbnailUrl}`)
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(`HTTP ${res.status}`))))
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

  const download = async () => {
    if (!item.artifactUrl || downloading) return
    setDownloading(true)
    setError(null)
    try {
      const res = await authedFetch(`${BACKEND_URL}${item.artifactUrl}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const disp = res.headers.get('content-disposition') || ''
      const match = disp.match(/filename="?([^"]+)"?/i)
      const filename = match?.[1] || 'aivory-artifact'
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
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

  return (
    <div className="ios-glass mt-3 overflow-hidden rounded-2xl border border-[rgb(214_234_240/0.14)] bg-[rgb(24_32_36/0.58)] backdrop-blur-xl shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_12px_32px_-12px_rgb(0_0_0/0.45)]">
      {thumbSrc && (
        <div className="border-b border-white/[0.08] bg-[#0e1315]/70 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={thumbSrc}
            alt="Agent sandbox output preview"
            className="max-h-[260px] w-full rounded-xl object-contain"
          />
        </div>
      )}
      {(item.artifactUrl || error) && (
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <span className="text-xs text-[#9aabb1]">
            {error || 'Generated in Rust sandbox'}
          </span>
          {item.artifactUrl && (
            <button
              type="button"
              onClick={() => void download()}
              disabled={downloading}
              className="h-8 rounded-xl bg-white/90 px-3 text-xs font-semibold text-black active:scale-[0.97] disabled:opacity-50"
            >
              {downloading ? 'Downloading…' : 'Download'}
            </button>
          )}
        </div>
      )}
    </div>
  )
}

export default function SandboxArtifactCard({ content }: { content: string }) {
  const refs = useMemo(() => extractSandboxRefs(content), [content])
  if (refs.length === 0) return null
  return (
    <>
      {refs.map((item, idx) => (
        <SandboxItemCard
          key={item.thumbnailUrl || item.artifactUrl || idx}
          item={item}
        />
      ))}
    </>
  )
}

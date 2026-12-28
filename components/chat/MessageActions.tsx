"use client"

import { useState, useRef, useEffect } from "react"
import { Copy, RefreshCw, ThumbsUp, ThumbsDown, Pencil, Reply, Download } from "lucide-react"
import { authedFetch } from "@/lib/deployAuth"
import {
  deriveTitleFromMarkdown,
  parseMarkdownToPaperPayload,
  parseMarkdownToSheetPayload,
  type SuiteExportFormat,
} from "@/lib/suiteExportFromMarkdown"

const BACKEND_URL = (process.env.NEXT_PUBLIC_BACKEND_URL || "https://backend.aivory.id").replace(/\/$/, "")

const EXPORT_OPTIONS: Array<{ format: SuiteExportFormat; label: string; kind: "sheet" | "paper" }> = [
  { format: "xlsx", label: "Excel (.xlsx)", kind: "sheet" },
  { format: "docx", label: "Word (.docx)", kind: "paper" },
  { format: "pdf", label: "PDF (.pdf)", kind: "paper" },
]

interface MessageActionsProps {
  role: "ai" | "user"
  content: string
  onRegenerate?: () => void
  onEdit?: () => void
  /** WhatsApp-style "reply to this bubble" — quotes this message into the
   *  composer so the next turn (and the agent) knows which one it's about. */
  onReply?: () => void
}

export default function MessageActions({ role, content, onRegenerate, onEdit, onReply }: MessageActionsProps) {
  const [feedback, setFeedback] = useState<"up" | "down" | null>(null)
  const [exportOpen, setExportOpen] = useState(false)
  const [exporting, setExporting] = useState<SuiteExportFormat | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!exportOpen) return
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setExportOpen(false)
      }
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [exportOpen])

  const handleExport = async (opt: (typeof EXPORT_OPTIONS)[number]) => {
    setExportError(null)
    setExporting(opt.format)
    try {
      const title = deriveTitleFromMarkdown(content)
      const payload =
        opt.kind === "sheet"
          ? parseMarkdownToSheetPayload(content)
          : parseMarkdownToPaperPayload(content)
      const res = await authedFetch(`${BACKEND_URL}/api/v1/suite-exports/create`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: opt.kind, title, format: opt.format, payload }),
      })
      if (!res.ok) {
        throw new Error(`Export failed (${res.status})`)
      }
      const data = (await res.json()) as { download_url?: string }
      if (!data.download_url) {
        throw new Error("No download link returned")
      }
      setExportOpen(false)
      window.open(data.download_url, "_blank", "noopener,noreferrer")
    } catch {
      setExportError("Could not export file. Try again.")
    } finally {
      setExporting(null)
    }
  }

  const aiActions = [
    { id: "reply", icon: Reply, label: "Reply", action: onReply },
    { id: "copy", icon: Copy, label: "Copy", action: () => navigator.clipboard.writeText(content) },
    { id: "regenerate", icon: RefreshCw, label: "Regenerate", action: onRegenerate },
    { id: "thumbsup", icon: ThumbsUp, label: "Good response", action: () => setFeedback(feedback === "up" ? null : "up") },
    { id: "thumbsdown", icon: ThumbsDown, label: "Bad response", action: () => setFeedback(feedback === "down" ? null : "down") },
  ]

  const userActions = [
    { id: "reply", icon: Reply, label: "Reply", action: onReply },
    { id: "edit", icon: Pencil, label: "Edit", action: onEdit },
    { id: "copy", icon: Copy, label: "Copy", action: () => navigator.clipboard.writeText(content) },
  ]

  const actions = role === "ai" ? aiActions : userActions

  return (
    <div className="relative flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
      {actions.map((action) => {
        const Icon = action.icon
        return (
          <button
            key={action.id}
            onClick={action.action}
            className={`
              w-7 h-7 flex items-center justify-center rounded-md
              text-white/40 hover:text-white/80 hover:bg-white/[0.08]
              transition-colors duration-150
              ${action.id === "thumbsup" && feedback === "up" ? "text-accent" : ""}
              ${action.id === "thumbsdown" && feedback === "down" ? "text-red-400" : ""}
            `}
            title={action.label}
            aria-label={action.label}
          >
            <Icon className="w-3.5 h-3.5" />
          </button>
        )
      })}
      {role === "ai" && content.trim().length > 0 && (
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setExportError(null)
              setExportOpen((v) => !v)
            }}
            className="w-7 h-7 flex items-center justify-center rounded-md text-white/40 hover:text-white/80 hover:bg-white/[0.08] transition-colors duration-150"
            title="Export as file"
            aria-label="Export as file"
            aria-expanded={exportOpen}
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          {exportOpen && (
            <div
              role="menu"
              aria-label="Export format"
              className="absolute right-0 top-8 z-30 w-40 rounded-xl border border-white/[0.1] bg-[#1f1f23] p-1 shadow-xl"
            >
              {EXPORT_OPTIONS.map((opt) => (
                <button
                  key={opt.format}
                  type="button"
                  role="menuitem"
                  disabled={exporting !== null}
                  onClick={() => void handleExport(opt)}
                  className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[12px] text-zinc-200 hover:bg-white/[0.08] disabled:opacity-50"
                >
                  <span>{opt.label}</span>
                  {exporting === opt.format && <span className="text-[10px] text-zinc-400">...</span>}
                </button>
              ))}
              {exportError && (
                <div role="alert" className="px-2.5 py-1 text-[11px] text-red-400">
                  {exportError}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

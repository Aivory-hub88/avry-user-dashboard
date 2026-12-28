"use client"

import React, { useState, useEffect, useMemo, useCallback, memo } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { AgenticWorkflowState } from '@/types/agenticWorkflow'
import dynamic from 'next/dynamic'
import MessageActions from './chat/MessageActions'
import ApprovalCard from './chat/ApprovalCard'
import SandboxArtifactCard from './chat/SandboxArtifactCard'
import { withoutSandboxRefs } from '@/lib/sandboxArtifacts'
import SuiteDownloadCard from './chat/SuiteDownloadCard'
import { RoutingSuggestBanner } from './chat/RoutingSuggestBanner'
import { AttachmentCard } from '@/components/AttachmentCard'
import type { Attachment } from '@/components/UploadMenu'
import type { ClassifiedIntent } from '@/lib/intentClassifier'
import { ThinkingStatus } from '@/components/console/ThinkingStatus'
import { AgentAvatar } from '@/components/office/AgentAvatar'
import { AgentActivity } from '@/components/console/AgentActivity'
import type { ActivityStep } from '@/lib/agentActivity'

const WorkflowContainer = dynamic(() => import('@/components/console/WorkflowContainer'), { ssr: false })

interface ChatMessageProps {
  role: 'user' | 'assistant'
  content: string
  isStreaming?: boolean
  /** What the agent is doing (tool progress); replaces "is thinking..." until reply text arrives. */
  statusText?: string
  /** Agent turn activity: when it started, tool steps so far, when it ended (undefined = still running). */
  startedAt?: number
  endedAt?: number
  activity?: ActivityStep[]
  agenticState?: AgenticWorkflowState | null
  onRegenerate?: () => void
  onEdit?: () => void
  pendingRoute?: ClassifiedIntent
  onAcceptRoute?: () => void
  onDismissRoute?: () => void
  attachments?: Attachment[]
  /* Approval renders nothing here. It is a conversational protocol, not a
   * button gate: the agent asks in plain language (server appends a
   * "Balas Ya / Reply Yes..." hint) and the user's next short reply IS the
   * decision. pendingApproval stays on the useChat message (for the rail
   * feed's duplicate-hiding) but is intentionally not a ChatMessage prop. */
  /** Display name of whichever agent is answering — shown in the thinking
   *  indicator so a room with several agents says who's actually busy. */
  agentName?: string
  /** Which agent's avatar to show — same visual identity as the agent
   *  column and rail, so the chat header isn't the odd one out. */
  agentType?: string | null
  /** The tool call this agent turn parked for a decision. Renders an
   *  Approve/Deny card under the text; the conversational "Ya" path and the
   *  rail resolve the same approval. Omit to render no card. */
  approval?: {
    id?: string
    toolName: string
    riskTier: string
    outcome?: 'approved' | 'denied' | null
    busy?: boolean
    error?: string | null
    onApprove: () => void
    onDeny: () => void
  }
  /** WhatsApp-style reply: quotes an earlier bubble at the top of this one. */
  replyPreview?: { role: 'user' | 'assistant'; content: string; agentName?: string; name?: string }
  /** "Reply" action on this bubble — hands its own role/content up so the
   *  composer can quote it into the next outgoing message. */
  onReply?: () => void
  /** Shared rooms (Workspace): who wrote a human message. `self` keeps the
   *  Console's right-hand bubble; anyone else renders on the left with their
   *  initial and name. Absent (Console) = unchanged single-user layout. */
  author?: { name: string; self: boolean }
  /** Shared rooms: label agent bubbles with the agent's name, since several
   *  agents and people speak in one feed. */
  showAgentName?: boolean
}

/* Approval needs no card here. Approval is a conversational protocol, not a
 * button gate: the agent asks in plain language (server appends a
 * "Balas Ya / Reply Yes..." hint) and the user's next short reply IS the
 * decision, resolved server-side. Nothing to render. */

/**
 * Normalizes plain-text LLM output so ReactMarkdown renders proper paragraphs.
 * Single newlines become double newlines (markdown paragraph breaks).
 * Already-doubled newlines are preserved.
 */
function normalizeMarkdown(text: string): string {
  return text.replace(/\n(?!\n)(?![-*+>|#`\d])/g, '\n\n')
}

/* ── Code block with syntax highlighting (lazy-loaded, shared) ───────────── */
/* Satu promise global untuk semua message — sebelumnya tiap message
   menjalankan Promise.all import Prism sendiri (N message = N import
   ~400KB duplikat). Sekarang import sekali, dipakai bareng. */

let highlighterPromise: Promise<{ hl: any; style: any }> | null = null
function loadHighlighterOnce() {
  if (!highlighterPromise) {
    highlighterPromise = Promise.all([
      import('react-syntax-highlighter').then(m => m.Prism),
      import('react-syntax-highlighter/dist/esm/styles/prism').then(m => m.vscDarkPlus),
    ]).then(([hl, style]) => ({ hl, style }))
  }
  return highlighterPromise
}

interface CodeBlockProps {
  inline?: boolean
  className?: string
  children?: React.ReactNode
}

function CodeBlock({ inline, className, children, ...props }: CodeBlockProps) {
  const [copied, setCopied] = useState(false)
  const [Highlighter, setHighlighter] = useState<any>(null)
  const [highlightStyle, setHighlightStyle] = useState<any>(null)
  const [loadFailed, setLoadFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    loadHighlighterOnce().then(({ hl, style }) => {
      if (cancelled) return
      setHighlighter(() => hl)
      setHighlightStyle(style)
    }).catch(() => {
      if (!cancelled) setLoadFailed(true)
    })
    return () => { cancelled = true }
  }, [])

  const match = /language-(\w+)/.exec(className || '')
  const language = match ? match[1] : ''
  const code = String(children).replace(/\n$/, '')

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      try {
        const el = document.createElement('textarea')
        el.value = code
        el.style.cssText = 'position:fixed;opacity:0'
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        document.body.removeChild(el)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      } catch {
        console.error('Copy failed')
      }
    }
  }, [code])

  if (inline) {
    return (
      <code className="bg-white/8 text-pink-400 px-1.5 py-0.5 rounded border border-white/10 font-mono text-[0.875rem]">
        {children}
      </code>
    )
  }

  return (
    <div className="my-5 rounded-xl overflow-hidden bg-[#1E1E1E] border border-[#E5E7EB]/10">
      <div className="flex justify-between items-center px-5 py-2.5 bg-[#2d2d2d] border-b border-[#E5E7EB]/10">
        <span className="text-xs text-[#a1a1aa] font-mono uppercase tracking-wider">{language || 'code'}</span>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1.5 px-2 py-1 rounded-md text-[#a1a1aa] hover:text-[#f7f7f7] hover:bg-white/5 transition-all duration-150 text-xs"
          aria-label="Copy code"
        >
          {copied ? (
            <>
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
                <path d="M13.5 4L6 11.5L2.5 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
              <span>Copied</span>
            </>
          ) : (
            <>
              <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
                <rect x="5" y="5" width="9" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.5"/>
                <path d="M3 11V3C3 2.44772 3.44772 2 4 2H10" stroke="currentColor" strokeWidth="1.5"/>
              </svg>
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      {Highlighter && highlightStyle && !loadFailed ? (
        <Highlighter
          language={language}
          style={highlightStyle}
          customStyle={{
            margin: 0,
            borderRadius: '0 0 12px 12px',
            fontSize: '0.875rem',
            lineHeight: '1.6',
            padding: '1.25rem',
            background: '#1E1E1E',
          }}
        >
          {code}
        </Highlighter>
      ) : (
        <pre className="m-0 rounded-b-xl text-[0.875rem] leading-relaxed p-5 bg-[#1E1E1E] overflow-x-auto">
          <code>{code}</code>
        </pre>
      )}
    </div>
  )
}

/* ── Manus Design System — ReactMarkdown components ────────────────────────── */
/* Typography: 8px grid, 16px base, Inter font stack                           */
/* Spacing: paragraph gap 1.25rem, section gap 2.5rem                          */

const ListTypeContext = React.createContext<'ul' | 'ol'>('ul')

// Named as a real component (not inline in the lowercase-keyed map below)
// so the react-hooks lint rules recognize it as a component that's allowed
// to call useContext — ReactMarkdown's `components` prop still requires the
// map's *key* to be the lowercase tag name ("li"), only the value needs a
// proper component name.
function MarkdownListItem({ children }: any) {
  const listType = React.useContext(ListTypeContext)
  return (
    <li className="mb-2 text-base text-[#f7f7f7] leading-[1.6] flex items-start gap-2.5">
      {listType === 'ul' && <span className="text-[#a1a1aa] mt-[9px] shrink-0 text-[6px]">●</span>}
      <span className="flex-1">{children}</span>
    </li>
  )
}

const markdownComponents = {
  code: CodeBlock as any,

  // H1: 1.875rem (30px), weight 700, mb-6
  h1: ({ children }: any) => (
    <h1 className="text-[1.875rem] font-bold mb-6 text-zinc-100 leading-tight tracking-tight first:mt-0">
      {children}
    </h1>
  ),
  // H2: 1.5rem (24px), weight 600, mt-8, mb-4
  h2: ({ children }: any) => (
    <h2 className="text-2xl font-semibold mt-8 mb-4 text-zinc-100 leading-tight tracking-tight first:mt-0">
      {children}
    </h2>
  ),
  // H3: 1.25rem (20px), weight 600, mt-6, mb-3
  h3: ({ children }: any) => (
    <h3 className="text-xl font-semibold mt-6 mb-3 text-zinc-100 leading-snug first:mt-0">
      {children}
    </h3>
  ),
  h4: ({ children }: any) => (
    <h4 className="text-[1rem] font-semibold text-[#f7f7f7] mt-4 mb-2 leading-snug first:mt-0">
      {children}
    </h4>
  ),

  // Body: 1rem (16px), line-height 1.6, paragraph gap mb-4
  p: ({ children }: any) => (
    <p className="text-base leading-[1.6] mb-4 text-[#f7f7f7] last:mb-0">
      {children}
    </p>
  ),

  strong: ({ children }: any) => (
    <strong className="font-semibold text-zinc-100">{children}</strong>
  ),

  em: ({ children }: any) => (
    <em className="italic text-[#f7f7f7]">{children}</em>
  ),

  a: ({ href, children }: any) => (
    <a href={href} className="text-[#79a9eb] hover:text-[#79a9eb]/80 underline underline-offset-2 transition-colors" target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  ),

  // Lists — my-4 container, mb-2 per item
  ul: ({ children }: any) => (
    <ListTypeContext.Provider value="ul">
      <ul className="my-4 ml-1 list-none">{children}</ul>
    </ListTypeContext.Provider>
  ),
  ol: ({ children }: any) => (
    <ListTypeContext.Provider value="ol">
      <ol className="my-4 ml-1 list-decimal list-inside">{children}</ol>
    </ListTypeContext.Provider>
  ),
  li: MarkdownListItem,

  blockquote: ({ children }: any) => (
    <blockquote className="my-5 pl-4 border-l-2 border-accent/40 text-[#a1a1aa] italic">
      {children}
    </blockquote>
  ),

  // Tables — border border-[#E5E7EB]/10, header bg-white/4, cells px-4 py-3
  table: ({ children }: any) => (
    <div className="my-5 overflow-x-auto rounded-xl border border-[#E5E7EB]/10">
      <table className="w-full text-sm border-collapse">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }: any) => (
    <thead className="bg-white/4">
      {children}
    </thead>
  ),
  th: ({ children }: any) => (
    <th className="px-4 py-3 text-left text-xs font-semibold text-[#a1a1aa] uppercase tracking-wider border-b border-[#E5E7EB]/10">
      {children}
    </th>
  ),
  td: ({ children }: any) => (
    <td className="px-4 py-3 text-[0.875rem] text-[#f7f7f7] border-b border-[#E5E7EB]/5">
      {children}
    </td>
  ),

  hr: () => (
    <hr className="my-8 border-0 border-t border-[#E5E7EB]/10" />
  ),
}

/* ── Main component ────────────────────────────────────────────────────────── */

export default memo(function ChatMessage({ role, content, isStreaming = false, statusText, startedAt, endedAt, activity, agenticState, onRegenerate, onEdit, pendingRoute, onAcceptRoute, onDismissRoute, attachments, agentName = 'Aivory', agentType = null, replyPreview, onReply, author, showAgentName = false, approval }: ChatMessageProps) {
  const noop = useCallback(() => {}, [])
  const hasAgenticPhases = !!(agenticState && agenticState.phases.length > 0)
  const hasTextContent = !!content
  const normalizedContent = useMemo(() => normalizeMarkdown(content), [content])
  const quotedWho = replyPreview ? (replyPreview.name ?? (replyPreview.role === 'user' ? 'You' : (replyPreview.agentName ?? agentName))) : null
  const quotedSnippet = replyPreview ? (replyPreview.content.length > 160 ? `${replyPreview.content.slice(0, 160)}…` : replyPreview.content) : null

  const ReplyQuote = replyPreview ? (
    <div className="mb-2 pl-2.5 border-l-2 border-accent/50 text-[13px] leading-snug">
      <div className="text-accent/80 font-medium">{quotedWho}</div>
      <div className="text-[#a1a1aa] line-clamp-2">{quotedSnippet}</div>
    </div>
  ) : null

  return (
    <div className="mb-8">
      {role === 'user' && author && !author.self ? (
        /* OTHER PERSON (shared room) — left-aligned, their initial + name */
        <div className="flex items-start gap-4 group relative">
          <div
            aria-hidden="true"
            className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-[14px] font-medium text-white/70"
          >
            {author.name.trim().slice(0, 1).toUpperCase() || '?'}
          </div>
          <div className="min-w-0 max-w-[80%] text-left">
            <div className="mb-1 text-[12px] text-[#a1a1aa]">{author.name}</div>
            <div className="bg-white/[0.035] rounded-2xl px-5 py-3.5 text-base text-white leading-[1.6] border border-line whitespace-pre-wrap break-words">
              {ReplyQuote}
              {attachments && attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-3">
                  {attachments.map((att, i) => (
                    <AttachmentCard key={i} attachment={att} onRemove={() => {}} readOnly={true} />
                  ))}
                </div>
              )}
              {content}
            </div>
          </div>
          <MessageActions role="user" content={content} onReply={onReply} />
        </div>
      ) : role === 'user' ? (
        /* USER BUBBLE — right-aligned, subtle container */
        <div className="flex justify-end group relative">
          <div data-msg="user" className="max-w-[80%] bg-white/[0.035] rounded-2xl px-5 py-3.5 text-base text-white leading-[1.6] border border-line text-left">
            {ReplyQuote}
            {attachments && attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-3">
                {attachments.map((att, i) => (
                  <AttachmentCard
                    key={i}
                    attachment={att}
                    onRemove={() => {}}
                    readOnly={true}
                  />
                ))}
              </div>
            )}
            {content}
          </div>
          <MessageActions role="user" content={content} onEdit={onEdit} onReply={onReply} />
        </div>
      ) : (
        /* AI MESSAGE — avatar + clean Manus typography */
        <>
        <div data-msg="ai" className="flex items-start gap-4 group relative">
          {/* Avatar — same visual identity as the agent column and rail */}
          <AgentAvatar type={agentType} size={36} className="mt-0.5" />

          {/* Message bubble — mirrors the user bubble's shape language on a
              lighter surface, max-w-[720px] for readability */}
          <div className="flex-1 min-w-0 max-w-[720px] text-left">
            {showAgentName && <div className="mb-1 text-[12px] text-[#a1a1aa]">{agentName}</div>}
            <div className="py-1 text-base text-[#f7f7f7] leading-[1.6]">
              {ReplyQuote}
              {/* Thinking indicator */}
              {/* Agent activity: live timer + tool steps while the turn runs, a one-line summary after */}
              {startedAt !== undefined && (isStreaming || endedAt !== undefined) && (
                <AgentActivity
                  agentName={agentName}
                  startedAt={startedAt}
                  steps={activity ?? []}
                  endedAt={isStreaming ? undefined : endedAt}
                />
              )}
              {isStreaming && !content && !hasAgenticPhases && startedAt === undefined && (
                <ThinkingStatus label={statusText} />
              )}

              {/* Agentic workflow container */}
              {hasAgenticPhases && (
                <div className={hasTextContent ? 'mb-4' : ''}>
                  <WorkflowContainer
                    phases={agenticState!.phases}
                    isComplete={agenticState!.isComplete}
                  />
                </div>
              )}

              {/* Browser / Sandbox preview card sits right below activity so it appears as soon as browsing begins */}
              <SandboxArtifactCard
                content={content}
                isStreaming={isStreaming}
                activity={activity}
                agentName={agentName}
              />

              {/* Direct download cards for Aivory Suite generated files (.xlsx, .docx, .pdf, etc.) */}
              <SuiteDownloadCard content={content} />

              {/* Rendered markdown content */}
              {hasTextContent && (
                <div className={`prose-aivory${isStreaming ? " is-streaming" : ""}`}>
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={markdownComponents}
                  >
                    {withoutSandboxRefs(normalizedContent)}
                  </ReactMarkdown>
                  {/* Streaming cursor — brand color blinking bar */}
                  {isStreaming && (
                    <span
                      className="inline-block w-[3px] h-[1.125rem] bg-accent ml-0.5 align-middle rounded-sm"
                      style={{ animation: 'blink 1s step-end infinite' }}
                      aria-hidden="true"
                    />
                  )}
                </div>
              )}

              {approval && <ApprovalCard {...approval} />}
            </div>
          </div>
          <MessageActions role="ai" content={withoutSandboxRefs(content)} onRegenerate={onRegenerate} onReply={onReply} />
        </div>
        {/* Intent routing banner - sits below the message full-width */}
        {pendingRoute && (
          <div className="mt-2">
            <RoutingSuggestBanner 
              intent={pendingRoute} 
              onAccept={onAcceptRoute ?? noop} 
              onDismiss={onDismissRoute ?? noop} 
            />
          </div>
        )}
        </>
      )}
    </div>
  )
})

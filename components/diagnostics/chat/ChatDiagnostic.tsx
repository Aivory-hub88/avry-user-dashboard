'use client'

/**
 * Chat-style Deep Diagnostic (prototype).
 *
 * Scripted conversation over the SAME question set, validation, storage keys
 * and band/currency rules as the form at /diagnostics/deep — no LLM per turn,
 * so scoring and stored answers are identical. Finishing routes to the same
 * /diagnostics/deep/summary page.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { PhaseData, PhaseId, DeepDiagnosticProgress, DeepDiagnosticQuestion } from '@/types/deepDiagnostic'
import { DEEP_DIAGNOSTIC_PHASES, EN_OPTION_DISPLAY } from '@/constants/deepDiagnosticQuestions'
import { ID_PHASE_COPY, ID_QUESTION_COPY } from '@/constants/deepDiagnosticQuestionsId'
import { DeepDiagnosticService } from '@/services/deepDiagnostic'
import { normalizeWebsiteInput } from '@/lib/websiteUrl'
import { asset } from '@/lib/asset'
import { authedFetch } from '@/lib/deployAuth'
import { SPREADSHEET_ACCEPT, precheckSpreadsheet, spreadsheetErrorMessage, type SpreadsheetError, type SpreadsheetQuality } from '@/lib/spreadsheetQuality'
import { SOP_MAX_DOCS, SOP_MIN_STEPS, profileSop, type SopProfile } from '@/lib/sopEvidence'
import { DOCUMENT_ACCEPT, documentErrorMessage, precheckDocument, type DocumentError } from '@/lib/documentContext'
import { dropMismatchedBandAnswers, getBudgetBands, getRevenueBands } from '@/lib/currencyBands'
import { parseCurrencyCode } from '@/lib/resultFormatters'
import { useLocaleContext } from '@/hooks/useLocale'
import { splitPainPoints } from '@/lib/bottleneckQuantification'
import { hoursFieldValues, isHoursPerProblem, writeHoursPerProblem } from '@/lib/hoursPerProblem'
import HoursPerProblem from './HoursPerProblem'
import styles from './ChatDiagnostic.module.css'

const PHASE_ORDER: PhaseId[] = [
  'business_objective_kpi',
  'data_process_readiness',
  'risk_constraints',
  'ai_opportunity_mapping',
]

type Locale = 'en' | 'id'
type PhaseMap = Record<PhaseId, PhaseData>

interface Step {
  key: string
  kind: 'company' | 'website' | 'document' | 'spreadsheet' | 'sops' | 'question'
  phase: PhaseId
  q?: DeepDiagnosticQuestion
}

interface Opt { value: string; label: string }

const emptyPhases = (): PhaseMap =>
  PHASE_ORDER.reduce((acc, id) => {
    acc[id] = { completed: false, responses: {} }
    return acc
  }, {} as PhaseMap)

const STEPS: Step[] = [
  { key: '_company', kind: 'company', phase: PHASE_ORDER[0] },
  { key: '_website', kind: 'website', phase: PHASE_ORDER[0] },
  { key: '_document', kind: 'document', phase: PHASE_ORDER[0] },
  { key: '_spreadsheet', kind: 'spreadsheet', phase: PHASE_ORDER[0] },
  { key: '_sops', kind: 'sops', phase: PHASE_ORDER[0] },
  ...DEEP_DIAGNOSTIC_PHASES.flatMap(p =>
    p.questions.map<Step>(q => ({ key: q.id, kind: 'question', phase: p.id as PhaseId, q }))
  ),
]

const COPY = {
  en: {
    title: 'Deep Diagnostic',
    hello: 'Welcome to the Aivory Deep Diagnostic, powered by Aivory Aether. Over four phases we will assess how your business operates today: objectives, data and processes, risks, and bottlenecks. We will use your answers to prepare your analysis report. You can revise any answer at any time.',
    askCompany: "Let's begin. What is your company's name?",
    askWebsite: 'Do you have a company website? I can read its public pages to make the analysis more accurate. It does not change your score. Paste your company website link.',
    companyPh: 'Company name…',
    websitePh: 'e.g. yourcompany.com',
    send: 'Send',
    skip: 'Skip',
    next: 'Continue',
    filter: 'Search…',
    typeHere: 'Type your answer…',
    skipped: 'Skipped',
    phase: 'Phase',
    captured: 'What we captured',
    nothing: 'Your answers will appear here as we go.',
    progress: 'Progress',
    summary: 'Summary',
    close: 'Close',
    resumeAsk: 'You have saved progress. Pick up where you left off?',
    resume: 'Resume',
    fresh: 'Start fresh',
    freshConfirm: 'Start fresh? All saved progress will be lost.',
    done: "That's everything. I have what I need to build your report.",
    finish: 'Review & finish',
    edit: 'Tap to edit',
    selectedCount: (n: number) => `${n} selected`,
    pickDropdown: 'Choose from the list',
    selectPh: 'Select an option…',
    pickOne: 'Pick one',
    pickMany: 'Pick all that apply',
    keyHint: ' · press 1 to 9',
    editing: 'Editing this answer',
    stepNames: { company: 'Company name', website: 'Website', document: 'Company profile', spreadsheet: 'Spreadsheet', sops: 'Written procedures (SOP)', question: '' },
    cancel: 'Cancel',
    saveEdit: 'Save change',
    required: 'This one is required.',
    companyReq: 'Company name is required.',
    websiteBad: 'That address looks invalid. Skip it if you have none.',
    ackCompany: (n: string) => `Nice to meet ${n}.`,
    ackWebsite: "Got it. I'll read your public pages in the background.",
    askDocument: 'Optional: you can also attach a company document (company profile or deck, PDF, DOCX, TXT or MD, up to 5 MB). It helps profiling, especially if your website cannot be read. Only the text is read, the file is not stored, and it does not change your score. Skip it if you prefer.',
    docPick: 'Choose a file',
    docBusy: 'Reading the document…',
    ackDocument: 'Got it. I read the text of your document.',
    askSpreadsheet: 'Optional: you can also attach a spreadsheet you actually work from (CSV or XLSX, up to 5 MB), such as customers, orders or inventory. I only measure its quality: how complete it is, repeated rows, mixed types and how fresh the dates are. The rows are not stored, and it does not change your score. Skip it if you prefer.',
    sheetBusy: 'Checking the spreadsheet…',
    ackSpreadsheet: 'Got it. I measured the quality of your spreadsheet.',
    askSops: `Optional: if you have written procedures (SOPs), you can attach up to ${SOP_MAX_DOCS} documents (PDF, DOCX, TXT or MD, up to 5 MB each). I only check whether each one lists its steps and names who is responsible. The text is not stored, and it does not change your score. Skip it if you prefer.`,
    sopBusy: 'Reading the documents…',
    sopPick: 'Choose files',
    sopMore: 'Add more',
    sopContinue: 'Continue',
    sopRemove: 'Remove',
    sopFull: `That is the most I can read (${SOP_MAX_DOCS} documents).`,
    ackSops: (n: number, withSteps: number) => `Got it. I read ${n} ${n === 1 ? 'document' : 'documents'}; ${withSteps} of them ${withSteps === 1 ? 'lists' : 'list'} steps one by one.`,
    ackNoTarget: "No problem. We'll explore first, so I'll skip the target-metrics question.",
    phaseDone: (n: number, a: number, t: number) => `Phase ${n} done: ${a} of ${t} answered.`,
    doneSummary: (a: number, t: number) => `All four phases complete: ${a} of ${t} questions answered.`,
    langLabel: 'Language',
    facts: {
      operating_country: 'Country',
      industry: 'Industry',
      company_size: 'Size',
      currency: 'Currency',
      annual_revenue: 'Revenue',
      primary_objective: 'Main goal',
      fte_count: 'Team in scope',
      hourly_cost: 'Hourly cost',
      budget_range: 'Budget',
    } as Record<string, string>,
  },
  id: {
    title: 'Deep Diagnostic',
    hello: 'Selamat datang di Aivory Deep Diagnostic, powered by Aivory Aether. Dalam empat fase, kami akan menilai cara bisnis Anda beroperasi saat ini: tujuan, data dan proses, risiko, serta hambatan. Jawaban Anda akan kami susun menjadi laporan analisis. Anda dapat mengubah jawaban kapan saja.',
    askCompany: 'Mari kita mulai. Siapa nama perusahaan Anda?',
    askWebsite: 'Apakah perusahaan Anda punya website? Saya bisa membaca halaman publiknya agar analisis lebih akurat. Tidak mengubah skor. Tempel tautan website perusahaan Anda.',
    companyPh: 'Nama perusahaan…',
    websitePh: 'contoh: perusahaananda.co.id',
    send: 'Kirim',
    skip: 'Lewati',
    next: 'Lanjut',
    filter: 'Cari…',
    typeHere: 'Ketik jawaban Anda…',
    skipped: 'Dilewati',
    phase: 'Fase',
    captured: 'Yang kami tangkap',
    nothing: 'Jawaban Anda akan muncul di sini.',
    progress: 'Progres',
    summary: 'Ringkasan',
    close: 'Tutup',
    resumeAsk: 'Anda punya progres tersimpan. Lanjutkan dari terakhir?',
    resume: 'Lanjutkan',
    fresh: 'Mulai baru',
    freshConfirm: 'Mulai dari awal? Semua progres tersimpan akan hilang.',
    done: 'Itu semuanya. Saya sudah punya cukup data untuk menyusun laporan Anda.',
    finish: 'Tinjau & selesai',
    edit: 'Ketuk untuk ubah',
    selectedCount: (n: number) => `${n} dipilih`,
    pickDropdown: 'Pilih dari daftar',
    selectPh: 'Pilih salah satu…',
    pickOne: 'Pilih satu',
    pickMany: 'Pilih semua yang sesuai',
    keyHint: ' · tekan 1 sampai 9',
    editing: 'Mengubah jawaban ini',
    stepNames: { company: 'Nama perusahaan', website: 'Website', document: 'Profil perusahaan', spreadsheet: 'Spreadsheet', sops: 'Prosedur tertulis (SOP)', question: '' },
    cancel: 'Batal',
    saveEdit: 'Simpan perubahan',
    required: 'Pertanyaan ini wajib diisi.',
    companyReq: 'Nama perusahaan wajib diisi.',
    websiteBad: 'Alamat tidak valid. Lewati jika tidak ada.',
    ackCompany: (n: string) => `Senang berkenalan dengan ${n}.`,
    ackWebsite: 'Siap. Saya baca halaman publiknya di latar belakang.',
    askDocument: 'Opsional: Anda juga bisa melampirkan dokumen perusahaan (company profile atau deck, PDF, DOCX, TXT atau MD, maks 5 MB). Ini membantu profiling, terutama bila website tidak bisa dibaca. Hanya teksnya yang dibaca, filenya tidak disimpan, dan tidak mengubah skor. Lewati saja bila tidak perlu.',
    docPick: 'Pilih file',
    docBusy: 'Membaca dokumen…',
    ackDocument: 'Siap. Teks dokumen Anda sudah saya baca.',
    askSpreadsheet: 'Opsional: Anda juga bisa melampirkan spreadsheet yang benar-benar dipakai kerja (CSV atau XLSX, maks 5 MB), misalnya data pelanggan, pesanan, atau stok. Saya hanya mengukur kualitasnya: kelengkapan, baris kembar, tipe data campur, dan kesegaran tanggal. Isi barisnya tidak disimpan, dan tidak mengubah skor. Lewati saja bila tidak perlu.',
    sheetBusy: 'Memeriksa spreadsheet…',
    ackSpreadsheet: 'Siap. Kualitas spreadsheet Anda sudah saya ukur.',
    askSops: `Opsional: bila Anda punya prosedur tertulis (SOP), lampirkan hingga ${SOP_MAX_DOCS} dokumen (PDF, DOCX, TXT atau MD, maks 5 MB per file). Saya hanya memeriksa apakah tiap dokumen memuat langkah-langkahnya dan menyebut siapa yang bertanggung jawab. Teksnya tidak disimpan, dan tidak mengubah skor. Lewati saja bila tidak perlu.`,
    sopBusy: 'Membaca dokumen…',
    sopPick: 'Pilih file',
    sopMore: 'Tambah lagi',
    sopContinue: 'Lanjut',
    sopRemove: 'Hapus',
    sopFull: `Itu batas yang bisa saya baca (${SOP_MAX_DOCS} dokumen).`,
    ackSops: (n: number, withSteps: number) => `Siap. Saya membaca ${n} dokumen; ${withSteps} di antaranya memuat langkah satu per satu.`,
    ackNoTarget: 'Tidak apa-apa. Kita eksplor dulu, jadi pertanyaan target metrik saya lewati.',
    phaseDone: (n: number, a: number, t: number) => `Fase ${n} selesai: ${a} dari ${t} terjawab.`,
    doneSummary: (a: number, t: number) => `Keempat fase selesai: ${a} dari ${t} pertanyaan terjawab.`,
    langLabel: 'Bahasa',
    facts: {
      operating_country: 'Negara',
      industry: 'Industri',
      company_size: 'Ukuran',
      currency: 'Mata uang',
      annual_revenue: 'Pendapatan',
      primary_objective: 'Tujuan utama',
      fte_count: 'Tim dalam cakupan',
      hourly_cost: 'Upah per jam',
      budget_range: 'Anggaran',
    } as Record<string, string>,
  },
}

const FACT_KEYS = [
  'operating_country', 'industry', 'company_size', 'currency', 'annual_revenue',
  'primary_objective', 'fte_count', 'hourly_cost', 'budget_range',
]

function getOptions(q: DeepDiagnosticQuestion, responses: Record<string, any>, locale: Locale): Opt[] {
  if (!q.options) return []
  if (q.id === 'annual_revenue' || q.id === 'budget_range') {
    const code = parseCurrencyCode(responses['currency'])
    const bands = q.id === 'annual_revenue' ? getRevenueBands(code) : getBudgetBands(code)
    return bands.map(b => ({ value: b.en, label: locale === 'id' ? b.id : b.en }))
  }
  const t = locale === 'id' ? ID_QUESTION_COPY[q.id] : undefined
  return q.options.map((o, i) => ({ value: o, label: t?.options?.[i] ?? EN_OPTION_DISPLAY[o] ?? o }))
}

/**
 * Split an option label into a bold title and a muted description, so choices
 * read like option cards: "Micro (2–10 employees)" → Micro / 2–10 employees,
 * "USD — US Dollar ($)" → USD / US Dollar ($). Display only; the stored value
 * stays the canonical option string.
 */
function splitLabel(label: string, plain: boolean): { title: string; desc?: string } {
  if (plain) return { title: noEm(label) }
  const dash = label.split(' — ')
  if (dash.length >= 2) return { title: noEm(dash[0].trim()), desc: noEm(dash.slice(1).join(' — ').trim()) }
  const m = label.match(/^(.*?)\s*\(([^()]{4,})\)\s*$/)
  if (m && m[1]) return { title: noEm(m[1].trim()), desc: noEm(m[2].trim()) }
  return { title: noEm(label) }
}

/** UI text has no em dashes: question copy and option labels come from shared constants. */
const noEm = (t: string) => t.replace(/\s+—\s+/g, ': ').replace(/—/g, '-')

function questionText(q: DeepDiagnosticQuestion, locale: Locale) {
  return noEm((locale === 'id' ? ID_QUESTION_COPY[q.id]?.question : undefined) ?? q.question)
}

function isEmpty(v: any) {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0) ||
    (typeof v === 'string' && v.trim() === '')
}

/** Steps the user may skip: the website, the document, and every question that is not required. */
function isOptionalStep(step: Step): boolean {
  return step.kind === 'website' || step.kind === 'document' || step.kind === 'spreadsheet' || step.kind === 'sops' || (step.kind === 'question' && !step.q!.required)
}

function isSkipped(step: Step, phases: PhaseMap) {
  return step.q?.id === 'target_metrics' &&
    String(phases.business_objective_kpi.responses.quantified_goal ?? '').startsWith('No')
}

export default function ChatDiagnostic() {
  const router = useRouter()
  const { locale, setLocale } = useLocaleContext()
  const L = locale as Locale
  const c = COPY[L]

  const [ready, setReady] = useState(false)
  const [phases, setPhases] = useState<PhaseMap>(emptyPhases)
  const [companyName, setCompanyName] = useState('')
  const [websiteUrl, setWebsiteUrl] = useState('')
  const [documentText, setDocumentText] = useState('')
  const [documentName, setDocumentName] = useState('')
  const [spreadsheetQuality, setSpreadsheetQuality] = useState<SpreadsheetQuality | null>(null)
  const [spreadsheetName, setSpreadsheetName] = useState('')
  const [sopProfiles, setSopProfiles] = useState<SopProfile[]>([])
  const [docBusy, setDocBusy] = useState(false)
  const [cursor, setCursor] = useState(0)
  const [editKey, setEditKey] = useState<string | null>(null)
  const [typing, setTyping] = useState(false)
  // The welcome message streams in word by word on a fresh start; everything below waits until it is done.
  const [helloStreaming, setHelloStreaming] = useState(true)
  const [helloCount, setHelloCount] = useState(0)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState<DeepDiagnosticProgress | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)

  const [draft, setDraft] = useState<any>('')
  const [filter, setFilter] = useState('')
  const [ddOpen, setDdOpen] = useState(false)
  const ddRef = useRef<HTMLDivElement | null>(null)
  const endRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLTextAreaElement | HTMLInputElement | null>(null)
  const firstSave = useRef(true)

  // Rebuild the conversation from saved progress. `step` opens one answer for editing (a link from the report).
  const restore = (p: DeepDiagnosticProgress, step?: string) => {
    const merged = { ...emptyPhases(), ...p.phases }
    const code = parseCurrencyCode(merged.business_objective_kpi?.responses?.currency)
    const cleaned = dropMismatchedBandAnswers(merged, code) as PhaseMap
    const name = p.companyName ?? ''
    const site = p.websiteUrl ?? ''
    setPhases(cleaned)
    setCompanyName(name)
    setWebsiteUrl(site)
    setDocumentText(p.documentText ?? '')
    setDocumentName(p.documentName ?? '')
    setSpreadsheetQuality(p.spreadsheetQuality ?? null)
    setSpreadsheetName(p.spreadsheetName ?? '')
    setSopProfiles(p.sopProfiles ?? [])
    const firstMissing = STEPS.findIndex(st => {
      if (isSkipped(st, cleaned)) return false
      if (st.kind === 'company') return !name.trim()
      if (st.kind === 'website' || st.kind === 'document' || st.kind === 'spreadsheet' || st.kind === 'sops') return false
      return st.q!.required && isEmpty(cleaned[st.phase].responses[st.q!.id])
    })
    setCursor(firstMissing === -1 ? STEPS.length : firstMissing)
    setEditKey(step && STEPS.some(st => st.key === step) ? step : null)
    setSaved(null)
  }

  // ── mount: stage saved progress behind an explicit Resume choice ──
  useEffect(() => {
    try {
      const p = DeepDiagnosticService.loadProgress()
      // A link from the report ("?step=...") reopens that one answer on the saved progress, without the resume offer.
      const step = new URLSearchParams(window.location.search).get('step')
      if (p && step) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        restore(p, step)
      } else if (p) {
        setSaved(p)
      }
    } catch { /* storage unavailable */ }
    setReady(true)
  }, [])

  const getValue = useCallback((s: Step, ph: PhaseMap = phases) => {
    if (s.kind === 'company') return companyName
    if (s.kind === 'website') return websiteUrl
    if (s.kind === 'document') return documentName
    if (s.kind === 'spreadsheet') return spreadsheetName
    if (s.kind === 'sops') return sopProfiles.map(p => p.name).join(', ')
    return ph[s.phase].responses[s.q!.id]
  }, [phases, companyName, websiteUrl, documentName, spreadsheetName, sopProfiles])

  const current: Step | undefined = STEPS[cursor]
  const activeStep: Step | undefined = editKey ? STEPS.find(s => s.key === editKey) : current

  // ── autosave (same storage as the form) ──
  useEffect(() => {
    if (firstSave.current) { firstSave.current = false; return }
    const t = setTimeout(() => {
      try {
        DeepDiagnosticService.saveProgress({
          phases,
          currentPhase: (current ?? STEPS[STEPS.length - 1]).phase,
          lastUpdated: new Date().toISOString(),
          companyName,
          websiteUrl,
          documentText,
          documentName,
          ...(spreadsheetQuality ? { spreadsheetQuality, spreadsheetName } : {}),
          ...(sopProfiles.length ? { sopProfiles } : {}),
        })
      } catch { /* ignore */ }
    }, 500)
    return () => clearTimeout(t)
  }, [phases, cursor, companyName, websiteUrl, documentText, documentName, spreadsheetQuality, spreadsheetName, sopProfiles, current])

  // ── typing indicator whenever a new question arrives ──
  useEffect(() => {
    if (!ready) return
    if (helloStreaming) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTyping(true)
    const t = setTimeout(() => setTyping(false), cursor === 0 ? 350 : 550)
    return () => clearTimeout(t)
  }, [cursor, ready, helloStreaming])

  // Stream the welcome message each time the conversation opens at its start (also when saved progress offers
  // to resume: the offer comes after it). Only a conversation that is already under way skips it. It is a
  // 2-second reveal that a click completes, so reduced-motion users get it too: nothing moves, text just arrives.
  useEffect(() => {
    if (!ready || !helloStreaming) return
    const words = c.hello.split(' ').length
    if (cursor > 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setHelloCount(words)
      setHelloStreaming(false)
      return
    }
    const id = setInterval(() => {
      setHelloCount(n => {
        if (n + 1 >= words) { clearInterval(id); setHelloStreaming(false); return words }
        return n + 1
      })
    }, 38)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, helloStreaming])

  // ── reset draft when the active step changes ──
  const activeKey = activeStep?.key
  useEffect(() => {
    if (!activeStep) return
    const v = getValue(activeStep)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDraft(isEmpty(v) ? (activeStep.q?.type === 'multiselect' ? [] : '') : v)
    setFilter('')
    setDdOpen(false)
    setError('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKey])

  // close the dropdown on outside click / Escape
  useEffect(() => {
    if (!ddOpen) return
    const onDown = (e: MouseEvent) => {
      if (ddRef.current && !ddRef.current.contains(e.target as Node)) setDdOpen(false)
    }
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape') setDdOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onEsc)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onEsc)
    }
  }, [ddOpen])

  // ── keep the latest message in view ──
  useEffect(() => {
    // Editing an earlier answer: bring that answer into view, not the end of the chat.
    if (editKey) {
      const show = () => document.querySelector(`[data-answer="${editKey}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      show()
      const t = setTimeout(show, 120)
      return () => clearTimeout(t)
    }
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
    // the composer mounts a beat later and shrinks the scroll area: settle again
    const t = setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 120)
    return () => clearTimeout(t)
  }, [cursor, typing, editKey, saved])

  useEffect(() => {
    if (!typing) inputRef.current?.focus({ preventScroll: true })
  }, [typing, activeKey])


  // ── derived: visible steps / counts ──
  const visibleIdx = useMemo(
    () => STEPS.map((s, i) => i).filter(i => !isSkipped(STEPS[i], phases)),
    [phases]
  )

  const nextIndex = (from: number, ph: PhaseMap) => {
    let i = from + 1
    while (i < STEPS.length && isSkipped(STEPS[i], ph)) i++
    return i
  }

  const phaseStats = PHASE_ORDER.map(id => {
    const idxs = visibleIdx.filter(i => STEPS[i].phase === id)
    const answered = idxs.filter(i => i < cursor).length
    return { id, total: idxs.length, answered }
  })
  const totalVisible = visibleIdx.length
  const answeredVisible = visibleIdx.filter(i => i < cursor).length
  const pct = Math.round((answeredVisible / totalVisible) * 100)

  // ── display helpers ──
  const display = (s: Step, ph: PhaseMap = phases): string => {
    const v = getValue(s, ph)
    if (isEmpty(v)) return c.skipped
    if (s.kind !== 'question') return String(v)
    const opts = getOptions(s.q!, ph[s.phase].responses, L)
    if (Array.isArray(v)) return noEm(v.map(x => opts.find(o => o.value === x)?.label ?? x).join(', '))
    const hit = opts.find(o => o.value === v)
    if (hit) return noEm(hit.label)
    if (s.q!.type === 'number' && Number.isFinite(Number(v))) return Number(v).toLocaleString(L === 'id' ? 'id-ID' : 'en-GB')
    return String(v)
  }

  const stepPrompt = (s: Step) =>
    s.kind === 'company' ? c.askCompany : s.kind === 'website' ? c.askWebsite : s.kind === 'document' ? c.askDocument : s.kind === 'spreadsheet' ? c.askSpreadsheet : s.kind === 'sops' ? c.askSops : questionText(s.q!, L)

  const stepHelper = (s: Step) =>
    s.kind === 'question'
      ? (() => { const h = (L === 'id' ? ID_QUESTION_COPY[s.q!.id]?.helperText : undefined) ?? s.q!.helperText; return h ? noEm(h) : h })()
      : undefined

  const ack = (s: Step): string | null => {
    if (s.kind === 'company') return companyName.trim() ? c.ackCompany(companyName.trim()) : null
    if (s.kind === 'website') return websiteUrl.trim() ? c.ackWebsite : null
    if (s.kind === 'document') return documentText ? c.ackDocument : null
    if (s.kind === 'spreadsheet') return spreadsheetQuality ? c.ackSpreadsheet : null
    if (s.kind === 'sops') return sopProfiles.length ? c.ackSops(sopProfiles.length, sopProfiles.filter(p => p.steps >= SOP_MIN_STEPS).length) : null
    if (s.q!.id === 'quantified_goal' && String(getValue(s) ?? '').startsWith('No')) return c.ackNoTarget
    return null
  }

  // ── validation ──
  const validate = (s: Step, value: any): string => {
    if (s.kind === 'company') return String(value).trim() ? '' : c.companyReq
    if (s.kind === 'website') {
      return String(value).trim() && !normalizeWebsiteInput(String(value)) ? c.websiteBad : ''
    }
    if (s.kind === 'document' || s.kind === 'spreadsheet' || s.kind === 'sops') return ''
    const errs = DeepDiagnosticService.validatePhase(
      { id: s.phase, title: '', description: '', questions: [s.q!] },
      { [s.q!.id]: value }
    )
    const e = errs[s.q!.id]
    if (!e) return ''
    if (e === 'This field is required' || e === 'Please select at least one option') return c.required
    return e
  }

  // ── commit an answer ──
  const commit = (s: Step, rawValue: any, skip = false) => {
    const value = skip ? (s.q?.type === 'multiselect' ? [] : '') : rawValue
    if (!skip) {
      const e = validate(s, value)
      if (e) { setError(e); return }
    }
    setError('')

    let nextPhases = phases
    let reopen: string | null = null
    if (s.kind === 'company') setCompanyName(String(value).trim())
    else if (s.kind === 'website') setWebsiteUrl(String(value).trim())
    else if (s.kind === 'document') {
      // Skipping (or an empty value) clears any earlier attachment; a successful attach already set the text.
      if (skip || !String(value).trim()) { setDocumentText(''); setDocumentName('') }
    }
    else if (s.kind === 'spreadsheet') {
      if (skip || !String(value).trim()) { setSpreadsheetQuality(null); setSpreadsheetName('') }
    }
    else if (s.kind === 'sops') {
      if (skip || !String(value).trim()) setSopProfiles([])
    }
    else {
      const qid = s.q!.id
      nextPhases = {
        ...phases,
        [s.phase]: { ...phases[s.phase], responses: { ...phases[s.phase].responses, [qid]: value } },
      }
      if (isEmpty(value)) delete nextPhases[s.phase].responses[qid]
      // The hours are tied to the wording of each problem: keep those that still apply and show the fields again.
      const hours = nextPhases[s.phase].responses.pain_point_hours
      if (qid === 'pain_points' && isHoursPerProblem(hours)) {
        const problems = splitPainPoints(String(value))
        const kept = writeHoursPerProblem(problems, hoursFieldValues(problems, hours, L), L)
        if (kept.split('\n').filter(Boolean).length !== problems.length) reopen = 'pain_point_hours'
        if (kept) nextPhases[s.phase].responses.pain_point_hours = kept
        else delete nextPhases[s.phase].responses.pain_point_hours
      }
      if (qid === 'currency') {
        nextPhases = dropMismatchedBandAnswers(nextPhases, parseCurrencyCode(value)) as PhaseMap
      }
    }

    const idx = STEPS.indexOf(s)

    if (editKey) {
      // Edit mode: stay where we are, unless the change invalidated an earlier required answer.
      setPhases(nextPhases)
      setEditKey(reopen)
      const missing = STEPS.findIndex((st, i) =>
        i < cursor && !isSkipped(st, nextPhases) && st.kind === 'question' && st.q!.required &&
        isEmpty(getValueFrom(st, nextPhases, s, value))
      )
      if (missing !== -1) setCursor(missing)
      return
    }

    const ni = nextIndex(idx, nextPhases)
    const leavingPhase = ni >= STEPS.length || STEPS[ni].phase !== s.phase
    if (leavingPhase) {
      nextPhases = { ...nextPhases, [s.phase]: { ...nextPhases[s.phase], completed: true } }
    }
    setPhases(nextPhases)
    setCursor(ni)
  }

  // value lookup that honours a just-committed company/website value
  const getValueFrom = (st: Step, ph: PhaseMap, changed: Step, changedValue: any) => {
    if (st.kind === 'company') return changed.kind === 'company' ? changedValue : companyName
    if (st.kind === 'website') return changed.kind === 'website' ? changedValue : websiteUrl
    if (st.kind === 'document') return changed.kind === 'document' ? changedValue : documentName
    if (st.kind === 'spreadsheet') return changed.kind === 'spreadsheet' ? changedValue : spreadsheetName
    if (st.kind === 'sops') return changed.kind === 'sops' ? changedValue : sopProfiles.map(p => p.name).join(', ')
    return ph[st.phase].responses[st.q!.id]
  }

  // ── keyboard: 1–9 picks the numbered option card ──
  const choiceType = activeStep?.kind === 'question' ? activeStep.q!.type : null
  const isChoice = choiceType === 'radio' || choiceType === 'multiselect'
  useEffect(() => {
    if (!isChoice || !activeStep || typing) return
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const n = Number(e.key)
      if (!Number.isInteger(n) || n < 1 || n > 9) return
      const opts = getOptions(activeStep.q!, phases[activeStep.phase].responses, L)
      const o = opts[n - 1]
      if (!o) return
      e.preventDefault()
      if (choiceType === 'multiselect') {
        setDraft((d: any) => {
          const cur: string[] = Array.isArray(d) ? d : []
          return cur.includes(o.value) ? cur.filter(v => v !== o.value) : [...cur, o.value]
        })
        setError('')
      } else {
        commit(activeStep, o.value)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isChoice, activeKey, typing, phases, L, choiceType, cursor, editKey])

  const handleResume = () => {
    if (saved) restore(saved)
  }

  const handleFresh = () => {
    if (!window.confirm(c.freshConfirm)) return
    DeepDiagnosticService.clearProgress()
    try { localStorage.removeItem('aivory_diagnostic_context') } catch { /* ignore */ }
    setPhases(emptyPhases())
    setCompanyName('')
    setWebsiteUrl('')
    setDocumentText('')
    setDocumentName('')
    setSpreadsheetQuality(null)
    setSpreadsheetName('')
    setSopProfiles([])
    setCursor(0)
    setEditKey(null)
    setSaved(null)
  }

  const finish = () => {
    const all = PHASE_ORDER.reduce((acc, id) => {
      acc[id] = { ...phases[id], completed: true }
      return acc
    }, {} as PhaseMap)
    DeepDiagnosticService.saveProgress({
      phases: all,
      currentPhase: PHASE_ORDER[PHASE_ORDER.length - 1],
      lastUpdated: new Date().toISOString(),
      companyName,
      websiteUrl,
      documentText,
      documentName,
      ...(spreadsheetQuality ? { spreadsheetQuality, spreadsheetName } : {}),
      ...(sopProfiles.length ? { sopProfiles } : {}),
    })
    router.push('/diagnostics/deep/summary')
  }

  // ── composer ──
  const renderComposer = () => {
    if (!activeStep) return null
    const s = activeStep
    const isEdit = !!editKey
    // The question itself, not only "editing": the chat above may be showing a different part of the conversation.
    const editingHead = isEdit ? (
      <div className={styles.editing}>
        <span className={styles.editingTag}>{c.editing}</span>
        <span className={styles.editingQuestion}>{s.kind === 'question' ? questionText(s.q!, L) : c.stepNames[s.kind]}</span>
      </div>
    ) : null
    const type = s.kind === 'question' ? s.q!.type : 'text'

    const footer = (
      <div className={styles.composerFoot}>
        {error && <span className={styles.err} role="alert">{error}</span>}
        <span className={styles.spacer} />
        {isEdit && (
          <button type="button" className={styles.ghost} onClick={() => setEditKey(null)}>{c.cancel}</button>
        )}
      </div>
    )

    // Optional spreadsheet: only quality metrics come back. Any failure just says so; the user can skip.
    if (s.kind === 'spreadsheet') {
      const pick = async (file: File) => {
        setError('')
        const pre = precheckSpreadsheet(file)
        if (pre) { setError(spreadsheetErrorMessage(pre, L)); return }
        setDocBusy(true)
        try {
          const body = new FormData()
          body.append('file', file)
          const res = await authedFetch(asset('/api/diagnostics/spreadsheet'), { method: 'POST', body })
          const data = await res.json().catch(() => ({}))
          if (!res.ok || !data.quality) {
            const code = (['TOO_LARGE', 'UNSUPPORTED', 'NO_DATA', 'UNREADABLE'] as const).includes(data.code) ? data.code : 'FAILED'
            setError(spreadsheetErrorMessage(code as SpreadsheetError, L))
            return
          }
          setSpreadsheetQuality(data.quality as SpreadsheetQuality)
          setSpreadsheetName(file.name)
          commit(s, file.name)
        } catch {
          setError(spreadsheetErrorMessage('FAILED', L))
        } finally {
          setDocBusy(false)
        }
      }
      return (
        <div className={styles.composer}>
          {editingHead}
          <div className={styles.consoleRow}>
            <div className={styles.consoleLeft}>
              <label className={styles.ghost} style={{ cursor: docBusy ? 'default' : 'pointer' }}>
                {docBusy ? c.sheetBusy : c.docPick}
                <input
                  type="file"
                  accept={SPREADSHEET_ACCEPT}
                  disabled={docBusy}
                  style={{ display: 'none' }}
                  onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f) }}
                />
              </label>
              {isEdit && (
                <button type="button" className={styles.ghost} onClick={() => setEditKey(null)}>{c.cancel}</button>
              )}
              {error && <span className={styles.err} role="alert">{error}</span>}
            </div>
          </div>
        </div>
      )
    }

    // Optional procedure documents (SOPs): up to SOP_MAX_DOCS, read one by one. Only a small profile of each is kept.
    if (s.kind === 'sops') {
      const pick = async (files: File[]) => {
        setError('')
        const room = SOP_MAX_DOCS - sopProfiles.length
        if (room <= 0) { setError(c.sopFull); return }
        const batch = files.slice(0, room)
        setDocBusy(true)
        const added: SopProfile[] = []
        let problem = files.length > room ? c.sopFull : ''
        try {
          for (const file of batch) {
            const pre = precheckDocument(file)
            if (pre) { problem = documentErrorMessage(pre, L); continue }
            try {
              const body = new FormData()
              body.append('file', file)
              const res = await authedFetch(asset('/api/diagnostics/document-text'), { method: 'POST', body })
              const data = await res.json().catch(() => ({}))
              if (!res.ok || typeof data.text !== 'string') {
                const code = (['TOO_LARGE', 'UNSUPPORTED', 'NO_TEXT', 'UNREADABLE'] as const).includes(data.code) ? data.code : 'FAILED'
                problem = documentErrorMessage(code as DocumentError, L)
                continue
              }
              added.push(profileSop(file.name, data.text))
            } catch {
              problem = documentErrorMessage('FAILED', L)
            }
          }
        } finally {
          setDocBusy(false)
        }
        if (added.length) {
          const names = new Set(sopProfiles.map(p => p.name))
          setSopProfiles([...sopProfiles, ...added.filter(a => !names.has(a.name))])
        }
        if (problem) setError(problem)
      }
      return (
        <div className={styles.composer}>
          {editingHead}
          <div className={styles.consoleRow}>
            <div className={styles.consoleLeft}>
              {sopProfiles.map(p => (
                <button
                  key={p.name}
                  type="button"
                  className={styles.ghost}
                  title={c.sopRemove}
                  aria-label={`${c.sopRemove} ${p.name}`}
                  onClick={() => setSopProfiles(sopProfiles.filter(x => x.name !== p.name))}
                >
                  {p.name} ×
                </button>
              ))}
              {sopProfiles.length < SOP_MAX_DOCS && (
                <label className={styles.ghost} style={{ cursor: docBusy ? 'default' : 'pointer' }}>
                  {docBusy ? c.sopBusy : sopProfiles.length ? c.sopMore : c.sopPick}
                  <input
                    type="file"
                    multiple
                    accept={DOCUMENT_ACCEPT}
                    disabled={docBusy}
                    style={{ display: 'none' }}
                    onChange={e => { const f = Array.from(e.target.files ?? []); e.target.value = ''; if (f.length) void pick(f) }}
                  />
                </label>
              )}
              {sopProfiles.length > 0 && (
                <button type="button" className={styles.primary} disabled={docBusy} onClick={() => commit(s, sopProfiles.map(p => p.name).join(', '))}>
                  {c.sopContinue}
                </button>
              )}
              {isEdit && (
                <button type="button" className={styles.ghost} onClick={() => setEditKey(null)}>{c.cancel}</button>
              )}
              {error && <span className={styles.err} role="alert">{error}</span>}
            </div>
          </div>
        </div>
      )
    }

    // Optional document: a file picker and Skip. Any failure just says so; the user can skip.
    if (s.kind === 'document') {
      const pick = async (file: File) => {
        setError('')
        const pre = precheckDocument(file)
        if (pre) { setError(documentErrorMessage(pre, L)); return }
        setDocBusy(true)
        try {
          const body = new FormData()
          body.append('file', file)
          const res = await authedFetch(asset('/api/diagnostics/document-text'), { method: 'POST', body })
          const data = await res.json().catch(() => ({}))
          if (!res.ok || typeof data.text !== 'string') {
            const code = (['TOO_LARGE', 'UNSUPPORTED', 'NO_TEXT', 'UNREADABLE'] as const).includes(data.code) ? data.code : 'FAILED'
            setError(documentErrorMessage(code as DocumentError, L))
            return
          }
          setDocumentText(data.text)
          setDocumentName(file.name)
          commit(s, file.name)
        } catch {
          setError(documentErrorMessage('FAILED', L))
        } finally {
          setDocBusy(false)
        }
      }
      return (
        <div className={styles.composer}>
          {editingHead}
          <div className={styles.consoleRow}>
            <div className={styles.consoleLeft}>
              <label className={styles.ghost} style={{ cursor: docBusy ? 'default' : 'pointer' }}>
                {docBusy ? c.docBusy : c.docPick}
                <input
                  type="file"
                  accept={DOCUMENT_ACCEPT}
                  disabled={docBusy}
                  style={{ display: 'none' }}
                  onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void pick(f) }}
                />
              </label>
              {isEdit && (
                <button type="button" className={styles.ghost} onClick={() => setEditKey(null)}>{c.cancel}</button>
              )}
              {error && <span className={styles.err} role="alert">{error}</span>}
            </div>
          </div>
        </div>
      )
    }

    // `select` questions keep the form's dropdown; picking a value sends it.
    if (type === 'select') {
      const opts = getOptions(s.q!, phases[s.phase].responses, L)
      const qNum = STEPS.filter((x, i) => x.phase === s.phase && !isSkipped(x, phases) && i <= STEPS.indexOf(s)).length
      const qTotal = STEPS.filter(x => x.phase === s.phase && !isSkipped(x, phases)).length
      return (
        <div className={styles.composer}>
          {editingHead}
          <div className={styles.cardHead}>
            <span className={styles.chip}>
              {c.phase} {PHASE_ORDER.indexOf(s.phase) + 1} · {qNum}/{qTotal}
            </span>
            <span className={styles.hint}>{c.pickDropdown}</span>
          </div>
          {/* Custom dropdown that always opens UPWARD: the composer sits at the
              bottom of the viewport, where a native <select> popup gets clipped. */}
          <div className={styles.ddWrap} ref={ddRef}>
            <button
              type="button"
              ref={el => { inputRef.current = el as any }}
              className={`${styles.select} ${ddOpen ? styles.selectOpen : ''}`}
              aria-haspopup="listbox"
              aria-expanded={ddOpen}
              aria-label={questionText(s.q!, L)}
              onClick={() => { setDdOpen(o => !o); setFilter('') }}
            >
              <span className={draft ? '' : styles.selectPh}>
                {noEm(opts.find(o => o.value === draft)?.label ?? c.selectPh)}
              </span>
            </button>
            {ddOpen && (
              <div className={styles.ddPanel} role="listbox">
                <input
                  autoFocus
                  className={styles.ddSearch}
                  placeholder={c.filter}
                  value={filter}
                  onChange={e => setFilter(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Escape') { setDdOpen(false); return }
                    if (e.key === 'Enter') {
                      const first = opts.filter(o => o.label.toLowerCase().includes(filter.toLowerCase()))[0]
                      if (first) { setDdOpen(false); commit(s, first.value) }
                    }
                  }}
                />
                <div className={styles.ddList}>
                  {opts
                    .filter(o => !filter || o.label.toLowerCase().includes(filter.toLowerCase()))
                    .map(o => (
                      <button
                        key={o.value}
                        type="button"
                        role="option"
                        aria-selected={draft === o.value}
                        className={`${styles.ddItem} ${draft === o.value ? styles.ddItemOn : ''}`}
                        onClick={() => { setDdOpen(false); commit(s, o.value) }}
                      >
                        {noEm(o.label)}
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
          {footer}
        </div>
      )
    }

    if (type === 'radio' || type === 'multiselect') {
      const opts = getOptions(s.q!, phases[s.phase].responses, L)
      const multi = type === 'multiselect'
      const searchable = opts.length > 9
      const shown = searchable && filter
        ? opts.filter(o => o.label.toLowerCase().includes(filter.toLowerCase()))
        : opts
      const sel: string[] = multi ? (Array.isArray(draft) ? draft : []) : []
      const plain = s.q!.id === 'annual_revenue' || s.q!.id === 'budget_range'
      const qNum = STEPS.filter((x, i) => x.phase === s.phase && !isSkipped(x, phases) && i <= STEPS.indexOf(s)).length
      const qTotal = STEPS.filter(x => x.phase === s.phase && !isSkipped(x, phases)).length
      return (
        <div className={styles.composer}>
          {editingHead}
          <div className={styles.cardHead}>
            <span className={styles.chip}>
              {c.phase} {PHASE_ORDER.indexOf(s.phase) + 1} · {qNum}/{qTotal}
            </span>
            <span className={styles.hint}>{multi ? c.pickMany : c.pickOne}<span className={styles.keyHint}>{c.keyHint}</span></span>
          </div>
          {searchable && (
            <input
              className={styles.filterInput}
              placeholder={c.filter}
              value={filter}
              onChange={e => setFilter(e.target.value)}
              ref={el => { inputRef.current = el }}
            />
          )}
          <div className={styles.options} role={multi ? 'group' : 'radiogroup'}>
            {shown.map(o => {
              const on = multi ? sel.includes(o.value) : draft === o.value
              const num = opts.indexOf(o) + 1
              const { title, desc } = splitLabel(o.label, plain)
              return (
                <button
                  key={o.value}
                  type="button"
                  role={multi ? 'checkbox' : 'radio'}
                  aria-checked={on}
                  className={`${styles.option} ${on ? styles.optionOn : ''}`}
                  onClick={() => {
                    if (multi) {
                      setDraft((d: any) => {
                        const cur: string[] = Array.isArray(d) ? d : []
                        return cur.includes(o.value) ? cur.filter(v => v !== o.value) : [...cur, o.value]
                      })
                      setError('')
                    } else {
                      commit(s, o.value)
                    }
                  }}
                >
                  <span className={`${styles.num} ${multi ? styles.numBox : ''}`}>
                    {multi && on ? '✓' : (num <= 9 ? num : '')}
                  </span>
                  <span className={styles.optText}>
                    <span className={styles.optTitle}>{title}</span>
                    {desc && <span className={styles.optDesc}>{desc}</span>}
                  </span>
                </button>
              )
            })}
          </div>
          {multi ? (
            <div className={styles.composerFoot}>
              {error && <span className={styles.err} role="alert">{error}</span>}
              {!error && sel.length > 0 && (
                <span className={styles.hint}>{c.selectedCount(sel.length)}</span>
              )}
              <span className={styles.spacer} />
              {isEdit && (
                <button type="button" className={styles.ghost} onClick={() => setEditKey(null)}>{c.cancel}</button>
              )}
              <button type="button" className={styles.primary} onClick={() => commit(s, sel)}>
                {isEdit ? c.saveEdit : c.next}
              </button>
            </div>
          ) : footer}
        </div>
      )
    }

    // One number per problem. Without problems to list, the question falls back to the text box below.
    const problems = s.key === 'pain_point_hours' ? splitPainPoints(phases[s.phase].responses.pain_points) : []
    if (problems.length > 0) {
      const before = phases[s.phase].responses.pain_point_hours
      return (
        <HoursPerProblem
          key={`${problems.join('\n')}-${isEdit}`}
          problems={problems}
          initial={hoursFieldValues(problems, before, L)}
          earlierText={before && !isHoursPerProblem(before) ? String(before) : undefined}
          locale={L}
          isEdit={isEdit}
          editingHead={editingHead}
          firstInputRef={el => { inputRef.current = el }}
          onSubmit={answer => commit(s, answer)}
          onCancel={() => setEditKey(null)}
        />
      )
    }

    const multiline = type === 'textarea'
    const max = s.kind === 'question' ? s.q!.validation?.maxLength : undefined
    const placeholder = s.kind === 'company' ? c.companyPh
      : s.kind === 'website' ? c.websitePh
      : noEm((L === 'id' ? ID_QUESTION_COPY[s.q!.id]?.placeholder : undefined) ?? s.q!.placeholder ?? c.typeHere)
    const send = () => commit(s, type === 'number' ? (draft === '' ? '' : Number(draft)) : draft)

    const hasContent = String(draft).trim() !== ''
    // AI-console style composer: borderless field on top, action row below
    // (secondary actions left, round arrow send button right).
    return (
      <div className={`${styles.composer} ${multiline ? '' : styles.composerInline}`}>
        {editingHead}
        {multiline ? (
          <textarea
            ref={el => { inputRef.current = el }}
            className={styles.consoleField}
            rows={1}
            placeholder={placeholder}
            value={draft}
            onChange={e => { setDraft(e.target.value); setError('') }}
            onInput={e => {
              const el = e.currentTarget
              el.style.height = 'auto'
              el.style.height = `${Math.min(el.scrollHeight, 140)}px`
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
            }}
          />
        ) : (
          <input
            ref={el => { inputRef.current = el }}
            className={styles.consoleField}
            type={type === 'number' ? 'number' : 'text'}
            inputMode={s.kind === 'website' ? 'url' : undefined}
            min={s.kind === 'question' ? s.q!.validation?.min : undefined}
            max={s.kind === 'question' ? s.q!.validation?.max : undefined}
            placeholder={placeholder}
            value={draft}
            onChange={e => { setDraft(e.target.value); setError('') }}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); send() } }}
          />
        )}
        <div className={styles.consoleRow}>
          <div className={styles.consoleLeft}>
            {isEdit && (
              <button type="button" className={styles.ghost} onClick={() => setEditKey(null)}>{c.cancel}</button>
            )}
            {error && <span className={styles.err} role="alert">{error}</span>}
            {!error && multiline && max && (
              <span className={styles.counterInline}>{String(draft).length}/{max}</span>
            )}
          </div>
          <button
            type="button"
            className={`${styles.sendBtn} ${hasContent ? styles.sendBtnOn : ''}`}
            onClick={send}
            aria-label={isEdit ? c.saveEdit : c.send}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 4v7a4 4 0 0 1-4 4H4" />
              <path d="m9 10-5 5 5 5" />
            </svg>
          </button>
        </div>
      </div>
    )
  }

  // ── side panel ──
  const facts = FACT_KEYS
    .map(k => {
      const st = STEPS.find(x => x.key === k)
      if (!st) return null
      const v = getValue(st)
      if (isEmpty(v)) return null
      let text = display(st)
      if (k === 'primary_objective' && text.length > 80) text = text.slice(0, 77) + '…'
      return { k, label: c.facts[k] ?? k, text }
    })
    .filter(Boolean) as { k: string; label: string; text: string }[]

  const panel = (
    <>
      <div className={styles.panelHead}>
        <span>{c.captured}</span>
        <button type="button" className={styles.sheetClose} onClick={() => setSheetOpen(false)}>{c.close}</button>
      </div>
      <div className={styles.facts}>
        {(companyName || websiteUrl || documentName || spreadsheetName) && (
          <div className={styles.company}>
            <div className={styles.companyName}>{companyName || '-'}</div>
            {websiteUrl && <div className={styles.companySite}>{websiteUrl}</div>}
            {documentName && <div className={styles.companySite}>{documentName}</div>}
            {spreadsheetName && <div className={styles.companySite}>{spreadsheetName}</div>}
          </div>
        )}
        {facts.length === 0 && !companyName && <p className={styles.muted}>{c.nothing}</p>}
        {facts.map(f => (
          <div key={f.k} className={styles.fact}>
            <span className={styles.factLabel}>{f.label}</span>
            <span className={styles.factValue}>{f.text}</span>
          </div>
        ))}
      </div>
      <div className={styles.progressBlock}>
        <div className={styles.panelHead}><span>{c.progress}</span><span>{pct}%</span></div>
        {phaseStats.map((p, i) => {
          const title = (L === 'id' ? ID_PHASE_COPY[p.id]?.title : undefined) ??
            DEEP_DIAGNOSTIC_PHASES.find(x => x.id === p.id)!.title
          const w = p.total ? Math.round((p.answered / p.total) * 100) : 0
          return (
            <div key={p.id} className={styles.phaseRow}>
              <div className={styles.phaseRowTop}>
                <span>{i + 1}. {title}</span>
                <span className={styles.muted}>{p.answered}/{p.total}</span>
              </div>
              <div className={styles.bar}><div className={styles.barFill} style={{ transform: `scaleX(${w / 100})` }} /></div>
            </div>
          )
        })}
      </div>
    </>
  )

  if (!ready) return <div className={styles.loading}><div className={styles.spinner} /></div>

  // ── transcript ──
  const history = STEPS.map((s, i) => ({ s, i })).filter(({ s, i }) => i < cursor && !isSkipped(s, phases))
  const showCurrent = !!current && !editKey
  // One decision at a time: the first question waits until the client has chosen to resume or start fresh.
  const resumeOffered = !!saved && cursor === 0

  // Echo a few captured answers back, e.g. "Country: Indonesia · Industry: Retail."
  const highlights = (only?: PhaseId): string => {
    const parts = FACT_KEYS
      .map(k => {
        const st = STEPS.find(x => x.key === k)
        if (!st || (only && st.phase !== only)) return null
        if (k === 'primary_objective' || isEmpty(getValue(st))) return null
        return `${c.facts[k] ?? k}: ${display(st)}`
      })
      .filter(Boolean)
    return parts.length ? parts.join(' · ') + '.' : ''
  }

  const phaseDivider = (phase: PhaseId, prevPhase: PhaseId | null) => {
    const n = PHASE_ORDER.indexOf(phase) + 1
    const cfg = DEEP_DIAGNOSTIC_PHASES.find(p => p.id === phase)!
    const title = (L === 'id' ? ID_PHASE_COPY[phase]?.title : undefined) ?? cfg.title
    const desc = (L === 'id' ? ID_PHASE_COPY[phase]?.description : undefined) ?? cfg.description
    const prev = prevPhase ? phaseStats.find(p => p.id === prevPhase) : null
    if (prev && prevPhase) {
      // Summary card: muted recap of what was just captured, then the lead line in white.
      const hl = highlights(prevPhase)
      return (
        <div className={styles.botRow} key={`div-${phase}`}>
          <div className={styles.summaryCard}>
            <p className={styles.summaryMuted}>
              {c.phaseDone(PHASE_ORDER.indexOf(prevPhase) + 1, prev.answered, prev.total)}
              {hl ? ` ${hl}` : ''}
            </p>
            <p className={styles.summaryLead}>{c.phase} {n} · {title}: {desc}</p>
          </div>
        </div>
      )
    }
    return (
      <div className={styles.divider} key={`div-${phase}`}>
        <div className={styles.dividerTitle}>{c.phase} {n} · {title}</div>
        <div className={styles.dividerDesc}>{desc}</div>
      </div>
    )
  }

  const rows: React.ReactNode[] = []
  let lastPhase: PhaseId | null = null
  const pushPhaseIfNew = (phase: PhaseId) => {
    if (phase !== lastPhase) {
      rows.push(phaseDivider(phase, lastPhase))
      lastPhase = phase
    }
  }

  const helloWords = c.hello.split(' ')
  const helloText = helloStreaming ? helloWords.slice(0, helloCount).join(' ') : c.hello
  rows.push(
    <div key="hello" className={styles.botRow}>
      <div className={styles.bot} onClick={() => { if (helloStreaming) { setHelloCount(helloWords.length); setHelloStreaming(false) } }}>
        {helloText}
        {helloStreaming && <span className={styles.streamCaret} aria-hidden="true" />}
      </div>
    </div>
  )

  history.forEach(({ s }) => {
    pushPhaseIfNew(s.phase)
    const a = ack(s)
    const helper = stepHelper(s)
    rows.push(
      <div key={`q-${s.key}`} className={styles.botRow}>
        <div className={styles.bot}>
          {stepPrompt(s)}
          {helper && <div className={styles.helper}>{helper}</div>}
        </div>
      </div>
    )
    rows.push(
      <div key={`a-${s.key}`} className={styles.userRow} data-answer={s.key}>
        <button
          type="button"
          className={`${styles.user} ${editKey === s.key ? styles.userEditing : ''}`}
          title={c.edit}
          onClick={() => setEditKey(s.key)}
        >
          {display(s)}
          <span className={styles.editHint}>{c.edit}</span>
        </button>
      </div>
    )
    if (a) rows.push(<div key={`k-${s.key}`} className={styles.botRow}><div className={`${styles.bot} ${styles.botSoft}`}>{a}</div></div>)
  })

  if (showCurrent && current) {
    pushPhaseIfNew(current.phase)
    if (resumeOffered) {
      rows.push(
        <div key="resume" className={styles.botRow}>
          <div className={styles.bot}>
            {c.resumeAsk}
            <div className={styles.inlineActions}>
              <button type="button" className={styles.primary} onClick={handleResume}>{c.resume}</button>
              <button type="button" className={styles.ghost} onClick={handleFresh}>{c.fresh}</button>
            </div>
          </div>
        </div>
      )
    }
    if (resumeOffered) {
      // nothing more until they choose
    } else if (typing) {
      rows.push(
        <div key="typing" className={styles.botRow}>
          <div className={`${styles.bot} ${styles.typing}`} aria-label="…"><i /><i /><i /></div>
        </div>
      )
    } else {
      const helper = stepHelper(current)
      rows.push(
        <div key={`cur-${current.key}`} className={styles.botRow}>
          <div className={styles.bot}>
            {stepPrompt(current)}
            {helper && <div className={styles.helper}>{helper}</div>}
            {isOptionalStep(current) && (
              <div className={styles.inlineActions}>
                <button
                  type="button"
                  className={styles.skipChip}
                  disabled={docBusy}
                  onClick={() => commit(current, current.q?.type === 'multiselect' ? [] : '', true)}
                >
                  {c.skip}
                </button>
              </div>
            )}
          </div>
        </div>
      )
    }
  }

  if (!current && !editKey) {
    rows.push(
      <div key="done" className={styles.botRow}>
        <div className={styles.summaryCard}>
          <p className={styles.summaryMuted}>
            {c.doneSummary(answeredVisible, totalVisible)}
            {highlights() ? ` ${highlights()}` : ''}
          </p>
          <p className={styles.summaryLead}>{c.done}</p>
          <div className={styles.inlineActions}>
            <button type="button" className={styles.primary} onClick={finish}>{c.finish}</button>
          </div>
        </div>
      </div>
    )
  }

  const composerVisible = !helloStreaming && !!activeStep && (editKey || (showCurrent && !typing && !resumeOffered))

  return (
    <div className={`${styles.page} font-manrope`}>
      <header className={styles.top}>
        <div className={styles.topTitle}>{c.title}</div>
        <div className={styles.stepper} aria-label={c.progress}>
          {PHASE_ORDER.map((id, i) => {
            const st = phaseStats[i]
            const done = st.total > 0 && st.answered === st.total
            const active = !!current && current.phase === id
            return (
              <span key={id} className={`${styles.dot} ${done ? styles.dotDone : ''} ${active ? styles.dotActive : ''}`}>
                {i + 1}
              </span>
            )
          })}
        </div>
        <div className={styles.topRight}>
          <button type="button" className={styles.summaryBtn} onClick={() => setSheetOpen(true)}>{c.summary}</button>
          <select
            className={styles.lang}
            aria-label={c.langLabel}
            value={locale}
            onChange={e => setLocale(e.target.value as Locale)}
          >
            <option value="en">EN</option>
            <option value="id">ID</option>
          </select>
        </div>
      </header>

      <div className={styles.body}>
        <section className={styles.chat}>
          <div className={styles.scroll}>
            <div className={styles.thread}>
              {helloStreaming ? rows.slice(0, 1) : rows}
              <div ref={endRef} className={styles.endAnchor} />
            </div>
          </div>
          {composerVisible && (
            <div className={styles.composerWrap}>
              {renderComposer()}
              <div className={styles.aetherRow}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={asset('/Aivory_Aether_white.svg')} alt="Aivory Aether" className={styles.aetherMark} />
              </div>
            </div>
          )}
        </section>

        <button
          type="button"
          tabIndex={-1}
          aria-hidden="true"
          className={`${styles.scrim} ${sheetOpen ? styles.scrimOpen : ''}`}
          onClick={() => setSheetOpen(false)}
        />
        <aside className={`${styles.panel} ${sheetOpen ? styles.panelOpen : ''}`}>{panel}</aside>
      </div>
    </div>
  )
}

/**
 * Answers in the Deep Diagnostic that cannot all be true at once.
 *
 * Every score comes from what the user said about themselves, and nothing
 * checks it. This looks only at the answers already given and flags pairs that
 * disagree ("fully centralized" data that is captured as WhatsApp photos), so
 * the user can fix a slip and the report can say which claims are shaky.
 *
 * Pure and deterministic: no LLM, no data from outside the form. It never
 * changes a score or a figure; it only produces findings. The wording is
 * deliberately neutral ("worth checking"): two answers disagreeing is a
 * question for the owner, not an accusation.
 *
 * Option strings are matched literally against constants/deepDiagnosticQuestions.ts
 * (the same convention the scorer uses), so renaming an option there needs the
 * rule here updated; lib/diagnosticContradictions.test.ts pins each one.
 */

export type ContradictionKind = 'conflict' | 'check'

export interface Contradiction {
  id: string
  /** conflict: the two answers cannot both be right. check: unusual together, worth a second look. */
  kind: ContradictionKind
  /** The question ids involved, so the UI can point back to them. */
  questions: string[]
  en: string
  id_: string
}

type Answers = Record<string, unknown>

function has(answer: unknown, needle: string): boolean {
  if (!answer) return false
  if (typeof answer === 'string') return answer.includes(needle)
  if (Array.isArray(answer)) return answer.some(v => typeof v === 'string' && v.includes(needle))
  return false
}

function list(answer: unknown): string[] {
  if (Array.isArray(answer)) return answer.filter((v): v is string => typeof v === 'string')
  return typeof answer === 'string' && answer ? [answer] : []
}

/** "25-50%", "10–25%", "90%+" → [low, high]; null when it is not a percentage band. */
function band(answer: unknown): [number, number] | null {
  if (typeof answer !== 'string') return null
  const norm = answer.replace(/[–—]/g, '-')
  const range = norm.match(/(\d+)\s*-\s*(\d+)\s*%/)
  if (range) return [Number(range[1]), Number(range[2])]
  const plus = norm.match(/(\d+)\s*%\s*\+/)
  if (plus) return [Number(plus[1]), 100]
  return null
}

const FULLY_CENTRAL = 'Fully centralized'
const NO_CENTRAL = 'No centralization'
const CAPTURE_CHAT = 'photographed and sent via WhatsApp'
const CAPTURE_MEMORY = 'relies on memory'
const CAPTURE_PAPER = 'Written on paper'
const INFRA_SHEETS = 'Spreadsheets / manual files'
const INFRA_DB = 'Databases'
const INFRA_WAREHOUSE = 'Data warehouse or data lake'
const INFRA_PLATFORM = 'Modern data platform'

type Rule = (a: Answers) => Contradiction | null

const RULES: Rule[] = [
  // Data
  a =>
    has(a.data_centralization, FULLY_CENTRAL) && (has(a.data_capture_method, CAPTURE_CHAT) || has(a.data_capture_method, CAPTURE_MEMORY))
      ? {
          id: 'central_vs_capture',
          kind: 'conflict',
          questions: ['data_centralization', 'data_capture_method'],
          en: 'You said your data is fully centralized, but also that it is captured as photos sent over chat or kept in memory. Data that never reaches a system cannot be centralized.',
          id_: 'Anda menjawab data sudah terpusat penuh, tetapi juga dicatat lewat foto yang dikirim di chat atau hanya diingat. Data yang tidak pernah masuk ke sistem tidak bisa terpusat.',
        }
      : null,

  a => {
    const infra = list(a.data_infrastructure)
    const onlySheets = infra.length > 0 && infra.every(v => v.includes(INFRA_SHEETS))
    return has(a.data_centralization, FULLY_CENTRAL) && onlySheets
      ? {
          id: 'central_vs_sheets',
          kind: 'conflict',
          questions: ['data_centralization', 'data_infrastructure'],
          en: 'You said your data is fully centralized in a warehouse or lake, but your only data infrastructure is spreadsheets.',
          id_: 'Anda menjawab data terpusat penuh di data warehouse atau lake, tetapi satu-satunya infrastruktur data Anda adalah spreadsheet.',
        }
      : null
  },

  a =>
    has(a.data_centralization, NO_CENTRAL) && (has(a.data_infrastructure, INFRA_WAREHOUSE) || has(a.data_infrastructure, INFRA_PLATFORM))
      ? {
          id: 'nocentral_vs_platform',
          kind: 'conflict',
          questions: ['data_centralization', 'data_infrastructure'],
          en: 'You said there is no data centralization, yet you listed a data warehouse, lake or modern data platform.',
          id_: 'Anda menjawab tidak ada pemusatan data, tetapi Anda mencantumkan data warehouse, lake, atau platform data modern.',
        }
      : null,

  a =>
    has(a.data_quality, 'High quality') && (has(a.data_capture_method, CAPTURE_CHAT) || has(a.data_capture_method, CAPTURE_MEMORY) || has(a.data_capture_method, CAPTURE_PAPER))
      ? {
          id: 'quality_vs_capture',
          kind: 'check',
          questions: ['data_quality', 'data_capture_method'],
          en: 'You rated data quality as high and clean, but some of it is captured on paper, as chat photos or from memory. Manual capture usually leaves gaps and inconsistencies.',
          id_: 'Anda menilai kualitas data tinggi dan bersih, tetapi sebagian dicatat di kertas, lewat foto chat, atau dari ingatan. Pencatatan manual biasanya meninggalkan celah dan ketidakkonsistenan.',
        }
      : null,

  // Process
  a =>
    has(a.workflow_standardization, 'Fully standardized') && has(a.process_documentation, '0-25%')
      ? {
          id: 'standardized_vs_documented',
          kind: 'conflict',
          questions: ['workflow_standardization', 'process_documentation'],
          en: 'You said your workflows are fully standardized with clear procedures, but only 0-25% of key processes are documented.',
          id_: 'Anda menjawab alur kerja terstandar penuh dengan prosedur jelas, tetapi hanya 0-25% proses utama yang terdokumentasi.',
        }
      : null,

  a =>
    has(a.process_ownership, 'Clear owners with documented accountability') && has(a.process_documentation, '0-25%')
      ? {
          id: 'ownership_vs_documented',
          kind: 'check',
          questions: ['process_ownership', 'process_documentation'],
          en: 'You said process owners have documented accountability, but only 0-25% of key processes are documented.',
          id_: 'Anda menjawab pemilik proses punya akuntabilitas yang terdokumentasi, tetapi hanya 0-25% proses utama yang terdokumentasi.',
        }
      : null,

  a =>
    has(a.system_integration, 'Fully integrated') && has(a.automation_current, '0-10%')
      ? {
          id: 'integrated_vs_automation',
          kind: 'conflict',
          questions: ['system_integration', 'automation_current'],
          en: 'You said your systems are fully integrated with APIs and automation, but only 0-10% of processes are automated.',
          id_: 'Anda menjawab sistem terintegrasi penuh dengan API dan otomasi, tetapi hanya 0-10% proses yang otomatis.',
        }
      : null,

  a =>
    has(a.system_integration, 'No integration') && (band(a.automation_current)?.[0] ?? 0) >= 50
      ? {
          id: 'nointegration_vs_automation',
          kind: 'conflict',
          questions: ['system_integration', 'automation_current'],
          en: 'You said your systems have no integration, but more than half of your processes are automated.',
          id_: 'Anda menjawab sistem tidak terintegrasi, tetapi lebih dari separuh proses sudah otomatis.',
        }
      : null,

  a => {
    const current = band(a.automation_current)
    const target = band(a.target_automation)
    return current && target && target[1] <= current[0]
      ? {
          id: 'target_below_current',
          kind: 'conflict',
          questions: ['automation_current', 'target_automation'],
          en: 'Your 12-month automation target is lower than the level you say you have today.',
          id_: 'Target otomasi 12 bulan Anda lebih rendah dari tingkat otomasi yang Anda sebut sudah ada sekarang.',
        }
      : null
  },

  a =>
    (band(a.automation_current)?.[0] ?? 0) >= 75 && (has(a.manual_hours_per_person, 'Over 20') || has(a.manual_hours_per_person, '10-20'))
      ? {
          id: 'automated_vs_manual_hours',
          kind: 'check',
          questions: ['automation_current', 'manual_hours_per_person'],
          en: 'You said 75-100% of processes are automated, yet one person spends 10 or more hours a week on repetitive manual tasks.',
          id_: 'Anda menjawab 75-100% proses sudah otomatis, tetapi satu orang menghabiskan 10 jam atau lebih per minggu untuk tugas manual berulang.',
        }
      : null,

  a =>
    has(a.estimate_basis, 'Formal time-tracking') && (has(a.manual_hours_per_person, 'Not sure') || has(a.fte_count, 'Not sure'))
      ? {
          id: 'tracked_vs_not_sure',
          kind: 'conflict',
          questions: ['estimate_basis', 'manual_hours_per_person', 'fte_count'],
          en: 'You said the workload estimates come from a formal time-tracking system, but you answered "Not sure" on the hours or the team size.',
          id_: 'Anda menjawab estimasi beban kerja berasal dari sistem pelacakan waktu formal, tetapi menjawab "Tidak yakin" pada jam kerja atau ukuran tim.',
        }
      : null,

  // Size
  a =>
    (has(a.company_size, 'Solo') || has(a.company_size, 'Micro')) && (has(a.fte_count, 'Over 200') || has(a.fte_count, '51-200'))
      ? {
          id: 'size_vs_fte',
          kind: 'conflict',
          questions: ['company_size', 'fte_count'],
          en: 'Your company size is up to 10 people, but you said more than 50 full-time employees are in scope for automation.',
          id_: 'Ukuran perusahaan Anda sampai 10 orang, tetapi Anda menyebut lebih dari 50 karyawan penuh waktu masuk cakupan otomasi.',
        }
      : null,

  // Money and leadership
  a =>
    has(a.budget_allocated, 'No budget currently') && typeof a.budget_range === 'string' && a.budget_range !== '' && !has(a.budget_range, 'Not applicable')
      ? {
          id: 'nobudget_vs_range',
          kind: 'conflict',
          questions: ['budget_allocated', 'budget_range'],
          en: 'You said there is no budget currently, but you also gave a budget range.',
          id_: 'Anda menjawab saat ini belum ada anggaran, tetapi Anda juga mengisi rentang anggaran.',
        }
      : null,

  a =>
    has(a.budget_allocated, 'Yes, with specific allocation') && has(a.budget_range, 'Not applicable')
      ? {
          id: 'budget_vs_notapplicable',
          kind: 'check',
          questions: ['budget_allocated', 'budget_range'],
          en: 'You said there is a specific budget allocation, but the budget range is "Not applicable".',
          id_: 'Anda menjawab ada alokasi anggaran khusus, tetapi rentang anggarannya "Tidak berlaku".',
        }
      : null,

  a =>
    has(a.leadership_alignment, 'Fully aligned') && has(a.change_readiness, 'Resistant')
      ? {
          id: 'leadership_vs_resistance',
          kind: 'conflict',
          questions: ['leadership_alignment', 'change_readiness'],
          en: 'You said leadership is fully aligned and championing the change, but the organization is resistant to change.',
          id_: 'Anda menjawab pimpinan sepenuhnya sejalan dan mendorong perubahan, tetapi organisasi menolak perubahan.',
        }
      : null,

  a =>
    has(a.risk_tolerance, 'High') && has(a.change_readiness, 'Resistant')
      ? {
          id: 'risk_vs_resistance',
          kind: 'check',
          questions: ['risk_tolerance', 'change_readiness'],
          en: 'You said the organization has a high risk tolerance and likes to experiment, but also that it resists change.',
          id_: 'Anda menjawab organisasi punya toleransi risiko tinggi dan suka bereksperimen, tetapi juga menolak perubahan.',
        }
      : null,

  // Governance
  a =>
    has(a.ai_governance, 'Formal AI governance') && has(a.ai_data_privacy, 'No formal data privacy policy')
      ? {
          id: 'governance_vs_privacy',
          kind: 'conflict',
          questions: ['ai_governance', 'ai_data_privacy'],
          en: 'You said you have formal AI governance, but also that you have no formal data privacy policy.',
          id_: 'Anda menjawab sudah ada tata kelola AI formal, tetapi juga belum punya kebijakan privasi data formal.',
        }
      : null,

  a => {
    const picked = list(a.compliance_requirements)
    return picked.some(v => v === 'None') && picked.some(v => v !== 'None')
      ? {
          id: 'compliance_none_and_more',
          kind: 'conflict',
          questions: ['compliance_requirements'],
          en: 'You selected "None" for compliance requirements together with other requirements.',
          id_: 'Anda memilih "Tidak ada" untuk persyaratan kepatuhan bersamaan dengan persyaratan lain.',
        }
      : null
  },

  // Opportunity
  a =>
    has(a.internal_capability, 'No technical team') && has(a.preferred_approach, 'Build in-house')
      ? {
          id: 'notech_vs_inhouse',
          kind: 'check',
          questions: ['internal_capability', 'preferred_approach'],
          en: 'You have no technical team, but your preferred approach is to build in-house.',
          id_: 'Anda tidak punya tim teknis, tetapi pendekatan yang Anda pilih adalah membangun sendiri.',
        }
      : null,

  a =>
    has(a.prior_ai_attempts, 'No — this is our first attempt') && has(a.automation_current, '75-100%')
      ? {
          id: 'first_attempt_vs_automation',
          kind: 'check',
          questions: ['prior_ai_attempts', 'automation_current'],
          en: 'This is your first attempt at automation, yet you say 75-100% of your processes are already automated.',
          id_: 'Ini percobaan pertama Anda dengan otomasi, tetapi Anda menyebut 75-100% proses sudah otomatis.',
        }
      : null,
]

/** The contradictions found in a set of answers, conflicts first, in a stable order. */
export function detectContradictions(answers: Answers | null | undefined): Contradiction[] {
  if (!answers) return []
  const found: Contradiction[] = []
  for (const rule of RULES) {
    const hit = rule(answers)
    if (hit) found.push(hit)
  }
  return found.sort((x, y) => (x.kind === y.kind ? 0 : x.kind === 'conflict' ? -1 : 1))
}

export function contradictionText(c: Contradiction, locale: 'en' | 'id'): string {
  return locale === 'id' ? c.id_ : c.en
}

/**
 * TypeScript interfaces for the Diagnostics v1 feature
 */

import type { Contradiction } from '@/lib/diagnosticContradictions'
import type { FigureOriginItem } from '@/lib/figureOrigins'
import type { SpreadsheetQuality } from '@/lib/spreadsheetQuality'
import type { EvidenceGap } from '@/lib/evidenceGaps'
import type { ProcessArea, ProcessId } from '@/lib/processLibrary'

export interface DiagnosticField {
  id: string
  label: string
  type: 'text' | 'textarea' | 'select' | 'multiselect'
  placeholder?: string
  options?: string[]
  required?: boolean
  helperText?: string
}

export interface DiagnosticPhaseConfig {
  phase: 'A' | 'B' | 'C' | 'D'
  title: string
  description: string
  fields: DiagnosticField[]
}

export interface BusinessContext {
  industry: string
  revenueModel: string
  channels: string[]
  tools: string
}

export interface OperationalPainPoints {
  timeWaste: string
  manualProcesses: string
  delays: string
}

export interface DataReadiness {
  hasCRM: string
  crmName: string
  structuredData: string
  dataDescription: string
  hasAPIs: string
  integrations: string
}

export interface StrategicGoals {
  primaryGoal: string
  kpis: string
  timeline: string
}

export interface DiagnosticData {
  business: BusinessContext
  operations: OperationalPainPoints
  dataReadiness: DataReadiness
  objectives: StrategicGoals
}

export interface DiagnosticResult {
  data: DiagnosticData
  score: number
  maturityLevel: string
  timestamp: string
}

/**
 * Sample data generator for v1
 */
export function getSampleDiagnosticResult(): DiagnosticResult {
  return {
    data: {
      business: {
        industry: 'E-commerce',
        revenueModel: 'Subscription',
        channels: ['Website', 'Mobile App'],
        tools: 'Shopify, Stripe, Mailchimp'
      },
      operations: {
        timeWaste: 'Manual data entry and report generation',
        manualProcesses: 'Customer onboarding, Invoice processing',
        delays: 'Approval workflows, Data synchronization'
      },
      dataReadiness: {
        hasCRM: 'Yes',
        crmName: 'Salesforce',
        structuredData: 'Yes',
        dataDescription: 'Customer data in CRM, transaction data in database',
        hasAPIs: 'Yes',
        integrations: 'Salesforce API, Stripe API, Shopify API'
      },
      objectives: {
        primaryGoal: 'Automate customer onboarding and reduce manual data entry',
        kpis: 'Onboarding time, Data accuracy, Customer satisfaction',
        timeline: '3-6 months'
      }
    },
    score: 75,
    maturityLevel: 'Developing',
    timestamp: new Date().toISOString()
  }
}

/**
 * Phase configurations for form rendering
 */
export const DIAGNOSTIC_PHASES: DiagnosticPhaseConfig[] = [
  {
    phase: 'A',
    title: 'Business Context',
    description: 'Tell us about your business model and current tools',
    fields: [
      {
        id: 'industry',
        label: 'Industry',
        type: 'select',
        options: ['E-commerce', 'SaaS', 'Healthcare', 'Finance', 'Manufacturing', 'Other'],
        required: true
      },
      {
        id: 'revenueModel',
        label: 'Revenue Model',
        type: 'select',
        options: ['Subscription', 'Transaction-based', 'Service-based', 'Product sales', 'Mixed'],
        required: true
      },
      {
        id: 'channels',
        label: 'Sales/Service Channels',
        type: 'multiselect',
        options: ['Website', 'Mobile App', 'Physical Store', 'Phone', 'Email', 'Social Media'],
        helperText: 'Select all that apply'
      },
      {
        id: 'tools',
        label: 'Current Tools & Platforms',
        type: 'textarea',
        placeholder: 'List your main tools (CRM, payment processor, etc.)',
        helperText: 'Comma-separated list'
      }
    ]
  },
  {
    phase: 'B',
    title: 'Operational Pain Points',
    description: 'Identify where time and resources are being wasted',
    fields: [
      {
        id: 'timeWaste',
        label: 'Biggest Time Wasters',
        type: 'textarea',
        placeholder: 'Describe manual tasks that consume the most time',
        required: true
      },
      {
        id: 'manualProcesses',
        label: 'Manual Processes',
        type: 'textarea',
        placeholder: 'List processes that require manual intervention',
        helperText: 'One per line'
      },
      {
        id: 'delays',
        label: 'Common Delays',
        type: 'textarea',
        placeholder: 'What causes delays in your operations?',
        helperText: 'One per line'
      }
    ]
  },
  {
    phase: 'C',
    title: 'Data & Automation Readiness',
    description: 'Assess your current data infrastructure and integration capabilities',
    fields: [
      {
        id: 'hasCRM',
        label: 'Do you use a CRM?',
        type: 'select',
        options: ['Yes', 'No'],
        required: true
      },
      {
        id: 'crmName',
        label: 'CRM Name',
        type: 'text',
        placeholder: 'e.g., Salesforce, HubSpot',
        helperText: 'Only if you answered Yes above'
      },
      {
        id: 'structuredData',
        label: 'Is your data structured and accessible?',
        type: 'select',
        options: ['Yes', 'Partially', 'No'],
        required: true
      },
      {
        id: 'dataDescription',
        label: 'Data Description',
        type: 'textarea',
        placeholder: 'Describe where your data lives and how it\'s organised'
      },
      {
        id: 'hasAPIs',
        label: 'Do your tools have APIs?',
        type: 'select',
        options: ['Yes', 'Some', 'No', 'Not sure'],
        required: true
      },
      {
        id: 'integrations',
        label: 'Existing Integrations',
        type: 'textarea',
        placeholder: 'List any existing integrations or APIs you use',
        helperText: 'One per line'
      }
    ]
  },
  {
    phase: 'D',
    title: 'Strategic Goals',
    description: 'Define what you want to achieve with AI automation',
    fields: [
      {
        id: 'primaryGoal',
        label: 'Primary Goal',
        type: 'textarea',
        placeholder: 'What is your main objective for AI automation?',
        required: true
      },
      {
        id: 'kpis',
        label: 'Key Performance Indicators',
        type: 'textarea',
        placeholder: 'How will you measure success?',
        helperText: 'One per line'
      },
      {
        id: 'timeline',
        label: 'Timeline',
        type: 'select',
        options: ['1-3 months', '3-6 months', '6-12 months', '12+ months'],
        required: true
      }
    ]
  }
]

/**
 * API Request/Response Types for VPS Bridge Integration
 */

export interface DiagnosticRequest {
  organization_id: string
  diagnostic_data: DiagnosticData
}

export interface DiagnosticResponse {
  diagnostic_id: string
  ai_readiness_score: number
  maturity_level: 'Initial' | 'Developing' | 'Defined' | 'Managed' | 'Optimising'
  primary_constraints: string[]
  timestamp: string
}


// ============================================================================
// Deep Diagnostic Result Page — DiagnosticContext types (v2)
// ============================================================================

export type DimensionKey = 'strategy' | 'data' | 'process' | 'people' | 'governance' | 'security'
export type MaturityLevel = 'Nascent' | 'Initiating' | 'Developing' | 'Defined' | 'Optimising'
export type OpportunityQuadrant = 'quick_win' | 'major_project' | 'fill_in' | 'thankless_task'

export interface ROIProjection {
  /** Monetary savings stored in the user's selected local currency (never hardcoded IDR) */
  annualLaborSavingsLocal: number | null
  annualProcessSavingsLocal: number | null
  totalAnnualSavingsLocal: number | null
  costOfInaction90DaysLocal: number | null
  /** Raw USD values — used for formula verification and audit logging (Bug 3 fix) */
  totalAnnualSavingsUSD: number | null
  hoursReclaimedPerYear: number | null
  paybackMonths: number | null
  /**
   * Adaptive ROI window (years, 3–7). Every "N-Year ROI/NPV" label in the
   * report and PDF must read this rather than hard-coding 3: the window
   * follows the case (first whole year after net break-even, +1 headroom),
   * so a programme that pays back in year 4 no longer reports a negative
   * ROI purely because the window was frozen at 3 years.
   * Optional: contexts stored before 2026-08-26 do not carry it — fall back to 3.
   */
  roiHorizonYears?: number
  /** Net break-even in years (year 1 carries no ongoing cost). */
  netBreakEvenYears?: number | null
  /** ROI over `roiHorizonYears`, BEFORE ongoing running costs (%). */
  horizonROIPercent?: number | null
  /** Cumulative gross savings over `roiHorizonYears` (USD / local). */
  cumulativeSavingsHorizonUSD?: number | null
  cumulativeSavingsHorizonLocal?: number | null
  /** @deprecated Legacy name for `horizonROIPercent` — same value, window is `roiHorizonYears`, not necessarily 3. */
  threeYearROIPercent: number | null
  hasEnoughDataForProjection: boolean
  confidenceLevel: 'high' | 'medium' | 'low'
  missingInputs: string[]
  /**
   * What `assumedBudgetMidpoint*` (the investment every payback/ROI/NPV figure
   * uses) represents. 'required' (since 2026-10-10): the estimated cost of the
   * recommended scope with Aivory — see `requiredInvestment`. 'stated_budget':
   * the user's whole budget, the older behaviour (and still the fallback).
   * Absent on older contexts → 'stated_budget'.
   */
  investmentBasis?: 'required' | 'stated_budget'
  /** The budget the user entered, kept separate from the investment used. */
  statedBudgetUSD?: number | null
  statedBudgetLocal?: number | null
  /** Breakdown of the required investment (USD); present when basis is 'required'. */
  requiredInvestment?: RequiredInvestment | null
  /** True when the stated automation target is at or below current
   *  automation — no incremental gap, so no savings are projected. Distinct
   *  from missing inputs: every input was given, there is just nothing to
   *  close. Absent on contexts stored before 2026-10-10. */
  noAutomationGap?: boolean
  /**
   * Capacity value (cost avoidance) — the extra manual hours that expected
   * volume growth would add, times the share automation absorbs, times a 50%
   * realization discount. Reported on its own line, NEVER added to the
   * headline savings/ROI tiles. Null when no growth was given.
   */
  capacityGrowthPct?: number | null
  capacityRealizationFactor?: number
  capacityAvoidedHoursPerYear?: number | null
  capacityAvoidanceUSD?: number | null
  capacityAvoidanceLocal?: number | null
  /** Horizon ROI with the capacity value added to annual savings (gross, same window as the ROI tile). */
  horizonROIWithCapacityPercent?: number | null
  /**
   * Transparency fields (methodology fix): the explicit assumptions behind the
   * savings and ROI numbers so users can see how figures were derived.
   */
  /** Hourly labor rate (USD) applied to reclaimed hours. */
  assumedHourlyRateUSD: number | null
  /** Hourly labor rate in the user's selected local currency. */
  assumedHourlyRateLocal: number | null
  /** Budget midpoint (USD) used as the investment base for payback & 3-year ROI. */
  assumedBudgetMidpointUSD: number | null
  /** Budget midpoint in the user's selected local currency. */
  assumedBudgetMidpointLocal: number | null
  /** Efficiency factor applied to reclaimed-hours savings (0–1). */
  efficiencyFactor: number
  /** Whether the small-team opportunity-cost rate adjustment was applied. */
  smallTeamRateApplied: boolean
  /** Where the hourly rate came from: the user's own figure or a market benchmark. */
  hourlyRateSource?: 'user' | 'benchmark'
  /** 'net' when the headline Payback / ROI already deduct the running cost (transformation cost model). */
  headlineBasis?: 'net' | 'gross'
  /** Payback and ROI before running costs, kept when the headline is net. */
  grossPaybackMonths?: number | null
  grossHorizonROIPercent?: number | null
  /** The user typed an hourly cost that looked out of range (e.g. a monthly salary), so the benchmark was used. */
  hourlyCostRejected?: boolean
  /** USD→local FX rate applied to the *Local fields (live quote when available). */
  fxRateUsed?: number
  /** Human label for when the FX rate was sourced (e.g. "18 Jul 2026 (live)"). */
  fxAsOf?: string
  /** Indonesian-locale rendering of fxAsOf (e.g. "18 Jul 2026 (live)" with Indonesian month). */
  fxAsOfId?: string
  /** Which wage benchmark backs assumedHourlyRate* (e.g. "DKI Jakarta minimum wage (UMP) 2026", "EU average labour cost (Eurostat estimate)", "US industry benchmark") — keyed off currency, not locale. */
  rateBenchmarkLabel?: string
  /** Indonesian-locale rendering of rateBenchmarkLabel. */
  rateBenchmarkLabelId?: string
  /** Assumed annual ongoing cost as a fraction of the initial investment. */
  ongoingCostRate?: number
  /** First year the ongoing cost is charged (year 1 is covered by the implementation budget). */
  ongoingCostStartYear?: number
  /** Annual ongoing run cost (licenses/maintenance/support), USD and local. */
  annualOngoingCostUSD?: number | null
  annualOngoingCostLocal?: number | null
  /** Net annual savings after ongoing cost, USD and local. */
  netAnnualSavingsUSD?: number | null
  netAnnualSavingsLocal?: number | null
  /** Payback on net savings (months). */
  netPaybackMonths?: number | null
  /** ROI over `roiHorizonYears` computed on net savings, after ongoing cost (%). */
  netHorizonROIPercent?: number | null
  /** Conservative / base / optimistic net ROI range over `roiHorizonYears` (%). */
  scenarioHorizonROI?: { low: number | null; base: number | null; high: number | null }
  /** NPV (USD) at the low / base / high efficiency scenarios, same window and cash profile as the ROI range. */
  scenarioHorizonNPV?: { low: number | null; base: number | null; high: number | null }
  scenarioHorizonNPVLocal?: { low: number | null; base: number | null; high: number | null }
  /** @deprecated Legacy name for `netHorizonROIPercent` — same value. */
  netThreeYearROIPercent?: number | null
  /** @deprecated Legacy name for `scenarioHorizonROI` — same value. */
  scenarioThreeYearROI?: { low: number | null; base: number | null; high: number | null }
  /** Annual discount rate used for NPV. */
  discountRate?: number
  /** Net present value of the horizon's net cash flows minus investment (USD, local). */
  npvHorizonUSD?: number | null
  npvHorizonLocal?: number | null
  /** @deprecated Legacy names for `npvHorizon*` — same values. */
  npv3YearUSD?: number | null
  npv3YearLocal?: number | null
  /** @deprecated Use annualLaborSavingsLocal — kept for backward compat with stored contexts */
  annualLaborSavingsIDR?: number | null
  /** @deprecated Use annualProcessSavingsLocal — kept for backward compat with stored contexts */
  annualProcessSavingsIDR?: number | null
  /** @deprecated Use totalAnnualSavingsLocal — kept for backward compat with stored contexts */
  totalAnnualSavingsIDR?: number | null
  /** @deprecated Use costOfInaction90DaysLocal — kept for backward compat with stored contexts */
  costOfInaction90DaysIDR?: number | null
}

/**
 * Phase E1.2 — score traceability. A single answer's contribution to a
 * dimension score, expressed as a direction (did this answer push the
 * dimension up or down relative to the midpoint of what that question could
 * contribute) rather than a raw delta, so the UI/PDF can render "↑ raised" /
 * "↓ lowered" without re-deriving scoring internals.
 */
export interface ScoreDriverItem {
  /** Raw diagnostic answer key this driver was derived from, e.g. 'data_quality'. */
  answerKey: string
  /** Human-readable sentence describing the answer's effect on this dimension. */
  label: string
  direction: 'raised' | 'lowered'
  /** Points this answer actually contributed toward the dimension (read-only, derived). */
  points: number
  /** Max points this question could have contributed to the dimension. */
  maxPoints: number
}

/** Top 2-3 answers that most moved each dimension, keyed by dimension. */
export type ScoreDrivers = Record<DimensionKey, ScoreDriverItem[]>

export interface DimensionScores {
  strategy: number
  data: number
  process: number
  people: number
  governance: number
  security: number
  composite: number
  maturityLevel: MaturityLevel
  weakestDimension: DimensionKey
  strongestDimension: DimensionKey
}

/**
 * Phase E1.3 — assessment history / delta. The minimal snapshot stored per
 * save into the append-only dashboard.diagnostic_history table (NOT the full
 * DiagnosticContext — see migrations/dashboard-storage.sql). Just enough for
 * the result page's delta chip + sparkline.
 */
export interface DiagnosticHistorySnapshot {
  composite: number
  maturityLevel: MaturityLevel
  dimensions: Record<DimensionKey, number>
}

/** One row as returned by GET /api/storage/history, newest first. */
export interface DiagnosticHistoryEntry {
  data: DiagnosticHistorySnapshot
  createdAt: string
}

export interface RiskFlag {
  id: string
  risk: string
  severity: 'HIGH' | 'MEDIUM' | 'LOW'
  source: string
  detected: boolean
}

/** One audience's slice of a capability-building opportunity — who, on what, with which tools. */
export interface OpportunityTrainingTrack {
  /** Short, topic-first label — rendered as "{headline} for {audience}" so the training subject leads, not who attends. */
  headline: string
  audience: string
  /** Supporting topics beyond the headline. */
  topics: string[]
  tools: string[]
}

export interface RankedOpportunity {
  id: string
  title: string
  impact: number
  effort: number
  quadrant: OpportunityQuadrant
  timeToValueWeeks: number
  /** Estimated savings in the user's selected local currency (currency-neutral). */
  estimatedSavingsLocal: number | null
  projectedROINote: string
  prerequisites: string[]
  dataReadiness: 'ready' | 'needs_prep' | 'not_ready'
  complexity: 'low' | 'medium' | 'high'
  /** @deprecated Use estimatedSavingsLocal — kept for backward compat with stored contexts */
  estimatedSavingsIDR?: number | null
  /** Only present on capability-building/training opportunities. */
  trainingTracks?: OpportunityTrainingTrack[]
  /** The specific Aivory agent product that delivers this opportunity, if any. */
  recommendedAgent?: {
    title: string
    /** What the agent actually does — shown so "deploy X" isn't just a bare name. */
    description: string
    /** Systems/channels it connects to for this opportunity (e.g. CRM, ERP, Slack). */
    integrations: string[]
  } | null
  // ── Process engine only (ADR-027); absent on opportunities from the original engine ──
  processId?: ProcessId
  area?: ProcessArea
  /** The client's own words that led to this recommendation. */
  evidence?: { source: 'pain_points' | 'manual_processes'; quote: string }[]
  /** Team hours per week this process takes today; null when the client did not say. */
  hoursPerWeek?: number | null
  hoursBasis?: HoursBasis
  /** Hours of the client's own team to set it up; replaces the per-complexity default. */
  setupHours?: number
}

/**
 * stated: the client's own number. stated_scaled: their numbers add up to more than the team's total, so they were
 * reduced proportionally. split_estimate: no hours given at all, the total is divided by impact. unknown: hours were
 * given for other processes but not this one.
 */
export type HoursBasis = 'stated' | 'stated_scaled' | 'split_estimate' | 'unknown'

/**
 * A single "Room for Improvement" item — what should be improved, why it matters
 * operationally, and a concrete before → after picture. Feeds the AI System Blueprint.
 */
export interface ImprovementItem {
  id: string
  /** Dimension or area this improvement targets. */
  area: string
  /** Short title of the improvement. */
  title: string
  /** Priority derived from severity / score gap. */
  priority: 'high' | 'medium' | 'low'
  /** What is wrong / suboptimal today. */
  currentState: string
  /** Concrete action(s) recommended to close the gap. */
  recommendedAction: string
  /** How fixing this affects day-to-day operations. */
  operationalImpact: string
  /** Operational picture before the improvement. */
  before: string
  /** Operational picture after the improvement. */
  after: string
}

export interface DiagnosticContext {
  company: string
  /**
   * Answer pairs that cannot both be true (lib/diagnosticContradictions.ts), found at
   * submission time. Findings only: never changes a score or figure. Absent on contexts
   * stored before this shipped; consumers treat missing as "none found".
   */
  contradictions?: Contradiction[]
  /**
   * Where each input behind the numbers comes from: the user's own answers, a document or
   * website, or an assumption Aivory filled in (lib/figureOrigins.ts). Findings only. Absent on
   * contexts stored before this shipped; consumers treat missing as "not shown".
   */
  figureOrigins?: FigureOriginItem[]
  /**
   * Data-quality metrics of a spreadsheet the user attached (lib/spreadsheetQuality.ts). Finding only: no score or
   * figure uses it. Absent when nothing was attached, and on reports saved before this existed.
   */
  dataQuality?: SpreadsheetQuality
  /**
   * What evidence is still missing behind the figures, and what to provide (lib/evidenceGaps.ts). Findings only.
   * Absent on reports saved before this existed.
   */
  evidenceGaps?: EvidenceGap[]
  /** Present when team size was not given: ROI, NPV and payback are withheld and this range is shown instead. */
  teamSizeNeeded?: TeamSizeNeeded
  /** ISO currency code selected by the user (e.g. 'IDR', 'USD') */
  currency?: string
  submittedAt: string
  quantitative: {
    ticketVolumePerDay: number | null
    ahtCurrentMinutes: number | null
    ahtTargetMinutes: number | null
    costCurrentPerTicket: number | null
    costTargetPerTicket: number | null
    totalManualHoursWeekly: number | null
    /** Hours per person per week as answered (the new per-person question); null for answers saved as a team total. */
    manualHoursPerPersonWeekly?: number | null
    /** How many people the per-person hours were multiplied by, and where that number came from. */
    teamSizeCounted?: number | null
    teamSizeSource?: 'solo' | 'fte' | 'assumed_one' | 'team_total'
    fteCountInScope: number | null
    currentAutomationPct: number | null
    targetAutomationPct: number | null
    budgetMidpointUSD: number | null
    timelineMonths: number | null
    /** Expected 12-month volume growth, % (volume_growth_12m). Absent/null → no capacity line. */
    volumeGrowthPct?: number | null
    /** What one hour of the in-scope team's work costs, in the report currency (user-stated; optional). */
    hourlyCostLocal?: number | null
  }
  calculations: ROIProjection
  scores: DimensionScores
  opportunities: RankedOpportunity[]
  /**
   * Bahasa Indonesia phase 2 (2026-08) — the same ranked opportunities
   * (identical `id`/`impact`/`effort`/`quadrant`/numeric fields) with only
   * `title`, `projectedROINote`, and `prerequisites` composed in Indonesian.
   * Same absence-safe convention as `roomForImprovementId?`.
   */
  opportunitiesId?: RankedOpportunity[]
  /** Which engine wrote `opportunities`. Absent = the original six fixed opportunities. */
  opportunityEngine?: 'process_v1'
  /** Who matched the client's words to processes: the AI matcher, or the keyword matcher standing in for it. */
  processMatchSource?: 'ai' | 'local'
  /** Pain points no process in the library covers, verbatim. */
  unmappedPains?: string[]
  /** How much of the team's manual time the recommended processes account for. */
  hoursCoverage?: { totalWeekly: number; mappedWeekly: number }
  risks: RiskFlag[]
  /**
   * Bahasa Indonesia phase 2 (2026-08) — the same risk flags (identical
   * `id`/`severity`/`source`/`detected`) with only `risk` (the description
   * sentence) composed in Indonesian. Same absence-safe convention as
   * `roomForImprovementId?`.
   */
  risksId?: RiskFlag[]
  /** Prioritised improvement areas with operational before/after — feeds the AI System Blueprint. */
  roomForImprovement?: ImprovementItem[]
  /**
   * Bahasa Indonesia phase 2 (2026-08) — the SAME room-for-improvement items
   * as `roomForImprovement` (identical `id`/`area`/`priority`/numeric fields)
   * with only the prose fields (`title`, `currentState`, `recommendedAction`,
   * `operationalImpact`, `before`, `after`) composed in Indonesian. Computed
   * once at submission time alongside the English version — never
   * recomputed on a locale toggle. Optional/absent on contexts stored before
   * this feature shipped; consumers MUST fall back to `roomForImprovement`
   * when absent, not treat it as an error (same graceful-degradation
   * convention as `scoreDrivers?` below).
   */
  roomForImprovementId?: ImprovementItem[]
  /**
   * Phase E1.2 — score traceability/drivers. Computed at build time as a
   * read-only derived view over the same answers the scorer used; never
   * affects `scores` or any figure. Optional/absent on contexts stored
   * before this feature shipped — consumers MUST treat missing as "no
   * drill-down available", not an error (graceful degradation).
   */
  scoreDrivers?: ScoreDrivers
  /**
   * Bahasa Indonesia phase 2 (2026-08) — the same `scoreDrivers` shape with
   * only each driver's `label` composed in Indonesian; `answerKey`,
   * `direction`, `points`, `maxPoints` are locale-independent and identical
   * to `scoreDrivers`. Same absence-safe convention as `roomForImprovementId?`.
   */
  scoreDriversId?: ScoreDrivers
  qualitative: {
    primaryObjective: string
    topPainPoints: string
    compliance: string[]
    implementApproach: string
    aiCapability: string
    leadershipAlignment: string
    priorAIAttempts: string
    resistanceSources: string[]
    delayConsequence: string
    errorTolerance: string
    dataResidency: string
    /** Raw annual_revenue answer — used for pre-revenue framing in UI */
    annualRevenue?: string
    /** Raw industry answer — used to re-derive the labor rate when upgrading old results. */
    industry?: string
    /** Slice-2 optional intake answers (2026-07-20) — narrative context only,
     *  NEVER scored; absent on contexts stored before the questions existed. */
    kpiBaseline?: string
    processOwnership?: string
    painPointHours?: string
    /** D2 (2026-07-20) — raw estimate_basis answer; used to re-apply the ROI
     *  confidence damper when upgrading stored results. Absent on pre-D2
     *  contexts → treated as neutral (no confidence change). Never scored. */
    estimateBasis?: string
    /** The company-size answer (e.g. "Solo / Freelancer (1 person)"); decides the recommended Aivory plan. */
    companySize?: string
    /** Raw answers quoted by the Room-for-Improvement copy, persisted so
     *  upgradeDiagnosticContext can regenerate it (EN + ID) without falling
     *  back to generic text. Absent on contexts stored before 2026-10-10. */
    rfiAnswers?: Partial<Record<RfiAnswerKey, string>>
    /** Set (to the raw answer) when the budget band is a US-dollar band but
     *  the report currency isn't USD — the investment is then priced from a
     *  dollar figure, which the report warns about. Absent otherwise. */
    budgetCurrencyMismatch?: string
    /** Raw operating_country answer (2026-10-11); drives regional software picks. */
    operatingCountry?: string
  }
}

export type DiagnosticAnswers = Record<string, any>

/**
 * Estimated cost of delivering the recommended automation scope with Aivory
 * (services/deepDiagnostic.ts estimateRequiredInvestment). All USD; the report
 * converts with `fxRateUsed`.
 */
export interface RequiredInvestment {
  plan: 'operational' | 'business' | 'enterprise'
  /** Enterprise is sales-priced: the Business price is used as a floor. */
  planPriceIsFloor: boolean
  /**
   * True when the team size was not given (the FTE question is optional), so the
   * plan is an assumption (Operational) rather than derived from the answer.
   */
  planAssumed?: boolean
  planMonthlyUSD: number
  packageUSD: number
  /** Plan months paid in year 1 (12 minus the months the package includes). */
  planMonthsYear1: number
  setupHours: number
  setupHourlyRateUSD: number
  setupUSD: number
  /** Opportunities whose setup is counted (automation only, not training). */
  setupOpportunities: number
  /**
   * Year-1 cash. `costModel: 'transformation'`: your team's setup effort + the first year of the
   * recommended software that is priced for a whole team. Older stored reports: package + setup
   * (+ plan months before 2026-11-06).
   */
  initialUSD: number
  /**
   * Running cost counted in the figures. `costModel: 'transformation'`: the yearly cost of the
   * recommended software priced for a whole team (0 if none). Older stored reports: 12 plan months.
   */
  annualRecurringUSD: number
  /**
   * 'transformation' = the case prices the user's actual transformation (own setup effort + recommended
   * software); the Aivory package and plan are one delivery option shown next to it, not part of it.
   * Absent on older stored reports, which are re-priced when opened.
   */
  costModel?: 'transformation'
  /** Recommended software and what each contributes to the figures. */
  softwareLines?: SoftwareCostLine[]
  softwareAnnualUSD?: number
  /** Things the report recommends but cannot price without inventing a number. */
  unpriced?: UnpricedItem[]
}

export interface SoftwareCostLine {
  name: string
  category: { en: string; id: string }
  priceBasis: string
  /** Entry list price, USD per month (per seat / outlet when the basis says so). */
  priceUSD: number
  /** 12 x list price when the price covers a whole team (flat or self-hosted); null when per seat, per outlet, metered, a fee or a quote. */
  annualUSD: number | null
}

export interface UnpricedItem {
  kind: 'software' | 'training' | 'data_prep'
  /** The product name (software) or the opportunity title (training, data preparation). */
  title: string
  /** For software: why it has no price in the figures (its price basis). */
  basis?: string
}

export type RfiAnswerKey =
  | 'process_documentation'
  | 'workflow_standardization'
  | 'data_centralization'
  | 'data_quality'
  | 'kpi_tracking'
  | 'quantified_goal'
  | 'internal_capability'
  | 'budget_allocated'
  | 'leadership_alignment'

export interface TeamSizeNeeded {
  bands: {
    label: string
    people: number
    annualSavingsLocal: number | null
  }[]
}

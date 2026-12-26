/**
 * Turns the processes a client described into ranked opportunities (ADR-027 §6). Pure arithmetic: no model, no I/O.
 *
 * The total saving is NOT computed here. It comes from calculateROI and is only divided, by hours, so the parts can
 * never add up to more than the whole.
 */
import { AGENT_NAMES, AGENT_TITLES } from '@/lib/agentRoster'
import { getProcess, type ProcessId } from '@/lib/processLibrary'
import type { DetectedProcess } from '@/lib/processMatching'
import type { HoursBasis, RankedOpportunity } from '@/types/diagnostic'

type Locale = 'en' | 'id'

export const MAX_PROCESSES = 4

export interface AllocatedProcess extends DetectedProcess {
  hoursPerWeek: number | null
  hoursBasis: HoursBasis
  impact: number
  effort: number
}

export interface HoursCoverage {
  totalWeekly: number
  mappedWeekly: number
}

export interface ProcessAllocation {
  processes: AllocatedProcess[]
  coverage: HoursCoverage | null
  /** The client's own hours add up to more than the team's total manual hours. */
  statedExceedsTotal: boolean
}

const PAIN_WEIGHT = [1, 0.8, 0.6]
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

function impactOf(p: DetectedProcess, hours: number | null, maxHours: number): number {
  const time = hours !== null && maxHours > 0 ? hours / maxHours : 0.5
  const pain = p.painIndex === null ? 0.5 : PAIN_WEIGHT[Math.min(p.painIndex, PAIN_WEIGHT.length - 1)]
  return clamp(Math.round(10 * (0.5 * time + 0.3 * pain + 0.2 * getProcess(p.processId).consequence)), 1, 10)
}

export function allocateProcesses(
  detected: DetectedProcess[],
  totalWeekly: number | null,
  scores: { data: number; process: number },
): ProcessAllocation {
  const maxStated = Math.max(0, ...detected.map((p) => p.statedHours ?? 0))
  const ranked = detected
    .map((p) => {
      const t = getProcess(p.processId)
      const notReady = scores[t.readinessFrom] < 45
      return { ...p, impact: impactOf(p, p.statedHours, maxStated), effort: clamp(t.baseEffort + (notReady ? 1 : 0), 1, 10) }
    })
    .sort((a, b) => b.impact - a.impact || a.effort - b.effort)
    .slice(0, MAX_PROCESSES)

  // Checked before the cut to MAX_PROCESSES: dropping a process from the report does not free up the hours it takes.
  const statedTotal = detected.reduce((s, p) => s + (p.statedHours ?? 0), 0)
  const anyStated = statedTotal > 0
  const known = totalWeekly !== null && totalWeekly > 0
  const statedExceedsTotal = known && statedTotal > totalWeekly
  const impactTotal = ranked.reduce((s, p) => s + p.impact, 0)

  const processes = ranked.map((p): AllocatedProcess => {
    if (p.statedHours !== null) {
      return statedExceedsTotal
        ? { ...p, hoursPerWeek: (p.statedHours * totalWeekly!) / statedTotal, hoursBasis: 'stated_scaled' }
        : { ...p, hoursPerWeek: p.statedHours, hoursBasis: 'stated' }
    }
    // Some hours were given, but not for this one: leave it blank instead of handing it the remainder.
    if (anyStated || !known) return { ...p, hoursPerWeek: null, hoursBasis: 'unknown' }
    return { ...p, hoursPerWeek: (totalWeekly! * p.impact) / impactTotal, hoursBasis: 'split_estimate' }
  })

  return {
    processes,
    coverage: known
      ? { totalWeekly: totalWeekly!, mappedWeekly: processes.reduce((s, p) => s + (p.hoursPerWeek ?? 0), 0) }
      : null,
    statedExceedsTotal,
  }
}

function agentFor(id: ProcessId, locale: Locale): RankedOpportunity['recommendedAgent'] {
  const t = getProcess(id)
  if (!t.agentType) return null
  return {
    title: `${AGENT_NAMES[t.agentType]} (${AGENT_TITLES[t.agentType]})`,
    description: t.automates[locale],
    integrations: [],
  }
}

export function buildProcessOpportunities(
  allocation: ProcessAllocation,
  opts: {
    scores: { data: number; process: number }
    totalAnnualSavingsLocal: number | null
    formatMoney: (n: number) => string
    classifyQuadrant: (impact: number, effort: number) => RankedOpportunity['quadrant']
    locale: Locale
  },
): RankedOpportunity[] {
  const { scores, totalAnnualSavingsLocal, formatMoney, classifyQuadrant, locale } = opts
  const id = locale === 'id'
  return allocation.processes.map((p) => {
    const t = getProcess(p.processId)
    const readiness = scores[t.readinessFrom]
    const savings =
      totalAnnualSavingsLocal && totalAnnualSavingsLocal > 0 && p.hoursPerWeek !== null && allocation.coverage
        ? (totalAnnualSavingsLocal * p.hoursPerWeek) / allocation.coverage.totalWeekly
        : null
    return {
      id: `proc-${p.processId}`,
      processId: p.processId,
      area: t.area,
      title: t.title[locale],
      impact: p.impact,
      effort: p.effort,
      quadrant: classifyQuadrant(p.impact, p.effort),
      complexity: p.effort <= 3 ? 'low' : p.effort <= 6 ? 'medium' : 'high',
      timeToValueWeeks: t.timeToValueWeeks,
      setupHours: t.setupHours,
      evidence: p.evidence,
      hoursPerWeek: p.hoursPerWeek,
      hoursBasis: p.hoursBasis,
      estimatedSavingsLocal: savings,
      estimatedSavingsIDR: savings,
      projectedROINote: savings !== null
        ? (id ? `Estimasi penghematan ${formatMoney(savings)}/tahun` : `Est. ${formatMoney(savings)}/yr savings`)
        : (id ? 'Belum dihitung: jam kerja untuk proses ini belum disebut' : 'Not calculated: no hours were given for this process'),
      prerequisites: [],
      dataReadiness: readiness >= 70 ? 'ready' : readiness >= 45 ? 'needs_prep' : 'not_ready',
      recommendedAgent: agentFor(p.processId, locale),
    }
  })
}

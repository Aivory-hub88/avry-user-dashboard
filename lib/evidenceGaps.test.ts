import { describe, expect, it } from 'vitest'
import { buildEvidenceGaps, type EvidenceInputs } from './evidenceGaps'
import { profileTable } from './spreadsheetQuality'
import type { FigureOriginItem } from './figureOrigins'
import { profileSop } from './sopEvidence'

const o = (id: string, origin: FigureOriginItem['origin']): FigureOriginItem => ({ id, origin, en: id, id_: id })
const base = (over: Partial<EvidenceInputs> = {}): EvidenceInputs => ({
  answers: {}, origins: [], contradictions: [], hasWebsite: true, hasDocument: false, spreadsheet: null, ...over,
})
const ids = (i: EvidenceInputs) => buildEvidenceGaps(i).map(g => g.id)

describe('buildEvidenceGaps', () => {
  it('asks for real cost and team size when they were assumed, high priority first', () => {
    const gaps = buildEvidenceGaps(base({ origins: [o('hourly_rate', 'model'), o('team_size', 'model'), o('investment', 'model')] }))
    expect(gaps.map(g => g.id)).toEqual(['hourly_rate', 'team_size', 'investment', 'data'])
    expect(gaps[0].priority).toBe('high')
  })

  it('does not ask for what the user already gave', () => {
    expect(ids(base({ origins: [o('hourly_rate', 'self'), o('team_size', 'self'), o('investment', 'self')] }))).toEqual(['data'])
  })

  it('keeps asking for a time log even when a spreadsheet is attached, since it does not measure hours', () => {
    const origins = [o('manual_hours', 'self')]
    expect(ids(base({ origins }))).toContain('manual_hours')
    const sheet = profileTable([['d'], ['2026-12-05']], new Date(Date.UTC(2026, 11, 6)))
    expect(ids(base({ origins, spreadsheet: sheet }))).toContain('manual_hours')
  })

  it('asks for an SOP when the user claims documentation, even if a profile document was attached', () => {
    expect(ids(base({ answers: { process_documentation: '75-100%' } }))).toContain('sop')
    expect(ids(base({ answers: { process_documentation: '75-100%' }, hasDocument: true }))).toContain('sop')
    expect(ids(base({ answers: { process_documentation: '0-25%' } }))).not.toContain('sop')
  })

  it('asks for a fresh export when the spreadsheet is stale, and not for a spreadsheet', () => {
    const stale = profileTable([['d'], ['2025-01-01']], new Date(Date.UTC(2026, 11, 6)))
    const r = ids(base({ spreadsheet: stale }))
    expect(r).toContain('fresh_data')
    expect(r).not.toContain('data')
  })

  it('counts only conflicts, not soft checks', () => {
    const c = (kind: 'conflict' | 'check') => ({ id: kind, kind, questions: [], en: '', id_: '' })
    const g = buildEvidenceGaps(base({ contradictions: [c('conflict'), c('conflict'), c('check')] })).find(x => x.id === 'conflicts')!
    expect(g.en.startsWith('2 pairs')).toBe(true)
    const one = buildEvidenceGaps(base({ contradictions: [c('conflict')] })).find(x => x.id === 'conflicts')!
    expect(one.en.startsWith('Two of your answers')).toBe(true)
    expect(ids(base({ contradictions: [c('check')] }))).not.toContain('conflicts')
  })

  it('asks for a profile source only when neither website nor document exists', () => {
    expect(ids(base({ hasWebsite: false }))).toContain('profile')
    expect(ids(base({ hasWebsite: false, hasDocument: true }))).not.toContain('profile')
  })

  it('has both languages on every gap', () => {
    const all = buildEvidenceGaps(base({
      origins: [o('hourly_rate', 'model'), o('team_size', 'model'), o('manual_hours', 'self'), o('investment', 'model')],
      answers: { process_documentation: '50-75%' }, hasWebsite: false,
      contradictions: [{ id: 'x', kind: 'conflict', questions: [], en: '', id_: '' }],
    }))
    expect(all.length).toBeGreaterThan(5)
    for (const g of all) for (const t of [g.en, g.id_, g.askEn, g.askId]) expect(t.length).toBeGreaterThan(5)
  })

  describe('procedure documents (SOPs)', () => {
    const claim = { process_documentation: '75-100%' }
    const withSteps = profileSop('sop.docx', '1. Terima\n2. Cek\n3. Kirim')
    const noSteps = profileSop('profil.pdf', 'Kami perusahaan distribusi.')

    it('drops the SOP gap once one attached document lists its steps', () => {
      expect(ids(base({ answers: claim, sopProfiles: [noSteps, withSteps] }))).not.toContain('sop')
    })

    it('keeps it, with a different reason, when the attached documents list no steps', () => {
      const gap = buildEvidenceGaps(base({ answers: claim, sopProfiles: [noSteps] })).find(g => g.id === 'sop')!
      expect(gap.en).toMatch(/does not list steps|do not list steps/)
      expect(gap.step).toBe('_sops')
    })

    it('says so plainly when nothing was attached, and points at the SOP step', () => {
      const gap = buildEvidenceGaps(base({ answers: claim })).find(g => g.id === 'sop')!
      expect(gap.en).toMatch(/no procedure document was checked/)
      expect(gap.askEn).toMatch(/several/)
      expect(gap.step).toBe('_sops')
    })
  })

  it('links each gap that can be fixed with an input to the step where it is given', () => {
    const gaps = buildEvidenceGaps(base({
      hasWebsite: false,
      origins: [o('hourly_rate', 'model'), o('team_size', 'model'), o('manual_hours', 'self'), o('investment', 'model')],
    }))
    const step = Object.fromEntries(gaps.map(g => [g.id, g.step]))
    expect(step).toMatchObject({
      hourly_rate: 'hourly_cost', team_size: 'fte_count', manual_hours: 'manual_hours_per_person',
      investment: 'budget_range', data: '_spreadsheet', profile: '_website',
    })
  })
})

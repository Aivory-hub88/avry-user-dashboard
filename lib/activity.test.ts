import { describe, expect, it } from 'vitest'
import { formatDuration, fromApproval, fromRun, sortFeed } from './activity'

describe('activity feed', () => {
  it('maps n8n runs, including ones without a status field', () => {
    const run = fromRun({ id: '7', finished: true, startedAt: '2026-12-01T00:00:00Z', stoppedAt: '2026-12-01T00:00:02Z' }, 'Invoices')
    expect(run).toMatchObject({ status: 'success', durationMs: 2000, workflowTitle: 'Invoices' })
    expect(fromRun({ id: '8', status: 'error', startedAt: '2026-12-01T00:00:00Z' }, 'x')?.status).toBe('failed')
    expect(fromRun({ id: '9' }, 'x')).toBeNull()
  })

  it('shows the answer of a resumed approval, not the delivery state', () => {
    const base = { id: 1, workflow_id: 'w', execution_id: '5', created_at: '2026-12-01T00:00:00Z', decided_at: null }
    expect(fromApproval({ ...base, status: 'resumed', decision: { approval_status: 'rejected' } }, () => null).status).toBe('rejected')
    expect(fromApproval({ ...base, status: 'resumed', decision: { approval_status: 'approved' } }, () => null).status).toBe('approved')
    expect(fromApproval({ ...base, status: 'awaiting_manual_approval', decision: null }, () => null).status).toBe('waiting')
  })

  it('sorts newest first and formats durations', () => {
    const a = fromRun({ id: '1', status: 'success', startedAt: '2026-12-01T00:00:00Z' }, 'a')!
    const b = fromRun({ id: '2', status: 'success', startedAt: '2026-12-02T00:00:00Z' }, 'b')!
    expect(sortFeed([a, b]).map((i) => i.reference)).toEqual(['2', '1'])
    expect(formatDuration(65000)).toBe('1 m 5 s')
    expect(formatDuration(3_600_000)).toBe('1 h 0 m')
    expect(formatDuration(180_000_000)).toBe('2 d 2 h')
    expect(formatDuration(null)).toBe('–')
  })
})

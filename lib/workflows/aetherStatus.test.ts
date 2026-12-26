import { describe, it, expect } from 'vitest'
import { getAetherStatus } from './aetherStatus'

const base = { stage: 'IDLE', loading: false, isStreamingReply: false, isTesting: false, canApply: false, isCompleted: false }

describe('getAetherStatus', () => {
  it('CLARIFYING while a request is in flight is busy', () => {
    const s = getAetherStatus({ ...base, stage: 'CLARIFYING', loading: true })
    expect(s).toMatchObject({ busy: true, ready: false, key: 'understanding' })
  })
  it('CLARIFYING after Aether asked its question is NOT a busy spinner', () => {
    const s = getAetherStatus({ ...base, stage: 'CLARIFYING' })
    expect(s.busy).toBe(false)
    expect(s.ready).toBe(true)
    expect(s.key).toBe('question')
  })
  it('still reports the working stages as busy', () => {
    expect(getAetherStatus({ ...base, stage: 'GENERATING' })).toMatchObject({ busy: true, key: 'building' })
    expect(getAetherStatus({ ...base, stage: 'TESTING' }).busy).toBe(true)
  })
  it('keeps the idle / ready / completed states', () => {
    expect(getAetherStatus(base).key).toBe('idle')
    expect(getAetherStatus({ ...base, canApply: true }).ready).toBe(true)
    expect(getAetherStatus({ ...base, isCompleted: true }).key).toBe('applied')
  })
})

import { getStageBadge } from './aetherStatus'
describe('getStageBadge', () => {
  it('CLARIFYING pulses only while working', () => {
    expect(getStageBadge('CLARIFYING', true)).toBe('understanding')
    expect(getStageBadge('CLARIFYING', false)).toBeNull()
  })
  it('working stages always badge; idle never', () => {
    expect(getStageBadge('GENERATING', false)).toBe('building')
    expect(getStageBadge('IDLE', false)).toBeNull()
  })
})

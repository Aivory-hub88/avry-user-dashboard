import { describe, expect, it } from 'vitest'
import { isUserFacingSkill } from './agentSkills'

describe('isUserFacingSkill', () => {
  it('hides engine skills and anything naming the engine', () => {
    expect(isUserFacingSkill({ name: 'zeroclaw-docs', description: 'x' })).toBe(false)
    expect(isUserFacingSkill({ name: 'conversational-gate', description: 'x' })).toBe(false)
    expect(isUserFacingSkill({ name: 'setup-helper', description: 'Explains how ZeroClaw is configured' })).toBe(false)
  })
  it('keeps ordinary skills', () => {
    expect(isUserFacingSkill({ name: 'invoice-followup', description: 'Chase unpaid invoices' })).toBe(true)
  })
})

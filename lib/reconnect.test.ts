import { expect, it } from 'vitest'
import { findNewConnection } from './reconnect'

const old = { id: 'ca_old', appId: 'gmail', status: 'connected' }
const fresh = { id: 'ca_new', appId: 'gmail', status: 'connected' }

it('does not take the account being replaced as the new one', () => {
  expect(findNewConnection([old], 'gmail', new Set(['ca_old']))).toBeUndefined()
})

it('finds the account added by the reconnect', () => {
  expect(findNewConnection([old, fresh], 'gmail', new Set(['ca_old']))).toBe(fresh)
})

it('takes any connected account for a first connect', () => {
  expect(findNewConnection([old], 'gmail')).toBe(old)
})

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { AuthManager } from '@/lib/authManager'
import { usePayment } from './usePayment'

const CREATE = '/api/v1/payments/midtrans/create'
const refused = () => Promise.resolve({ ok: false, status: 500, json: async () => ({}) } as unknown as Response)

function signedIn() {
  vi.spyOn(AuthManager, 'getUser').mockReturnValue({ email: 'a@b.co', company_name: 'Acme' } as never)
  vi.spyOn(AuthManager, 'getUserId').mockReturnValue('u1')
}

afterEach(() => vi.restoreAllMocks())

describe('usePayment fetcher option', () => {
  it('by default still sends through AuthManager.authenticatedFetch', async () => {
    signedIn()
    const legacy = vi.spyOn(AuthManager, 'authenticatedFetch').mockImplementation(refused)
    const { result } = renderHook(() => usePayment())
    await act(async () => {
      await result.current.handlePayment('operational', 15, 'Operational')
    })
    expect(legacy).toHaveBeenCalledTimes(1)
    expect(String(legacy.mock.calls[0][0])).toContain(CREATE)
  })

  it('uses the given fetcher instead, and never touches AuthManager.authenticatedFetch', async () => {
    signedIn()
    const legacy = vi.spyOn(AuthManager, 'authenticatedFetch').mockImplementation(refused)
    const mine = vi.fn((_url: string, _init?: RequestInit) => refused())
    const { result } = renderHook(() => usePayment({ fetcher: mine }))
    await act(async () => {
      await result.current.handlePayment('mail_annual', 15, 'Aivory Mail')
    })
    expect(mine).toHaveBeenCalledTimes(1)
    expect(String(mine.mock.calls[0][0])).toContain(CREATE)
    expect(JSON.parse(String(mine.mock.calls[0][1]?.body)).product).toBe('mail_annual')
    expect(legacy).not.toHaveBeenCalled()
  })

  it('treats a 100% promo order as done: no token, no confirm, no error', async () => {
    signedIn()
    const alerted = vi.spyOn(window, 'alert').mockImplementation(() => {})
    const mine = vi.fn((_url: string, _init?: RequestInit) =>
      Promise.resolve({ ok: true, json: async () => ({ success: true, free: true, order_id: 'o1' }) } as unknown as Response))
    const { result } = renderHook(() => usePayment({ fetcher: mine }))
    await act(async () => {
      await result.current.handlePayment('mail_annual', 15, 'Aivory Mail')
    })
    expect(mine).toHaveBeenCalledTimes(1)
    expect(alerted).toHaveBeenCalledTimes(1)
    expect(result.current.paymentError).toBeNull()
  })

  it('still refuses unknown products without sending anything', async () => {
    signedIn()
    const mine = vi.fn((_url: string, _init?: RequestInit) => refused())
    const { result } = renderHook(() => usePayment({ fetcher: mine }))
    await act(async () => {
      await result.current.handlePayment('mail_extra_2', 1, 'x')
    })
    expect(mine).not.toHaveBeenCalled()
    expect(result.current.paymentError).toBe('Unknown product type')
  })
})

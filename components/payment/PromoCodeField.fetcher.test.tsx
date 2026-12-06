// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AuthManager } from '@/lib/authManager'
import PromoCodeField from './PromoCodeField'

const valid = () => Promise.resolve({ ok: true, json: async () => ({ valid: true }) } as unknown as Response)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

async function apply(props: Partial<React.ComponentProps<typeof PromoCodeField>>) {
  const onChange = vi.fn()
  render(<PromoCodeField value="" onChange={onChange} products={['mail_annual']} {...props} />)
  fireEvent.change(screen.getByPlaceholderText('Promo code'), { target: { value: 'save10' } })
  fireEvent.click(screen.getByText('Apply'))
  await waitFor(() => expect(onChange).toHaveBeenCalledWith('SAVE10'))
}

describe('PromoCodeField fetcher option', () => {
  it('by default validates through AuthManager.authenticatedFetch', async () => {
    const legacy = vi.spyOn(AuthManager, 'authenticatedFetch').mockImplementation(valid)
    await apply({})
    expect(legacy).toHaveBeenCalledTimes(1)
    expect(String(legacy.mock.calls[0][0])).toContain('/api/v1/payments/promo/validate')
  })

  it('uses the given fetcher instead when one is passed', async () => {
    const legacy = vi.spyOn(AuthManager, 'authenticatedFetch').mockImplementation(valid)
    const mine = vi.fn((_url: string, _init?: RequestInit) => valid())
    await apply({ fetcher: mine })
    expect(mine).toHaveBeenCalledTimes(1)
    expect(legacy).not.toHaveBeenCalled()
  })
})

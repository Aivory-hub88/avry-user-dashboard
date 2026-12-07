// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { AuthManager } from '@/lib/authManager'
import * as mailClient from '@/lib/mailClient'
import MailPage from './page'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('Mail page promo field', () => {
  it.each([false, true])('shows exactly one when the plan active is %s', async (active) => {
    vi.spyOn(AuthManager, 'isAuthenticated').mockReturnValue(true)
    vi.spyOn(mailClient, 'fetchMailStatus').mockResolvedValue({
      active, expires_at: null, quota: { used: 0, total: active ? 15 : 0 }, addresses: [], assistant_active: false,
    })
    render(<MailPage />)
    await screen.findByText('Add-ons')
    expect(screen.getAllByLabelText('Promo code')).toHaveLength(1)
  })
})

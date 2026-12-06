// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const authedFetch = vi.fn()
vi.mock('@/lib/deployAuth', () => ({ authedFetch: (...a: unknown[]) => authedFetch(...a) }))
vi.mock('@/lib/asset', () => ({ asset: (p: string) => p }))
const clearProgress = vi.fn()
vi.mock('@/services/deepDiagnostic', () => ({ DeepDiagnosticService: { clearProgress: () => clearProgress() } }))

import { DiagnosticDataSection } from './DiagnosticDataSection'

const json = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as Response
const granted = { current_version: 'v3', consent: { version: 'v3', granted: true, created_at: '2026-12-06T10:00:00Z' } }

// jsdom's localStorage is not a working Storage here, so use a plain one.
let store: Record<string, string> = {}
const fakeStorage = {
  getItem: (k: string) => (k in store ? store[k] : null),
  setItem: (k: string, v: string) => { store[k] = v },
  removeItem: (k: string) => { delete store[k] },
}

afterEach(cleanup)
beforeEach(() => {
  authedFetch.mockReset()
  clearProgress.mockReset()
  store = { aivory_diagnostic_context: '{}', aivory_deep_diagnostic: '{}' }
  vi.stubGlobal('localStorage', fakeStorage)
})

describe('DiagnosticDataSection', () => {
  it('shows when the user agreed and offers both actions', async () => {
    authedFetch.mockResolvedValueOnce(json(granted))
    render(<DiagnosticDataSection />)
    expect(await screen.findByText(/You agreed on/)).toBeTruthy()
    expect(screen.getByText('Withdraw consent')).toBeTruthy()
    expect(screen.getByText('Delete my diagnostic data')).toBeTruthy()
  })

  it('does not offer to withdraw what was never given, nor what is already withdrawn', async () => {
    authedFetch.mockResolvedValueOnce(json({ current_version: 'v3', consent: null }))
    render(<DiagnosticDataSection />)
    expect(await screen.findByText(/not agreed to the Deep Diagnostic yet/)).toBeTruthy()
    expect(screen.queryByText('Withdraw consent')).toBeNull()
  })

  it('asks before deleting, then clears the account data and this browser', async () => {
    authedFetch.mockResolvedValueOnce(json(granted))
    render(<DiagnosticDataSection />)
    fireEvent.click(await screen.findByText('Delete my diagnostic data'))
    expect(screen.getByText(/It cannot be undone/)).toBeTruthy()
    expect(authedFetch).toHaveBeenCalledTimes(1) // nothing sent yet

    authedFetch
      .mockResolvedValueOnce(json({ ok: true, withdrawn: true, deleted: true, removed: 3 }))
      .mockResolvedValueOnce(json({ current_version: 'v3', consent: { version: 'v3', granted: false, created_at: '2026-12-06T11:00:00Z' } }))
    fireEvent.click(screen.getByText('Delete everything'))

    await waitFor(() => expect(screen.getByText(/diagnostic data is deleted/)).toBeTruthy())
    const [url, init] = authedFetch.mock.calls[1]
    expect(url).toBe('/api/diagnostics/consent/withdraw')
    expect(JSON.parse(init.body)).toEqual({ deleteData: true })
    expect(clearProgress).toHaveBeenCalled()
    expect(localStorage.getItem('aivory_diagnostic_context')).toBeNull()
    expect(localStorage.getItem('aivory_deep_diagnostic')).toBeNull()
    expect(screen.getByText(/You withdrew your consent/)).toBeTruthy()
  })

  it('keeps this browser\'s copy when the server could not delete, and says so', async () => {
    authedFetch.mockResolvedValueOnce(json(granted))
    render(<DiagnosticDataSection />)
    fireEvent.click(await screen.findByText('Delete my diagnostic data'))
    authedFetch
      .mockResolvedValueOnce(json({ ok: false, withdrawn: true, deleted: false }, 500))
      .mockResolvedValueOnce(json({ current_version: 'v3', consent: { version: 'v3', granted: false, created_at: '2026-12-06T11:00:00Z' } }))
    fireEvent.click(screen.getByText('Delete everything'))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/could not be deleted/))
    expect(localStorage.getItem('aivory_diagnostic_context')).not.toBeNull()
    expect(clearProgress).not.toHaveBeenCalled()
  })

  it('withdraws only, keeping saved data, after a confirmation', async () => {
    authedFetch.mockResolvedValueOnce(json(granted))
    render(<DiagnosticDataSection />)
    fireEvent.click(await screen.findByText('Withdraw consent'))
    authedFetch
      .mockResolvedValueOnce(json({ ok: true, withdrawn: true, deleted: false }))
      .mockResolvedValueOnce(json({ current_version: 'v3', consent: { version: 'v3', granted: false, created_at: '2026-12-06T11:00:00Z' } }))
    fireEvent.click(screen.getAllByText('Withdraw consent').pop()!)
    await waitFor(() => expect(screen.getByText('Your consent is withdrawn.')).toBeTruthy())
    expect(JSON.parse(authedFetch.mock.calls[1][1].body)).toEqual({ deleteData: false })
    expect(localStorage.getItem('aivory_diagnostic_context')).not.toBeNull()
  })
})

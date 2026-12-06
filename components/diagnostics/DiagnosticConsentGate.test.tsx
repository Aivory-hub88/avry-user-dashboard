// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import DiagnosticConsentGate from './DiagnosticConsentGate'
import { CONSENT_VERSION } from '@/lib/diagnosticConsent'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/hooks/useLocale', () => ({ useLocaleContext: () => ({ locale: 'en', setLocale: vi.fn() }) }))
vi.mock('@/lib/asset', () => ({ asset: (p: string) => p }))
const authedFetch = vi.fn()
vi.mock('@/lib/deployAuth', () => ({ authedFetch: (...a: unknown[]) => authedFetch(...a) }))

const json = (body: unknown, ok = true) => Promise.resolve({ ok, status: ok ? 200 : 500, json: async () => body })

beforeEach(() => { authedFetch.mockReset(); push.mockReset() })
afterEach(cleanup)

const Chat = () => <div>chat is open</div>

describe('DiagnosticConsentGate', () => {
  it('keeps the chat closed and shows the summary until the user agrees', async () => {
    authedFetch.mockReturnValueOnce(json({ consent: null }))
    render(<DiagnosticConsentGate><Chat /></DiagnosticConsentGate>)
    await screen.findByText(/before we start/i)
    expect(screen.queryByText('chat is open')).toBeNull()
    expect(screen.getByRole('button', { name: /agree and continue/i })).toBeTruthy()
    expect(screen.getAllByText(/OpenRouter/).length).toBeGreaterThan(0)
  })

  it('records the agreement for the current version, then opens the chat', async () => {
    authedFetch.mockReturnValueOnce(json({ consent: null })).mockReturnValueOnce(json({ ok: true }))
    render(<DiagnosticConsentGate><Chat /></DiagnosticConsentGate>)
    await screen.findByText(/before we start/i)
    fireEvent.click(screen.getByRole('button', { name: /agree and continue/i }))
    await screen.findByText('chat is open')
    const [url, init] = authedFetch.mock.calls[1]
    expect(url).toBe('/api/diagnostics/consent')
    expect(JSON.parse((init as { body: string }).body).version).toBe(CONSENT_VERSION)
  })

  it('stays on the wording when recording fails', async () => {
    authedFetch.mockReturnValueOnce(json({ consent: null })).mockReturnValueOnce(json({}, false))
    render(<DiagnosticConsentGate><Chat /></DiagnosticConsentGate>)
    await screen.findByText(/before we start/i)
    fireEvent.click(screen.getByRole('button', { name: /agree and continue/i }))
    await screen.findByRole('alert')
    expect(screen.queryByText('chat is open')).toBeNull()
  })

  it('sends a user who declines back to the diagnostics page without recording anything', async () => {
    authedFetch.mockReturnValueOnce(json({ consent: null }))
    render(<DiagnosticConsentGate><Chat /></DiagnosticConsentGate>)
    await screen.findByText(/before we start/i)
    fireEvent.click(screen.getByRole('button', { name: /not now/i }))
    expect(push).toHaveBeenCalledWith('/diagnostics')
    expect(authedFetch).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('chat is open')).toBeNull()
  })

  it('goes straight to the chat when the current wording was already agreed', async () => {
    authedFetch.mockReturnValueOnce(json({ consent: { granted: true, version: CONSENT_VERSION } }))
    render(<DiagnosticConsentGate><Chat /></DiagnosticConsentGate>)
    await screen.findByText('chat is open')
  })

  it('asks again when the agreed wording is an older version', async () => {
    authedFetch.mockReturnValueOnce(json({ consent: { granted: true, version: '2020-01-01' } }))
    render(<DiagnosticConsentGate><Chat /></DiagnosticConsentGate>)
    await screen.findByText(/before we start/i)
    expect(screen.queryByText('chat is open')).toBeNull()
  })

  it('offers a retry instead of the chat when the check itself fails', async () => {
    authedFetch.mockReturnValueOnce(json({}, false)).mockReturnValueOnce(json({ consent: { granted: true, version: CONSENT_VERSION } }))
    render(<DiagnosticConsentGate><Chat /></DiagnosticConsentGate>)
    fireEvent.click(await screen.findByRole('button', { name: /try again/i }))
    await waitFor(() => expect(screen.getByText('chat is open')).toBeTruthy())
  })
})

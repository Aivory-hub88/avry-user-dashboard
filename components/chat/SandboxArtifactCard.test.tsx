// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const authedFetch = vi.fn()
vi.mock('@/lib/deployAuth', () => ({ authedFetch: (...a: unknown[]) => authedFetch(...a) }))

import SandboxArtifactCard from './SandboxArtifactCard'

const LINK = '/api/v1/sandbox/artifacts/22222222-2222-2222-2222-222222222222'

describe('SandboxArtifactCard with a PDF and no preview', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('offers the download without a preview spinner', async () => {
    authedFetch.mockResolvedValue(new Response('pdf', { status: 200, headers: { 'content-type': 'application/pdf' } }))
    let savedAs = ''
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      savedAs = this.download
    })
    const { container } = render(<SandboxArtifactCard content={`Done.\n\n${LINK}`} />)
    expect(container.querySelector('.animate-spin')).toBeNull()
    expect(screen.getByText('PDF Document')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    await waitFor(() => expect(savedAs).toBe('aivory-document.pdf'))
    expect(String(authedFetch.mock.calls[0][0])).toContain(LINK)
  })

  it('says so when the file is not available', async () => {
    authedFetch.mockResolvedValue(new Response('', { status: 404 }))
    render(<SandboxArtifactCard content={LINK} />)
    fireEvent.click(screen.getByRole('button', { name: 'Download' }))
    expect(await screen.findByText(/Could not download file/)).toBeTruthy()
  })
})

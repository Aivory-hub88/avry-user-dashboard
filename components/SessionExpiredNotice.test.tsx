// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'

vi.mock('@/lib/signIn', () => ({ signInUrlHere: () => 'https://aivory.uk/login?next=%2Fdashboard' }))

import SessionExpiredNotice from './SessionExpiredNotice'

let hrefSet: string[]
const realLocation = window.location

beforeEach(() => {
  hrefSet = []
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: {
      get href() {
        return 'https://aivory.uk/dashboard'
      },
      set href(v: string) {
        hrefSet.push(v)
      },
    },
  })
})

afterEach(() => {
  cleanup()
  delete (window as { __AIVORY_APP__?: unknown }).__AIVORY_APP__
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation })
})

describe('SessionExpiredNotice on the gate denial path', () => {
  it('shows the card with a countdown on the website', () => {
    render(<SessionExpiredNotice autoNavigate />)
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(screen.getByText(/Redirecting in/)).toBeTruthy()
    expect(hrefSet).toEqual([])
  })

  it('goes straight to sign-in inside the app, with no card', () => {
    ;(window as { __AIVORY_APP__?: unknown }).__AIVORY_APP__ = { platform: 'ios' }
    render(<SessionExpiredNotice autoNavigate />)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(hrefSet).toEqual(['https://aivory.uk/login?next=%2Fdashboard'])
  })
})

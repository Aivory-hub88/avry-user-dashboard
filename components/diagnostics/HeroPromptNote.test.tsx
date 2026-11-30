// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import HeroPromptNote, { HERO_PROMPT_KEY } from './HeroPromptNote'

vi.mock('@/hooks/useLocale', () => ({ useLocaleContext: () => ({ locale: 'en' }) }))

afterEach(() => {
  cleanup()
  sessionStorage.clear()
})

describe('HeroPromptNote', () => {
  it('renders nothing without a saved prompt', () => {
    const { container } = render(<HeroPromptNote />)
    expect(container.firstChild).toBeNull()
  })

  it('shows the saved prompt and forgets it on dismiss', () => {
    sessionStorage.setItem(HERO_PROMPT_KEY, 'Find what slows our close')
    render(<HeroPromptNote />)
    expect(screen.getByText('Find what slows our close')).toBeTruthy()
    fireEvent.click(screen.getByText('Dismiss'))
    expect(screen.queryByText('Find what slows our close')).toBeNull()
    expect(sessionStorage.getItem(HERO_PROMPT_KEY)).toBeNull()
  })
})

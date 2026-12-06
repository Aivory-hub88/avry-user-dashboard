// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import ScoreRing from './ScoreRing'

afterEach(cleanup)

const dims = ['strategy', 'data', 'process', 'people', 'governance', 'security'].map((k, i) => ({ key: k, label: k, score: 30 + i * 10 }))

describe('ScoreRing', () => {
  it('draws one ring per dimension and shows the single headline score', () => {
    const { container } = render(<ScoreRing score={53} maturityLevel="Developing" dimensions={dims} />)
    expect(container.querySelectorAll('path[class*="tickOff"]')).toHaveLength(6)
    expect(container.querySelectorAll('text')[0].textContent).toBe('53')
    expect(container.querySelectorAll('text')[1].textContent).toBe('Developing')
    expect(container.querySelectorAll('li')).toHaveLength(6)
  })
  it('falls back to one ring and no legend without dimensions', () => {
    const { container } = render(<ScoreRing score={64} maturityLevel="Defined" />)
    expect(container.querySelectorAll('path[class*="tickOff"]')).toHaveLength(1)
    expect(container.querySelector('ul')).toBeNull()
  })
})

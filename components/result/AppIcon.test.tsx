// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import AppIcon, { logoFileFor } from './AppIcon'

afterEach(cleanup)

describe('AppIcon', () => {
  it('points every mapped name at a logo file that exists', () => {
    const src = readFileSync(join(__dirname, 'AppIcon.tsx'), 'utf8')
    const names = [...src.matchAll(/^\s+'([^']+)':\s+'[^']+',?$/gm)].map(m => m[1])
    expect(names.length).toBeGreaterThan(10)
    for (const n of names) {
      const f = logoFileFor(n)
      expect(f, n).toBeTruthy()
      expect(existsSync(join(__dirname, '../../public/integrations', `${f}.svg`)), `${n} -> ${f}.svg`).toBe(true)
    }
  })
  it('has a logo for every software the catalog can recommend', () => {
    const catalog = readFileSync(join(__dirname, '../../lib/softwareCatalog.ts'), 'utf8')
    const names = [...catalog.matchAll(/^    name: '([^']+)'/gm)].map(m => m[1])
    expect(names.length).toBeGreaterThan(30)
    expect(names.filter(n => !logoFileFor(n))).toEqual([])
  })
  it('shows a logo when one exists and a letter when not', () => {
    expect(render(<AppIcon name="Notion" />).container.querySelector('img')).toBeTruthy()
    cleanup()
    const { container } = render(<AppIcon name="Unmapped Tool" />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe('U')
  })
})

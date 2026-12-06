// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import FigureOrigins from './FigureOrigins'
import type { FigureOriginItem } from '@/lib/figureOrigins'

afterEach(cleanup)

const items: FigureOriginItem[] = [
  { id: 'scores', origin: 'self', en: 'Readiness scores', id_: 'Skor kesiapan' },
  { id: 'hourly_rate', origin: 'model', en: 'Cost of an hour of work', id_: 'Biaya satu jam kerja', noteEn: 'Not given, so a market benchmark was used.', noteId: 'Tidak diisi, jadi dipakai patokan pasar.' },
]

describe('FigureOrigins', () => {
  it('renders nothing without items', () => {
    expect(render(<FigureOrigins items={undefined} locale="en" />).container.firstChild).toBeNull()
    cleanup()
    expect(render(<FigureOrigins items={[]} locale="en" />).container.firstChild).toBeNull()
  })

  it('names each origin and summarises own versus assumed', () => {
    render(<FigureOrigins items={items} locale="en" />)
    expect(screen.getByText('Self-reported')).toBeTruthy()
    expect(screen.getByText('Model estimate')).toBeTruthy()
    expect(screen.getByText(/1 of the inputs behind this report are yours; 1 are assumptions/)).toBeTruthy()
    expect(screen.getByText('Not given, so a market benchmark was used.')).toBeTruthy()
  })

  it('speaks Indonesian when asked', () => {
    render(<FigureOrigins items={items} locale="id" />)
    expect(screen.getByText('Diisi sendiri')).toBeTruthy()
    expect(screen.getByText('Estimasi model')).toBeTruthy()
    expect(screen.getByText('Dari mana angka-angka ini berasal')).toBeTruthy()
  })

  it('adds the website or document profile as its own origin', () => {
    render(<FigureOrigins items={items} locale="en" profileSource="document" />)
    expect(screen.getByText('From your document')).toBeTruthy()
    expect(screen.getByText('Company profile and observations')).toBeTruthy()
  })
})

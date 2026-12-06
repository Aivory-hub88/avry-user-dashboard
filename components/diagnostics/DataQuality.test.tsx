// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import DataQuality from './DataQuality'
import { profileTable } from '@/lib/spreadsheetQuality'

afterEach(cleanup)

const TODAY = new Date(Date.UTC(2026, 11, 6))

describe('DataQuality', () => {
  it('renders nothing without a spreadsheet', () => {
    const { container } = render(<DataQuality quality={undefined} locale="en" />)
    expect(container.innerHTML).toBe('')
  })

  it('lists the measured problems in the chosen language', () => {
    const q = profileTable([['date', ''], ['2026-01-01', 'x'], ['2026-01-01', 'x']], TODAY)
    render(<DataQuality quality={q} locale="id" />)
    expect(screen.getByText(/Kualitas spreadsheet/)).toBeTruthy()
    expect(screen.getByText('Ada kolom tanpa judul.')).toBeTruthy()
    expect(screen.getByText(/tidak mengubah skor/)).toBeTruthy()
  })

  it('says so when the sheet is clean', () => {
    const q = profileTable([['date', 'v'], ['2026-12-05', '1'], ['2026-12-06', '2']], TODAY)
    render(<DataQuality quality={q} locale="en" />)
    expect(screen.getByText(/No structural problems/)).toBeTruthy()
  })
})

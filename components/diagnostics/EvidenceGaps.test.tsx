// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import EvidenceGaps from './EvidenceGaps'
import type { EvidenceGap } from '@/lib/evidenceGaps'

afterEach(cleanup)

const items: EvidenceGap[] = [
  { id: 'hourly_rate', priority: 'high', en: 'Rate is a benchmark.', id_: 'Biaya adalah patokan.', askEn: 'Payroll cost.', askId: 'Biaya payroll.' },
  { id: 'data', priority: 'normal', en: 'No data measured.', id_: 'Belum ada data.', askEn: 'A CSV.', askId: 'Sebuah CSV.', step: '_spreadsheet' },
]

describe('EvidenceGaps', () => {
  it('renders nothing when there is nothing missing', () => {
    expect(render(<EvidenceGaps items={[]} locale="en" />).container.innerHTML).toBe('')
    expect(render(<EvidenceGaps items={undefined} locale="id" />).container.innerHTML).toBe('')
  })

  it('shows each gap with what to provide, in English', () => {
    render(<EvidenceGaps items={items} locale="en" />)
    expect(screen.getByText('Evidence still missing')).toBeTruthy()
    expect(screen.getByText('Rate is a benchmark.')).toBeTruthy()
    expect(screen.getByText('Payroll cost.')).toBeTruthy()
    expect(screen.getByText(/1 of them behind the savings figures/)).toBeTruthy()
  })

  it('shows Indonesian copy', () => {
    render(<EvidenceGaps items={items} locale="id" />)
    expect(screen.getByText('Bukti yang masih kurang')).toBeTruthy()
    expect(screen.getByText('Belum ada data.')).toBeTruthy()
  })

  it('links an item that has a step to that step of the diagnostic, and leaves the others without a button', () => {
    render(<EvidenceGaps items={items} locale="en" />)
    const links = screen.getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0].getAttribute('href')).toBe('/diagnostics/deep?step=_spreadsheet')
    expect(links[0].textContent).toBe('Add it')
  })
})

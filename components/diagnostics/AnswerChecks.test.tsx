// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import AnswerChecks from './AnswerChecks'
import { detectContradictions } from '@/lib/diagnosticContradictions'

afterEach(cleanup)

const items = detectContradictions({
  leadership_alignment: 'Fully aligned and championing',
  change_readiness: 'Resistant to change',
  data_quality: 'High quality, clean, and consistent',
  data_capture_method: ['Written on paper/notebook, then re-entered into a system later'],
})

describe('AnswerChecks', () => {
  it('renders nothing when there is nothing to flag', () => {
    const { container } = render(<AnswerChecks items={[]} locale="en" variant="report" />)
    expect(container.firstChild).toBeNull()
    const { container: c2 } = render(<AnswerChecks items={undefined} locale="en" variant="report" />)
    expect(c2.firstChild).toBeNull()
  })

  it('lists each finding with its kind, in the report language', () => {
    render(<AnswerChecks items={items} locale="id" variant="report" />)
    expect(screen.getByText('Jawaban yang perlu dicek ulang')).toBeTruthy()
    expect(screen.getByText('Bertentangan')).toBeTruthy()
    expect(screen.getByText('Cek')).toBeTruthy()
    expect(screen.getByText(/pimpinan sepenuhnya sejalan/)).toBeTruthy()
  })

  it('offers an edit action only where one is given', () => {
    const onEdit = vi.fn()
    render(<AnswerChecks items={items} locale="en" variant="review" onEdit={onEdit} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit my answers' }))
    expect(onEdit).toHaveBeenCalledTimes(1)
    cleanup()
    render(<AnswerChecks items={items} locale="en" variant="report" />)
    expect(screen.queryByRole('button')).toBeNull()
  })
})

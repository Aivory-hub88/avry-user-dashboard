// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import HoursPerProblem from './HoursPerProblem'

afterEach(cleanup)
const setup = (props = {}) => {
  const onSubmit = vi.fn()
  render(<HoursPerProblem problems={['Rekap stok', 'Penagihan telat']} initial={['', '']} locale="id" isEdit={false} onSubmit={onSubmit} onCancel={() => {}} {...props} />)
  return onSubmit
}

it('has one labelled field per problem and submits one line per filled field', () => {
  const onSubmit = setup()
  fireEvent.change(screen.getByLabelText('Penagihan telat'), { target: { value: '7,5' } })
  expect(screen.getByText('Total 7,5 jam/minggu')).toBeTruthy()
  fireEvent.click(screen.getByText('Lanjut'))
  expect(onSubmit).toHaveBeenCalledWith('Penagihan telat: 7,5 jam/minggu')
})

it('may be left empty', () => {
  const onSubmit = setup()
  fireEvent.click(screen.getByText('Lanjut'))
  expect(onSubmit).toHaveBeenCalledWith('')
})

it('refuses text and says how to fix it', () => {
  const onSubmit = setup()
  const field = screen.getByLabelText('Rekap stok')
  fireEvent.change(field, { target: { value: '5-10' } })
  fireEvent.click(screen.getByText('Lanjut'))
  expect(onSubmit).not.toHaveBeenCalled()
  expect(screen.getByRole('alert').textContent).toMatch(/angka saja/)
  expect(field.getAttribute('aria-invalid')).toBe('true')
})

it('shows an earlier text answer', () => {
  setup({ earlierText: 'rekap lama banget' })
  expect(screen.getByText(/rekap lama banget/)).toBeTruthy()
})

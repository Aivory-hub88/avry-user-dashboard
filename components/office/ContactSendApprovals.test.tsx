// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { ContactSendApprovals } from './ContactSendApprovals'
import * as api from '@/lib/contactApprovals'

vi.mock('@/lib/contactApprovals', async (orig) => ({ ...(await orig<typeof api>()), listContactApprovals: vi.fn(), decideContactApproval: vi.fn(), editContactApproval: vi.fn() }))
const m = vi.mocked(api)

const row = (over: Partial<api.ContactApproval> = {}): api.ContactApproval => ({
  approval_id: 'a'.repeat(32), agent_type: 'leads_qualifier', contact_id: 'c'.repeat(32), contact_name: 'Samuel',
  status: 'pending', text: 'Halo Samuel, besok jam 10 ya', template: null,
  estimate: { currency: 'IDR', amount: 356.65, route: 'text' }, created_at: 't', expires_at: 't', result: null, ...over,
})

beforeEach(() => { m.listContactApprovals.mockResolvedValue([row()]) })
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('ContactSendApprovals', () => {
  it('shows the contact name, the exact message and the cost', async () => {
    render(<ContactSendApprovals agentType="leads_qualifier" />)
    expect(await screen.findByText('Message to Samuel')).toBeTruthy()
    expect(screen.getByText('Halo Samuel, besok jam 10 ya')).toBeTruthy()
    expect(screen.getByText(/Estimated cost Rp356/)).toBeTruthy()
  })

  it('shows only this agent\'s pending cards', async () => {
    m.listContactApprovals.mockResolvedValue([row({ agent_type: 'customer_service' }), row({ approval_id: 'b'.repeat(32), status: 'used' })])
    const { container } = render(<ContactSendApprovals agentType="leads_qualifier" />)
    await waitFor(() => expect(m.listContactApprovals).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })

  it('approve shows the true result from the server, not "sent" by assumption', async () => {
    m.decideContactApproval.mockResolvedValue({ status: 'rejected', code: 'opted_out', reply: '❌ Pesan ke Samuel tidak dikirim: kontak ini sudah minta berhenti menerima pesan.' })
    render(<ContactSendApprovals agentType="leads_qualifier" />)
    fireEvent.click(await screen.findByRole('button', { name: /Approve/ }))
    expect(await screen.findByRole('status')).toHaveProperty('textContent', expect.stringContaining('tidak dikirim'))
    expect(screen.queryByText(/sudah terkirim/)).toBeNull()
    expect(m.decideContactApproval).toHaveBeenCalledWith('a'.repeat(32), 'approve')
  })

  it('reject calls the endpoint with reject', async () => {
    m.decideContactApproval.mockResolvedValue({ status: 'cancelled', reply: 'Oke, dibatalkan.' })
    render(<ContactSendApprovals agentType="leads_qualifier" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }))
    await waitFor(() => expect(m.decideContactApproval).toHaveBeenCalledWith('a'.repeat(32), 'reject'))
  })

  it('edit saves new text, stays pending and does not send', async () => {
    m.editContactApproval.mockResolvedValue(row({ text: 'Halo Samuel, jam 11 ya' }))
    render(<ContactSendApprovals agentType="leads_qualifier" />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Message to Samuel'), { target: { value: 'Halo Samuel, jam 11 ya' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save text' }))
    expect(await screen.findByText('Halo Samuel, jam 11 ya')).toBeTruthy()
    expect(m.editContactApproval).toHaveBeenCalledWith('a'.repeat(32), 'Halo Samuel, jam 11 ya')
    expect(m.decideContactApproval).not.toHaveBeenCalled()
  })

  it('a failed decision shows an error and keeps the card', async () => {
    m.decideContactApproval.mockRejectedValue(new Error('x'))
    render(<ContactSendApprovals agentType="leads_qualifier" />)
    fireEvent.click(await screen.findByRole('button', { name: /Approve/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/try again/)
    expect(screen.getByText('Message to Samuel')).toBeTruthy()
  })
})

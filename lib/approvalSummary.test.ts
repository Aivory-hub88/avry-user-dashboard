import { describe, it, expect } from 'vitest'
import { describeTool, summarizeApproval } from './agentApprovals'

describe('summarizeApproval', () => {
  it('reads a mail send as who gets what', () => {
    const s = summarizeApproval('aivory-mail__request_send_confirmation', {
      to: ['alvin@morvis.dev'],
      subject: 'Batagor',
      text: 'minggu begini enaknya makan batagor',
    })
    expect(s.title).toBe('Send an email')
    expect(s.rows).toEqual([
      { label: 'To', value: 'alvin@morvis.dev' },
      { label: 'Subject', value: 'Batagor' },
      { label: 'Message', value: 'minggu begini enaknya makan batagor' },
    ])
  })

  it('keeps the plain title when the arguments are missing', () => {
    const s = summarizeApproval('aivory-mail__send_mail', null)
    expect(s).toEqual({ title: 'Send an email', rows: [] })
  })

  it('leaves other tools as Toolkit — action', () => {
    expect(summarizeApproval('aivory-n8n__execute_workflow', { x: 1 })).toEqual({ title: describeTool('aivory-n8n__execute_workflow'), rows: [] })
  })

  it('cuts a long message', () => {
    const s = summarizeApproval('aivory-mail__send_mail', { to: 'a@b.c', text: 'x'.repeat(500) })
    expect(s.rows.find((r) => r.label === 'Message')!.value.length).toBeLessThan(300)
  })
})

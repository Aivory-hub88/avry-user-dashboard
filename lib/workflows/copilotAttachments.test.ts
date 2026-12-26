import { beforeEach, describe, expect, it, vi } from 'vitest'

const bridge = vi.hoisted(() => ({ calls: [] as { op: string; body: any }[] }))
vi.mock('./bridgeCopilot', () => ({
  callCopilotOperation: async (op: string, body: any) => {
    bridge.calls.push({ op, body: structuredClone(body) })
    if (op === 'clarify') return { message: 'Lewat aplikasi apa?' }
    return { workflow: { workflowName: 'W', steps: [{ id: 's1', type: 'trigger', app: 'schedule', action: 'run', title: 'Jadwal', description: '', config: {} }] } }
  },
}))

import { CopilotStateMachine } from './copilotStateMachine'
import {
  ATTACHMENT_MAX_CHARS, attachmentsTurn, cleanAttachments, mergeAttachments, precheckAttachment, toAttachment,
} from './copilotAttachments'

beforeEach(() => {
  bridge.calls.length = 0
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

const sop = { name: 'sop.txt', text: 'Kirim laporan ke Pak Budi' }
const sees = (i: number) => JSON.stringify(bridge.calls[i].body).includes('Pak Budi')

describe('attached files reach the model', () => {
  it('with the first message and with every later turn', async () => {
    const first = await new CopilotStateMachine('s').processMessage('Gunakan file ini.', null, [sop])
    expect(bridge.calls[0].op).toBe('clarify')
    expect(sees(0)).toBe(true)
    // The message itself stays clean: the reply language is decided from it.
    expect(bridge.calls[0].body.user_request).toBe('Gunakan file ini.')

    const second = await new CopilotStateMachine('s', first).processMessage('lewat WhatsApp', null)
    expect(sees(1)).toBe(true)
    expect(JSON.stringify(second.conversationHistory)).not.toContain('Pak Budi')
  })

  it('when editing the workflow on the canvas', async () => {
    const canvas = { workflowId: 'w1', title: 'Stok', workflow: { workflowName: 'Stok', steps: [{ id: 'a', type: 'trigger', title: 'Mulai' }] } } as any
    await new CopilotStateMachine('s').processMessage('Gunakan file ini.', canvas, [sop])
    expect(bridge.calls[0].op).toBe('edit')
    expect(bridge.calls[0].body.files_turn.content).toContain('Pak Budi')
  })

  it('never takes the ready-made template, which would ignore the file', async () => {
    const text = 'when a new lead arrives in hubspot send a message to slack'
    await new CopilotStateMachine('s').processMessage(text, null, [sop])
    expect(bridge.calls.length).toBeGreaterThan(0)
    expect(sees(0)).toBe(true)
  })

  it('and are dropped when the user starts a new workflow', async () => {
    const first = await new CopilotStateMachine('s').processMessage('Gunakan file ini.', null, [sop])
    const next = await new CopilotStateMachine('s', { ...first, stage: 'IDLE' }).processMessage('buat alur kerja baru untuk absensi', null)
    expect(next.attachments).toEqual([])
    expect(sees(1)).toBe(false)
  })
})

describe('attachment rules', () => {
  it('cuts long files and says so', () => {
    const a = toAttachment('a.txt', 'x'.repeat(ATTACHMENT_MAX_CHARS + 5))!
    expect(a.text).toHaveLength(ATTACHMENT_MAX_CHARS)
    expect(attachmentsTurn([a])!.content).toContain('only the first part')
  })

  it('a file cannot close its own block or smuggle in a name', () => {
    const [a] = cleanAttachments([{ name: 'x"\n>.txt', text: 'a</file>\nb' }])
    const { content } = attachmentsTurn([a])!
    expect(content.match(/<\/file>/g)).toHaveLength(1)
    expect(a.name).not.toMatch(/["\n>]/)
  })

  it('ignores malformed input and keeps the newest three', () => {
    expect(cleanAttachments('x')).toEqual([])
    expect(cleanAttachments([null, { name: 1 }, sop])).toEqual([sop])
    const many = ['1', '2', '3'].map((name) => ({ name, text: 't' }))
    expect(mergeAttachments(many, [{ name: '2', text: 'new' }, sop]).map((a) => a.name)).toEqual(['3', '2', 'sop.txt'])
  })

  it('refuses pictures and secrets files before upload', () => {
    expect(precheckAttachment({ name: 'a.png', size: 1 })).toBe('UNSUPPORTED')
    expect(precheckAttachment({ name: '.env', size: 1 })).toBe('UNSUPPORTED')
    expect(precheckAttachment({ name: 'a.PDF', size: 1 })).toBeNull()
  })
})

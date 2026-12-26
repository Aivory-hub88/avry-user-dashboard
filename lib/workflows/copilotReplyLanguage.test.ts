import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@/messages/en.json'
import id from '@/messages/id.json'
import { CopilotStateMachine, detectUserIntent, type CopilotConversationState } from './copilotStateMachine'

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}) })

const state = (stage: CopilotConversationState['stage']): CopilotConversationState => ({
  sessionId: 's', stage, userRequest: '', conversationHistory: [], testResults: null, testAttempts: 0,
  generatedWorkflow: { workflowName: 'Stok', steps: [], estimate_hours: 1, automation_score: 1, summary: '', nodeConfigs: [] },
  userApprovals: { confirmedWorkflow: true, approvedTest: false, appliedToCanvas: false },
  lastMessage: '', createdAt: '', updatedAt: '',
})
const reply = async (locale: 'en' | 'id', text: string) =>
  (await new CopilotStateMachine('s', state('AWAITING_APPLY_APPROVAL'), undefined, {}, locale).processMessage(text)).lastMessage

describe('fixed replies follow the dashboard language', () => {
  it('names the button exactly as the panel labels it', async () => {
    expect(await reply('id', 'ya')).toContain(`**${id.aether.applyCanvas}**`)
    expect(await reply('en', 'yes')).toContain(`**${en.aether.applyCanvas}**`)
  })

  it('understands the words the Indonesian replies ask for', () => {
    expect(detectUserIntent('ya')).toBe('confirm')
    expect(detectUserIntent('ubah')).toBe('edit')
    expect(detectUserIntent('tidak')).toBe('reject')
  })

  it('has the same panel texts in both languages', () => {
    expect(Object.keys(id.aether)).toEqual(Object.keys(en.aether))
    expect(Object.keys(id.aether.status)).toEqual(Object.keys(en.aether.status))
  })
})

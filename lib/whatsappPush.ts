/**
 * What the phone is told about WhatsApp CRM events. Only the contact's name and a fixed line: the message text
 * never goes through APNs. Pure, so it is easy to test; the webhook sends the notes.
 */
import type { LoggedEntry } from './whatsappInbound'
import type { DraftOutcome } from './whatsappDraftRunner'
import { latestPerContact } from './whatsappDraftRunner'
import type { PushNote } from './pushNotifyServer'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const link = (contactId: string) => (UUID.test(contactId) ? `/crm/contact/${contactId}` : undefined)
const who = (e: LoggedEntry) => e.contactName.trim() || `+${e.message.from}`

/** One push per contact, however many messages arrived in this delivery. */
export function inboundNotes(entries: LoggedEntry[]): PushNote[] {
  return latestPerContact(entries).map((e) => ({ title: who(e), body: 'New WhatsApp message', url: link(e.contactId) }))
}

/** A push when a person has to act on the draft; nothing when the reply went out or there was no draft. */
export function draftNote(e: LoggedEntry, outcome: DraftOutcome): PushNote | null {
  if (outcome === 'drafted') return { title: who(e), body: 'Reply draft is ready to review', url: link(e.contactId) }
  if (outcome === 'held') return { title: who(e), body: 'An automatic reply was held back. It needs you.', url: link(e.contactId) }
  return null
}

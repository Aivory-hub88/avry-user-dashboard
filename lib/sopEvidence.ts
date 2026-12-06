/**
 * Procedure documents (SOPs) the user may attach to the Deep Diagnostic as evidence that processes are written down.
 *
 * Only a small profile of each document is kept (name, length, how many steps it lists, whether it names an owner).
 * The text itself is read on the server for this purpose and is not stored or forwarded. A finding only: it never
 * changes a score or a figure.
 */
export const SOP_MAX_DOCS = 5
/** A document that lists at least this many steps reads as a procedure rather than a description. */
export const SOP_MIN_STEPS = 3

export interface SopProfile {
  name: string
  /** Characters of readable text. */
  chars: number
  /** Lines that look like a numbered or bulleted step. */
  steps: number
  /** Whether the text names who is responsible (PIC, owner, penanggung jawab ...). */
  hasOwner: boolean
}

const STEP_LINE = /^\s*(?:\d{1,2}[.)]|[-•*–]|(?:langkah|step|tahap)\s*\d{1,2}\b)\s*\S/i
const OWNER = /\b(?:pic|penanggung jawab|bertanggung jawab|responsible|accountable|owner|pemilik proses|disetujui oleh|approved by|dikerjakan oleh)\b/i

export function profileSop(name: string, text: string): SopProfile {
  const lines = text.split(/\r?\n/)
  return {
    name,
    chars: text.trim().length,
    steps: lines.filter(l => STEP_LINE.test(l)).length,
    hasOwner: OWNER.test(text),
  }
}

export const sopHasSteps = (p: SopProfile) => p.steps >= SOP_MIN_STEPS

/** Documents that list steps; these are what back a "processes are documented" claim. */
export const structuredSops = (list: SopProfile[] | null | undefined) => (list ?? []).filter(sopHasSteps)

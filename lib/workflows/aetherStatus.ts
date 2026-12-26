export type AetherStatusKey =
  | 'understanding' | 'question' | 'building' | 'testing' | 'fixing' | 'applying' | 'thinking'
  | 'changesReady' | 'workflowReady' | 'canvasUpdated' | 'applied' | 'idle'

/** Status shown on the Aether pill and the minimized chip. */
export interface AetherStatus {
  /** Message key under `aether.status`. */
  key: AetherStatusKey
  /** Aether is working in the background. */
  busy: boolean
  /** Something is waiting for the user (a validated proposal, or a question). */
  ready: boolean
}

const STAGE_LABEL: Record<string, AetherStatusKey> = {
  GENERATING: 'building',
  TESTING: 'testing',
  FIXING: 'fixing',
  APPLYING: 'applying',
}

export function getAetherStatus(p: {
  stage: string; loading: boolean; isStreamingReply: boolean; isTesting: boolean
  canApply: boolean; isCompleted: boolean; canvasTarget?: object | null
}): AetherStatus {
  // CLARIFYING is not "working": the state machine stays in it after Aether has
  // asked its question and is waiting for the user's answer. Reporting it as a
  // busy "Understanding your request…" left an amber pulsing dot forever while
  // Aether was actually idle. It is only busy while a request is in flight.
  if (p.stage === 'CLARIFYING') {
    return p.loading || p.isStreamingReply
      ? { key: 'understanding', busy: true, ready: false }
      : { key: 'question', busy: false, ready: true }
  }
  if (STAGE_LABEL[p.stage]) return { key: STAGE_LABEL[p.stage], busy: true, ready: false }
  if (p.isTesting) return { key: 'testing', busy: true, ready: false }
  if (p.loading || p.isStreamingReply) return { key: 'thinking', busy: true, ready: false }
  if (p.canApply) return { key: p.canvasTarget ? 'changesReady' : 'workflowReady', busy: false, ready: true }
  if (p.isCompleted) return { key: p.canvasTarget ? 'canvasUpdated' : 'applied', busy: false, ready: false }
  return { key: 'idle', busy: false, ready: false }
}

/**
 * Pulsing stage badge in the panel header. Null when nothing is in flight —
 * including CLARIFYING once Aether has asked and is waiting for the user.
 */
export function getStageBadge(stage: string, working: boolean): AetherStatusKey | null {
  if (stage === 'CLARIFYING') return working ? 'understanding' : null
  return STAGE_LABEL[stage] ?? null
}

/** Asks the server which library processes the client describes (ADR-027 stage 2). Browser side. */
import { asset } from '@/lib/asset'
import { authedFetch } from '@/lib/deployAuth'
import { validateMatches, type MatchAnswers, type ProcessMatch } from '@/lib/processMatching'

const TIMEOUT_MS = 22_000

/**
 * The checked matches, or null when the AI matcher could not answer (then the caller uses the keyword matcher).
 * An empty list is an answer: the client described nothing the library covers. Never throws.
 */
export async function fetchProcessMatches(answers: MatchAnswers): Promise<ProcessMatch[] | null> {
  try {
    const res = await authedFetch(asset('/api/diagnostics/processes'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pain_points: answers.pain_points ?? '',
        manual_processes: answers.manual_processes ?? '',
        pain_point_hours: answers.pain_point_hours ?? '',
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) return null
    const data = await res.json()
    if (!Array.isArray(data?.matches)) return null
    const matches = validateMatches(data.matches, answers)
    // Every match failing the check means a bad reply, not a client without problems.
    return data.matches.length > 0 && matches.length === 0 ? null : matches
  } catch {
    return null
  }
}

/**
 * Where the process recommendation engine stands (ADR-027 §9). Set at build time.
 *
 *   off     the original six opportunities; nothing new is sent anywhere (default)
 *   shadow  the AI matcher runs beside the original engine and only its ids and timing are logged; reports are unchanged
 *   v1      reports recommend from the process library
 *
 * Shadow and v1 send answers to the AI provider for a purpose the older consent wording does not name, so
 * lib/diagnosticConsent.ts switches wording and version with this mode.
 */
export type ProcessEngineMode = 'off' | 'shadow' | 'v1'

export function processEngineMode(value = process.env.NEXT_PUBLIC_DIAGNOSTIC_PROCESS_ENGINE): ProcessEngineMode {
  return value === 'v1' || value === 'shadow' ? value : 'off'
}

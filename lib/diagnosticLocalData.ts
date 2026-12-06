/**
 * Everything the Deep Diagnostic keeps in this browser: the answers in progress, and the cached report, result,
 * blueprint and roadmap. Cleared when the user deletes their diagnostic data.
 */
export const DIAGNOSTIC_LOCAL_KEYS = [
  'aivory_deep_diagnostic',
  'aivory_diagnostic_context',
  'aivory_deep_result',
  'aivory_blueprint',
  'aivory_roadmap',
] as const

export function clearDiagnosticLocalData(storage: Pick<Storage, 'removeItem'> | undefined = typeof localStorage === 'undefined' ? undefined : localStorage): void {
  if (!storage) return
  for (const key of DIAGNOSTIC_LOCAL_KEYS) {
    try { storage.removeItem(key) } catch { /* storage unavailable */ }
  }
}

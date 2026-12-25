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
  // "Not on the server yet" markers (lib/reportStorage.ts)
  'aivory_unsaved_context',
  'aivory_unsaved_diagnostic',
  'aivory_unsaved_blueprint',
  'aivory_unsaved_roadmap',
] as const

export function clearDiagnosticLocalData(storage: Pick<Storage, 'removeItem'> | undefined = typeof localStorage === 'undefined' ? undefined : localStorage): void {
  if (!storage) return
  for (const key of DIAGNOSTIC_LOCAL_KEYS) {
    try { storage.removeItem(key) } catch { /* storage unavailable */ }
  }
}

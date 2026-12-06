import { describe, expect, it } from 'vitest'
import { DIAGNOSTIC_LOCAL_KEYS, clearDiagnosticLocalData } from './diagnosticLocalData'

describe('clearDiagnosticLocalData', () => {
  it('removes every diagnostic key and nothing else', () => {
    const store: Record<string, string> = Object.fromEntries([...DIAGNOSTIC_LOCAL_KEYS, 'aivory_locale'].map(k => [k, '1']))
    clearDiagnosticLocalData({ removeItem: (k: string) => { delete store[k] } })
    expect(Object.keys(store)).toEqual(['aivory_locale'])
  })

  it('keeps going when one removal throws', () => {
    const removed: string[] = []
    clearDiagnosticLocalData({ removeItem: (k: string) => { if (k === DIAGNOSTIC_LOCAL_KEYS[0]) throw new Error('x'); removed.push(k) } })
    expect(removed).toHaveLength(DIAGNOSTIC_LOCAL_KEYS.length - 1)
  })
})

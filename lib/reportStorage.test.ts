// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const authedFetch = vi.fn()
let userId = 'u1'
vi.mock('@/lib/deployAuth', () => ({ authedFetch: (...a: any[]) => authedFetch(...a) }))
vi.mock('@/lib/auth', () => ({ getToken: () => 'tok', getUser: () => ({ user_id: userId }) }))

import { loadBlueprint, saveBlueprint } from './reportStorage'

const store = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v) }, removeItem: (k: string) => { store.delete(k) },
})

let row: { data: any; updatedAt: number } | null
let failSaves: boolean
const bp = (id: string) => ({ blueprint_id: id }) as any
const KEY = 'aivory_blueprint'
const MARKER = 'aivory_unsaved_blueprint'

beforeEach(() => {
  store.clear(); row = null; failSaves = false; userId = 'u1'
  authedFetch.mockReset().mockImplementation(async (_url: string, init: any = {}) => {
    if (init.method === 'POST') {
      if (failSaves) return new Response('{}', { status: 500 })
      row = { data: JSON.parse(init.body).data, updatedAt: Date.now() }
      return new Response('{"success":true}')
    }
    return new Response(JSON.stringify(row?.data ?? null), { headers: row ? { 'x-updated-at': new Date(row.updatedAt).toISOString() } : {} })
  })
})

describe('reportStorage', () => {
  it('removes the cache for an account without a report, instead of storing "null"', async () => {
    store.set(KEY, 'null')
    expect(await loadBlueprint()).toBeNull()
    expect(store.has(KEY)).toBe(false)
  })
  it('keeps a new report whose upload failed, and uploads it on the next load', async () => {
    row = { data: bp('OLD'), updatedAt: Date.now() - 60_000 }
    failSaves = true
    expect(await saveBlueprint(bp('NEW'))).toEqual({ local: true, remote: false })
    failSaves = false
    expect((await loadBlueprint())?.blueprint_id).toBe('NEW')
    await vi.waitFor(() => expect(row?.data.blueprint_id).toBe('NEW'))
    await vi.waitFor(() => expect(store.has(MARKER)).toBe(false))
  })
  it('lets a row saved later on another device win', async () => {
    failSaves = true
    await saveBlueprint(bp('MINE'))
    row = { data: bp('LATER'), updatedAt: Date.now() + 60_000 }
    expect((await loadBlueprint())?.blueprint_id).toBe('LATER')
    expect(store.has(MARKER)).toBe(false)
  })
  it('never uploads the copy into another account', async () => {
    failSaves = true
    await saveBlueprint(bp('A'))
    failSaves = false; userId = 'u2'
    expect(await loadBlueprint()).toBeNull()
    expect(row).toBeNull()
  })
  it('a load during an upload waits for it', async () => {
    row = { data: bp('OLD'), updatedAt: Date.now() - 60_000 }
    const saving = saveBlueprint(bp('NEW'))
    expect((await loadBlueprint())?.blueprint_id).toBe('NEW')
    await saving
    expect(authedFetch.mock.calls.filter(([, i]) => i?.method === 'POST')).toHaveLength(1)
  })
})

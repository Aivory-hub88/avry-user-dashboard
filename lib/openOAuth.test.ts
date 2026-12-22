// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { openOAuthWindow } from './openOAuth'

type W = Window & { __AIVORY_APP__?: unknown }

afterEach(() => {
  delete (window as W).__AIVORY_APP__
  vi.restoreAllMocks()
})

it('reports a blocked popup in a browser', () => {
  vi.spyOn(window, 'open').mockReturnValue(null)
  expect(openOAuthWindow('https://provider.example/')).toBe(false)
})

it('reports a failure in an app build that cannot open windows', () => {
  ;(window as W).__AIVORY_APP__ = { platform: 'ios' }
  vi.spyOn(window, 'open').mockReturnValue(null)
  expect(openOAuthWindow('https://provider.example/')).toBe(false)
})

it('treats null as opened in an app build that hands windows to Safari', () => {
  ;(window as W).__AIVORY_APP__ = { platform: 'ios', opensWindows: true }
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  expect(openOAuthWindow('https://provider.example/')).toBe(true)
  expect(open).toHaveBeenCalledOnce()
})

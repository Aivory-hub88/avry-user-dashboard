// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react'
import { openCopilotPanel, useCopilotPanel } from './useCopilotPanel'

afterEach(() => { cleanup(); document.body.innerHTML = '' })

describe('useCopilotPanel', () => {
  it('opens from a button elsewhere on the page', () => {
    const { result } = renderHook(() => useCopilotPanel())
    expect(result.current.mode).toBe('closed')
    act(() => openCopilotPanel())
    expect(result.current.mode).toBe('open')
  })

  it('opens with "/" and closes with Escape', () => {
    const { result } = renderHook(() => useCopilotPanel())
    fireEvent.keyDown(document.body, { key: '/' })
    expect(result.current.mode).toBe('open')
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(result.current.mode).toBe('closed')
  })

  it('leaves "/" alone while typing in a field', () => {
    const input = document.body.appendChild(document.createElement('input'))
    const { result } = renderHook(() => useCopilotPanel())
    fireEvent.keyDown(input, { key: '/' })
    expect(result.current.mode).toBe('closed')
  })
})

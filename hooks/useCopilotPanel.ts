'use client'

import { useState, useEffect, useCallback } from 'react'

/** closed = pill in the top bar · open = full panel · minimized = draggable chip */
export type CopilotPanelMode = 'closed' | 'open' | 'minimized'

const OPEN_EVENT = 'aivory:open-copilot'

/** Opens the panel from anywhere on the page, e.g. the button on the empty Workflow page. */
export function openCopilotPanel() {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

function isTyping(target: EventTarget | null) {
  return target instanceof HTMLElement &&
    (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

export function useCopilotPanel() {
  const [mode, setMode] = useState<CopilotPanelMode>('closed')

  const open = useCallback(() => setMode('open'), [])
  const close = useCallback(() => setMode('closed'), [])
  const minimize = useCallback(() => setMode('minimized'), [])
  const restore = useCallback(() => setMode('open'), [])

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // ⌘K: pill → panel, panel → pill, chip → panel
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setMode(prev => (prev === 'open' ? 'closed' : 'open'))
      }
      // "/" opens the panel, unless it is being typed into a field
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTyping(e.target)) {
        e.preventDefault()
        setMode('open')
      }
      if (e.key === 'Escape') {
        setMode(prev => (prev === 'open' ? 'closed' : prev))
      }
    }
    const onOpen = () => setMode('open')
    document.addEventListener('keydown', handler)
    window.addEventListener(OPEN_EVENT, onOpen)
    return () => {
      document.removeEventListener('keydown', handler)
      window.removeEventListener(OPEN_EVENT, onOpen)
    }
  }, [])

  return { mode, isOpen: mode !== 'closed', open, close, minimize, restore }
}

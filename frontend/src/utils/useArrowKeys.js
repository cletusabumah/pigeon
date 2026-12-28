import { useEffect } from 'react'

const STEPS = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -Infinity, ArrowDown: Infinity }

/**
 * Lets people go through a game with the arrow keys: left and right by one move, up and down to
 * the start and the end. In a field they still move the cursor, and in a photo they scroll.
 * @param {(by: number) => boolean | void} onStep  returns false if it has no use for the key
 */
export function useArrowKeys(onStep) {
  useEffect(() => {
    const press = (e) => {
      const by = STEPS[e.key]
      if (!by || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.target.closest?.('input, select, textarea, dialog, [role="region"]')) return
      if (onStep(by) !== false) e.preventDefault()
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  })
}

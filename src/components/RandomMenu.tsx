import { useEffect, useRef } from 'react'
import { DiceIcon } from './DiceIcon'
import { arrowNav, useDropdown } from './useDropdown'

type Props = {
  onChords: () => void
  onInstruments: () => void
  onBoth: () => void
}

/**
 * Compact Random menu on the Stage Strip: keeps all three randomize options
 * (chords, instruments, both) one click away without permanently taking 250px of toolbar.
 */
export function RandomMenu({ onChords, onInstruments, onBoth }: Props) {
  const { open, setOpen, rootRef } = useDropdown()
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) panelRef.current?.querySelector<HTMLElement>('.menu-item')?.focus()
  }, [open])

  const pick = (fn: () => void) => {
    setOpen(false)
    fn()
  }

  return (
    <div className="dropdown random-menu" ref={rootRef}>
      <button
        className="dropdown-trigger small random-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Random"
        title="Roll random chords, instruments, or both"
        onClick={() => setOpen((o) => !o)}
      >
        <DiceIcon />
        <span className="random-word">Random</span>
        <span className="caret" aria-hidden>
          ▾
        </span>
      </button>
      {open && (
        <div className="dropdown-panel random-panel" role="menu" aria-label="Randomize" ref={panelRef} onKeyDown={arrowNav('.menu-item')}>
          <button className="menu-item" role="menuitem" onClick={() => pick(onChords)}>
            <span className="menu-title">Random chords</span>
            <span className="menu-desc">Try a random progression (keeps your instruments)</span>
          </button>
          <button className="menu-item" role="menuitem" onClick={() => pick(onInstruments)}>
            <span className="menu-title">Random instruments</span>
            <span className="menu-desc">Pick a random groove preset (keeps your chords &amp; tempo)</span>
          </button>
          <button className="menu-item" role="menuitem" onClick={() => pick(onBoth)}>
            <span className="menu-title">Random both</span>
            <span className="menu-desc">A random progression with its matching instruments</span>
          </button>
        </div>
      )}
    </div>
  )
}

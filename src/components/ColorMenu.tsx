import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { SECTION_SWATCHES } from '../color'
import { arrowNav } from './useDropdown'

type Props = {
  /** Where it opens, in viewport pixels (where the section menu was). */
  x: number
  y: number
  /** Whose color it is: "Chorus". */
  title: string
  /** The current color ("#rrggbb"), or null for gray. */
  color: string | null
  /** A swatch: one undo step, and the menu closes. */
  onPick: (color: string) => void
  /** The custom picker is being dragged: every change goes to one undo step, begun by onLiveStart. */
  onLiveStart: () => void
  onLive: (color: string) => void
  onClose: () => void
}

/**
 * A section's color (T35): a dozen swatches, plus "Custom" (the browser's color picker) for any
 * other. Looks like the chord menu and closes the same way, except on the window losing focus
 * (the browser's picker can take it).
 */
export function ColorMenu({ x, y, title, color, onPick, onLiveStart, onLive, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const margin = 8
    setPos({
      left: Math.max(margin, Math.min(x, window.innerWidth - box.width - margin)),
      top: Math.max(margin, Math.min(y, window.innerHeight - box.height - margin)),
    })
  }, [x, y])

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-checked="true"], button')?.focus()
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  const live = useRef(false)
  const current = color?.toLowerCase() ?? null

  return (
    <div
      ref={ref}
      className="chord-menu color-menu"
      role="dialog"
      aria-label={`Color of ${title}`}
      style={pos}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="chord-menu-title">Color of {title}</div>
      <div className="color-swatches" role="radiogroup" aria-label="Colors" onKeyDown={arrowNav('.color-swatch')}>
        {SECTION_SWATCHES.map((s) => (
          <button
            key={s.color}
            className="color-swatch"
            role="radio"
            aria-checked={s.color === current}
            aria-label={s.name}
            title={s.name}
            style={{ background: s.color }}
            onClick={() => {
              onClose()
              onPick(s.color)
            }}
          />
        ))}
      </div>
      <label className="color-custom" title="Any color">
        <input
          type="color"
          value={current ?? '#8b919b'}
          onChange={(e) => {
            if (!live.current) {
              live.current = true
              onLiveStart()
            }
            onLive(e.target.value)
          }}
        />
        Custom…
      </label>
    </div>
  )
}

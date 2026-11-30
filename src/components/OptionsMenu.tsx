import { useState } from 'react'
import { MAX_BPM, MIN_BPM } from '../track'

/**
 * Tempo you can type freely: a value in range applies as soon as it's typed (so "127"
 * works even though "1" and "12" are too slow on the way), and on leaving the field
 * (or Enter) anything out of range is clamped and anything unreadable goes back.
 */
export function TempoInput({ bpm, onBpm }: { bpm: number; onBpm: (bpm: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    if (text === null) return
    const n = Math.round(Number(text))
    if (text.trim() !== '' && Number.isFinite(n)) onBpm(Math.min(MAX_BPM, Math.max(MIN_BPM, n)))
    setText(null)
  }
  return (
    <input
      type="number"
      min={MIN_BPM}
      max={MAX_BPM}
      value={text ?? bpm}
      aria-label="Tempo (BPM)"
      onChange={(e) => {
        setText(e.target.value)
        const n = Number(e.target.value)
        if (e.target.value !== '' && Number.isInteger(n) && n >= MIN_BPM && n <= MAX_BPM) onBpm(n)
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
      }}
    />
  )
}

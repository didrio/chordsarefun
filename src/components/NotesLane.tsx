import { useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { Note } from 'tonal'
import { canInvert, chordIntervals, invert, inversionName, noteAt, shiftOctave, type Chord } from '../music/chord'
import { noteInKey, rootDegree, scaleNotes, type ModeName } from '../music/theory'
import { chordPartVoicing } from '../music/patterns'
import { chordClips, clipEnd, type Clip } from '../music/timeline'
import type { ClickMods } from '../selection'
import type { Group } from '../song'
import { tint } from './tint'

type Props = {
  clips: Clip[]
  groups?: Group[]
  totalTicks: number
  songTicks?: number
  tonic: string
  mode: ModeName
  selectedIds: string[]
  /** Whether the bass part plays (if not, slash chords show their low bass note here). */
  bassOn: boolean
  /** A chord's notes were clicked: select it (same modifiers as the track). */
  onSelect?: (id: string, mods: ClickMods) => void
  /** A vertical drag-to-invert started on a chord's note stack (one undo step per drag). */
  onVoiceStart?: () => void
  /** Live chord update while dragging vertically (inversion or Shift+octave). */
  onVoiceChange?: (id: string, next: Chord) => void
  /** Quick ↑/↓ inversion button on a selected chord's note stack (one undo step). */
  onInvert?: (id: string, dir: 1 | -1) => void
}

/** Height of one semitone row, in px. */
const ROW = 7
/** Empty rows shown above the highest and below the lowest note. */
const PADDING_ROWS = 3
/** Space kept clear on the left for the octave labels (C3, C4, ...). */
const LABEL_GUTTER_PX = 26
/** Pixels of vertical travel before a click turns into a drag-to-invert gesture. */
const DRAG_THRESHOLD_PX = 6
/** Vertical pixels per inversion (or octave) step while dragging. */
const STEP_PX = 14
const BLACK = new Set([1, 3, 6, 8, 10])

const pct = (ticks: number, total: number) => `${(ticks / total) * 100}%`
const chromaOf = (midi: number) => ((midi % 12) + 12) % 12

/** Name for a pitch class: the chord's spelling if it's in the chord, else the key's, else a flat. */
function spell(chroma: number, chord: Chord, tonic: string, mode: ModeName): string {
  const inChord = chordIntervals(chord)
    .map((i) => noteAt(chord.root, i))
    .find((n) => Note.chroma(n) === chroma)
  if (inChord) return inChord
  if (chord.bass && Note.chroma(chord.bass) === chroma) return chord.bass
  return scaleNotes(tonic, mode).find((n) => Note.chroma(n) === chroma) ?? Note.pitchClass(Note.fromMidi(chroma + 60))
}

/** Step a chord by `steps` inversions (or whole octaves when `octave` is true), clamped to valid range. */
function stepChord(base: Chord, steps: number, octave: boolean): Chord {
  let cur = base
  const dir: 1 | -1 = steps > 0 ? 1 : -1
  for (let i = 0; i < Math.abs(steps); i++) {
    if (octave) {
      const moved = shiftOctave(cur, dir)
      if (!moved) break
      cur = moved
    } else {
      if (!canInvert(cur, dir)) break
      cur = invert(cur, dir)
    }
  }
  return cur
}

/**
 * Fused voice-leading piano roll attached directly beneath the chord track:
 * one row per semitone, connecting lines to show voice leading, striped bars for
 * out-of-key notes. Click a chord's notes to select it, drag vertically to invert
 * (Shift+drag for octaves), or use the subtle ↑/↓ buttons on the selected stack.
 */
export function NotesLane({
  clips,
  groups = [],
  totalTicks,
  songTicks,
  tonic,
  mode,
  selectedIds,
  bassOn,
  onSelect,
  onVoiceStart,
  onVoiceChange,
  onInvert,
}: Props) {
  const sorted = chordClips(clips).sort((a, b) => a.start - b.start)
  const voiced = sorted.map((clip) => ({ clip, notes: chordPartVoicing(clip.chord, bassOn) }))
  const [dragging, setDragging] = useState<{ id: string; label: string } | null>(null)
  const dragRef = useRef<{
    id: string
    base: Chord
    originY: number
    started: boolean
    lastSteps: number
    octave: boolean
  } | null>(null)

  if (voiced.length === 0) {
    return (
      <div className="notes-lane notes-lane-empty">
        <span className="muted">Add chords above to see and shape their voice leading here.</span>
      </div>
    )
  }

  const all = voiced.flatMap((v) => v.notes)
  const lo = Math.min(...all) - PADDING_ROWS
  const hi = Math.max(...all) + PADDING_ROWS
  const rows = hi - lo + 1
  const top = (midi: number) => (hi - midi) * ROW
  const height = rows * ROW

  // Notes sit inset in their clip, so the connecting lines show in the gaps.
  const inset = (clip: Clip) => Math.min(clip.length * 0.12, totalTicks * 0.01)

  const onClipDown = (clip: Clip & { chord: Chord }, e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    if ((e.target as Element).closest('button')) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      id: clip.id,
      base: clip.chord,
      originY: e.clientY,
      started: false,
      lastSteps: 0,
      octave: e.shiftKey,
    }
  }

  const onClipMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d || !onVoiceChange) return
    const dy = d.originY - e.clientY // up = higher inversion
    if (!d.started) {
      if (Math.abs(dy) < DRAG_THRESHOLD_PX) return
      d.started = true
      d.octave = e.shiftKey
      onVoiceStart?.()
    }
    const steps = Math.trunc(dy / STEP_PX)
    if (steps === d.lastSteps) return
    d.lastSteps = steps
    const next = stepChord(d.base, steps, d.octave)
    onVoiceChange(d.id, next)
    setDragging({ id: d.id, label: d.octave ? (steps >= 0 ? 'Octave up' : 'Octave down') : inversionName(next) })
  }

  const onClipUp = (clip: Clip, e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    dragRef.current = null
    setDragging(null)
    if (!d || !d.started) {
      onSelect?.(clip.id, { shift: e.shiftKey, toggle: e.metaKey || e.ctrlKey })
    }
  }

  return (
    <div className={dragging ? 'notes-lane attached dragging-voice' : 'notes-lane attached'} style={{ height }}>
      {/* Group tint bands across the full song piano roll */}
      {groups.map((g) => (
        <div
          key={g.id}
          className="lane-group-band"
          style={{
            left: pct(g.start, totalTicks),
            width: pct(g.length, totalTicks),
            ...tint(g.color),
          }}
          aria-hidden
        >
          <span className="lane-group-tag">{g.name}</span>
        </div>
      ))}
      {songTicks !== undefined && songTicks < totalTicks && (
        <div className="lane-beyond" style={{ left: pct(songTicks, totalTicks), right: 0 }} aria-hidden />
      )}
      {Array.from({ length: rows }, (_, i) => {
        const midi = hi - i
        const c = chromaOf(midi)
        const classes = ['lane-row', BLACK.has(c) && 'black', c === 0 && 'c-row']
        return (
          <div key={midi} className={classes.filter(Boolean).join(' ')} style={{ top: i * ROW, height: ROW }}>
            {c === 0 && <span className="row-label">C{Math.floor(midi / 12) - 1}</span>}
          </div>
        )
      })}

      <svg className="lane-lines" viewBox={`0 0 ${totalTicks} ${height}`} preserveAspectRatio="none" aria-hidden>
        {voiced.slice(0, -1).map(({ clip, notes }, i) => {
          const next = voiced[i + 1]
          const x1 = clipEnd(clip) - inset(clip)
          const x2 = next.clip.start + inset(next.clip)
          return notes.map((n) => {
            const m = next.notes.reduce((best, x) => (Math.abs(x - n) < Math.abs(best - n) ? x : best), next.notes[0])
            return (
              <line
                key={`${clip.id}-${n}`}
                x1={x1}
                x2={x2}
                y1={top(n) + ROW / 2}
                y2={top(m) + ROW / 2}
                className={m === n ? 'held' : undefined}
                vectorEffect="non-scaling-stroke"
              />
            )
          })
        })}
      </svg>

      {voiced.map(({ clip, notes }) => {
        const degree = rootDegree(clip.chord, tonic, mode)
        const ins = inset(clip)
        const selected = selectedIds.includes(clip.id)
        const isDrag = dragging?.id === clip.id
        const style = {
          left: `max(${pct(clip.start + ins, totalTicks)}, ${LABEL_GUTTER_PX}px)`,
          right: pct(totalTicks - (clipEnd(clip) - ins), totalTicks),
          '--hue': degree === null ? undefined : (degree * 360) / 7,
        } as CSSProperties
        return (
          <div
            key={clip.id}
            className={['lane-clip', selected && 'selected', isDrag && 'dragging'].filter(Boolean).join(' ')}
            data-diatonic={degree === null ? 'no' : 'yes'}
            data-clip-id={clip.id}
            style={style}
            title="Click to select · Drag up/down to change inversion (Shift+drag for octave)"
            onPointerDown={(e) => onClipDown(clip, e)}
            onPointerMove={onClipMove}
            onPointerUp={(e) => onClipUp(clip, e)}
            onPointerCancel={() => {
              dragRef.current = null
              setDragging(null)
            }}
          >
            {notes.map((m) => {
              const name = spell(chromaOf(m), clip.chord, tonic, mode)
              const out = !noteInKey(name, tonic, mode)
              return (
                <div
                  key={m}
                  className={out ? 'lane-note out' : 'lane-note'}
                  style={{ top: top(m), height: ROW }}
                  title={`${name}${out ? ' (not in the key)' : ''}`}
                >
                  <span className="lane-note-name">{name}</span>
                </div>
              )
            })}
            {isDrag && <span className="lane-drag-pill">{dragging.label}</span>}
            {selected && !isDrag && onInvert && (
              <span className="lane-nudge" onPointerDown={(e) => e.stopPropagation()}>
                <button
                  className="lane-nudge-btn"
                  aria-label="Higher inversion"
                  title="Higher inversion (↑)"
                  disabled={!canInvert(clip.chord, 1)}
                  onClick={() => onInvert(clip.id, 1)}
                >
                  ↑
                </button>
                <button
                  className="lane-nudge-btn"
                  aria-label="Lower inversion"
                  title="Lower inversion (↓)"
                  disabled={!canInvert(clip.chord, -1)}
                  onClick={() => onInvert(clip.id, -1)}
                >
                  ↓
                </button>
              </span>
            )}
          </div>
        )
      })}
      <span className="lane-hint-pill" aria-hidden>
        drag notes ↕ to invert · <span className="out-swatch" /> outside key
      </span>
      <div className="playhead" />
    </div>
  )
}

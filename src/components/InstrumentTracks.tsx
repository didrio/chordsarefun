import { useRef, type PointerEvent } from 'react'
import { BASS_PATTERNS, DRUM_PATTERNS } from '../music/patterns'
import { BASS_SOUNDS } from '../music/sound'
import { freeKey, IS_MAC } from '../platform'
import { snap } from '../music/timeline'
import type { GrooveSettings } from '../music/grooves'
import type { BassClip, DrumClip, SpanClip } from '../song'

export type InstTrackKind = 'bass' | 'drums'

type LaneProps<T extends SpanClip> = {
  kind: InstTrackKind
  clips: T[]
  muted: boolean
  canvasTicks: number
  songTicks: number
  barTicks: number
  gridTicks: number
  selectedId: string | null
  labelOf: (clip: T) => string
  onSelect: (id: string) => void
  onAdd: (atTick: number) => void
  onMoveStart: () => void
  onMove: (id: string, startTick: number) => void
  onResizeStart: () => void
  onResize: (id: string, edge: 'start' | 'end', tick: number) => void
  onMenu: (id: string, x: number, y: number, atTick: number) => void
  onRemove: (id: string) => void
}

const pct = (ticks: number, total: number) => `${(ticks / total) * 100}%`

function labelForBass(c: BassClip): string {
  const s = BASS_SOUNDS.find((x) => x.id === c.sound)?.label ?? c.sound
  const p = BASS_PATTERNS.find((x) => x.id === c.pattern)?.label ?? c.pattern
  return `${s} · ${p}`
}

function labelForDrum(c: DrumClip): string {
  return DRUM_PATTERNS.find((x) => x.id === c.pattern)?.label ?? c.pattern
}

function SpanLane<T extends SpanClip>({
  kind,
  clips,
  muted,
  canvasTicks,
  songTicks,
  barTicks,
  gridTicks,
  selectedId,
  labelOf,
  onSelect,
  onAdd,
  onMoveStart,
  onMove,
  onResizeStart,
  onResize,
  onMenu,
  onRemove,
}: LaneProps<T>) {
  const laneRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<
    | { mode: 'move'; id: string; grabOffset: number; originX: number; moved: boolean }
    | { mode: 'resize'; id: string; edge: 'start' | 'end' }
    | null
  >(null)

  const ticksAt = (clientX: number) => {
    const r = laneRef.current!.getBoundingClientRect()
    return Math.min(Math.max((clientX - r.left) / r.width, 0), 1) * canvasTicks
  }

  const snapTick = (t: number, free: boolean) => (gridTicks && !free ? snap(t, gridTicks, 'round', barTicks) : Math.round(t))

  const bars = Math.round(canvasTicks / barTicks)

  return (
    <div
      ref={laneRef}
      className={['inst-lane', `inst-lane-${kind}`, muted && 'muted-lane'].filter(Boolean).join(' ')}
      role="region"
      aria-label={kind === 'bass' ? 'Bass track' : 'Drums track'}
      onDoubleClick={(e) => {
        if ((e.target as Element).closest('.inst-clip')) return
        onAdd(ticksAt(e.clientX))
      }}
    >
      {Array.from({ length: bars }, (_, i) => (
        <div
          key={i}
          className={i * barTicks >= songTicks ? 'inst-bar beyond' : 'inst-bar'}
          style={{ left: pct(i * barTicks, canvasTicks), width: pct(barTicks, canvasTicks) }}
        />
      ))}
      {songTicks < canvasTicks && <div className="song-end-line" style={{ left: pct(songTicks, canvasTicks) }} aria-hidden />}

      {clips.map((c) => {
        const selected = selectedId === c.id
        const label = labelOf(c)
        const startMove = (e: PointerEvent<HTMLDivElement>) => {
          if (e.button !== 0 || (e.target as Element).closest('button, .handle')) return
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
          dragRef.current = {
            mode: 'move',
            id: c.id,
            grabOffset: ticksAt(e.clientX) - c.start,
            originX: e.clientX,
            moved: false,
          }
        }
        const startResize = (edge: 'start' | 'end') => (e: PointerEvent<HTMLDivElement>) => {
          if (e.button !== 0) return
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
          dragRef.current = { mode: 'resize', id: c.id, edge }
          onResizeStart()
        }
        const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
          const d = dragRef.current
          if (!d) return
          if (d.mode === 'move') {
            if (!d.moved) {
              if (Math.abs(e.clientX - d.originX) < 4) return
              d.moved = true
              onMoveStart()
            }
            const next = snapTick(ticksAt(e.clientX) - d.grabOffset, freeKey(e))
            onMove(d.id, next)
          } else {
            const next = snapTick(ticksAt(e.clientX), freeKey(e))
            onResize(d.id, d.edge, next)
          }
        }
        const onPointerUp = () => {
          const d = dragRef.current
          dragRef.current = null
          if (d?.mode === 'move' && !d.moved) onSelect(c.id)
        }
        return (
          <div
            key={c.id}
            className={selected ? 'inst-clip selected' : 'inst-clip'}
            style={{
              left: `calc(${pct(c.start, canvasTicks)} + 2px)`,
              width: `calc(${pct(c.length, canvasTicks)} - 4px)`,
            }}
            title={`${label} — click to edit, drag to move, drag edges to resize, right-click for actions`}
            onPointerDown={startMove}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => (dragRef.current = null)}
            onContextMenu={(e) => {
              e.preventDefault()
              if (IS_MAC && e.ctrlKey) return
              onSelect(c.id)
              onMenu(c.id, e.clientX, e.clientY, ticksAt(e.clientX))
            }}
          >
            <div className="handle start" onPointerDown={startResize('start')} onPointerMove={onPointerMove} onPointerUp={onPointerUp} />
            <span className="inst-clip-label">{label}</span>
            {selected && (
              <button
                className="inst-clip-more"
                tabIndex={-1}
                aria-label={`More actions for ${label}`}
                title="Split, duplicate or delete"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect()
                  onMenu(c.id, r.left, r.bottom + 4, c.start + c.length / 2)
                }}
              >
                ⋯
              </button>
            )}
            <button
              className="inst-clip-remove"
              tabIndex={-1}
              aria-label={`Remove ${label}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => onRemove(c.id)}
            >
              ×
            </button>
            <div className="handle end" onPointerDown={startResize('end')} onPointerMove={onPointerMove} onPointerUp={onPointerUp} />
          </div>
        )
      })}
      <div className="playhead" />
    </div>
  )
}

export type InstrumentLanesProps = {
  bassClips: BassClip[]
  drumClips: DrumClip[]
  groove: GrooveSettings
  canvasTicks: number
  songTicks: number
  barTicks: number
  gridTicks: number
  selected: { kind: InstTrackKind; id: string } | null
  onSelect: (kind: InstTrackKind, id: string) => void
  onAdd: (kind: InstTrackKind, atTick: number) => void
  onMoveStart: () => void
  onMove: (kind: InstTrackKind, id: string, startTick: number) => void
  onResizeStart: () => void
  onResize: (kind: InstTrackKind, id: string, edge: 'start' | 'end', tick: number) => void
  onMenu: (kind: InstTrackKind, id: string, x: number, y: number, atTick: number) => void
  onRemove: (kind: InstTrackKind, id: string) => void
}

/** Decoupled Bass & Drums clip lanes, pixel-locked inside the shared DAW canvas. */
export function InstrumentLanes(props: InstrumentLanesProps) {
  return (
    <div className="inst-lanes">
      <SpanLane
        kind="bass"
        clips={props.bassClips}
        muted={!props.groove.bass.on}
        canvasTicks={props.canvasTicks}
        songTicks={props.songTicks}
        barTicks={props.barTicks}
        gridTicks={props.gridTicks}
        selectedId={props.selected?.kind === 'bass' ? props.selected.id : null}
        labelOf={labelForBass}
        onSelect={(id) => props.onSelect('bass', id)}
        onAdd={(at) => props.onAdd('bass', at)}
        onMoveStart={props.onMoveStart}
        onMove={(id, start) => props.onMove('bass', id, start)}
        onResizeStart={props.onResizeStart}
        onResize={(id, edge, t) => props.onResize('bass', id, edge, t)}
        onMenu={(id, x, y, at) => props.onMenu('bass', id, x, y, at)}
        onRemove={(id) => props.onRemove('bass', id)}
      />
      <SpanLane
        kind="drums"
        clips={props.drumClips}
        muted={!props.groove.drums.on}
        canvasTicks={props.canvasTicks}
        songTicks={props.songTicks}
        barTicks={props.barTicks}
        gridTicks={props.gridTicks}
        selectedId={props.selected?.kind === 'drums' ? props.selected.id : null}
        labelOf={labelForDrum}
        onSelect={(id) => props.onSelect('drums', id)}
        onAdd={(at) => props.onAdd('drums', at)}
        onMoveStart={props.onMoveStart}
        onMove={(id, start) => props.onMove('drums', id, start)}
        onResizeStart={props.onResizeStart}
        onResize={(id, edge, t) => props.onResize('drums', id, edge, t)}
        onMenu={(id, x, y, at) => props.onMenu('drums', id, x, y, at)}
        onRemove={(id) => props.onRemove('drums', id)}
      />
    </div>
  )
}

/** Compact DAW track headers on the left edge when Bass & Drums tracks are shown. */
export function TrackHeaders({
  groove,
  hasGroups,
  voicingHeight,
  onTogglePart,
  onSlideStart,
  onVolume,
}: {
  groove: GrooveSettings
  hasGroups: boolean
  /** Height of the open Voicing lane (or 0 when collapsed), so Bass/Drums headers align cleanly. */
  voicingHeight: number
  onTogglePart: (part: 'chords' | 'bass' | 'drums') => void
  onSlideStart: () => void
  onVolume: (part: 'chords' | 'bass' | 'drums', volume: number) => void
}) {
  const row = (part: 'chords' | 'bass' | 'drums', label: string, className: string) => {
    const p = groove[part]
    return (
      <div className={`track-head-row ${className}${p.on ? '' : ' off'}`}>
        <button
          className="track-mute-btn"
          aria-pressed={p.on}
          title={`${label}: ${p.on ? 'On (click to mute)' : 'Muted (click to unmute)'}`}
          onClick={() => onTogglePart(part)}
        >
          <span className="track-dot" aria-hidden />
          <span className="track-head-name">{label}</span>
        </button>
        <input
          type="range"
          className="track-vol"
          min={0}
          max={1}
          step={0.01}
          value={p.volume}
          aria-label={`${label} track volume`}
          onPointerDown={onSlideStart}
          onKeyDown={onSlideStart}
          onChange={(e) => onVolume(part, Number(e.target.value))}
        />
      </div>
    )
  }

  return (
    <div className="track-headers" aria-label="Track controls">
      <div className="track-head-ruler" aria-hidden />
      {hasGroups && <div className="track-head-groups" aria-hidden />}
      {row('chords', 'Chords', 'head-chords')}
      {voicingHeight > 0 && <div className="track-head-voicing" style={{ height: voicingHeight }} aria-hidden />}
      {row('bass', 'Bass', 'head-bass')}
      {row('drums', 'Drums', 'head-drums')}
    </div>
  )
}

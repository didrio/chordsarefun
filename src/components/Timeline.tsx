import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react'
import { clipSpokenName } from '../dropLabel'
import { analyzeChord } from '../music/analysis'
import { chordName, voicedNoteNames, type Chord } from '../music/chord'
import { readChordInput } from '../music/parse'
import { copyKey, freeKey, IS_MAC } from '../platform'
import type { ClickMods } from '../selection'
import { rootDegree, type ModeName } from '../music/theory'
import { clipEnd, snap, type Clip, type ClipChange } from '../music/timeline'
import type { Group } from '../song'
import { NameInput } from './SessionBrowser'
import { tint } from './tint'

export type LoopRange = { start: number; end: number }
export type TimeRange = { start: number; end: number }

type Props = {
  trackRef: RefObject<HTMLDivElement | null>
  /** Clips to display: the real track, or a drag preview of it. */
  clips: Clip[]
  /** Decoupled groups wrapping spans on the timeline. */
  groups: Group[]
  /** Selected group id (when a group header was clicked). */
  selectedGroupId: string | null
  /** Group id currently being renamed inline. */
  renamingGroupId: string | null
  /** Total ticks of the full scrollable/zoomable canvas. */
  totalTicks: number
  /** Active song length in ticks (<= totalTicks); bars beyond this are open extension space. */
  songTicks: number
  gridTicks: number
  barTicks: number
  beatTicks: number
  tonic: string
  mode: ModeName
  selectedIds: string[]
  inspectedId: string | null
  isPlaying: boolean
  playhead: number
  playheadAt: () => number | null
  onSeek: (ticks: number) => void
  loop: boolean
  loopRange: LoopRange | null
  onLoopRange: (range: LoopRange | null) => void
  /** Persistent highlighted time selection (from marquee drag across empty space and/or chords). */
  timeRange: TimeRange | null
  onTimeRange: (range: TimeRange | null) => void
  /** Dragging the Song End marker on the ruler resizes the song length in bars. */
  onSongBars?: (bars: number) => void
  dragging: boolean
  placingIds: string[]
  liftedIds: string[]
  changes: Map<string, ClipChange> | null
  invalid: boolean
  onSelect: (id: string | null) => void
  onActivate: (clip: Clip, mods: ClickMods) => void
  onClipPointerDown: (clip: Clip, e: PointerEvent, grabOffset: number) => void
  onResizeStart: (id: string, edge: 'start' | 'end') => void
  onResize: (id: string, edge: 'start' | 'end', ticks: number) => void
  onRemove: (id: string) => void
  onMenu: (clip: Clip, x: number, y: number) => void
  onMarquee: (ids: string[]) => void
  onSpaceMenu: (ticks: number, x: number, y: number) => void
  onCreateEmpty: (ticks: number) => void
  onQuickType?: (clip: Clip, chord: Chord, fresh: boolean) => void
  // Group interactions
  onGroupSelect: (id: string) => void
  onGroupLoop: (group: Group) => void
  onGroupMenu: (group: Group, x: number, y: number) => void
  onGroupRename: (id: string, name: string | null) => void
  onGroupMoveStart: () => void
  onGroupMove: (id: string, targetStart: number) => void
  onGroupCopyDrop: (id: string, targetStart: number) => void
  onGroupResizeStart: () => void
  onGroupResize: (id: string, edge: 'start' | 'end', targetTick: number) => void
  /** Fused voice-leading piano roll and/or Bass & Drums lanes attached seamlessly beneath the chord track. */
  attachedLane?: ReactNode
  emptyState: ReactNode
}

const pct = (ticks: number, total: number) => `${(ticks / total) * 100}%`
const MARQUEE_THRESHOLD_PX = 4
const CLIP_GAP_PX = 2

const clipBox = (clip: Clip, total: number) => ({
  left: `calc(${pct(clip.start, total)} + ${CLIP_GAP_PX}px)`,
  width: `calc(${pct(clip.length, total)} - ${CLIP_GAP_PX * 2}px)`,
})

const CHANGE_LABELS: Record<ClipChange, { icon: string; text: string }> = {
  swap: { icon: '⇄', text: 'swap' },
  replace: { icon: '↻', text: 'replace' },
  left: { icon: '←', text: 'shift' },
  right: { icon: '→', text: 'shift' },
  squeeze: { icon: '⇤', text: 'squeeze' },
}

const menuOnContext = (props: Props, clip: Clip) => (e: MouseEvent) => {
  e.preventDefault()
  if (IS_MAC && e.ctrlKey) return
  if (e.clientX === 0 && e.clientY === 0) return menuUnder(props, clip, e.currentTarget)
  props.onMenu(clip, e.clientX, e.clientY)
}

const menuUnder = (props: Props, clip: Clip, el: Element) => {
  const r = el.getBoundingClientRect()
  props.onMenu(clip, r.left, r.bottom + 4)
}

const clipKeys = (props: Props, clip: Clip) => (e: KeyboardEvent<HTMLElement>) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    props.onActivate(clip, { shift: e.shiftKey, toggle: e.metaKey || e.ctrlKey })
  } else if (e.key === 'F10' && e.shiftKey) {
    e.preventDefault()
    menuUnder(props, clip, e.currentTarget)
  }
}

const tabStopOf = (clips: Clip[], selectedIds: string[], inspectedId: string | null) =>
  (clips.find((c) => c.id === inspectedId) ?? clips.find((c) => selectedIds.includes(c.id)) ?? clips[0])?.id

function MoreButton({ props, clip, name }: { props: Props; clip: Clip; name: string }) {
  return (
    <button
      className="clip-more"
      tabIndex={-1}
      aria-label={`More actions for ${name}`}
      title="Actions (or right-click)"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect()
        props.onMenu(clip, r.left, r.bottom + 4)
      }}
    >
      ⋯
    </button>
  )
}

export function Timeline(props: Props) {
  const { trackRef, clips, groups, totalTicks, songTicks, gridTicks, barTicks, tonic, mode, selectedIds, isPlaying } = props
  const rootRef = useRef<HTMLDivElement>(null)
  const rulerMode = useRef<'seek' | 'loop' | 'end' | null>(null)
  const loopOrigin = useRef(0)
  const resizeRef = useRef<{ id: string; edge: 'start' | 'end' } | null>(null)
  const groupDragRef = useRef<
    | { kind: 'move'; id: string; grabOffset: number; originX: number; started: boolean; copy: boolean; previewStart: number }
    | { kind: 'resize'; id: string; edge: 'start' | 'end' }
    | null
  >(null)
  const [groupCopyPreview, setGroupCopyPreview] = useState<{ id: string; start: number; length: number; name: string; color: string } | null>(
    null,
  )
  const [activeId, setActiveId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const marqueeRef = useRef<{ x: number; from: number; base: string[] } | null>(null)
  const [liveMarquee, setLiveMarquee] = useState<TimeRange | null>(null)

  const ticksAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect()
    return Math.min(Math.max((clientX - r.left) / r.width, 0), 1) * totalTicks
  }
  const snapTick = (t: number, free: boolean) => (gridTicks && !free ? snap(t, gridTicks, 'round', barTicks) : Math.round(t))
  const seekTicks = (clientX: number, free: boolean) => Math.min(snapTick(ticksAt(clientX), free), Math.max(songTicks - 1, 0))

  // Playhead + active clip driven by the audio transport.
  const playheadAt = useRef(props.playheadAt)
  useEffect(() => {
    playheadAt.current = props.playheadAt
  })
  useEffect(() => {
    if (!isPlaying) return
    let raf = 0
    const frame = () => {
      const t = playheadAt.current()
      const scope = rootRef.current?.closest<HTMLElement>('[data-playhead-scope]') ?? rootRef.current
      if (t === null) scope?.setAttribute('data-playhead-off', '')
      else {
        scope?.removeAttribute('data-playhead-off')
        scope?.style.setProperty('--playhead', pct(t, totalTicks))
      }
      setActiveId(t === null ? null : (clips.find((c) => c.start <= t && t < clipEnd(c))?.id ?? null))
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [isPlaying, clips, totalTicks])

  useEffect(() => {
    if (isPlaying) return
    const scope = rootRef.current?.closest<HTMLElement>('[data-playhead-scope]') ?? rootRef.current
    scope?.removeAttribute('data-playhead-off')
    scope?.style.setProperty('--playhead', pct(props.playhead, totalTicks))
  }, [isPlaying, props.playhead, totalTicks])

  const startResize = (id: string, edge: 'start' | 'end') => (e: PointerEvent) => {
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    resizeRef.current = { id, edge }
    props.onResizeStart(id, edge)
  }
  const moveResize = (e: PointerEvent) => {
    const r = resizeRef.current
    if (r) props.onResize(r.id, r.edge, snapTick(ticksAt(e.clientX), freeKey(e)))
  }
  const endResize = () => {
    resizeRef.current = null
  }

  // Ruler: click/drag seeks, Shift+drag sets Loop Range.
  const barSnap = (clientX: number) => Math.min(Math.max(Math.round(ticksAt(clientX) / barTicks) * barTicks, 0), songTicks)
  const startRuler = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest('.song-end-handle')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    if (e.shiftKey) {
      rulerMode.current = 'loop'
      loopOrigin.current = barSnap(e.clientX)
    } else {
      rulerMode.current = 'seek'
      e.currentTarget.classList.add('scrubbing')
      props.onSeek(seekTicks(e.clientX, freeKey(e)))
    }
  }
  const moveRuler = (e: PointerEvent) => {
    if (rulerMode.current === 'seek') props.onSeek(seekTicks(e.clientX, freeKey(e)))
    else if (rulerMode.current === 'loop') {
      const to = barSnap(e.clientX)
      const start = Math.min(loopOrigin.current, to)
      const end = Math.max(loopOrigin.current, to)
      if (end - start >= barTicks) props.onLoopRange({ start, end })
    } else if (rulerMode.current === 'end' && props.onSongBars) {
      const nextBars = Math.max(1, Math.round(ticksAt(e.clientX) / barTicks))
      props.onSongBars(nextBars)
    }
  }
  const endRuler = (e: PointerEvent) => {
    rulerMode.current = null
    e.currentTarget.classList.remove('scrubbing')
  }

  // Group header drag (move or Option/Ctrl copy) & resize.
  const startGroupMove = (g: Group) => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as Element).closest('button, input, .handle')) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    groupDragRef.current = {
      kind: 'move',
      id: g.id,
      grabOffset: ticksAt(e.clientX) - g.start,
      originX: e.clientX,
      started: false,
      copy: copyKey(e),
      previewStart: g.start,
    }
  }
  const startGroupResize = (g: Group, edge: 'start' | 'end') => (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    groupDragRef.current = { kind: 'resize', id: g.id, edge }
    props.onGroupResizeStart()
  }
  const moveGroupDrag = (g: Group) => (e: PointerEvent<HTMLDivElement>) => {
    const d = groupDragRef.current
    if (!d) return
    if (d.kind === 'resize') {
      props.onGroupResize(d.id, d.edge, snapTick(ticksAt(e.clientX), freeKey(e)))
      return
    }
    if (!d.started) {
      if (Math.abs(e.clientX - d.originX) < 4) return
      d.started = true
      d.copy = copyKey(e)
      if (!d.copy) props.onGroupMoveStart()
    }
    const targetStart = Math.max(0, snapTick(ticksAt(e.clientX) - d.grabOffset, freeKey(e)))
    d.previewStart = targetStart
    if (d.copy) {
      setGroupCopyPreview({ id: g.id, start: targetStart, length: g.length, name: g.name, color: g.color })
    } else {
      props.onGroupMove(d.id, targetStart)
    }
  }
  const endGroupDrag = (g: Group) => () => {
    const d = groupDragRef.current
    groupDragRef.current = null
    setGroupCopyPreview(null)
    if (!d) return
    if (d.kind === 'move' && !d.started) {
      props.onGroupSelect(g.id)
    } else if (d.kind === 'move' && d.started && d.copy) {
      props.onGroupCopyDrop(d.id, d.previewStart)
    }
  }

  const bars = Math.round(totalTicks / barTicks)
  const songBars = Math.round(songTicks / barTicks)
  const lineTicks = gridTicks || props.beatTicks
  const trackClasses = ['track', !gridTicks && 'grid-off', props.dragging && 'dragging', props.invalid && 'invalid']
  const sorted = [...clips].sort((a, b) => a.start - b.start)
  const nextChord = new Map(sorted.map((c, i) => [c.id, sorted[i + 1]?.chord]))
  const tabStop = tabStopOf(sorted, selectedIds, props.inspectedId)
  const shownRange = liveMarquee ?? props.timeRange

  return (
    <div ref={rootRef} className="timeline">
      {/* Ruler: bar numbers, loop bracket, draggable song-end marker, single playhead */}
      <div
        className="ruler"
        title="Click or drag to move playhead · Shift+drag to set a loop range"
        onPointerDown={startRuler}
        onPointerMove={moveRuler}
        onPointerUp={endRuler}
        onPointerCancel={endRuler}
      >
        {props.loopRange && (
          <div
            className={props.loop ? 'ruler-loop-range active' : 'ruler-loop-range'}
            style={{
              left: pct(props.loopRange.start, totalTicks),
              width: pct(props.loopRange.end - props.loopRange.start, totalTicks),
            }}
          />
        )}
        {Array.from({ length: bars }, (_, i) => (
          <span
            key={i}
            className={i >= songBars ? 'bar-number beyond' : 'bar-number'}
            style={{ left: pct(i * barTicks, totalTicks) }}
          >
            {i + 1}
          </span>
        ))}
        {songTicks < totalTicks && props.onSongBars && (
          <div
            className="song-end-handle"
            style={{ left: pct(songTicks, totalTicks) }}
            title={`Song end (${songBars} bar${songBars === 1 ? '' : 's'}) — drag to extend or shorten`}
            onPointerDown={(e) => {
              if (e.button !== 0) return
              e.stopPropagation()
              e.currentTarget.setPointerCapture(e.pointerId)
              rulerMode.current = 'end'
            }}
            onPointerMove={moveRuler}
            onPointerUp={endRuler}
            onPointerCancel={endRuler}
          >
            <span className="song-end-flag">End</span>
          </div>
        )}
        <div className="playhead-marker" />
      </div>

      {/* Decoupled Group Header Rail (only visible once at least 1 group exists!) */}
      {groups.length > 0 && (
        <div className="group-rail" role="group" aria-label="Song groups">
          {songTicks < totalTicks && <div className="song-end-line" style={{ left: pct(songTicks, totalTicks) }} aria-hidden />}
          {groups.map((g) => {
            const selected = props.selectedGroupId === g.id
            const groupBars = Math.round((g.length / barTicks) * 10) / 10
            return (
              <div
                key={g.id}
                className={selected ? 'group-header selected' : 'group-header'}
                style={{
                  left: `calc(${pct(g.start, totalTicks)} + 2px)`,
                  width: `calc(${pct(g.length, totalTicks)} - 4px)`,
                  ...tint(g.color),
                }}
                title={`${g.name} (${groupBars}b) · Drag to move group & chords (hold copy key to duplicate) · Double-click to loop · Right-click for actions`}
                data-group-id={g.id}
                onPointerDown={startGroupMove(g)}
                onPointerMove={moveGroupDrag(g)}
                onPointerUp={endGroupDrag(g)}
                onPointerCancel={() => {
                  groupDragRef.current = null
                  setGroupCopyPreview(null)
                }}
                onDoubleClick={(e) => {
                  if ((e.target as Element).closest('button, input')) return
                  e.stopPropagation()
                  props.onGroupLoop(g)
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  if (IS_MAC && e.ctrlKey) return
                  props.onGroupSelect(g.id)
                  props.onGroupMenu(g, e.clientX, e.clientY)
                }}
              >
                <div
                  className="handle start"
                  onPointerDown={startGroupResize(g, 'start')}
                  onPointerMove={moveGroupDrag(g)}
                  onPointerUp={endGroupDrag(g)}
                />
                <span className="section-dot" aria-hidden />
                {props.renamingGroupId === g.id ? (
                  <NameInput
                    initial={g.name}
                    placeholder="Group name"
                    label="Group name"
                    className="group-name-input"
                    onDone={(next) => props.onGroupRename(g.id, next)}
                  />
                ) : (
                  <span className="group-header-name">{g.name}</span>
                )}
                <span className="group-header-bars">{groupBars}b</span>
                <button
                  className="group-more"
                  tabIndex={-1}
                  aria-label={`More actions for ${g.name}`}
                  title="Rename, color, loop, duplicate, ungroup, delete"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    const r = e.currentTarget.getBoundingClientRect()
                    props.onGroupSelect(g.id)
                    props.onGroupMenu(g, r.left, r.bottom + 4)
                  }}
                >
                  ⋯
                </button>
                <div
                  className="handle end"
                  onPointerDown={startGroupResize(g, 'end')}
                  onPointerMove={moveGroupDrag(g)}
                  onPointerUp={endGroupDrag(g)}
                />
              </div>
            )
          })}
          {groupCopyPreview && (
            <div
              className="group-header copy-ghost"
              style={{
                left: `calc(${pct(groupCopyPreview.start, totalTicks)} + 2px)`,
                width: `calc(${pct(groupCopyPreview.length, totalTicks)} - 4px)`,
                ...tint(groupCopyPreview.color),
              }}
              aria-hidden
            >
              <span className="group-header-name">+ {groupCopyPreview.name}</span>
            </div>
          )}
          <div className="playhead" />
        </div>
      )}

      {/* Main Chords Track */}
      <div
        ref={trackRef}
        className={trackClasses.filter(Boolean).join(' ')}
        role={clips.length > 0 ? 'listbox' : undefined}
        aria-label={clips.length > 0 ? 'Chords' : undefined}
        aria-multiselectable={clips.length > 0 ? true : undefined}
        aria-orientation={clips.length > 0 ? 'horizontal' : undefined}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          const additive = e.shiftKey || e.metaKey || e.ctrlKey
          if (!additive) {
            props.onSelect(null)
            props.onTimeRange(null)
          }
          const t = ticksAt(e.clientX)
          if (t < songTicks) props.onSeek(seekTicks(e.clientX, freeKey(e)))
          e.currentTarget.setPointerCapture(e.pointerId)
          marqueeRef.current = { x: e.clientX, from: t, base: additive ? selectedIds : [] }
        }}
        onPointerMove={(e) => {
          const m = marqueeRef.current
          if (!m || (!liveMarquee && Math.abs(e.clientX - m.x) < MARQUEE_THRESHOLD_PX)) return
          const to = ticksAt(e.clientX)
          const rawLo = Math.min(m.from, to)
          const rawHi = Math.max(m.from, to)
          const step = gridTicks || barTicks
          const lo = Math.max(0, snap(rawLo, step, 'floor', barTicks))
          const hi = Math.min(totalTicks, Math.max(lo + step, snap(Math.ceil(rawHi) + step - 1, step, 'floor', barTicks)))
          setLiveMarquee({ start: lo, end: hi })
          const inside = clips.filter((c) => c.start < hi && clipEnd(c) > lo).map((c) => c.id)
          props.onMarquee([...m.base, ...inside.filter((id) => !m.base.includes(id))])
        }}
        onPointerUp={() => {
          if (liveMarquee) props.onTimeRange(liveMarquee)
          marqueeRef.current = null
          setLiveMarquee(null)
        }}
        onPointerCancel={() => {
          marqueeRef.current = null
          setLiveMarquee(null)
        }}
        onContextMenu={(e) => {
          if (e.target instanceof Element && e.target.closest('.clip, button')) return
          e.preventDefault()
          props.onSpaceMenu(ticksAt(e.clientX), e.clientX, e.clientY)
        }}
        onDoubleClick={(e) => {
          if (e.target instanceof Element && e.target.closest('.clip')) return
          props.onCreateEmpty(ticksAt(e.clientX))
        }}
      >
        {/* Bar & grid background */}
        {Array.from({ length: bars }, (_, i) => (
          <div
            key={i}
            className={i >= songBars ? 'bar beyond' : 'bar'}
            style={
              {
                left: pct(i * barTicks, totalTicks),
                width: pct(barTicks, totalTicks),
                '--grid-size': pct(lineTicks, barTicks),
              } as CSSProperties
            }
          />
        ))}
        {songTicks < totalTicks && <div className="song-end-line" style={{ left: pct(songTicks, totalTicks) }} aria-hidden />}

        {/* Group soft tinted backdrops behind chords */}
        {groups.map((g) => (
          <div
            key={g.id}
            className={props.selectedGroupId === g.id ? 'group-backdrop selected' : 'group-backdrop'}
            style={{
              left: pct(g.start, totalTicks),
              width: pct(g.length, totalTicks),
              ...tint(g.color),
            }}
            aria-hidden
          />
        ))}

        {/* Empty state centered in the active first 4 bars */}
        {clips.length === 0 && !props.dragging && (
          <div
            className="track-empty"
            style={{ left: 0, width: pct(songTicks, totalTicks) }}
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {props.emptyState}
          </div>
        )}

        {/* Chord clips */}
        {clips.map((clip) => {
          const handle = (edge: 'start' | 'end') => (
            <div className={`handle ${edge}`} onPointerDown={startResize(clip.id, edge)} onPointerMove={moveResize} onPointerUp={endResize} />
          )
          if (!clip.chord) return <EmptyClip key={clip.id} clip={clip} handle={handle} tabStop={clip.id === tabStop} {...props} />
          const chord = clip.chord
          const degree = rootDegree(chord, tonic, mode)
          const { fit, tension } = analyzeChord(chord, tonic, mode, nextChord.get(clip.id))
          const name = chordName(chord)
          const notes = voicedNoteNames(chord).join(' ')
          const selected = selectedIds.includes(clip.id)
          const tag = [fit.tag, tension.level === 2 && 'clash'].filter(Boolean).join(' · ')
          const classes = [
            'clip',
            selected && 'selected',
            !selected && clip.id === props.inspectedId && 'inspected',
            isPlaying && clip.id === activeId && 'active',
            props.placingIds.includes(clip.id) && 'placing',
            props.liftedIds.includes(clip.id) && 'lifted',
          ]
          const change = props.changes?.get(clip.id)
          const isEditing = editingId === clip.id && props.onQuickType
          const parsedInline = isEditing ? readChordInput(editText, { tonic, mode }) : null
          const style = {
            ...clipBox(clip, totalTicks),
            '--hue': degree === null ? undefined : (degree * 360) / 7,
          } as CSSProperties
          return (
            <div
              key={clip.id}
              className={classes.filter(Boolean).join(' ')}
              data-diatonic={degree === null ? 'no' : 'yes'}
              data-clip-id={clip.id}
              role="option"
              aria-selected={selected}
              aria-label={clipSpokenName(clip, barTicks, props.beatTicks, { title: fit.title, clashing: tension.level === 2 })}
              tabIndex={clip.id === tabStop ? 0 : -1}
              onKeyDown={clipKeys(props, clip)}
              style={style}
              title={`${name}: ${notes}\n${fit.title}${tension.level ? ` · ${tension.label}` : ''}\nDouble-click name to type a chord`}
              onPointerDown={(e) => {
                e.stopPropagation()
                if ((e.target as Element).closest('.clip-inline-input')) return
                props.onClipPointerDown(clip, e, ticksAt(e.clientX) - clip.start)
              }}
              onContextMenu={menuOnContext(props, clip)}
            >
              {handle('start')}
              {change && (
                <span className={`change-badge ${change}`}>
                  <span aria-hidden>{CHANGE_LABELS[change].icon}</span>
                  <span className="change-text">{CHANGE_LABELS[change].text}</span>
                </span>
              )}
              {tag && !change && (
                <span className={`fit-tag ${fit.kind}${tension.level === 2 ? ' clash' : ''}`}>
                  <span className="fit-tag-text">{tag}</span>
                </span>
              )}
              {isEditing ? (
                <input
                  type="text"
                  className={parsedInline || !editText.trim() ? 'clip-inline-input' : 'clip-inline-input invalid'}
                  value={editText}
                  autoFocus
                  aria-label="Type a chord"
                  onFocus={(e) => e.currentTarget.select()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setEditText(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation()
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      if (parsedInline) props.onQuickType?.(clip, parsedInline.chord, parsedInline.from !== 'notes')
                      setEditingId(null)
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      setEditingId(null)
                    }
                  }}
                  onBlur={() => {
                    if (parsedInline && editText.trim() !== name) {
                      props.onQuickType?.(clip, parsedInline.chord, parsedInline.from !== 'notes')
                    }
                    setEditingId(null)
                  }}
                />
              ) : (
                <span
                  className="symbol"
                  onDoubleClick={(e) => {
                    if (!props.onQuickType) return
                    e.stopPropagation()
                    setEditingId(clip.id)
                    setEditText(name)
                  }}
                >
                  {name}
                </span>
              )}
              <span className="roman">{fit.roman}</span>
              <span className="notes">{notes}</span>
              {selected && <MoreButton props={props} clip={clip} name={name} />}
              <button
                className="remove"
                tabIndex={-1}
                aria-label={`Remove ${name}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => props.onRemove(clip.id)}
              >
                ×
              </button>
              {handle('end')}
            </div>
          )
        })}

        {/* Persistent or live time-range selection highlight */}
        {shownRange && (
          <div
            className={liveMarquee ? 'marquee' : 'marquee time-range'}
            style={{
              left: pct(shownRange.start, totalTicks),
              width: pct(shownRange.end - shownRange.start, totalTicks),
            }}
          />
        )}
        <div className="playhead" />
      </div>

      {/* Fused Voicing Piano Roll and/or Bass & Drums Tracks */}
      {props.attachedLane}
    </div>
  )
}

function EmptyClip({ clip, handle, tabStop, ...props }: Props & { clip: Clip; handle: (edge: 'start' | 'end') => ReactNode; tabStop: boolean }) {
  const { totalTicks, selectedIds, trackRef } = props
  const selected = selectedIds.includes(clip.id)
  const ticksAt = (clientX: number) => {
    const r = trackRef.current!.getBoundingClientRect()
    return Math.min(Math.max((clientX - r.left) / r.width, 0), 1) * totalTicks
  }
  const change = props.changes?.get(clip.id)
  const classes = [
    'clip',
    'empty',
    selected && 'selected',
    !selected && clip.id === props.inspectedId && 'inspected',
    props.placingIds.includes(clip.id) && 'placing',
    props.liftedIds.includes(clip.id) && 'lifted',
  ]
  return (
    <div
      className={classes.filter(Boolean).join(' ')}
      data-diatonic="no"
      data-clip-id={clip.id}
      role="option"
      aria-selected={selected}
      aria-label={clipSpokenName(clip, props.barTicks, props.beatTicks)}
      tabIndex={tabStop ? 0 : -1}
      onKeyDown={clipKeys(props, clip)}
      style={clipBox(clip, totalTicks)}
      title="Empty spot: select it for chord ideas, or drop a chord on it"
      onPointerDown={(e) => {
        e.stopPropagation()
        props.onClipPointerDown(clip, e, ticksAt(e.clientX) - clip.start)
      }}
      onContextMenu={menuOnContext(props, clip)}
    >
      {handle('start')}
      {change && (
        <span className={`change-badge ${change}`}>
          <span aria-hidden>{CHANGE_LABELS[change].icon}</span>
          <span className="change-text">{CHANGE_LABELS[change].text}</span>
        </span>
      )}
      <span className="symbol">?</span>
      <span className="notes">{selected ? 'pick a chord below' : 'empty'}</span>
      {selected && <MoreButton props={props} clip={clip} name="empty spot" />}
      <button
        className="remove"
        tabIndex={-1}
        aria-label="Remove empty spot"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={() => props.onRemove(clip.id)}
      >
        ×
      </button>
      {handle('end')}
    </div>
  )
}

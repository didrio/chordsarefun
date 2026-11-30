import { useRef, type CSSProperties, type PointerEvent } from 'react'
import { rootDegree, type ModeName } from '../music/theory'
import { MAX_SONG_BARS, type Clip } from '../music/timeline'
import type { Group } from '../song'
import { tint } from './tint'

type Props = {
  /** Total bars currently available on the scrollable canvas. */
  canvasBars: number
  /** Active length of the song in bars (bars beyond this are open extension space). */
  songBars: number
  barTicks: number
  /** Visible viewport window in bars: [viewStart, viewEnd]. */
  viewStart: number
  viewEnd: number
  onViewChange: (start: number, end: number) => void
  /** Grow the canvas if user zooms out past current canvasBars. */
  onCanvasBars: (bars: number) => void
  clips: Clip[]
  groups: Group[]
  tonic: string
  mode: ModeName
}

const MIN_VISIBLE_BARS = 1

/**
 * Ableton / Logic-style interactive Zoom & Pan Overview Bar:
 * - Shows a miniature map of every Group and chord across the song canvas.
 * - Drag the middle of the viewport window to pan left/right.
 * - Drag either edge handle to zoom smoothly in/out (works on mouse and touch!).
 * - Quick zoom buttons (-, +, 4b, Fit) sit cleanly on the right.
 */
export function ZoomNavigator({
  canvasBars,
  songBars,
  barTicks,
  viewStart,
  viewEnd,
  onViewChange,
  onCanvasBars,
  clips,
  groups,
  tonic,
  mode,
}: Props) {
  const trackRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    kind: 'pan' | 'left' | 'right'
    originX: number
    start: number
    end: number
    width: number
  } | null>(null)

  const visible = Math.max(MIN_VISIBLE_BARS, viewEnd - viewStart)
  const pct = (bars: number) => `${(bars / canvasBars) * 100}%`

  const begin = (kind: 'pan' | 'left' | 'right') => (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const r = trackRef.current?.getBoundingClientRect()
    if (!r || r.width <= 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = { kind, originX: e.clientX, start: viewStart, end: viewEnd, width: r.width }
  }

  const move = (e: PointerEvent<HTMLElement>) => {
    const d = dragRef.current
    if (!d) return
    const deltaBars = ((e.clientX - d.originX) / d.width) * canvasBars
    if (d.kind === 'pan') {
      const span = d.end - d.start
      const s = Math.min(Math.max(d.start + deltaBars, 0), Math.max(0, canvasBars - span))
      onViewChange(s, s + span)
    } else if (d.kind === 'left') {
      const s = Math.min(Math.max(d.start + deltaBars, 0), d.end - MIN_VISIBLE_BARS)
      onViewChange(s, d.end)
    } else {
      const rawEnd = d.end + deltaBars
      const nextEnd = Math.max(d.start + MIN_VISIBLE_BARS, Math.min(rawEnd, MAX_SONG_BARS))
      if (nextEnd > canvasBars) onCanvasBars(Math.min(MAX_SONG_BARS, Math.ceil(nextEnd / 4) * 4))
      onViewChange(d.start, nextEnd)
    }
  }

  const endDrag = () => {
    dragRef.current = null
  }

  const zoomBy = (factor: number) => {
    const center = (viewStart + viewEnd) / 2
    const nextSpan = Math.min(MAX_SONG_BARS, Math.max(MIN_VISIBLE_BARS, visible * factor))
    const nextCanvas = Math.max(canvasBars, Math.min(MAX_SONG_BARS, Math.ceil(nextSpan / 4) * 4))
    if (nextCanvas > canvasBars) onCanvasBars(nextCanvas)
    let s = center - nextSpan / 2
    let e = center + nextSpan / 2
    if (s < 0) {
      e -= s
      s = 0
    }
    if (e > nextCanvas) {
      s = Math.max(0, s - (e - nextCanvas))
      e = nextCanvas
    }
    onViewChange(s, e)
  }

  const fitSong = () => {
    const target = Math.max(4, songBars)
    onViewChange(0, target)
  }

  const zoomFour = () => {
    const s = Math.min(Math.max(0, Math.floor(viewStart)), Math.max(0, canvasBars - 4))
    onViewChange(s, Math.min(canvasBars, s + 4))
  }

  const totalTicks = canvasBars * barTicks

  return (
    <div className="zoom-nav" aria-label="Timeline zoom and navigation">
      <div
        ref={trackRef}
        className="zoom-overview"
        title="Drag middle to pan · Drag edges to zoom in/out · Double-click to fit song"
        onDoubleClick={fitSong}
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest('.zoom-window')) return
          const r = trackRef.current?.getBoundingClientRect()
          if (!r) return
          const clickBar = ((e.clientX - r.left) / r.width) * canvasBars
          const s = Math.min(Math.max(clickBar - visible / 2, 0), Math.max(0, canvasBars - visible))
          onViewChange(s, s + visible)
        }}
      >
        {/* Active song end shade */}
        {songBars < canvasBars && (
          <div className="zoom-beyond" style={{ left: pct(songBars), right: 0 }} aria-hidden />
        )}
        {/* Miniature groups */}
        {groups.map((g) => (
          <div
            key={g.id}
            className="zoom-mini-group"
            style={{
              left: `${(g.start / totalTicks) * 100}%`,
              width: `${(g.length / totalTicks) * 100}%`,
              ...tint(g.color),
            }}
            aria-hidden
          />
        ))}
        {/* Miniature chord pips */}
        {clips.map((c) => {
          const deg = c.chord ? rootDegree(c.chord, tonic, mode) : null
          return (
            <div
              key={c.id}
              className="zoom-mini-clip"
              data-diatonic={deg === null ? 'no' : 'yes'}
              style={
                {
                  left: `${(c.start / totalTicks) * 100}%`,
                  width: `${(c.length / totalTicks) * 100}%`,
                  '--hue': deg === null ? undefined : (deg * 360) / 7,
                } as CSSProperties
              }
              aria-hidden
            />
          )
        })}

        {/* Draggable viewport window */}
        <div
          className="zoom-window"
          style={{ left: pct(viewStart), width: pct(Math.min(visible, canvasBars - viewStart)) }}
          onPointerDown={begin('pan')}
          onPointerMove={move}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <span
            className="zoom-grip left"
            role="slider"
            aria-label="Zoom left edge"
            onPointerDown={begin('left')}
            onPointerMove={move}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
          <span
            className="zoom-grip right"
            role="slider"
            aria-label="Zoom right edge"
            onPointerDown={begin('right')}
            onPointerMove={move}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
        </div>
      </div>

      <div className="zoom-actions" role="group" aria-label="Zoom controls">
        <button className="zoom-btn" onClick={() => zoomBy(1.5)} title="Zoom out (show more bars)" aria-label="Zoom out">
          −
        </button>
        <button className="zoom-btn" onClick={() => zoomBy(0.67)} title="Zoom in (fewer bars, wider chords)" aria-label="Zoom in">
          +
        </button>
        <button
          className={Math.abs(visible - 4) < 0.15 ? 'zoom-btn active' : 'zoom-btn'}
          onClick={zoomFour}
          title="Zoom to 4 bars"
        >
          4b
        </button>
        <button
          className={Math.abs(viewStart) < 0.05 && Math.abs(visible - Math.max(4, songBars)) < 0.15 ? 'zoom-btn active' : 'zoom-btn'}
          onClick={fitSong}
          title={`Fit whole song (${songBars} bar${songBars === 1 ? '' : 's'})`}
        >
          Fit
        </button>
      </div>
    </div>
  )
}

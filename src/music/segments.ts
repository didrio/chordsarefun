import { arrangementOf, type GrooveSettings } from './grooves'
import { renderTrack, type DrumEvent, type NoteEvent } from './patterns'
import { playbackEnd, type Clip, type TimeSignature } from './timeline'

export type SegmentPart = 'chords' | 'bass' | 'drums'

/**
 * What plays, as a list of segments: clips with their instruments from `start` for `length`
 * ticks. Optional `parts` lets decoupled Chords, Bass and Drums clips render independently
 * without mid-bar drum/bass boundaries re-triggering held chords.
 */
export type Segment = {
  start: number
  length: number
  clips: Clip[]
  groove: GrooveSettings
  parts?: SegmentPart[]
}

/** Every note of every segment, at its time in the whole (ticks), tagged with its segment's index. */
export type SegmentNotes = {
  chords: (NoteEvent & { segment: number })[]
  bass: (NoteEvent & { segment: number })[]
  drums: (DrumEvent & { segment: number })[]
}

/** A part sounds only when it's on and not at zero volume. */
export const audible = (part: { on: boolean; volume: number }) => part.on && part.volume > 0

/**
 * Render each segment with its own patterns, swing and parts (renderTrack), moved to where it
 * starts. Parts that are off (or omitted from `seg.parts`) play nothing there.
 */
export function renderSegments(segments: Segment[], sig: TimeSignature): SegmentNotes {
  const out: SegmentNotes = { chords: [], bass: [], drums: [] }
  segments.forEach((seg, i) => {
    const r = renderTrack(seg.clips, seg.length, sig, arrangementOf(seg.groove))
    const at = <T extends { tick: number }>(e: T) => ({ ...e, tick: e.tick + seg.start, segment: i })
    const allow = (p: SegmentPart) => !seg.parts || seg.parts.includes(p)
    if (allow('chords') && audible(seg.groove.chords)) out.chords.push(...r.chords.map(at))
    if (allow('bass') && audible(seg.groove.bass)) out.bass.push(...r.bass.map(at))
    if (allow('drums') && audible(seg.groove.drums)) out.drums.push(...r.drums.map(at))
  })
  return out
}

/** The index of the segment playing at `tick`, or -1 outside them all. */
export const segmentAt = (segments: Segment[], tick: number) => segments.findIndex((s) => s.start <= tick && tick < s.start + s.length)

/** Total length of the segments in ticks. */
export const segmentsLength = (segments: Segment[]) => segments.reduce((end, s) => Math.max(end, s.start + s.length), 0)

/**
 * Where play-once playback ends: with the last audible chord/clip across the segments (or the
 * total length when empty).
 */
export function segmentsEnd(segments: Segment[]): number {
  let end = 0
  for (const seg of segments) {
    if (!seg.parts) {
      end = Math.max(end, seg.start + playbackEnd(seg.clips, seg.length))
    } else if (seg.parts.includes('chords')) {
      if (seg.clips.some((c) => c.chord !== null)) {
        end = Math.max(end, seg.start + playbackEnd(seg.clips, seg.length))
      }
    } else if (seg.parts.includes('bass') && audible(seg.groove.bass)) {
      end = Math.max(end, seg.start + seg.length)
    } else if (seg.parts.includes('drums') && audible(seg.groove.drums)) {
      end = Math.max(end, seg.start + seg.length)
    }
  }
  return end > 0 ? end : segmentsLength(segments)
}

import type { StoredHistory } from './history'
import type { Chord } from './music/chord'
import { applyGroove, isGrooveSettings, sameGroove, type GrooveSettings } from './music/grooves'
import { progressionChords, progressionPreset, type Progression, type ProgressionParts } from './music/progressions'
import type { Segment } from './music/segments'
import { MODES, type ModeName } from './music/theory'
import {
  chordClips,
  clipEnd,
  fitToLength,
  MAX_SONG_BARS,
  rescaleClips,
  sameClips,
  sigBarTicks,
  TICKS_PER_BEAT,
  type Clip,
  type TimeSignature,
} from './music/timeline'
import { distinctColor, GRAY, hueColor, isHexColor } from './color'
import { uniqueName } from './names'
import { DEFAULT_MUSIC, DEFAULT_TRACK, isBpm, isClip, isTimeSignature, isTrack, migrateTrack, type Track, type TrackMusic } from './track'

/**
 * Unified single-timeline Song model:
 * - One flat timeline of chord `clips` across `bars` (starts at 4 bars, grows seamlessly as you build a song).
 * - Optional decoupled `groups` ("Verse", "Chorus", "Bridge"...) that wrap time spans on the timeline
 *   like DAW folder clips — move, duplicate, resize, rename, recolor, loop, ungroup or delete freely.
 * - Optional decoupled `bassClips` and `drumClips` (`null` = auto-span the whole song using `groove`).
 *   Editing a Bass or Drum clip materializes that lane so bass/drums can drop out, change pattern,
 *   or start mid-bar completely independent of chord groups.
 */

export type Group = {
  id: string
  name: string
  start: number
  length: number
  color: string
}

export type SpanClip = {
  id: string
  start: number
  length: number
}

export type BassClip = SpanClip & {
  sound: string
  pattern: string
}

export type DrumClip = SpanClip & {
  pattern: string
}

export type Song = {
  tonic: string
  mode: ModeName
  sig: TimeSignature
  bpm: number
  bars: number
  groove: GrooveSettings
  clips: Clip[]
  groups: Group[]
  /** Null means Bass plays across the entire song using `groove.bass`. */
  bassClips: BassClip[] | null
  /** Null means Drums play across the entire song using `groove.drums`. */
  drumClips: DrumClip[] | null
}

/** Legacy section/block shapes, retained purely for lossless migration of saved sessions & v1 links. */
type LegacySection = {
  id: string
  name: string | null
  clips: Clip[]
  bars: number
  groove: GrooveSettings
  color?: string
}
type LegacySong = {
  tonic: string
  mode: ModeName
  sig: TimeSignature
  bpm: number
  sections: LegacySection[]
  arrangement: { id: string; section: string }[]
}

/** A Track (single progression) as a unified Song: no groups, implicit full-length bass & drums. */
export function songFromTrack(t: Track): Song {
  return {
    tonic: t.tonic,
    mode: t.mode,
    sig: t.sig,
    bpm: t.bpm,
    bars: t.bars,
    groove: t.groove,
    clips: t.clips,
    groups: [],
    bassClips: null,
    drumClips: null,
  }
}

export const DEFAULT_SONG: Song = songFromTrack(DEFAULT_TRACK)

const isGroup = (v: unknown): v is Group => {
  const g = v as Group
  return (
    typeof g === 'object' &&
    g !== null &&
    typeof g.id === 'string' &&
    typeof g.name === 'string' &&
    Number.isFinite(g.start) &&
    Number.isFinite(g.length) &&
    g.length > 0 &&
    isHexColor(g.color)
  )
}

const isBassClip = (v: unknown): v is BassClip => {
  const c = v as BassClip
  return (
    typeof c === 'object' &&
    c !== null &&
    typeof c.id === 'string' &&
    Number.isFinite(c.start) &&
    Number.isFinite(c.length) &&
    c.length > 0 &&
    typeof c.sound === 'string' &&
    typeof c.pattern === 'string'
  )
}

const isDrumClip = (v: unknown): v is DrumClip => {
  const c = v as DrumClip
  return (
    typeof c === 'object' &&
    c !== null &&
    typeof c.id === 'string' &&
    Number.isFinite(c.start) &&
    Number.isFinite(c.length) &&
    c.length > 0 &&
    typeof c.pattern === 'string'
  )
}

/** Guards unified Song data loaded from storage. */
export const isSong = (v: unknown): v is Song => {
  const s = v as Song
  if (typeof s !== 'object' || s === null) return false
  if (typeof s.tonic !== 'string' || !(MODES as readonly string[]).includes(s.mode) || !isTimeSignature(s.sig) || !isBpm(s.bpm)) return false
  if (!Number.isFinite(s.bars) || s.bars < 1 || s.bars > MAX_SONG_BARS) return false
  if (!isGrooveSettings(s.groove)) return false
  if (!Array.isArray(s.clips) || !s.clips.every(isClip)) return false
  if (!Array.isArray(s.groups) || !s.groups.every(isGroup)) return false
  if (s.bassClips !== null && (!Array.isArray(s.bassClips) || !s.bassClips.every(isBassClip))) return false
  if (s.drumClips !== null && (!Array.isArray(s.drumClips) || !s.drumClips.every(isDrumClip))) return false
  return true
}

/** Convert a legacy multi-section Song ({ sections, arrangement }) losslessly to the unified flat timeline. */
function migrateLegacySections(s: LegacySong): Song {
  const bar = sigBarTicks(s.sig)
  const byId = new Map(s.sections.map((sec) => [sec.id, sec]))
  // Single section, no arrangement: plain ungrouped progression.
  if (s.arrangement.length === 0 && s.sections.length === 1) {
    const only = s.sections[0]
    return {
      tonic: s.tonic,
      mode: s.mode,
      sig: s.sig,
      bpm: s.bpm,
      bars: Math.min(Math.max(Math.round(only.bars), 1), MAX_SONG_BARS),
      groove: only.groove,
      clips: only.clips,
      groups: [],
      bassClips: null,
      drumClips: null,
    }
  }
  const order: { id: string; sec: LegacySection }[] =
    s.arrangement.length > 0
      ? s.arrangement
          .map((b) => ({ id: b.id, sec: byId.get(b.section) }))
          .filter((x): x is { id: string; sec: LegacySection } => x.sec !== undefined)
      : s.sections.map((sec) => ({ id: sec.id, sec }))

  const baseGroove = order[0]?.sec.groove ?? DEFAULT_MUSIC.groove
  const clips: Clip[] = []
  const groups: Group[] = []
  const bassClips: BassClip[] = []
  const drumClips: DrumClip[] = []
  let offset = 0
  let totalBars = 0
  let grooveVaries = false

  for (let i = 0; i < order.length; i++) {
    const { id, sec } = order[i]
    const len = sec.bars * bar
    const color = sec.color ?? kindColor(sec.name) ?? GRAY
    groups.push({ id: `${id}-g${i}`, name: sec.name ?? `Part ${i + 1}`, start: offset, length: len, color })
    for (let j = 0; j < sec.clips.length; j++) {
      const c = sec.clips[j]
      clips.push({ ...c, id: `${c.id}-${i}-${j}`, start: c.start + offset })
    }
    if (!sameGroove(sec.groove, baseGroove)) grooveVaries = true
    if (sec.groove.bass.on) {
      bassClips.push({ id: `b-${i}`, start: offset, length: len, sound: sec.groove.bass.sound, pattern: sec.groove.bass.pattern })
    }
    if (sec.groove.drums.on) {
      drumClips.push({ id: `d-${i}`, start: offset, length: len, pattern: sec.groove.drums.pattern })
    }
    offset += len
    totalBars += sec.bars
  }

  return {
    tonic: s.tonic,
    mode: s.mode,
    sig: s.sig,
    bpm: s.bpm,
    bars: Math.min(Math.max(totalBars || 4, 1), MAX_SONG_BARS),
    groove: baseGroove,
    clips,
    groups,
    bassClips: grooveVaries ? bassClips : null,
    drumClips: grooveVaries ? drumClips : null,
  }
}

/**
 * Bring any stored song/track shape up to date:
 * 1) Already a unified Song -> kept as is.
 * 2) Legacy multi-section Song ({ sections, arrangement }) -> laid out as decoupled Groups + clips.
 * 3) Pre-song Track -> single ungrouped unified Song.
 */
export function migrateSong(v: unknown, legacy: TrackMusic = DEFAULT_MUSIC): unknown {
  if (isSong(v)) return v
  const obj = v as Partial<LegacySong> | null
  if (typeof obj === 'object' && obj !== null && Array.isArray(obj.sections) && obj.sections.length > 0) {
    if (
      typeof obj.tonic === 'string' &&
      (MODES as readonly string[]).includes(obj.mode as string) &&
      isTimeSignature(obj.sig) &&
      isBpm(obj.bpm)
    ) {
      const validSections = obj.sections.every(
        (sec) =>
          typeof sec === 'object' &&
          sec !== null &&
          typeof sec.id === 'string' &&
          Array.isArray(sec.clips) &&
          sec.clips.every(isClip) &&
          Number.isFinite(sec.bars) &&
          isGrooveSettings(sec.groove),
      )
      if (validSections) {
        return migrateLegacySections({
          tonic: obj.tonic,
          mode: obj.mode as ModeName,
          sig: obj.sig,
          bpm: obj.bpm,
          sections: obj.sections,
          arrangement: Array.isArray(obj.arrangement) ? obj.arrangement : [],
        })
      }
    }
  }
  const t = migrateTrack(v, legacy)
  return isTrack(t) ? songFromTrack(t) : t
}

// --- History storage ------------------------------------------------------------------------
//
// Up to 500 undo steps are saved with every session, and an edit changes one or two chords while keeping the rest,
// so saving each step whole would store the same chords hundreds of times (a 32-bar song: ~2.85 MB of the browser's
// ~5 MB, shared by every session). Instead every distinct chord clip, group, lane clip and groove is saved once in
// `items`, and each step lists indices into it (T37). Equal objects are stored once even when an edit rebuilt them.
// Unpacking hands every step the same objects again, so a reload keeps them shared in memory too.
// Also read: plain histories (T36) and T23–T35's histories that pooled whole sections (`pool`).

/** The pooled fields of a step: arrays of objects, plus the groove. */
const POOLED_LISTS = ['clips', 'groups', 'bassClips', 'drumClips'] as const

/** A saved history: shared objects once, steps pointing at them. */
export type PackedSongHistory = { v: 2; items: unknown[] } & StoredHistory<Record<string, unknown>>

type LegacyPackedHistory = { pool: LegacySection[] } & StoredHistory<Omit<LegacySong, 'sections'> & { sections: number[] }>

export function packSongHistory(h: StoredHistory<Song>): PackedSongHistory {
  const items: unknown[] = []
  const byObject = new WeakMap<object, number>()
  const byValue = new Map<string, number>()
  const index = (obj: object): number => {
    const known = byObject.get(obj)
    if (known !== undefined) return known
    const key = JSON.stringify(obj)
    let i = byValue.get(key)
    if (i === undefined) {
      i = items.length
      items.push(obj)
      byValue.set(key, i)
    }
    byObject.set(obj, i)
    return i
  }
  const pack = (song: Song): Record<string, unknown> => {
    const step: Record<string, unknown> = { ...song, groove: index(song.groove) }
    for (const field of POOLED_LISTS) {
      const list = song[field]
      step[field] = list === null ? null : list.map(index)
    }
    return step
  }
  return { v: 2, items, past: h.past.map(pack), present: pack(h.present), future: h.future.map(pack) }
}

/** Reverses `packSongHistory`; T23 packed and plain histories come back as they were saved, for `migrateSong`. */
export function unpackSongHistory(stored: unknown): unknown {
  const v2 = stored as PackedSongHistory
  if (
    typeof v2 === 'object' &&
    v2 !== null &&
    v2.v === 2 &&
    Array.isArray(v2.items) &&
    Array.isArray(v2.past) &&
    Array.isArray(v2.future)
  ) {
    // An index that doesn't point at an item leaves undefined, which validation then rejects (defaults, as for any
    // corrupt save) rather than a song with chords silently missing.
    const item = (i: unknown) => (Number.isInteger(i) ? v2.items[i as number] : undefined)
    const unpack = (step: unknown) => {
      if (typeof step !== 'object' || step === null) return step
      const s = step as Record<string, unknown>
      const out: Record<string, unknown> = { ...s, groove: item(s.groove) }
      for (const field of POOLED_LISTS) {
        const list = s[field]
        out[field] = Array.isArray(list) ? list.map(item) : list
      }
      return out
    }
    return { past: v2.past.map(unpack), present: unpack(v2.present), future: v2.future.map(unpack) }
  }
  const p = stored as LegacyPackedHistory
  if (typeof p !== 'object' || p === null || !Array.isArray(p.pool) || !Array.isArray(p.past) || !Array.isArray(p.future)) {
    return stored
  }
  const unpack = (song: unknown) => {
    const s = song as { sections?: unknown }
    if (typeof s !== 'object' || s === null || !Array.isArray(s.sections)) return song
    return { ...s, sections: (s.sections as number[]).map((i) => p.pool[i]) }
  }
  return { past: p.past.map(unpack), present: unpack(p.present), future: p.future.map(unpack) }
}

// --- Group labels & colors ----------------------------------------------------------------

export type GroupKind = 'intro' | 'verse' | 'pre-chorus' | 'chorus' | 'bridge' | 'breakdown' | 'drop' | 'outro'

export const GROUP_LABELS: { kind: GroupKind; label: string; hue: number; hint: string }[] = [
  { kind: 'intro', label: 'Intro', hue: 190, hint: 'Opens the song' },
  { kind: 'verse', label: 'Verse', hue: 215, hint: 'Tells the story; usually calmer' },
  { kind: 'pre-chorus', label: 'Pre-chorus', hue: 45, hint: 'Builds up to the chorus' },
  { kind: 'chorus', label: 'Chorus', hue: 330, hint: 'The hook: the part everyone remembers' },
  { kind: 'bridge', label: 'Bridge', hue: 150, hint: 'Something different before the last chorus' },
  { kind: 'breakdown', label: 'Breakdown', hue: 270, hint: 'Strips back to a few parts' },
  { kind: 'drop', label: 'Drop', hue: 10, hint: 'The big moment after a build-up' },
  { kind: 'outro', label: 'Outro', hue: 95, hint: 'Closes the song' },
]

export const OTHER_GROUP = 'Group'

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')

export function groupKind(name: string | null): GroupKind | null {
  if (name === null) return null
  const base = letters(name.replace(/\s*\d+$/, ''))
  return GROUP_LABELS.find((l) => letters(l.label) === base)?.kind ?? null
}

export const kindColor = (name: string | null): string | null => {
  const hue = GROUP_LABELS.find((l) => l.kind === groupKind(name))?.hue
  return hue === undefined ? null : hueColor(hue)
}

export const nextGroupColor = (groups: Group[], label: string): string =>
  distinctColor(
    groups.map((g) => g.color),
    kindColor(label),
  )

// --- Track lens (for pure chord helpers that speak Track) --------------------------------

export function songAsTrack(song: Song): Track {
  return {
    tonic: song.tonic,
    mode: song.mode,
    sig: song.sig,
    bpm: song.bpm,
    bars: song.bars,
    groove: song.groove,
    clips: song.clips,
  }
}

export function withTrack(song: Song, t: Track): Song {
  const same =
    t.tonic === song.tonic &&
    t.mode === song.mode &&
    t.sig === song.sig &&
    t.bpm === song.bpm &&
    t.bars === song.bars &&
    t.groove === song.groove &&
    t.clips === song.clips
  if (same) return song
  return { ...song, tonic: t.tonic, mode: t.mode, sig: t.sig, bpm: t.bpm, bars: t.bars, groove: t.groove, clips: t.clips }
}

/** Ensure `song.bars` is at least `minBars` (clamped to MAX_SONG_BARS). */
export function ensureBars(song: Song, minBars: number): Song {
  const next = Math.min(Math.max(song.bars, Math.ceil(minBars)), MAX_SONG_BARS)
  return next === song.bars ? song : { ...song, bars: next }
}

/** Change song length in bars; trims clips, groups and instrument clips past the new end. */
export function setSongBars(song: Song, bars: number): Song {
  const clamped = Math.min(Math.max(Math.round(bars), 1), MAX_SONG_BARS)
  if (clamped === song.bars) return song
  const total = clamped * sigBarTicks(song.sig)
  const trimSpans = <T extends SpanClip>(list: T[]): T[] =>
    list
      .filter((x) => x.start < total)
      .map((x) => (x.start + x.length > total ? { ...x, length: total - x.start } : x))
  return {
    ...song,
    bars: clamped,
    clips: fitToLength(song.clips, total),
    groups: trimSpans(song.groups),
    bassClips: song.bassClips ? trimSpans(song.bassClips) : null,
    drumClips: song.drumClips ? trimSpans(song.drumClips) : null,
  }
}

// --- Pure Group operations (decoupled, non-overlapping) -----------------------------------

export const groupEnd = (g: Pick<Group, 'start' | 'length'>) => g.start + g.length

/** True if [start, end) does not overlap any existing group (ignoring `exceptId`). */
export function canPlaceGroup(groups: Group[], start: number, length: number, exceptId?: string): boolean {
  if (start < 0 || length <= 0) return false
  const end = start + length
  return groups.every((g) => g.id === exceptId || groupEnd(g) <= start || g.start >= end)
}

/** Chord clips whose center (or start) falls inside `[start, end)`. */
export function clipsInRange(clips: Clip[], start: number, end: number): Clip[] {
  return clips.filter((c) => {
    const mid = c.start + c.length / 2
    return mid >= start && mid < end
  })
}

/** Find the group containing a tick, if any. */
export const groupAt = (groups: Group[], tick: number): Group | null =>
  groups.find((g) => g.start <= tick && tick < groupEnd(g)) ?? null

/** Find the group containing a chord clip, if any. */
export const groupOfClip = (groups: Group[], clip: Pick<Clip, 'start' | 'length'>): Group | null =>
  groupAt(groups, clip.start + clip.length / 2)

/** Create a new group over `[start, start + length)`. Returns same song if it overlaps another group. */
export function createGroup(song: Song, id: string, label: string, start: number, length: number): Song {
  if (!canPlaceGroup(song.groups, start, length)) return song
  const bar = sigBarTicks(song.sig)
  const name = uniqueName(
    label,
    song.groups.map((g) => g.name),
  )
  const color = nextGroupColor(song.groups, label)
  const group: Group = { id, name, start, length, color }
  const groups = [...song.groups, group].sort((a, b) => a.start - b.start)
  return ensureBars({ ...song, groups }, Math.ceil((start + length) / bar))
}

export function renameGroup(song: Song, id: string, name: string): Song {
  const g = song.groups.find((x) => x.id === id)
  const trimmed = name.trim()
  if (!g || !trimmed || trimmed === g.name) return song
  return { ...song, groups: song.groups.map((x) => (x === g ? { ...g, name: trimmed } : x)) }
}

export function setGroupColor(song: Song, id: string, color: string): Song {
  const g = song.groups.find((x) => x.id === id)
  if (!g || !isHexColor(color) || g.color === color.toLowerCase()) return song
  return { ...song, groups: song.groups.map((x) => (x === g ? { ...g, color: color.toLowerCase() } : x)) }
}

/** Resize a group's start or end edge without overlapping neighbors (chords stay put). */
export function resizeGroup(song: Song, id: string, edge: 'start' | 'end', targetTick: number, minLength: number): Song {
  const sorted = [...song.groups].sort((a, b) => a.start - b.start)
  const idx = sorted.findIndex((g) => g.id === id)
  if (idx < 0) return song
  const g = sorted[idx]
  const prevEnd = idx > 0 ? groupEnd(sorted[idx - 1]) : 0
  const maxEnd = MAX_SONG_BARS * sigBarTicks(song.sig)
  const nextStart = idx < sorted.length - 1 ? sorted[idx + 1].start : maxEnd
  let start = g.start
  let end = groupEnd(g)
  if (edge === 'start') {
    start = Math.min(Math.max(targetTick, prevEnd), end - minLength)
  } else {
    end = Math.max(Math.min(targetTick, nextStart), start + minLength)
  }
  const length = end - start
  if (start === g.start && length === g.length) return song
  const bar = sigBarTicks(song.sig)
  return ensureBars(
    { ...song, groups: song.groups.map((x) => (x.id === id ? { ...x, start, length } : x)) },
    Math.ceil(end / bar),
  )
}

/**
 * Move a group AND every chord clip inside it to `targetStart` (snapped).
 * Fails cleanly (returns same song) if the destination overlaps another group or an outside chord clip.
 * Auto-grows `song.bars` if moved past the current song end.
 */
export function moveGroup(song: Song, id: string, targetStart: number): Song {
  const g = song.groups.find((x) => x.id === id)
  if (!g) return song
  const bar = sigBarTicks(song.sig)
  const maxTicks = MAX_SONG_BARS * bar
  const clampedStart = Math.max(0, Math.min(targetStart, maxTicks - g.length))
  const delta = clampedStart - g.start
  if (delta === 0) return song
  if (!canPlaceGroup(song.groups, clampedStart, g.length, id)) return song

  const inside = new Set(clipsInRange(song.clips, g.start, groupEnd(g)).map((c) => c.id))
  const destEnd = clampedStart + g.length
  const hitsOutsideChord = song.clips.some((c) => !inside.has(c.id) && c.start < destEnd && clipEnd(c) > clampedStart)
  if (hitsOutsideChord) return song

  const clips = song.clips
    .map((c) => (inside.has(c.id) ? { ...c, start: c.start + delta } : c))
    .sort((a, b) => a.start - b.start)
  const groups = song.groups
    .map((x) => (x.id === id ? { ...x, start: clampedStart } : x))
    .sort((a, b) => a.start - b.start)
  return ensureBars({ ...song, clips, groups }, Math.ceil(destEnd / bar))
}

/**
 * Duplicate a group AND every chord inside it (decoupled copy) right after it (or at `atStart`),
 * auto-growing `song.bars` if it extends past the current length.
 */
export function duplicateGroup(
  song: Song,
  id: string,
  newGroupId: string,
  nextId: () => string,
  atStart?: number,
): { song: Song; groupId: string } | null {
  const g = song.groups.find((x) => x.id === id)
  if (!g) return null
  const bar = sigBarTicks(song.sig)
  const maxTicks = MAX_SONG_BARS * bar
  const targetStart = atStart ?? groupEnd(g)
  if (targetStart < 0 || targetStart + g.length > maxTicks) return null

  const inside = clipsInRange(song.clips, g.start, groupEnd(g))
  // Find first non-overlapping spot at or after targetStart if immediate spot is occupied (for ⌘D).
  let start = targetStart
  if (atStart === undefined) {
    while (start + g.length <= maxTicks) {
      const end = start + g.length
      const groupClear = canPlaceGroup(song.groups, start, g.length)
      const clipClear = !song.clips.some((c) => c.start < end && clipEnd(c) > start)
      if (groupClear && clipClear) break
      start += bar
    }
  }
  const end = start + g.length
  if (end > maxTicks || !canPlaceGroup(song.groups, start, g.length)) return null
  if (song.clips.some((c) => c.start < end && clipEnd(c) > start)) return null

  const delta = start - g.start
  const copyClips: Clip[] = inside.map((c) => ({ ...c, id: nextId(), start: c.start + delta }))
  const baseName = g.name.replace(/\s*\d+$/, '')
  const name = uniqueName(
    baseName,
    song.groups.map((x) => x.name),
  )
  const copyGroup: Group = { id: newGroupId, name, start, length: g.length, color: g.color }
  const nextSong = ensureBars(
    {
      ...song,
      clips: [...song.clips, ...copyClips].sort((a, b) => a.start - b.start),
      groups: [...song.groups, copyGroup].sort((a, b) => a.start - b.start),
    },
    Math.ceil(end / bar),
  )
  return { song: nextSong, groupId: newGroupId }
}

/** Remove the group frame while keeping every chord inside it on the timeline. */
export function ungroup(song: Song, id: string): Song {
  if (!song.groups.some((g) => g.id === id)) return song
  return { ...song, groups: song.groups.filter((g) => g.id !== id) }
}

/** Delete a group AND every chord clip inside its span. */
export function deleteGroupWithChords(song: Song, id: string): Song {
  const g = song.groups.find((x) => x.id === id)
  if (!g) return song
  const inside = new Set(clipsInRange(song.clips, g.start, groupEnd(g)).map((c) => c.id))
  return {
    ...song,
    groups: song.groups.filter((x) => x.id !== id),
    clips: song.clips.filter((c) => !inside.has(c.id)),
  }
}

// --- Pure Bass & Drums clip operations (shared SpanClip rules) ----------------------------

export const IMPLICIT_BASS_ID = '__implicit_bass__'
export const IMPLICIT_DRUM_ID = '__implicit_drum__'

/** Visible Bass clips: explicit clips if edited, else one implicit full-song clip using `groove.bass`. */
export function effectiveBassClips(song: Song): BassClip[] {
  if (song.bassClips !== null) return song.bassClips
  return [
    {
      id: IMPLICIT_BASS_ID,
      start: 0,
      length: song.bars * sigBarTicks(song.sig),
      sound: song.groove.bass.sound,
      pattern: song.groove.bass.pattern,
    },
  ]
}

/** Visible Drum clips: explicit clips if edited, else one implicit full-song clip using `groove.drums`. */
export function effectiveDrumClips(song: Song): DrumClip[] {
  if (song.drumClips !== null) return song.drumClips
  return [
    {
      id: IMPLICIT_DRUM_ID,
      start: 0,
      length: song.bars * sigBarTicks(song.sig),
      pattern: song.groove.drums.pattern,
    },
  ]
}

/** Materialize implicit clips into real editable clips with stable ids. */
export function materializeSpans<T extends SpanClip>(list: T[], nextId: () => string): T[] {
  return list.map((c) => (c.id.startsWith('__implicit_') ? { ...c, id: nextId() } : c))
}

/** Add a new non-overlapping clip at `atTick` filling up to `defaultLength` (clamped by neighbors). */
export function addSpanClip<T extends SpanClip>(
  list: T[],
  atTick: number,
  barTicks: number,
  totalTicks: number,
  make: (start: number, length: number) => T,
): T[] {
  const sorted = [...list].sort((a, b) => a.start - b.start)
  if (sorted.some((c) => c.start <= atTick && atTick < c.start + c.length)) return list
  const prevEnd = sorted.filter((c) => c.start + c.length <= atTick).reduce((m, c) => Math.max(m, c.start + c.length), 0)
  const nextStart = sorted.find((c) => c.start > atTick)?.start ?? totalTicks
  const barStart = Math.max(prevEnd, Math.floor(atTick / barTicks) * barTicks)
  const maxLen = nextStart - barStart
  if (maxLen <= 0) return list
  const length = Math.min(maxLen, barTicks * 4)
  return [...sorted, make(barStart, length)].sort((a, b) => a.start - b.start)
}

/** Move a Bass/Drum clip cleanly without overlapping neighbors. */
export function moveSpanClip<T extends SpanClip>(list: T[], id: string, targetStart: number, maxTicks: number): T[] {
  const sorted = [...list].sort((a, b) => a.start - b.start)
  const clip = sorted.find((c) => c.id === id)
  if (!clip) return list
  const start = Math.max(0, Math.min(targetStart, maxTicks - clip.length))
  const end = start + clip.length
  if (sorted.some((c) => c.id !== id && c.start < end && c.start + c.length > start)) return list
  if (start === clip.start) return list
  return sorted.map((c) => (c.id === id ? { ...c, start } : c)).sort((a, b) => a.start - b.start)
}

/** Resize a Bass/Drum clip edge without overlapping neighbors. */
export function resizeSpanClip<T extends SpanClip>(
  list: T[],
  id: string,
  edge: 'start' | 'end',
  targetTick: number,
  minLength: number,
  maxTicks: number,
): T[] {
  const sorted = [...list].sort((a, b) => a.start - b.start)
  const idx = sorted.findIndex((c) => c.id === id)
  if (idx < 0) return list
  const c = sorted[idx]
  const prevEnd = idx > 0 ? sorted[idx - 1].start + sorted[idx - 1].length : 0
  const nextStart = idx < sorted.length - 1 ? sorted[idx + 1].start : maxTicks
  let start = c.start
  let end = c.start + c.length
  if (edge === 'start') start = Math.min(Math.max(targetTick, prevEnd), end - minLength)
  else end = Math.max(Math.min(targetTick, nextStart), start + minLength)
  const length = end - start
  if (start === c.start && length === c.length) return list
  return sorted.map((x) => (x.id === id ? { ...x, start, length } : x))
}

/** Split a Bass/Drum clip in two at `atTick` (e.g. bar boundary) so each half can use a different pattern. */
export function splitSpanClip<T extends SpanClip>(list: T[], id: string, atTick: number, newId: string): T[] {
  const c = list.find((x) => x.id === id)
  if (!c || atTick <= c.start || atTick >= c.start + c.length) return list
  const left = { ...c, length: atTick - c.start }
  const right = { ...c, id: newId, start: atTick, length: c.start + c.length - atTick }
  return list.flatMap((x) => (x.id === id ? [left, right] : [x])).sort((a, b) => a.start - b.start)
}

/** Duplicate a Bass/Drum clip right after itself if space is free. */
export function duplicateSpanClip<T extends SpanClip>(list: T[], id: string, newId: string, maxTicks: number): T[] | null {
  const c = list.find((x) => x.id === id)
  if (!c) return null
  const start = c.start + c.length
  const end = start + c.length
  if (end > maxTicks || list.some((x) => x.start < end && x.start + x.length > start)) return null
  return [...list, { ...c, id: newId, start }].sort((a, b) => a.start - b.start)
}

/**
 * Apply a global groove preset/edit to the song: updates `song.groove` and also updates the
 * sound/pattern on existing bass/drum clips while preserving all their exact positions & gaps!
 */
export function applySongGroove(song: Song, next: GrooveSettings): Song {
  if (sameGroove(song.groove, next)) return song
  const bassChanged = song.groove.bass.sound !== next.bass.sound || song.groove.bass.pattern !== next.bass.pattern
  const drumChanged = song.groove.drums.pattern !== next.drums.pattern
  return {
    ...song,
    groove: next,
    bassClips:
      song.bassClips && bassChanged
        ? song.bassClips.map((c) => ({ ...c, sound: next.bass.sound, pattern: next.bass.pattern }))
        : song.bassClips,
    drumClips:
      song.drumClips && drumChanged
        ? song.drumClips.map((c) => ({ ...c, pattern: next.drums.pattern }))
        : song.drumClips,
  }
}

// --- Song-wide changes & progressions -----------------------------------------------------

export function rescaleSong(song: Song, sig: TimeSignature): Song {
  if (sig.beats === song.sig.beats && sig.unit === song.sig.unit) return song
  const factor = sigBarTicks(sig) / sigBarTicks(song.sig)
  const scaleSpan = <T extends SpanClip>(list: T[]): T[] =>
    list.map((x) => ({ ...x, start: Math.round(x.start * factor), length: Math.max(1, Math.round(x.length * factor)) }))
  return {
    ...song,
    sig,
    clips: song.clips.length ? rescaleClips(song.clips, factor) : song.clips,
    groups: scaleSpan(song.groups),
    bassClips: song.bassClips ? scaleSpan(song.bassClips) : null,
    drumClips: song.drumClips ? scaleSpan(song.drumClips) : null,
  }
}

export function mapSongChords(song: Song, fn: (chord: Chord) => Chord): Song {
  return {
    ...song,
    clips: song.clips.map((c) => (c.chord ? { ...c, chord: fn(c.chord) } : c)),
  }
}

export const songHasChords = (song: Song) => chordClips(song.clips).length > 0

/**
 * Load a progression into the song (or into a specific Group/time range when `options.range` is
 * given, preserving chords outside that range!).
 */
export function songWithProgression(
  song: Song,
  prog: Progression,
  parts: ProgressionParts,
  options?: { range?: { start: number; end: number }; keepBpm?: boolean; nextId?: () => string },
): Song {
  const bar = sigBarTicks(song.sig)
  const range = options?.range ?? { start: 0, end: song.bars * bar }
  const rangeTicks = range.end - range.start
  const rangeBars = Math.max(1, Math.round(rangeTicks / bar))
  const nextId = options?.nextId ?? (() => crypto.randomUUID())
  const outsideHaveChords = song.clips.some((c) => c.chord !== null && (clipEnd(c) <= range.start || c.start >= range.end))

  let next = song
  if (parts.chords) {
    const chords = progressionChords(prog, song.tonic)
    const count = chords.length
    const newClips: Clip[] = []
    if (rangeBars >= count) {
      for (let i = 0; i < rangeBars; i++) {
        newClips.push({ id: nextId(), chord: chords[i % count], start: range.start + i * bar, length: bar })
      }
    } else {
      const len = Math.floor(rangeTicks / count)
      for (let i = 0; i < count; i++) {
        const start = range.start + i * len
        const length = i === count - 1 ? range.end - start : len
        newClips.push({ id: nextId(), chord: chords[i], start, length })
      }
    }
    const kept = song.clips.filter((c) => clipEnd(c) <= range.start || c.start >= range.end)
    next = {
      ...next,
      mode: outsideHaveChords ? next.mode : prog.mode,
      clips: [...kept, ...newClips].sort((a, b) => a.start - b.start),
    }
  }
  if (parts.instruments) {
    const preset = progressionPreset(prog)
    if (preset) {
      next = applySongGroove(next, applyGroove(next.groove, preset))
    }
    if (!options?.keepBpm) next = { ...next, bpm: prog.bpm }
  }
  return next
}

// --- Playback & Export Segments (decoupled Chords, Bass, Drums) ---------------------------

export const songTicks = (song: Pick<Song, 'bars' | 'sig'>) => song.bars * sigBarTicks(song.sig)

/** Slice chords overlapping `[start, end)` translated relative to `start`. */
function sliceChords(clips: Clip[], start: number, end: number): Clip[] {
  const out: Clip[] = []
  for (const c of clips) {
    const s = Math.max(c.start, start)
    const e = Math.min(clipEnd(c), end)
    if (e > s) out.push({ ...c, start: s - start, length: e - s })
  }
  return out
}

/**
 * Build decoupled playback/export segments for the whole song (or an optional `[start, end)` range):
 * - 1 Chords segment covering the full span (held chords never get cut by bass/drum clip edges).
 * - 1 Bass segment per BassClip (reads the chords sounding above that clip!).
 * - 1 Drum segment per DrumClip.
 */
export function songSegments(song: Song, range?: { start: number; end: number }): Segment[] {
  const total = songTicks(song)
  const from = range ? Math.max(0, range.start) : 0
  const to = range ? Math.min(total, range.end) : total
  const spanLen = Math.max(0, to - from)
  if (spanLen === 0) return []

  const segs: Segment[] = [
    {
      start: 0,
      length: spanLen,
      clips: sliceChords(song.clips, from, to),
      groove: song.groove,
      parts: ['chords'],
    },
  ]

  for (const bc of effectiveBassClips(song)) {
    const s = Math.max(bc.start, from)
    const e = Math.min(bc.start + bc.length, to)
    if (e <= s) continue
    segs.push({
      start: s - from,
      length: e - s,
      clips: sliceChords(song.clips, s, e),
      groove: { ...song.groove, bass: { ...song.groove.bass, sound: bc.sound, pattern: bc.pattern } },
      parts: ['bass'],
    })
  }

  for (const dc of effectiveDrumClips(song)) {
    const s = Math.max(dc.start, from)
    const e = Math.min(dc.start + dc.length, to)
    if (e <= s) continue
    segs.push({
      start: s - from,
      length: e - s,
      clips: [],
      groove: { ...song.groove, drums: { ...song.groove.drums, pattern: dc.pattern } },
      parts: ['drums'],
    })
  }

  return segs
}

/** A length in ticks as minutes and seconds at a tempo ("2:08"). */
export function formatDuration(ticks: number, bpm: number): string {
  const seconds = Math.round((ticks / TICKS_PER_BEAT) * (60 / bpm))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export { sameClips }

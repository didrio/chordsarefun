import { Interval } from 'tonal'
import type { ImportPlan } from './backup'
import { isNoteName, type Chord } from './music/chord'
import { MAX_SONG_BARS, sigBarTicks, type Clip } from './music/timeline'
import { isAutoName, sessionPrefix, uniqueName, type SessionMeta } from './session'
import { isSong, migrateSong, packSongHistory, type BassClip, type DrumClip, type Group, type Song } from './song'

/**
 * Sharing a song by link (T32). The link carries the song itself in the URL's hash
 * (`https://chordsarefun.com/#song=…`): JSON, deflated (`CompressionStream`) and base64url.
 *
 * Versions:
 *   v1: legacy multi-section format (`sections` + `arrangement`) — still decoded & migrated losslessly!
 *   v2: unified flat timeline (`clips`, `groups`, `bassClips`, `drumClips`, `bars`, `groove`).
 */

export const SHARE_VERSION = 2

const SHARE_KEY = 'song'
const MAX_PAYLOAD = 32_000
const MAX_JSON_BYTES = 1_000_000
const MAX_SECTIONS = 100
const MAX_BLOCKS = 1_000
const MAX_GROUPS = 200
const MAX_CLIPS = 2_048
const MAX_INVERSION = 64
const MAX_NAME = 100
const TICK_SLACK = 1

export type SharedSong = {
  v: number
  name: string
  song: {
    tonic: string
    mode: Song['mode']
    sig: Song['sig']
    bpm: number
    bars: number
    groove: Song['groove']
    clips: Omit<Clip, 'id'>[]
    groups: Omit<Group, 'id'>[]
    bassClips: Omit<BassClip, 'id'>[] | null
    drumClips: Omit<DrumClip, 'id'>[] | null
  }
}

export type ShareProblem = 'invalid' | 'too-new' | 'unsupported'

export type ShareResult = { ok: true; name: string; song: Song } | { ok: false; reason: ShareProblem }

const INVALID: ShareResult = { ok: false, reason: 'invalid' }

/** The song as a link holds it: ids stripped so links stay short. */
export function toShared(song: Song, name: string): SharedSong {
  return {
    v: SHARE_VERSION,
    name,
    song: {
      tonic: song.tonic,
      mode: song.mode,
      sig: song.sig,
      bpm: song.bpm,
      bars: song.bars,
      groove: song.groove,
      clips: song.clips.map(({ id: _id, ...c }) => c),
      groups: song.groups.map(({ id: _id, ...g }) => g),
      bassClips: song.bassClips ? song.bassClips.map(({ id: _id, ...b }) => b) : null,
      drumClips: song.drumClips ? song.drumClips.map(({ id: _id, ...d }) => d) : null,
    },
  }
}

const safeChord = (c: Chord) =>
  Math.abs(c.inversion) <= MAX_INVERSION && [...c.add, ...c.omit].every((ivl) => !Interval.get(ivl).empty)

/** Stricter validation for songs arriving from untrusted share links. */
export function isSafeSong(song: Song): boolean {
  if (!isNoteName(song.tonic) || !Number.isInteger(song.bars) || song.bars < 1 || song.bars > MAX_SONG_BARS) return false
  if (song.clips.length > MAX_CLIPS || song.groups.length > MAX_GROUPS) return false
  if (song.bassClips && song.bassClips.length > MAX_CLIPS) return false
  if (song.drumClips && song.drumClips.length > MAX_CLIPS) return false
  const end = song.bars * sigBarTicks(song.sig)
  let free = 0
  for (const c of song.clips) {
    if (c.start < free - TICK_SLACK || c.length <= 0 || c.start + c.length > end + TICK_SLACK) return false
    if (c.chord !== null && !safeChord(c.chord)) return false
    free = c.start + c.length
  }
  let gFree = 0
  for (const g of song.groups) {
    if (g.start < gFree - TICK_SLACK || g.length <= 0 || g.start + g.length > end + TICK_SLACK) return false
    gFree = g.start + g.length
  }
  return true
}

/** Decode v1 (legacy sections+arrangement) or v2 (unified flat timeline) shared JSON into a Song. */
export function fromShared(data: unknown, newId: () => string = () => crypto.randomUUID()): ShareResult {
  const d = data as { v?: unknown; name?: unknown; song?: unknown } | null
  if (typeof d !== 'object' || d === null || typeof d.v !== 'number' || !Number.isInteger(d.v) || d.v < 1) return INVALID
  if (d.v > SHARE_VERSION) return { ok: false, reason: 'too-new' }
  const body = d.song as Record<string, unknown> | undefined
  if (typeof body !== 'object' || body === null) return INVALID

  let raw: unknown
  if (d.v === 1) {
    if (!Array.isArray(body.sections) || !Array.isArray(body.arrangement)) return INVALID
    if (body.sections.length > MAX_SECTIONS || body.arrangement.length > MAX_BLOCKS) return INVALID
    const sections = body.sections.map((s: unknown) => {
      const sec = s as { clips?: unknown }
      if (typeof sec !== 'object' || sec === null || !Array.isArray(sec.clips)) return s
      return { ...sec, id: newId(), clips: sec.clips.map((c: unknown) => (typeof c === 'object' && c !== null ? { ...c, id: newId() } : c)) }
    })
    const sectionId = (i: unknown) => (Number.isInteger(i) ? (sections[i as number] as { id?: unknown } | undefined)?.id : undefined)
    const arrangement = body.arrangement.map((i: unknown) => ({ id: newId(), section: sectionId(i) }))
    raw = { ...body, sections, arrangement }
  } else {
    if (!Array.isArray(body.clips) || !Array.isArray(body.groups)) return INVALID
    if (body.clips.length > MAX_CLIPS || body.groups.length > MAX_GROUPS) return INVALID
    const withIds = (list: unknown[]) => list.map((x) => (typeof x === 'object' && x !== null ? { ...(x as object), id: newId() } : x))
    raw = {
      ...body,
      clips: withIds(body.clips),
      groups: withIds(body.groups),
      bassClips: Array.isArray(body.bassClips) ? withIds(body.bassClips) : body.bassClips ?? null,
      drumClips: Array.isArray(body.drumClips) ? withIds(body.drumClips) : body.drumClips ?? null,
    }
  }

  const song = migrateSong(raw)
  if (!isSong(song)) return INVALID
  const ordered: Song = {
    ...song,
    clips: [...song.clips].sort((a, b) => a.start - b.start),
    groups: [...song.groups].sort((a, b) => a.start - b.start),
    bassClips: song.bassClips ? [...song.bassClips].sort((a, b) => a.start - b.start) : null,
    drumClips: song.drumClips ? [...song.drumClips].sort((a, b) => a.start - b.start) : null,
  }
  if (!isSafeSong(ordered)) return INVALID
  const name = typeof d.name === 'string' ? d.name.trim().slice(0, MAX_NAME) : ''
  return { ok: true, name, song: ordered }
}

// --- The codec: JSON ⇄ deflate-raw ⇄ base64url ------------------------------------------------

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  // In slices: spreading a long array into fromCharCode overflows the stack.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Throws on anything that isn't base64url. */
function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('Not base64url')
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** Bytes through a (de)compression stream; null once the output passes `max` (it stops reading there). */
async function pipe(
  bytes: Uint8Array<ArrayBuffer>,
  transform: CompressionStream | DecompressionStream,
  max = Infinity,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const reader = new Blob([bytes]).stream().pipeThrough(transform).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > max) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

/** Text as a link payload: deflated, base64url. Throws where the browser can't compress (Safari < 16.4). */
export async function encodePayload(text: string): Promise<string> {
  return toBase64Url((await pipe(new TextEncoder().encode(text), new CompressionStream('deflate-raw')))!)
}

/** The song (and the session's name) as a link payload. */
export const encodeShare = (song: Song, name: string): Promise<string> => encodePayload(JSON.stringify(toShared(song, name)))

/** A link payload back to a song, or why it can't be opened. Never throws. */
export async function decodeShare(payload: string, newId?: () => string): Promise<ShareResult> {
  if (typeof DecompressionStream === 'undefined') return { ok: false, reason: 'unsupported' }
  if (payload.length === 0 || payload.length > MAX_PAYLOAD) return INVALID
  try {
    const json = await pipe(fromBase64Url(payload), new DecompressionStream('deflate-raw'), MAX_JSON_BYTES)
    if (!json) return INVALID
    return fromShared(JSON.parse(new TextDecoder().decode(json)), newId)
  } catch {
    // Not base64url, cut off (the stream ends early), or not JSON.
    return INVALID
  }
}

/** The link: this page (`base`: origin and path, no hash) with the song in its hash. */
export const shareUrl = (base: string, payload: string) => `${base}#${SHARE_KEY}=${payload}`

/**
 * The payload in a URL hash ("#song=…"), or null if it isn't a shared song. Stops at the first
 * character a payload can't contain, so punctuation a chat app glued to the end ("…xyz).") is ignored.
 */
export function sharedPayload(hash: string): string | null {
  const prefix = `#${SHARE_KEY}=`
  if (!hash.startsWith(prefix)) return null
  return /^[A-Za-z0-9_-]*/.exec(hash.slice(prefix.length))![0]
}

// --- Opening a link: a new session ---------------------------------------------------------------

/** What an opened song is called: its own name, "Name (shared)" if that's taken, or "Shared song" for an automatic one. */
export function sharedSessionName(name: string, taken: string[]): string {
  const base = name.trim()
  if (!base || isAutoName(base)) return uniqueName('Shared song', taken)
  return taken.includes(base) ? uniqueName(`${base} (shared)`, taken) : base
}

/**
 * Adding a song from a link as a new session (applied by `importSessions`, like a backup): a new id,
 * nothing existing touched. Its history starts at the song (nothing to undo); an arranged song opens
 * with the Song panel open, so the song timeline and ▶ Song are in view.
 */
export function planShared(
  shared: { name: string; song: Song },
  existing: SessionMeta[],
  newId: () => string = () => crypto.randomUUID(),
  now = Date.now(),
): ImportPlan {
  const id = newId()
  const name = sharedSessionName(shared.name, existing.map((s) => s.name))
  const prefix = sessionPrefix(id)
  const writes: [string, string][] = [[prefix + 'track', JSON.stringify(packSongHistory({ past: [], present: shared.song, future: [] }))]]
  if (shared.song.bassClips !== null || shared.song.drumClips !== null) {
    writes.push([prefix + 'tracksOpen', 'true'])
  }
  return {
    sessions: [{ id, name, created: now, updated: now, favorite: false, folder: null }],
    folders: [],
    writes,
    renamed: name === shared.name.trim() ? 0 : 1,
  }
}

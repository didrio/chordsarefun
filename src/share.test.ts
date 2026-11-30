import { describe, expect, it } from 'vitest'
import { readHistory } from './history'
import { chordName, makeChord, withBass, type Chord } from './music/chord'
import { DEFAULT_GROOVE, GROOVES, applyGroove, type GrooveSettings } from './music/grooves'
import { PROGRESSIONS, progressionTrack } from './music/progressions'
import { BAR_OPTIONS, TICKS_PER_BAR, TIME_SIGNATURES, type Clip } from './music/timeline'
import type { SessionMeta } from './session'
import { songHistory } from './session'
import {
  decodeShare,
  encodePayload,
  encodeShare,
  fromShared,
  isSafeSong,
  planShared,
  SHARE_VERSION,
  sharedPayload,
  sharedSessionName,
  shareUrl,
  toShared,
} from './share'
import { createGroup, rescaleSong, songFromTrack, type Song } from './song'
import { DEFAULT_TRACK } from './track'

const ids = () => {
  let n = 0
  return () => `id${++n}`
}

const groove = (id: string, tweak: Partial<GrooveSettings> = {}): GrooveSettings => ({
  ...applyGroove(DEFAULT_GROOVE, GROOVES.find((g) => g.id === id)!),
  ...tweak,
})

const C = makeChord('C')
const Am7 = makeChord('A', 'm7')
const F = makeChord('F', 'maj7')
const G = makeChord('G', '7')

/** A rich multi-group unified song with slash chords, adds/omits, inversions, an empty spot, and custom bass/drum clips. */
function bigSong(): Song {
  const tense = { ...G, add: ['9m'], inversion: -2 }
  const noFifth = { ...Am7, omit: ['5P'], inversion: 1 }
  const chords: (Chord | null)[] = [
    C, withBass(F, 'G'), C, noFifth,
    Am7, F, C, null,
    F, G, noFifth, withBass(C, 'E'),
    C, G, Am7, tense,
  ]
  const clips: Clip[] = chords.map((chord, i) => ({ id: crypto.randomUUID(), chord, start: i * TICKS_PER_BAR, length: TICKS_PER_BAR }))
  let song: Song = {
    tonic: 'A',
    mode: 'aeolian',
    sig: { beats: 4, unit: 4 },
    bpm: 104,
    bars: 16,
    groove: groove('pop', { swing: 0.27 }),
    clips,
    groups: [],
    bassClips: [
      { id: crypto.randomUUID(), start: 4 * TICKS_PER_BAR, length: 12 * TICKS_PER_BAR, sound: 'synth', pattern: 'eighth' },
    ],
    drumClips: [
      { id: crypto.randomUUID(), start: 4 * TICKS_PER_BAR, length: 4 * TICKS_PER_BAR, pattern: 'pop' },
      { id: crypto.randomUUID(), start: 8 * TICKS_PER_BAR, length: 8 * TICKS_PER_BAR, pattern: 'rock' },
    ],
  }
  song = createGroup(song, crypto.randomUUID(), 'Intro', 0, 4 * TICKS_PER_BAR)
  song = createGroup(song, crypto.randomUUID(), 'Verse', 4 * TICKS_PER_BAR, 4 * TICKS_PER_BAR)
  song = createGroup(song, crypto.randomUUID(), 'Pre-chorus', 8 * TICKS_PER_BAR, 4 * TICKS_PER_BAR)
  song = createGroup(song, crypto.randomUUID(), 'Chorus', 12 * TICKS_PER_BAR, 4 * TICKS_PER_BAR)
  return song
}

const roundTrip = async (song: Song, name = 'Summer demo') => {
  const result = await decodeShare(await encodeShare(song, name), ids())
  if (!result.ok) throw new Error(`Didn't decode: ${result.reason}`)
  return result
}

const payloadOf = (data: unknown) => encodePayload(JSON.stringify(data))

describe('share links', () => {
  it('round trips a song: the same song back, with fresh ids', async () => {
    const song = bigSong()
    const back = await roundTrip(song)
    expect(back.name).toBe('Summer demo')
    expect(toShared(back.song, back.name)).toEqual(toShared(song, 'Summer demo'))
    const allIds = [
      ...back.song.clips.map((c) => c.id),
      ...back.song.groups.map((g) => g.id),
      ...(back.song.bassClips?.map((b) => b.id) ?? []),
      ...(back.song.drumClips?.map((d) => d.id) ?? []),
    ]
    expect(new Set(allIds).size).toBe(allIds.length)
    expect(allIds.every((id) => id.startsWith('id'))).toBe(true)
    expect(back.song.groups.map((g) => g.name)).toEqual(['Intro', 'Verse', 'Pre-chorus', 'Chorus'])
  })

  it('round trips a plain ungrouped progression and odd meters', async () => {
    const track = progressionTrack({ ...DEFAULT_TRACK, sig: { beats: 7, unit: 8 }, bars: 8 }, PROGRESSIONS[3], { chords: true, instruments: true })
    const song = songFromTrack(track)
    const back = await roundTrip(song, 'Untitled session 4')
    expect(toShared(back.song, '')).toEqual(toShared(song, ''))
    expect(back.song.groups).toEqual([])
  })

  it('stays short: a 4-group song well under 2,000 characters, one progression under 600', async () => {
    const long = await encodeShare(bigSong(), 'Summer demo')
    expect(long.length).toBeLessThan(1_200)
    const short = await encodeShare(songFromTrack(progressionTrack(DEFAULT_TRACK, PROGRESSIONS[0], { chords: true, instruments: true })), 'Pop')
    expect(short.length).toBeLessThan(600)
    expect(shareUrl('https://chordsarefun.com/', long)).toMatch(/^https:\/\/chordsarefun\.com\/#song=[A-Za-z0-9_-]+$/)
  })

  it('keeps reading links made by version 1 (migrated cleanly into unified groups & clips)', async () => {
    // Frozen v1 payload from T32 — never modify this string.
    const V1 =
      '5ZHBbtwwDER_pZgzUdjJBsXq2AbptadeFj5oLcEWYJMGKW8RLPzvBbdJs02a_kBPEgTyzWjmjBNCS-A4ZwQ8FLX6wcaoGQQTHhDOqMKlR8A9CLMkH0yiJbLPlMvIMcdqCLeElUtF2G2E4zIj7G8IlvtahA3hcH5W-p7VXOMY1RBuCIOKnLKz-lE0md-EEaqumXCSafW95uOd-1o5IWApkQWEJdaalf1ltTGbY7UMY-Vs5jt7dxPtfeYVVC_nNdQeuZcl1pywEZKu8z9BV25k8Q37UTzHZiP0U1l-xXD5pGNUpD5lWx8Xj2b-BEJMCeHQEWT2PA-4-4aOUPiU1Yprt46uUStCQ5gyD3VEaHe7ZqO3_K8v_JjS_i8Kf9Kb58TwGS9CTn-l1bnaU6lfRtHVfrfa_q-t8jpN75bTbR0hqkYe8pzZo2-opabbtp8'
    const result = await decodeShare(V1, ids())
    if (!result.ok) throw new Error(result.reason)
    expect(result.name).toBe('First share')
    expect(result.song).toMatchObject({ tonic: 'D', mode: 'dorian', sig: { beats: 3, unit: 4 }, bpm: 92, bars: 5 })
    expect(result.song.groups.map((g) => g.name)).toEqual(['Verse', 'Chorus', 'Verse'])
    expect(result.song.clips.map((c) => (c.chord ? chordName(c.chord) : null))).toEqual(['Dm7(no 5)', 'Gadd9/B', null, 'Dm7(no 5)', 'Gadd9/B'])
  })

  it('says a link from a newer version is too new, and rejects invalid links', async () => {
    const good = toShared(bigSong(), 'x')
    expect(await decodeShare(await payloadOf({ ...good, v: SHARE_VERSION + 1 }))).toEqual({ ok: false, reason: 'too-new' })
    const invalid = { ok: false, reason: 'invalid' }
    expect(await decodeShare('')).toEqual(invalid)
    expect(await decodeShare('not a link!')).toEqual(invalid)
    expect(await decodeShare('AAAAAAAA')).toEqual(invalid)
    const payload = await encodeShare(bigSong(), 'x')
    expect(await decodeShare(payload.slice(0, -20))).toEqual(invalid)
    expect(await decodeShare(await encodePayload('{"v":2,'))).toEqual(invalid)
    expect(await decodeShare(await payloadOf({ v: 2, name: 'x', song: { tonic: 'C' } }))).toEqual(invalid)
    expect(await decodeShare(await payloadOf({ name: 'x', song: good.song }))).toEqual(invalid)
    expect(await decodeShare(await payloadOf(good))).toMatchObject({ ok: true })
  })

  it('stops reading a link that inflates past 1 MB', async () => {
    const bomb = await encodePayload(' '.repeat(4_000_000))
    expect(bomb.length).toBeLessThan(32_000)
    expect(await decodeShare(bomb)).toEqual({ ok: false, reason: 'invalid' })
  })

  it('reads the payload from a URL hash, ignoring trailing punctuation', () => {
    expect(sharedPayload('#song=abc_-9')).toBe('abc_-9')
    expect(sharedPayload('#song=abc).')).toBe('abc')
    expect(sharedPayload('#song=')).toBe('')
    expect(sharedPayload('#other=abc')).toBeNull()
    expect(sharedPayload('')).toBeNull()
  })
})

describe('songs from links are checked more strictly', () => {
  const firstClip = (edit: (c: Clip) => Clip): Song => {
    const song = bigSong()
    return { ...song, clips: [edit(song.clips[0]), ...song.clips.slice(1)] }
  }

  it('accepts every progression in every meter and length, and meter changes', () => {
    expect(isSafeSong(bigSong())).toBe(true)
    for (const sig of TIME_SIGNATURES) {
      for (const bars of BAR_OPTIONS.slice(0, 4)) {
        for (const prog of PROGRESSIONS) {
          const song = songFromTrack(progressionTrack({ ...DEFAULT_TRACK, sig, bars }, prog, { chords: true, instruments: true }))
          if (!isSafeSong(song)) throw new Error(`${prog.name} in ${sig.beats}/${sig.unit}, ${bars} bars`)
        }
      }
    }
    expect(isSafeSong(rescaleSong(rescaleSong(bigSong(), { beats: 7, unit: 16 }), { beats: 5, unit: 4 }))).toBe(true)
  })

  it('rejects malformed or out-of-bounds songs', () => {
    expect(isSafeSong({ ...bigSong(), bars: 0 })).toBe(false)
    expect(isSafeSong(firstClip((c) => ({ ...c, length: 2 * TICKS_PER_BAR })))).toBe(false)
    expect(isSafeSong(firstClip((c) => ({ ...c, start: -10 })))).toBe(false)
    expect(isSafeSong(firstClip((c) => ({ ...c, length: 0 })))).toBe(false)
    expect(isSafeSong(firstClip((c) => ({ ...c, chord: { ...C, inversion: 1e9 } })))).toBe(false)
    expect(isSafeSong(firstClip((c) => ({ ...c, chord: { ...C, add: ['zz'] } })))).toBe(false)
    expect(isSafeSong({ ...bigSong(), tonic: 'H' })).toBe(false)
  })

  it('puts clips in order before checking', () => {
    const song = bigSong()
    const reversed = toShared({ ...song, clips: [...song.clips].reverse() }, 'x')
    const result = fromShared(reversed, ids())
    if (!result.ok) throw new Error(result.reason)
    expect(toShared(result.song, 'x')).toEqual(toShared(song, 'x'))
  })
})

describe('opening a link adds a session', () => {
  const here = (name: string): SessionMeta => ({ id: name, name, created: 0, updated: 0, favorite: false, folder: null })

  it("names shared sessions cleanly", () => {
    expect(sharedSessionName('Summer demo', ['Other'])).toBe('Summer demo')
    expect(sharedSessionName(' Summer demo ', ['Summer demo'])).toBe('Summer demo (shared)')
    expect(sharedSessionName('Summer demo', ['Summer demo', 'Summer demo (shared)'])).toBe('Summer demo (shared) 2')
    expect(sharedSessionName('Untitled session 3', [])).toBe('Shared song')
    expect(sharedSessionName('', ['Shared song'])).toBe('Shared song 2')
  })

  it('writes the song under a new id and opens Bass & Drums tracks when custom clips exist', () => {
    const song = bigSong()
    const plan = planShared({ name: 'Summer demo', song }, [here('Summer demo')], ids(), 1234)
    expect(plan.sessions).toEqual([{ id: 'id1', name: 'Summer demo (shared)', created: 1234, updated: 1234, favorite: false, folder: null }])
    const stored = Object.fromEntries(plan.writes)
    expect(stored['session:id1:tracksOpen']).toBe('true')
    const h = readHistory<Song>(JSON.parse(stored['session:id1:track']), songHistory('session:id1:'))
    expect(h?.present).toEqual(song)
    expect(h?.past).toEqual([])
    const single = planShared({ name: 'Loop', song: songFromTrack(DEFAULT_TRACK) }, [], ids())
    expect(single.writes.map(([key]) => key)).toEqual(['session:id1:track'])
  })
})

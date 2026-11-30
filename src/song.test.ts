import { describe, expect, it } from 'vitest'
import { readHistory, undo } from './history'
import { makeChord, chordName } from './music/chord'
import { applyGroove, DEFAULT_GROOVE, GROOVES } from './music/grooves'
import { PROGRESSIONS } from './music/progressions'
import { renderSegments } from './music/segments'
import { chordToKey } from './music/theory'
import type { Clip } from './music/timeline'
import {
  addSpanClip,
  applySongGroove,
  canPlaceGroup,
  clipsInRange,
  createGroup,
  DEFAULT_SONG,
  deleteGroupWithChords,
  duplicateGroup,
  duplicateSpanClip,
  effectiveBassClips,
  effectiveDrumClips,
  ensureBars,
  formatDuration,
  groupAt,
  isSong,
  mapSongChords,
  migrateSong,
  moveGroup,
  moveSpanClip,
  renameGroup,
  rescaleSong,
  resizeGroup,
  resizeSpanClip,
  setGroupColor,
  setSongBars,
  songFromTrack,
  songSegments,
  songTicks,
  songWithProgression,
  splitSpanClip,
  packSongHistory,
  ungroup,
  unpackSongHistory,
  type Song,
} from './song'
import { DEFAULT_TRACK, type Track } from './track'

const BAR = 1920
const clip = (id: string, chord: string, bar: number, type = ''): Clip => ({
  id,
  chord: makeChord(chord, type),
  start: bar * BAR,
  length: BAR,
})
const funk = applyGroove(DEFAULT_GROOVE, GROOVES.find((g) => g.id === 'funk')!)
const rock = applyGroove(DEFAULT_GROOVE, GROOVES.find((g) => g.id === 'rock')!)

const fourBarSong = (): Song =>
  songFromTrack({
    ...DEFAULT_TRACK,
    clips: [clip('c1', 'C', 0), clip('c2', 'F', 1), clip('c3', 'G', 2), clip('c4', 'A', 3, 'm')],
  })

describe('isSong & migration', () => {
  it('accepts valid unified songs and rejects malformed ones', () => {
    expect(isSong(DEFAULT_SONG)).toBe(true)
    expect(isSong(fourBarSong())).toBe(true)
    expect(isSong({ ...DEFAULT_SONG, bpm: 5 })).toBe(false)
    expect(isSong({ ...DEFAULT_SONG, bars: 0 })).toBe(false)
    expect(isSong({ ...DEFAULT_SONG, mode: 'nope' })).toBe(false)
    expect(isSong(DEFAULT_TRACK)).toBe(false)
  })

  it('migrates legacy pre-song tracks to unified songs', () => {
    const t: Track = { ...DEFAULT_TRACK, clips: [clip('a', 'C', 0)], bars: 2, tonic: 'D', mode: 'dorian', bpm: 90, groove: funk }
    const song = migrateSong(t) as Song
    expect(isSong(song)).toBe(true)
    expect(song).toMatchObject({ tonic: 'D', mode: 'dorian', bars: 2, bpm: 90, groove: funk, groups: [], bassClips: null, drumClips: null })
    expect(song.clips).toEqual(t.clips)
  })

  it('migrates legacy multi-section arranged songs into decoupled groups & instrument clips', () => {
    const legacy = {
      tonic: 'C',
      mode: 'ionian',
      sig: { beats: 4, unit: 4 },
      bpm: 120,
      sections: [
        { id: 'v', name: 'Verse', bars: 2, groove: funk, clips: [clip('c1', 'C', 0), clip('c2', 'F', 1)] },
        { id: 'ch', name: 'Chorus', bars: 2, groove: rock, clips: [clip('c3', 'G', 0), clip('c4', 'A', 1, 'm')] },
      ],
      arrangement: [
        { id: 'b1', section: 'v' },
        { id: 'b2', section: 'ch' },
        { id: 'b3', section: 'v' },
      ],
    }
    const song = migrateSong(legacy) as Song
    expect(isSong(song)).toBe(true)
    expect(song.bars).toBe(6)
    expect(song.groups.map((g) => [g.name, g.start / BAR, g.length / BAR])).toEqual([
      ['Verse', 0, 2],
      ['Chorus', 2, 2],
      ['Verse', 4, 2],
    ])
    expect(song.clips.map((c) => [chordName(c.chord!), c.start / BAR])).toEqual([
      ['C', 0],
      ['F', 1],
      ['G', 2],
      ['Am', 3],
      ['C', 4],
      ['F', 5],
    ])
    expect(song.bassClips?.length).toBe(3)
    expect(song.drumClips?.length).toBe(3)
  })

  it('opens an old stored track history unchanged', () => {
    const { groove: _g, bpm: _b, ...oldTrack } = DEFAULT_TRACK
    const oldStep = (bars: number) => ({ ...oldTrack, bars, clips: [{ id: 'x', symbol: 'Dm7', start: 0, length: BAR }] })
    const stored = { past: [oldStep(1), oldStep(2)], present: oldStep(4), future: [oldStep(8)] }
    const h = readHistory<Song>(JSON.parse(JSON.stringify(stored)), {
      key: 'track',
      isValid: isSong,
      migrate: (v) => migrateSong(v, { groove: funk, bpm: 87 }),
      decode: unpackSongHistory,
    })
    expect(h).not.toBeNull()
    expect(h!.present.bars).toBe(4)
    expect(h!.present.bpm).toBe(87)
    expect(chordName(h!.present.clips[0].chord!)).toBe('Dm7')
    expect(undo({ ...h!, gesture: null }).present.bars).toBe(2)
  })
})

describe('decoupled groups', () => {
  it('creates, renames, recolors, resizes, moves, duplicates, ungroups and deletes groups', () => {
    let song = fourBarSong()
    song = createGroup(song, 'g1', 'Verse', 0, 2 * BAR)
    song = createGroup(song, 'g2', 'Chorus', 2 * BAR, 2 * BAR)
    expect(song.groups.map((g) => [g.name, g.start / BAR, g.length / BAR])).toEqual([
      ['Verse', 0, 2],
      ['Chorus', 2, 2],
    ])
    // Overlapping creation is rejected.
    expect(canPlaceGroup(song.groups, BAR, 2 * BAR)).toBe(false)
    expect(createGroup(song, 'bad', 'Bridge', BAR, 2 * BAR)).toBe(song)

    // Rename & recolor.
    song = renameGroup(song, 'g1', 'Intro')
    song = setGroupColor(song, 'g1', '#11aa55')
    expect(song.groups[0]).toMatchObject({ name: 'Intro', color: '#11aa55' })

    // Duplicate g2 (Chorus) right after it -> auto-grows song from 4 bars to 6 bars with decoupled chord copies!
    let n = 0
    const dup = duplicateGroup(song, 'g2', 'g3', () => `copy${++n}`)
    expect(dup).not.toBeNull()
    song = dup!.song
    expect(song.bars).toBe(6)
    expect(song.groups.map((g) => [g.name, g.start / BAR, g.length / BAR])).toEqual([
      ['Intro', 0, 2],
      ['Chorus', 2, 2],
      ['Chorus 2', 4, 2],
    ])
    expect(clipsInRange(song.clips, 4 * BAR, 6 * BAR).map((c) => chordName(c.chord!))).toEqual(['G', 'Am'])

    // Move Chorus 2 from bar 4 to bar 6 -> auto-grows to 8 bars and moves its chords too!
    song = moveGroup(song, 'g3', 6 * BAR)
    expect(song.bars).toBe(8)
    expect(groupAt(song.groups, 6 * BAR)?.id).toBe('g3')
    expect(clipsInRange(song.clips, 6 * BAR, 8 * BAR).map((c) => chordName(c.chord!))).toEqual(['G', 'Am'])

    // Resize g2 end into the empty gap at bar 4..5 (doesn't touch chords).
    song = resizeGroup(song, 'g2', 'end', 5 * BAR, BAR)
    expect(song.groups.find((g) => g.id === 'g2')?.length).toBe(3 * BAR)

    // Ungroup keeps chords.
    const countBefore = song.clips.length
    song = ungroup(song, 'g1')
    expect(song.groups.map((g) => g.id)).toEqual(['g2', 'g3'])
    expect(song.clips.length).toBe(countBefore)

    // Delete group with chords removes both the group and its chords.
    song = deleteGroupWithChords(song, 'g3')
    expect(song.groups.map((g) => g.id)).toEqual(['g2'])
    expect(song.clips.length).toBe(countBefore - 2)
  })
})

describe('decoupled Bass & Drums clips and segments', () => {
  it('supports implicit full-song clips, splitting, moving, resizing, duplicating and preset updates preserving gaps', () => {
    let song = fourBarSong()
    expect(effectiveBassClips(song)).toHaveLength(1)
    expect(effectiveDrumClips(song)).toHaveLength(1)

    // Materialize and split drums at bar 2, then delete bar 1-2 (intro dropout!).
    const baseDrums = effectiveDrumClips(song).map((c) => ({ ...c, id: 'd1' }))
    const split = splitSpanClip(baseDrums, 'd1', 2 * BAR, 'd2')
    expect(split.map((c) => [c.start / BAR, c.length / BAR])).toEqual([
      [0, 2],
      [2, 2],
    ])
    song = { ...song, drumClips: [split[1]] }

    // Apply a global groove preset -> drums pattern updates, intro dropout gap stays!
    song = applySongGroove(song, rock)
    expect(song.drumClips?.length).toBe(1)
    expect(song.drumClips?.[0].start).toBe(2 * BAR)
    expect(song.drumClips?.[0].pattern).toBe(rock.drums.pattern)

    // Render segments: chords play from bar 0, drums only start at bar 2!
    const segs = songSegments(song)
    const rendered = renderSegments(segs, song.sig)
    expect(rendered.chords.some((e) => e.tick < 2 * BAR)).toBe(true)
    expect(rendered.drums.every((e) => e.tick >= 2 * BAR)).toBe(true)

    // Add, resize, move, duplicate generic span clips.
    const added = addSpanClip(song.drumClips!, 0, BAR, 4 * BAR, (start, length) => ({ id: 'd3', start, length, pattern: 'pop' }))
    expect(added.map((c) => [c.start / BAR, c.length / BAR])).toEqual([
      [0, 2],
      [2, 2],
    ])
    const shrunk = resizeSpanClip(added, 'd3', 'end', BAR, BAR, 4 * BAR)
    expect(shrunk[0].length).toBe(BAR)
    const moved = moveSpanClip(shrunk, 'd3', BAR, 4 * BAR)
    expect(moved[0].start).toBe(BAR)
    const duped = duplicateSpanClip(shrunk, 'd3', 'd4', 4 * BAR)
    expect(duped?.map((c) => [c.start / BAR, c.length / BAR])).toEqual([
      [0, 1],
      [1, 1],
      [2, 2],
    ])
  })
})

describe('song-wide edits & progressions', () => {
  it('loads progressions into a targeted range without touching chords outside it', () => {
    let song = ensureBars(fourBarSong(), 8)
    const prog = PROGRESSIONS[0]
    song = songWithProgression(song, prog, { chords: true, instruments: false }, { range: { start: 4 * BAR, end: 8 * BAR } })
    expect(clipsInRange(song.clips, 0, 4 * BAR).map((c) => chordName(c.chord!))).toEqual(['C', 'F', 'G', 'Am'])
    expect(clipsInRange(song.clips, 4 * BAR, 8 * BAR).length).toBe(4)
  })

  it('rescales clips and groups on time signature change, transposes chords, trims bars and formats duration', () => {
    let song = createGroup(fourBarSong(), 'g1', 'Verse', 0, 4 * BAR)
    const inThree = rescaleSong(song, { beats: 3, unit: 4 })
    expect(inThree.groups[0].length).toBe(4 * 1440)
    const moved = mapSongChords(song, (c) => chordToKey(c, { tonic: 'C', mode: 'ionian' }, { tonic: 'D', mode: 'ionian' }))
    expect(moved.clips.map((c) => chordName(c.chord!))).toEqual(['D', 'G', 'A', 'Bm'])
    const trimmed = setSongBars(song, 2)
    expect(trimmed.clips.length).toBe(2)
    expect(trimmed.groups[0].length).toBe(2 * BAR)
    expect(formatDuration(songTicks(song), 120)).toBe('0:08')
  })
})

describe('saved history (packed, T37)', () => {
  const persist = { key: 'track', isValid: isSong, migrate: (v: unknown) => migrateSong(v), decode: unpackSongHistory }
  const saved = (h: { past: Song[]; present: Song; future: Song[] }) => JSON.parse(JSON.stringify(packSongHistory(h)))
  const CHORDS = [['C', ''], ['F', ''], ['G', ''], ['A', 'm'], ['D', 'm'], ['E', 'm']] as const

  /** A 32-bar song with 8 groups, then 500 edits that each change one chord, as a real session would. */
  const longHistory = () => {
    let song: Song = {
      ...songFromTrack({ ...DEFAULT_TRACK, bars: 32 }),
      clips: Array.from({ length: 32 }, (_, i) => clip(`c${i}`, CHORDS[i % 6][0], i, CHORDS[i % 6][1])),
    }
    for (let g = 0; g < 8; g++) song = createGroup(song, `g${g}`, 'Verse', g * 4 * BAR, 4 * BAR)
    const steps: Song[] = [song]
    for (let i = 0; i < 500; i++) {
      const at = (i * 7) % 32
      const [root, type] = CHORDS[(i + 1) % 6]
      song = { ...song, clips: song.clips.map((c, j) => (j === at ? { ...c, chord: makeChord(root, type) } : c)) }
      steps.push(song)
    }
    return { past: steps.slice(0, -1), present: steps[steps.length - 1], future: [] as Song[] }
  }

  it('stores a long song with a full history in a small fraction of what plain copies take', () => {
    const h = longHistory()
    const plain = JSON.stringify(h).length
    const packed = JSON.stringify(packSongHistory(h)).length
    expect(plain).toBeGreaterThan(2_000_000)
    expect(packed).toBeLessThan(250_000)
  })

  it('round trips exactly, and gives steps the same objects again', () => {
    const h = longHistory()
    const back = readHistory<Song>(saved(h), persist)!
    expect(back.past).toEqual(h.past)
    expect(back.present).toEqual(h.present)
    // The first edit changed chord 0 only: chord 5 is one object in both steps; the groove and groups in all.
    expect(back.past[1].clips[5]).toBe(back.past[0].clips[5])
    expect(back.past[1].clips[0]).not.toBe(back.past[0].clips[0])
    expect(back.present.groove).toBe(back.past[0].groove)
    expect(back.present.groups[0]).toBe(back.past[0].groups[0])
  })

  it('stores equal objects once even when an edit rebuilt them', () => {
    const song = fourBarSong()
    const rebuilt = { ...song, clips: song.clips.map((c) => ({ ...c })), groove: { ...song.groove } }
    const packed = packSongHistory({ past: [song], present: rebuilt, future: [] })
    expect(packed.items.length).toBe(song.clips.length + 1)
  })

  it('keeps lane clips, future steps and an unedited lane (null)', () => {
    const base = fourBarSong()
    const laned: Song = { ...base, bassClips: effectiveBassClips(base).map((c) => ({ ...c, id: 'b1' })), drumClips: null }
    const h = { past: [base], present: laned, future: [{ ...laned, bpm: 100 }] }
    const back = readHistory<Song>(saved(h), persist)!
    expect(back.present.bassClips).toEqual(laned.bassClips)
    expect(back.present.drumClips).toBeNull()
    expect(back.future[0].bpm).toBe(100)
  })

  it('rejects a save whose steps point at missing items instead of loading a song with chords missing', () => {
    const stored = saved({ past: [], present: fourBarSong(), future: [] })
    stored.present.clips[0] = 99
    expect(readHistory<Song>(stored, persist)).toBeNull()
  })

  it('still reads plain histories (T36) and T23–T35 histories that pooled sections', () => {
    const plain = JSON.parse(JSON.stringify({ past: [], present: fourBarSong(), future: [] }))
    expect(readHistory<Song>(plain, persist)!.present).toEqual(fourBarSong())
    const section = { id: 's1', name: 'Verse', clips: fourBarSong().clips, bars: 4, groove: DEFAULT_GROOVE }
    const legacy = (bpm: number) => ({ tonic: 'C', mode: 'ionian', sig: { beats: 4, unit: 4 }, bpm, sections: [0], arrangement: [] })
    const t23 = { pool: [section], past: [legacy(100)], present: legacy(120), future: [] }
    const h = readHistory<Song>(JSON.parse(JSON.stringify(t23)), persist)!
    expect(h.present.bpm).toBe(120)
    expect(h.past[0].bpm).toBe(100)
    expect(h.present.clips.map((c) => chordName(c.chord!))).toEqual(['C', 'F', 'G', 'Am'])
    expect(h.present.groups).toEqual([]) // a lone section was a plain progression
  })
})

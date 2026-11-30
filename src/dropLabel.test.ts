import { describe, expect, it } from 'vitest'
import { blockSpokenName, clipSpokenName, describeBlockDrop, describeChipDrop, describeDrop, doneLabel, spokenPosition } from './dropLabel'
import { makeChord } from './music/chord'
import { parseChord } from './music/parse'
import { planDrop, TICKS_PER_BAR, TICKS_PER_BEAT, type Clip, type HeldChord } from './music/timeline'

const BAR = TICKS_PER_BAR
const clips: Clip[] = ['C', 'G', 'Am', 'F'].map((name, i) => ({ id: name, chord: parseChord(name)!, start: i * BAR, length: BAR }))
const moving: HeldChord = { id: 'C', chord: parseChord('C')!, existing: true, grabOffset: 0 }
const adding: HeldChord = { id: 'new', chord: parseChord('Em')!, existing: false, grabOffset: 0 }
const label = (held: typeof moving, x: number) =>
  describeDrop(held, planDrop(clips, held, x, 4 * BAR, TICKS_PER_BEAT), true, clips)

describe('describeDrop', () => {
  it('describes moves, swaps, inserts and replaces in plain words', () => {
    expect(label(moving, 3 * BAR - 10)).toBe('Move C after Am')
    expect(label(moving, 2.5 * BAR)).toBe('Swap C ⇄ Am')
    expect(label(adding, 1.5 * BAR)).toBe('Replace G with Em')
    expect(label(adding, BAR + 10)).toBe('Add Em before G')
  })

  it('counts chords for group moves', () => {
    const group = { ...moving, groupIds: ['C', 'G'] }
    expect(label(group, 4 * BAR - 10)).toBe('Move 2 chords after F')
  })

  it('explains invalid and off-track drops', () => {
    expect(describeDrop(moving, null, true, clips)).toBe('No room here')
    expect(describeDrop(moving, null, false, clips)).toBe('Release to cancel')
    expect(describeDrop(adding, null, false, clips)).toBeNull()
  })
})

describe('describeDrop: copies and empty clips', () => {
  const copyIds = { C: 'C2', G: 'G2' }
  it('says "Copy" when Option/Ctrl turns a move into a copy', () => {
    const copy = { ...moving, copy: true, copyIds }
    expect(label(copy, 3 * BAR - 10)).toBe('Copy C after Am')
    expect(label(copy, 2.5 * BAR)).toBe('Replace Am with C')
    const group = { ...copy, groupIds: ['C', 'G'] }
    // A full track has no room for two more chords; a longer one does.
    expect(label(group, 4 * BAR - 10)).toBe('No room here')
    expect(describeDrop(group, planDrop(clips, group, 4 * BAR - 10, 8 * BAR, TICKS_PER_BEAT), true, clips)).toBe(
      'Copy 2 chords after F',
    )
  })

  it('names empty clips', () => {
    const empty: Clip = { id: 'e', chord: null, start: 0, length: BAR }
    const held: HeldChord = { id: 'e', chord: null, existing: true, grabOffset: 0 }
    const track = [empty, ...clips.slice(1)]
    expect(describeDrop(held, planDrop(track, held, 2.5 * BAR, 4 * BAR, TICKS_PER_BEAT), true, track)).toBe('Swap blank spot ⇄ Am')
  })
})

describe('describeBlockDrop', () => {
  const blocks = [
    { id: '1', section: 'v' },
    { id: '2', section: 'c' },
    { id: '3', section: 'v' },
  ]
  const nameOf = (s: string) => ({ v: 'Verse', c: 'Chorus', i: 'Intro' })[s]!

  it('adding a section says where it lands', () => {
    expect(describeBlockDrop({ kind: 'add', section: 'i' }, 0, blocks, nameOf)).toBe('Add Intro before Verse')
    expect(describeBlockDrop({ kind: 'add', section: 'c' }, 1, blocks, nameOf)).toBe('Add Chorus after Verse')
    expect(describeBlockDrop({ kind: 'add', section: 'c' }, 3, blocks, nameOf)).toBe('Add Chorus after Verse')
    expect(describeBlockDrop({ kind: 'add', section: 'c' }, 0, [], nameOf)).toBe('Add Chorus')
  })

  it('moving blocks is described among the blocks that stay put', () => {
    expect(describeBlockDrop({ kind: 'move', ids: ['2'] }, 0, blocks, nameOf)).toBe('Move Chorus before Verse')
    expect(describeBlockDrop({ kind: 'move', ids: ['1'] }, 3, blocks, nameOf)).toBe('Move Verse after Verse')
    expect(describeBlockDrop({ kind: 'move', ids: ['1', '3'] }, 3, blocks, nameOf)).toBe('Move 2 parts after Chorus')
  })

  it('a move that changes nothing says so', () => {
    expect(describeBlockDrop({ kind: 'move', ids: ['2'] }, 1, blocks, nameOf)).toBe('Already here')
    expect(describeBlockDrop({ kind: 'move', ids: ['2'] }, 2, blocks, nameOf)).toBe('Already here')
  })

  it('copies (Option/Ctrl) land beside the originals', () => {
    expect(describeBlockDrop({ kind: 'move', ids: ['2'] }, 2, blocks, nameOf, { copy: true })).toBe('Copy Chorus after Chorus')
  })

  it('off the song', () => {
    expect(describeBlockDrop({ kind: 'move', ids: ['2'] }, null, blocks, nameOf)).toBe('Release to cancel')
    expect(describeBlockDrop({ kind: 'add', section: 'c' }, null, blocks, nameOf, { open: false })).toBe('Open Song to arrange')
    expect(describeBlockDrop({ kind: 'add', section: 'c' }, null, blocks, nameOf)).toBe('Drop on the song to add Chorus')
  })
})

describe('spoken names (T31)', () => {
  const bar = 1920
  const beat = 480
  const cm7 = makeChord('C', 'm7')

  it('says where a chord starts, adding the beat only off the 1', () => {
    expect(spokenPosition(0, bar, beat)).toBe('bar 1')
    expect(spokenPosition(bar * 2, bar, beat)).toBe('bar 3')
    expect(spokenPosition(bar + beat * 2, bar, beat)).toBe('bar 2, beat 3')
    // An eighth after the 1 is still beat 1, but not "on" the bar.
    expect(spokenPosition(bar + beat / 2, bar, beat)).toBe('bar 2, beat 1')
    // Fractional ticks from a meter change.
    expect(spokenPosition(bar * 3 - 1e-9, bar, beat)).toBe('bar 4')
  })

  it('names a chord, its place and its fit', () => {
    expect(clipSpokenName({ chord: cm7, start: 0 }, bar, beat, { title: 'In key' })).toBe('Cm7, bar 1, in key')
    expect(clipSpokenName({ chord: cm7, start: bar + beat * 2 }, bar, beat, { title: 'Borrowed from C minor', clashing: true })).toBe(
      'Cm7, bar 2, beat 3, borrowed from C minor, clashing',
    )
    expect(clipSpokenName({ chord: null, start: bar * 2 }, bar, beat, { title: 'In key' })).toBe('Empty spot, bar 3')
  })

  it('names a part of the song with its bars', () => {
    expect(blockSpokenName('Chorus', bar * 4, bar * 4, bar)).toBe('Chorus, bars 5 to 8')
    expect(blockSpokenName('Intro', 0, bar, bar)).toBe('Intro, bar 1')
  })

  it('turns a drag label into what happened', () => {
    expect(doneLabel('Move C after Am')).toBe('Moved C after Am')
    expect(doneLabel('Swap C ⇄ Am')).toBe('Swapped C ⇄ Am')
    expect(doneLabel('Copy 2 parts after Intro')).toBe('Copied 2 parts after Intro')
    expect(doneLabel('Add Chorus before Verse')).toBe('Added Chorus before Verse')
    expect(doneLabel('No room here')).toBeNull()
    expect(doneLabel('Already here')).toBeNull()
    expect(doneLabel(null)).toBeNull()
  })
})

describe('describeChipDrop', () => {
  const names = ['Intro', 'Verse', 'Chorus']
  it('says where a chip lands, or that it stays', () => {
    expect(describeChipDrop(names, 2, 0)).toBe('Move Chorus before Intro')
    expect(describeChipDrop(names, 0, 3)).toBe('Move Intro after Chorus')
    expect(describeChipDrop(names, 0, 2)).toBe('Move Intro after Verse')
    expect(describeChipDrop(names, 1, 1)).toBe('Already here')
    expect(describeChipDrop(names, 1, 2)).toBe('Already here')
  })
})

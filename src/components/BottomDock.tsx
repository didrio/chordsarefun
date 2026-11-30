import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { previewSession, stopPreview } from '../music/audio'
import { chordName, type Chord } from '../music/chord'
import type { GrooveSettings } from '../music/grooves'
import {
  PROGRESSIONS,
  progressionChords,
  progressionMusic,
  progressionPreset,
  type Genre,
  type Progression,
  type ProgressionParts,
} from '../music/progressions'
import { spotContext, type Spot } from '../music/suggest'
import { rootDegree } from '../music/theory'
import type { Clip } from '../music/timeline'
import { COPY_KEY, DUPLICATE_KEY, IS_MAC, TAP } from '../platform'
import { ArrowIcon } from './ArrowIcon'
import { ChordInspector, type InspectorTab } from './ChordInspector'
import { PlayIcon, SlidersIcon, StopIcon } from './Icons'
import { InstrumentsBody, PresetSelect, type SelectedInstClip } from './InstrumentsPanel'
import type { BassClip, DrumClip, Group } from '../song'

export type DockTab = InspectorTab | 'instruments'

const STARTER_GENRES: Genre[] = ['Pop', 'Rock', 'Soul & R&B', 'Electronic & Hip-hop', 'Jazz', 'Cinematic']
const QUICK_STARTERS: Progression[] = STARTER_GENRES.map((g) => PROGRESSIONS.find((p) => p.genre === g)).filter(
  (p): p is Progression => p !== undefined,
)

type BatchActions = {
  clips: Clip[]
  canInvertUp: boolean
  canInvertDown: boolean
  canOctaveUp: boolean
  canOctaveDown: boolean
  canSmooth: boolean
  canDouble: boolean
  canHalve: boolean
  hasChords: boolean
  canCreateGroup: boolean
  onCreateGroup: () => void
  onInvert: (dir: 1 | -1) => void
  onOctave: (dir: 1 | -1) => void
  onSmooth: () => void
  onScale: (factor: number) => void
  onDuplicate: () => void
  onClear: () => void
  onDelete: () => void
}

type GroupActions = {
  group: Group
  barTicks: number
  chordCount: number
  onLoop: () => void
  onFillProgression: () => void
  onRename: () => void
  onColor: (x: number, y: number) => void
  onDuplicate: () => void
  onUngroup: () => void
  onDelete: () => void
}

type Props = {
  tab: DockTab
  onTab: (tab: DockTab) => void
  /** The inspected clip (single selection or last single-selected clip), or null. */
  inspected: Clip | null
  /** True when 2+ clips are selected (shows live Batch Action Bar on chord tabs). */
  multiSelected: boolean
  /** Selected group (shows Group Action Bar when no single chord is focused). */
  selectedGroup: GroupActions | null
  /** Highlighted empty time range (offers 1-click Create Group). */
  highlightedRange: { start: number; end: number; barTicks: number; canGroup: boolean; onCreateGroup: () => void; onAddChord: () => void } | null
  /** Total clips on the track (0 = empty track -> Quick Starters). */
  clipCount: number
  /** Spot context of the inspected clip (when present). */
  spot: Spot | null
  tonic: string
  groove: GrooveSettings
  onGroove: (groove: GrooveSettings) => void
  onSlideStart: () => void
  onSlideGroove: (groove: GrooveSettings) => void
  /** Selected decoupled Bass or Drum clip. */
  selectedInstClip: SelectedInstClip | null
  barTicks: number
  onUpdateBassClip: (id: string, patch: Partial<Pick<BassClip, 'sound' | 'pattern'>>) => void
  onUpdateDrumClip: (id: string, patch: Partial<Pick<DrumClip, 'pattern'>>) => void
  onSplitInstClip: () => void
  onDuplicateInstClip: () => void
  onDeleteInstClip: () => void
  onClearInstClip: () => void
  onChordChange: (chord: Chord, fresh?: boolean) => void
  onChordRestore: (chord: Chord | null) => void
  onChordMenu: (x: number, y: number) => void
  onPreview: (chord: Chord, fresh?: boolean) => void
  onHearInContext: (chord: Chord, fresh?: boolean) => void
  batch: BatchActions
  /** Quick Starters on empty track. */
  onUseStarter: (prog: Progression, parts: ProgressionParts) => void
  onBeforePreview: () => void
  onOpenBrowser: () => void
  onAddChord: () => void
}

/**
 * Unified Tabbed Bottom Dock: replaces the stacked Instruments accordion + Chord Details panel
 * with ONE calm, fixed-height workspace:
 *   Tabs: Ideas | Variations | Notes & Shape  ·  Instruments [Preset ▾]
 *   Body: Inspected chord, live multi-select Batch Actions, empty-track Quick Starters, or Instruments mixer.
 */
export function BottomDock(props: Props) {
  const { tab, onTab, inspected, multiSelected, selectedGroup, highlightedRange, clipCount, spot, tonic, groove } = props
  const chord = inspected?.chord ?? null
  const activeTab: DockTab = tab === 'flavors' && !chord && !multiSelected ? 'ideas' : tab
  const onChordTab = activeTab !== 'instruments'

  return (
    <section className="panel bottom-dock" aria-label="Workspace dock">
      <div className="dock-bar">
        <div className="dock-tabs" role="tablist" aria-label="Dock tabs">
          <button
            className="dock-tab"
            role="tab"
            aria-selected={activeTab === 'ideas'}
            title="Chords that fit this spot, and why"
            onClick={() => onTab('ideas')}
          >
            Ideas for this spot
          </button>
          <button
            className="dock-tab"
            role="tab"
            aria-selected={activeTab === 'flavors'}
            disabled={!chord || multiSelected}
            title={chord ? `Other kinds of ${chord.root} chord: 7ths, sus, minor…` : 'Pick a chord first'}
            onClick={() => onTab('flavors')}
          >
            {chord && !multiSelected ? `Variations of ${chord.root}` : 'Variations'}
          </button>
          <button
            className="dock-tab"
            role="tab"
            aria-selected={activeTab === 'notes'}
            title="Upright keyboard, bass note (slash chords), inversion/octave and theory breakdown"
            onClick={() => onTab('notes')}
          >
            Notes &amp; Shape
          </button>
        </div>

        <div className="dock-bar-right">
          {onChordTab && !multiSelected && inspected && spot && (
            <span className="insp-context dock-context">{spotContext(spot)}</span>
          )}
          <div className={activeTab === 'instruments' ? 'dock-inst-group active' : 'dock-inst-group'}>
            <button
              className="dock-tab dock-inst-tab"
              role="tab"
              aria-selected={activeTab === 'instruments'}
              title="Sounds, patterns, mix and swing for chords, bass and drums"
              onClick={() => onTab('instruments')}
            >
              <SlidersIcon />
              <span>Instruments</span>
            </button>
            <PresetSelect groove={groove} onChange={props.onGroove} className="preset-select dock-preset" />
          </div>
        </div>
      </div>

      <div className="dock-body" role="tabpanel">
        {activeTab === 'instruments' ? (
          <InstrumentsBody
            groove={groove}
            selectedClip={props.selectedInstClip}
            barTicks={props.barTicks}
            onUpdateBassClip={props.onUpdateBassClip}
            onUpdateDrumClip={props.onUpdateDrumClip}
            onSplitClip={props.onSplitInstClip}
            onDuplicateClip={props.onDuplicateInstClip}
            onDeleteClip={props.onDeleteInstClip}
            onClearClipSelection={props.onClearInstClip}
            onChange={props.onGroove}
            onSlideStart={props.onSlideStart}
            onSlide={props.onSlideGroove}
          />
        ) : selectedGroup ? (
          <GroupBar info={selectedGroup} />
        ) : multiSelected ? (
          <BatchBar batch={props.batch} />
        ) : highlightedRange && !inspected ? (
          <RangeBar info={highlightedRange} />
        ) : inspected && spot ? (
          <ChordInspector
            key={inspected.id}
            chord={inspected.chord}
            spot={spot}
            tab={activeTab}
            onTab={onTab}
            onChange={props.onChordChange}
            onRestore={props.onChordRestore}
            onMenu={props.onChordMenu}
            onPreview={props.onPreview}
            onHearInContext={props.onHearInContext}
            hideTabs
          />
        ) : clipCount === 0 ? (
          <QuickStarters
            tonic={tonic}
            onUse={props.onUseStarter}
            onBeforePreview={props.onBeforePreview}
            onOpenBrowser={props.onOpenBrowser}
            onAddChord={props.onAddChord}
          />
        ) : (
          <div className="dock-empty-prompt">
            <span>
              <b>{TAP} any chord above</b> to hear it and explore ideas, variations, or notes — or drag across the timeline and
              right-click to <b>Create group</b>.
            </span>
          </div>
        )}
      </div>
    </section>
  )
}

/** Live batch controls when 2+ chords are selected (replaces the old passive hint text). */
function BatchBar({ batch }: { batch: BatchActions }) {
  const names = batch.clips
    .slice(0, 6)
    .map((c) => (c.chord ? chordName(c.chord) : '?'))
    .join(' · ')
  const more = batch.clips.length > 6 ? ` +${batch.clips.length - 6}` : ''
  return (
    <div className="batch-bar">
      <div className="batch-head">
        <span className="batch-count">{batch.clips.length} chords selected</span>
        <span className="muted">
          {names}
          {more}
        </span>
      </div>
      <div className="batch-groups">
        <div className="batch-group">
          <span className="batch-label">Voicing</span>
          <div className="batch-buttons">
            <button className="small" disabled={!batch.canInvertDown} onClick={() => batch.onInvert(-1)} title="Lower inversion (↓)">
              <ArrowIcon dir="down" /> Inversion
            </button>
            <button className="small" disabled={!batch.canInvertUp} onClick={() => batch.onInvert(1)} title="Higher inversion (↑)">
              <ArrowIcon dir="up" /> Inversion
            </button>
            <button className="small" disabled={!batch.canOctaveDown} onClick={() => batch.onOctave(-1)} title="Octave down (⇧↓)">
              <ArrowIcon dir="down" /> Octave
            </button>
            <button className="small" disabled={!batch.canOctaveUp} onClick={() => batch.onOctave(1)} title="Octave up (⇧↑)">
              <ArrowIcon dir="up" /> Octave
            </button>
            <button className="small tinted" disabled={!batch.canSmooth} onClick={batch.onSmooth} title="Pick inversions so selected chords move as little as possible">
              Smooth voicing
            </button>
          </div>
        </div>
        <div className="batch-group">
          <span className="batch-label">Timing &amp; Edit</span>
          <div className="batch-buttons">
            <button className="small" disabled={!batch.canHalve} onClick={() => batch.onScale(0.5)} title="Half length">
              ½ Half length
            </button>
            <button className="small" disabled={!batch.canDouble} onClick={() => batch.onScale(2)} title="Double length">
              2× Double length
            </button>
            <button className="small" onClick={batch.onDuplicate} title={`Duplicate (${DUPLICATE_KEY})`}>
              Duplicate
            </button>
            <button
              className="small tinted"
              disabled={!batch.canCreateGroup}
              onClick={batch.onCreateGroup}
              title={batch.canCreateGroup ? 'Wrap these chords in a movable group' : 'This span already overlaps an existing group'}
            >
              + Create group
            </button>
            <button className="small" disabled={!batch.hasChords} onClick={batch.onClear} title="Clear chords but keep their spots">
              Clear
            </button>
            <button className="small danger" onClick={batch.onDelete} title={`Delete (${IS_MAC ? '⌫' : 'Del'})`}>
              Delete
            </button>
          </div>
        </div>
      </div>
      <p className="muted batch-tip">
        Tip: drag selected chords together on the track (hold {COPY_KEY} to copy), or drag any edge to resize them together.
      </p>
    </div>
  )
}

/** Selected Group Action Bar (when clicking a Group header on the timeline). */
function GroupBar({ info }: { info: GroupActions }) {
  const { group, barTicks, chordCount } = info
  const from = Math.round(group.start / barTicks) + 1
  const to = Math.round((group.start + group.length) / barTicks)
  return (
    <div className="batch-bar">
      <div className="batch-head">
        <span className="batch-count" style={{ color: group.color }}>
          ● {group.name}
        </span>
        <span className="muted">
          bars {from}–{to} · {chordCount} chord{chordCount === 1 ? '' : 's'}
        </span>
      </div>
      <div className="batch-groups">
        <div className="batch-group">
          <span className="batch-label">Group Actions</span>
          <div className="batch-buttons">
            <button className="small tinted" onClick={info.onLoop} title="Set the ruler loop bracket around this group">
              Loop this group
            </button>
            <button className="small" onClick={info.onFillProgression} title="Browse progressions to fill this group's bars">
              Fill with progression…
            </button>
            <button className="small" onClick={info.onDuplicate} title={`Duplicate group & chords (${DUPLICATE_KEY})`}>
              Duplicate
            </button>
            <button className="small" onClick={info.onRename}>
              Rename
            </button>
            <button
              className="small"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                info.onColor(r.left, r.bottom + 4)
              }}
            >
              Color…
            </button>
            <button className="small" onClick={info.onUngroup} title="Remove the group frame but keep all chords">
              Ungroup
            </button>
            <button className="small danger" onClick={info.onDelete} title="Delete the group and every chord inside it">
              Delete group &amp; chords
            </button>
          </div>
        </div>
      </div>
      <p className="muted batch-tip">
        Tip: drag a group&apos;s colored header to move it and its chords together (hold {COPY_KEY} to copy independently), or
        double-click the header to loop it.
      </p>
    </div>
  )
}

/** Highlighted empty time range prompt: lets you create an empty group in 1 click. */
function RangeBar({
  info,
}: {
  info: { start: number; end: number; barTicks: number; canGroup: boolean; onCreateGroup: () => void; onAddChord: () => void }
}) {
  const from = Math.round(info.start / info.barTicks) + 1
  const to = Math.round(info.end / info.barTicks)
  return (
    <div className="batch-bar">
      <div className="batch-head">
        <span className="batch-count">
          Highlighted {to > from ? `bars ${from}–${to}` : `bar ${from}`}
        </span>
        <span className="muted">Right-click the highlight or use an action below</span>
      </div>
      <div className="batch-buttons">
        <button
          className="small primary"
          disabled={!info.canGroup}
          onClick={info.onCreateGroup}
          title={info.canGroup ? 'Create a named group over this highlighted span' : 'Overlaps an existing group'}
        >
          + Create group
        </button>
        <button className="small" onClick={info.onAddChord}>
          + Add chord here
        </button>
      </div>
    </div>
  )
}

/** Curated starter progressions shown in the dock while a track is empty (no 400px blank dashed box). */
function QuickStarters({
  tonic,
  onUse,
  onBeforePreview,
  onOpenBrowser,
  onAddChord,
}: {
  tonic: string
  onUse: (prog: Progression, parts: ProgressionParts) => void
  onBeforePreview: () => void
  onOpenBrowser: () => void
  onAddChord: () => void
}) {
  const [hearing, setHearing] = useState<{ id: string; at: number } | null>(null)
  const hearingRef = useRef(false)
  useEffect(() => {
    hearingRef.current = hearing !== null
  })
  useEffect(
    () => () => {
      if (hearingRef.current) stopPreview(true)
    },
    [],
  )

  const toggleHear = (prog: Progression) => {
    if (hearing?.id === prog.id) return stopPreview(true)
    onBeforePreview()
    void previewSession(progressionMusic(prog, tonic), {
      onChord: (at) => setHearing((h) => (h?.id === prog.id ? { ...h, at } : h)),
      onEnd: () => setHearing((h) => (h?.id === prog.id ? null : h)),
    })
    setHearing({ id: prog.id, at: -1 })
  }

  return (
    <div className="quick-starters">
      <div className="starters-head">
        <span className="starters-title">
          Quick starters <span className="muted">· click to load in {tonic}, or ▶ to hear first</span>
        </span>
        <span className="starters-actions">
          <button className="small" onClick={onAddChord}>
            + Blank chord
          </button>
          <button className="small tinted" onClick={onOpenBrowser}>
            Browse all {PROGRESSIONS.length} progressions…
          </button>
        </span>
      </div>
      <div className="starters-grid">
        {QUICK_STARTERS.map((prog) => {
          const heard = hearing?.id === prog.id ? hearing : null
          const preset = progressionPreset(prog)
          return (
            <div key={prog.id} className={heard ? 'starter-card playing' : 'starter-card'}>
              <button
                className={heard ? 'session-hear playing' : 'session-hear'}
                aria-label={heard ? `Stop hearing ${prog.name}` : `Hear ${prog.name}`}
                title={heard ? 'Stop preview' : `Hear ${prog.name}`}
                onClick={() => toggleHear(prog)}
              >
                {heard ? <StopIcon /> : <PlayIcon />}
              </button>
              <button
                className="starter-pick"
                title={`Load ${prog.name} (${preset?.name}, ${prog.bpm} BPM)`}
                onClick={() => {
                  if (hearingRef.current) stopPreview(true)
                  onUse(prog, { chords: true, instruments: true })
                }}
              >
                <span className="starter-top">
                  <span className="starter-name">{prog.name}</span>
                  <span className="starter-genre">{prog.genre}</span>
                </span>
                <span className="starter-chords">
                  {progressionChords(prog, tonic).map((c, i) => {
                    const deg = rootDegree(c, tonic, prog.mode)
                    return (
                      <span
                        key={i}
                        className={i === heard?.at ? 'bank-chord now' : 'bank-chord'}
                        data-diatonic={deg === null ? 'no' : 'yes'}
                        style={{ '--hue': deg === null ? undefined : (deg * 360) / 7 } as CSSProperties}
                      >
                        {chordName(c)}
                      </span>
                    )
                  })}
                </span>
                <span className="starter-feel">{prog.feel}</span>
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}

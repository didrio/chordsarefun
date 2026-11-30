import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { BottomDock, type DockTab } from './components/BottomDock'
import { ChordMenu, type ChordMenuGroup } from './components/ChordMenu'
import { ColorMenu } from './components/ColorMenu'
import { ExportMenu, type ExportChoice } from './components/ExportMenu'
import { ExportStatus, type ExportJob } from './components/ExportStatus'
import { HelpTip } from './components/HelpTip'
import { HomeNotice } from './components/HomeNotice'
import {
  LoopIcon,
  MetronomeIcon,
  PauseIcon,
  PlayIcon,
  PlusIcon,
  RedoIcon,
  SlidersIcon,
  StopIcon,
  UndoIcon,
  VoicingIcon,
} from './components/Icons'
import { InstalledWelcome } from './components/InstalledWelcome'
import { InstrumentLanes, TrackHeaders, type InstTrackKind } from './components/InstrumentTracks'
import type { SelectedInstClip } from './components/InstrumentsPanel'
import { NotesLane } from './components/NotesLane'
import { ProgressionBrowser } from './components/ProgressionBrowser'
import { RandomMenu } from './components/RandomMenu'
import { SaveWarning } from './components/SaveWarning'
import { SessionMenu } from './components/SessionBrowser'
import { ShareMenu } from './components/ShareMenu'
import { ShareNotice, type ShareOutcome } from './components/ShareNotice'
import { SongMenu } from './components/SongMenu'
import { Timeline, type LoopRange, type TimeRange } from './components/Timeline'
import { UpdateNotice } from './components/UpdateNotice'
import { useChordDrag, type DragState } from './components/useChordDrag'
import { ZoomNavigator } from './components/ZoomNavigator'
import { downloadBackup, IMPORT_FULL, readImport } from './backup'
import { downloadFile } from './download'
import { describeDrop, doneLabel, heldName } from './dropLabel'
import { useHistory } from './history'
import {
  ensureAudio,
  pausePlayback,
  playheadTicks,
  previewChord,
  previewProgression,
  renderAudio,
  schedule,
  seekPlayback,
  setBpm as setTransportBpm,
  setGroove as setAudioGroove,
  setMetronome,
  silenceAll,
  startPlayback,
  stopPlayback,
  stopPreview,
} from './music/audio'
import { canInvert, chordName, invert, shiftOctave, type Chord } from './music/chord'
import { applyGroove, GROOVES, matchingGroove, pickRandom, type GrooveSettings } from './music/grooves'
import { keyCandidates, suggestHome, type Home } from './music/home'
import { downloadMidi, PART_LABELS } from './music/midi'
import { PROGRESSIONS, type Progression, type ProgressionParts } from './music/progressions'
import { segmentsEnd } from './music/segments'
import { inContext } from './music/suggest'
import { chordToKey, isDiatonic, rootDegree, type PaletteFlavor } from './music/theory'
import {
  addEmptyClip,
  addNextEmptyClip,
  BAR_OPTIONS,
  chordClips,
  clipEnd,
  dropChanges,
  fillSpace,
  GRIDS,
  gridStep,
  MAX_SONG_BARS,
  nudgeClips,
  planDrop,
  planDuplicate,
  removeClip,
  resizeClip,
  resizeClips,
  sameClips,
  scaleClips,
  sigBarTicks,
  sigBeatTicks,
  stepGrid,
  TICKS_PER_BEAT,
  updateChords,
  type Clip,
  type GridKey,
  type HeldChord,
  type TimeSignature,
} from './music/timeline'
import { fitOctave, smoothVoicing } from './music/voicing'
import { renderedWav } from './music/wav'
import { exportFileName } from './names'
import { askToKeepStorage, usePersistentState } from './persist'
import { DUPLICATE_KEY, IS_MAC } from './platform'
import { isInstalled } from './pwa'
import { clickSelect, EMPTY_SELECTION, pruneSelection, selectAll, type ClickMods, type Selection } from './selection'
import { isFreshStorage, legacyMusic, sessionPrefix, songHistory, useSessions, type Sessions } from './session'
import { decodeShare, planShared, sharedPayload } from './share'
import { shortcutFor } from './shortcuts'
import {
  addSpanClip,
  applySongGroove,
  canPlaceGroup,
  clipsInRange,
  createGroup,
  deleteGroupWithChords,
  duplicateGroup,
  duplicateSpanClip,
  effectiveBassClips,
  effectiveDrumClips,
  ensureBars,
  GROUP_LABELS,
  groupEnd,
  mapSongChords,
  materializeSpans,
  moveGroup,
  moveSpanClip,
  OTHER_GROUP,
  renameGroup,
  rescaleSong,
  resizeGroup,
  resizeSpanClip,
  setGroupColor,
  setSongBars,
  songAsTrack,
  songFromTrack,
  songHasChords,
  songSegments,
  songTicks,
  songWithProgression,
  splitSpanClip,
  ungroup,
  withTrack,
  type BassClip,
  type DrumClip,
  type Group,
  type Song,
} from './song'
import { DEFAULT_TRACK, withMusic, type Track, type TrackMusic } from './track'
import type { InspectorTab } from './components/ChordInspector'

const clearShareHash = () => window.history.replaceState(window.history.state, '', location.pathname + location.search)

export default function App() {
  const [welcome, setWelcome] = useState(() => isFreshStorage() && isInstalled() && sharedPayload(location.hash) === null)
  const sessions = useSessions()
  const flushRef = useRef<() => void>(() => {})
  const flush = () => flushRef.current()

  const [incoming, setIncoming] = useState(() => sharedPayload(location.hash))
  const [booting, setBooting] = useState(incoming !== null)
  const [shareOutcome, setShareOutcome] = useState<ShareOutcome | null>(null)
  const latestSessions = useRef(sessions)
  useEffect(() => {
    latestSessions.current = sessions
  })
  useEffect(() => {
    const onHash = () => setIncoming(sharedPayload(location.hash))
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])
  useEffect(() => {
    if (incoming === null) return
    let cancelled = false
    void decodeShare(incoming).then((result) => {
      if (cancelled) return
      if (result.ok || result.reason !== 'too-new') clearShareHash()
      if (!result.ok) setShareOutcome({ kind: result.reason })
      else {
        flushRef.current()
        const s = latestSessions.current
        const plan = planShared(result, s.sessions)
        const meta = plan.sessions[0]
        setShareOutcome(s.importSessions(plan, meta.id) ? { kind: 'opened', name: meta.name } : { kind: 'full' })
      }
      setIncoming(null)
      setBooting(false)
    })
    return () => {
      cancelled = true
    }
  }, [incoming])
  const dismissShare = () => {
    if (shareOutcome?.kind === 'too-new') clearShareHash()
    setShareOutcome(null)
  }

  const open = (id: string) => {
    flush()
    sessions.open(id)
  }
  const duplicate = (id: string) => {
    if (id === sessions.current) flush()
    return sessions.duplicate(id)
  }
  const newSession = (folder: string | null) => {
    flush()
    sessions.create(folder)
  }
  const backup = () => {
    flush()
    downloadBackup()
  }
  const importFromWelcome = async (text: string) => {
    flush()
    const s = latestSessions.current
    const { plan, message } = readImport(text, s.sessions, s.folders)
    if (!plan) return message
    const newest = plan.sessions.reduce((a, b) => (b.updated > a.updated ? b : a))
    if (!s.importSessions(plan, newest.id)) return IMPORT_FULL
    setWelcome(false)
    return null
  }
  if (booting) return null
  return (
    <>
      {welcome && <InstalledWelcome onImport={importFromWelcome} onClose={() => setWelcome(false)} />}
      <Workspace
        key={sessions.current}
        prefix={sessionPrefix(sessions.current)}
        sessions={sessions}
        flushRef={flushRef}
        onBackup={backup}
        shareOutcome={shareOutcome}
        onShareDone={dismissShare}
        sessionMenu={(onBeforePreview) => (
          <SessionMenu
            sessions={sessions}
            onFlush={flush}
            onOpen={open}
            onNew={newSession}
            onDuplicate={duplicate}
            onBackup={backup}
            onBeforePreview={onBeforePreview}
          />
        )}
      />
    </>
  )
}

const isSelection = (v: unknown) => {
  const s = v as Selection
  return typeof s === 'object' && s !== null && Array.isArray(s.ids) && s.ids.every((id) => typeof id === 'string')
}

const KEEPS_SELECTION =
  '.clip, .group-header, .inst-clip, button, input, select, label, summary, .ruler, .panel, .bottom-dock, .notes-lane, .dropdown, .floating-notices, .modal-backdrop, .chord-menu, .stage-strip, .zoom-nav, .track-headers'

const flavor: PaletteFlavor = 'triads'
const RANDOM_GROOVES = GROOVES.filter((g) => g.id !== 'just' && g.id !== 'waltz')
const MAX_PREVIEW_SECONDS = 1.5
const MIN_CANVAS_BARS = 16

type WorkspaceProps = {
  prefix: string
  sessions: Sessions
  sessionMenu: (onBeforePreview: () => void) => ReactNode
  flushRef: { current: () => void }
  onBackup: () => void
  shareOutcome: ShareOutcome | null
  onShareDone: () => void
}

function Workspace({ prefix, sessions, sessionMenu, flushRef, onBackup, shareOutcome, onShareDone }: WorkspaceProps) {
  const k = (key: string) => prefix + key
  const [voicingOpen, setVoicingOpen] = usePersistentState(k('moreOpen'), false)
  const [tracksOpen, setTracksOpen] = usePersistentState(k('tracksOpen'), false)
  const [gridKey, setGridKey] = usePersistentState<GridKey>(k('grid'), '1/4', (v) => GRIDS.some((g) => g.key === v))
  const [loop, setLoop] = usePersistentState(k('loop'), true)
  const [metronomeOn, setMetronomeOn] = usePersistentState(k('metronome'), false)
  const [metronomeVolume, setMetronomeVolume] = usePersistentState(k('metronomeVolume'), 0.6)
  const [dockTab, setDockTab] = usePersistentState<DockTab>(
    k('inspectorTab'),
    'ideas',
    (v) => v === 'ideas' || v === 'flavors' || v === 'notes' || v === 'instruments',
  )
  const lastChordTab = useRef<InspectorTab>(dockTab === 'instruments' ? 'ideas' : dockTab)
  const setTab = (next: DockTab) => {
    if (next !== 'instruments') lastChordTab.current = next
    setDockTab(next)
  }

  const [inspectedId, setInspectedId] = usePersistentState<string | null>(
    k('inspected'),
    null,
    (v) => v === null || typeof v === 'string',
  )

  const [legacy] = useState(() => legacyMusic(prefix))
  const [songPersist] = useState(() => songHistory(prefix, legacy))
  const song = useHistory<Song>(songFromTrack({ ...DEFAULT_TRACK, ...legacy }), songPersist)
  const { tonic, mode, sig, bpm, bars, groove, clips, groups } = song.value
  const barTicks = sigBarTicks(sig)
  const beatTicks = sigBeatTicks(sig)
  const gridTicks = gridStep(gridKey, barTicks)
  const totalSongTicks = songTicks(song.value)

  // Zoom & Pan state: defaults to showing 4 bars (or full song if <= 8 bars on load) on a 16+ bar zoomable canvas!
  const [extraCanvasBars, setExtraCanvasBars] = useState(() => Math.max(MIN_CANVAS_BARS, bars + 4))
  const canvasBars = Math.min(MAX_SONG_BARS, Math.max(extraCanvasBars, bars, bars > 4 ? bars + 4 : MIN_CANVAS_BARS))
  const canvasTicks = canvasBars * barTicks
  const [view, setView] = useState<{ start: number; end: number }>(() => ({
    start: 0,
    end: Math.min(Math.max(bars, 4), 8),
  }))
  const viewStart = Math.max(0, Math.min(view.start, Math.max(0, canvasBars - 1)))
  const viewEnd = Math.max(viewStart + 1, Math.min(view.end, canvasBars))
  const visibleBars = viewEnd - viewStart

  const viewportRef = useRef<HTMLDivElement>(null)
  const syncingScroll = useRef(false)
  const setViewWindow = useCallback(
    (start: number, end: number) => {
      const span = Math.max(1, Math.min(end - start, MAX_SONG_BARS))
      const maxBars = Math.max(canvasBars, Math.ceil(end))
      const s = Math.max(0, Math.min(start, maxBars - span))
      setView({ start: s, end: s + span })
    },
    [canvasBars],
  )

  // Keep DOM scrollLeft synced with viewStart whenever user pans/zooms via ZoomNavigator or buttons.
  useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    const targetLeft = (viewStart / canvasBars) * vp.scrollWidth
    if (Math.abs(vp.scrollLeft - targetLeft) > 1.5) {
      syncingScroll.current = true
      vp.scrollLeft = targetLeft
      window.requestAnimationFrame(() => {
        syncingScroll.current = false
      })
    }
  }, [viewStart, visibleBars, canvasBars])

  // Native wheel / pinch zoom directly over the DAW viewport!
  useEffect(() => {
    const vp = viewportRef.current
    if (!vp) return
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const factor = e.deltaY > 0 ? 1.16 : 0.86
      const rect = vp.getBoundingClientRect()
      const anchorRatio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1)
      const anchorBar = viewStart + anchorRatio * visibleBars
      const nextSpan = Math.min(MAX_SONG_BARS, Math.max(1, visibleBars * factor))
      const nextCanvas = Math.max(canvasBars, Math.min(MAX_SONG_BARS, Math.ceil(nextSpan / 4) * 4))
      if (nextCanvas > canvasBars) setExtraCanvasBars(nextCanvas)
      let s = anchorBar - anchorRatio * nextSpan
      let end = s + nextSpan
      if (s < 0) {
        end -= s
        s = 0
      }
      if (end > nextCanvas) {
        s = Math.max(0, s - (end - nextCanvas))
        end = nextCanvas
      }
      setView({ start: s, end })
    }
    vp.addEventListener('wheel', onWheel, { passive: false })
    return () => vp.removeEventListener('wheel', onWheel)
  }, [viewStart, visibleBars, canvasBars])

  // Track lens for pure chord helpers
  const track = {
    commit: (update: (t: Track) => Track) => song.commit((s) => withTrack(s, update(songAsTrack(s)))),
    beginGesture: song.beginGesture,
    updateGesture: (update: (t: Track) => Track) => song.updateGesture((s) => withTrack(s, update(songAsTrack(s)))),
  }
  useEffect(() => {
    flushRef.current = song.flush
  })
  useEffect(() => () => silenceAll(), [])

  const touch = useRef(sessions.touch)
  useEffect(() => {
    touch.current = sessions.touch
  })
  const firstRender = useRef(true)
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    touch.current()
  }, [song.value])

  const songAtOpen = useRef(song.value)
  const shareDone = useRef(onShareDone)
  useEffect(() => {
    shareDone.current = shareOutcome?.kind === 'opened' ? onShareDone : () => {}
  })
  useEffect(() => {
    if (song.value !== songAtOpen.current) shareDone.current()
  }, [song.value])

  const withClips = (update: (c: Clip[]) => Clip[]) => (t: Track) => {
    const next = update(t.clips)
    return sameClips(next, t.clips) ? t : { ...t, clips: next }
  }
  const setClips = (update: (c: Clip[]) => Clip[]) => {
    song.commit((s) => {
      const next = update(s.clips)
      if (sameClips(next, s.clips)) return s
      const maxEnd = next.reduce((m, c) => Math.max(m, clipEnd(c)), 0)
      return ensureBars({ ...s, clips: next }, Math.ceil(maxEnd / barTicks))
    })
  }
  const setMusic = (music: Partial<TrackMusic>) => track.commit((t) => withMusic(t, music))
  const setBpm = (nextBpm: number) => setMusic({ bpm: nextBpm })
  const setGroove = (nextGroove: GrooveSettings) => song.commit((s) => applySongGroove(s, nextGroove))
  const slideGroove = (nextGroove: GrooveSettings) => song.updateGesture((s) => applySongGroove(s, nextGroove))

  // Selections: chords, highlighted time range, group, or decoupled Bass/Drum clip
  const [rawSelection, setSelection] = usePersistentState<Selection>(k('selection'), EMPTY_SELECTION, isSelection)
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null)
  const [renamingGroupId, setRenamingGroupId] = useState<string | null>(null)
  const [timeRange, setTimeRange] = useState<TimeRange | null>(null)
  const [selectedInstRef, setSelectedInstRef] = useState<{ kind: InstTrackKind; id: string } | null>(null)

  const [playState, setPlayState] = useState<'stopped' | 'playing' | 'paused'>('stopped')
  const [playhead, setPlayhead] = useState(0)
  const [loopRange, setLoopRange] = useState<LoopRange | null>(null)
  const isPlaying = playState === 'playing'
  const restartRef = useRef(false)

  const playheadPos = playhead < totalSongTicks ? playhead : 0
  const activeLoopRange =
    loopRange && loopRange.end <= totalSongTicks && loopRange.end - loopRange.start >= barTicks ? loopRange : null

  const [exportJob, setExportJob] = useState<ExportJob | null>(null)
  const renderAbort = useRef<AbortController | null>(null)
  useEffect(() => () => renderAbort.current?.abort(), [])

  const hasWork = songHasChords(song.value)
  useEffect(() => {
    if (hasWork) askToKeepStorage()
  }, [hasWork])
  const homeSuggestion = useMemo(() => suggestHome(clips, { tonic, mode }), [clips, tonic, mode])
  const detectedKeys = useMemo(() => keyCandidates(clips), [clips])
  const [homeOffer, setHomeOffer] = useState<{ from: Home; to: Home; clips: Clip[] } | null>(null)
  const activeOffer =
    homeOffer && homeOffer.clips === clips && homeOffer.to.tonic === tonic && homeOffer.to.mode === mode ? homeOffer : null

  const selection = pruneSelection(rawSelection, clips)
  const selectedIds = selection.ids
  const sortedClips = [...clips].sort((a, b) => a.start - b.start)
  const selectedClips = sortedClips.filter((c) => selectedIds.includes(c.id))
  const multiSelected = selectedClips.length > 1
  const inspected = clips.find((c) => c.id === inspectedId) ?? null
  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? null

  const bassClips = useMemo(() => effectiveBassClips(song.value), [song.value])
  const drumClips = useMemo(() => effectiveDrumClips(song.value), [song.value])
  const selectedInstClip: SelectedInstClip | null = useMemo(() => {
    if (!selectedInstRef) return null
    if (selectedInstRef.kind === 'bass') {
      const found = bassClips.find((c) => c.id === selectedInstRef.id)
      return found ? { kind: 'bass', clip: found } : null
    }
    const found = drumClips.find((c) => c.id === selectedInstRef.id)
    return found ? { kind: 'drums', clip: found } : null
  }, [selectedInstRef, bassClips, drumClips])

  // Measure Voicing height for left TrackHeaders alignment when both Tracks and Voicing are open
  const voicingWrapRef = useRef<HTMLDivElement>(null)
  const [measuredVoicingHeight, setMeasuredVoicingHeight] = useState(0)
  useEffect(() => {
    if (!voicingOpen || !tracksOpen) return
    const el = voicingWrapRef.current
    if (!el) return
    const obs = new ResizeObserver((entries) => {
      const h = entries[0]?.borderBoxSize?.[0]?.blockSize ?? el.getBoundingClientRect().height
      setMeasuredVoicingHeight(h)
    })
    obs.observe(el)
    return () => obs.disconnect()
  }, [voicingOpen, tracksOpen, clips.length])
  const voicingHeight = voicingOpen && tracksOpen ? measuredVoicingHeight : 0

  const spotOf = (id: string) => {
    const i = sortedClips.findIndex((c) => c.id === id)
    const prev = [...sortedClips.slice(0, i)].reverse().find((c) => c.chord)?.chord ?? null
    const next = sortedClips.slice(i + 1).find((c) => c.chord)?.chord ?? null
    const first = sortedClips.find((c) => c.chord)
    const loopTo = !next && loop && first && first.id !== id ? first.chord : null
    return { prev, next, loopTo, tonic, mode, flavor }
  }

  const select = (next: Selection) => {
    setSelection(next)
    if (next.ids.length > 0) {
      setSelectedGroupId(null)
      setSelectedInstRef(null)
    }
    if (next.ids.length !== 1) return
    setInspectedId(next.ids[0])
    if (dockTab === 'instruments') setDockTab(lastChordTab.current)
  }
  const selectOnly = (id: string) => select({ ids: [id], anchor: id })
  const clearSelection = useCallback(() => {
    setSelection(EMPTY_SELECTION)
    setSelectedGroupId(null)
    setSelectedInstRef(null)
    setTimeRange(null)
  }, [setSelection])

  const [spoken, setSpoken] = useState('')
  const announce = (text: string | null) => {
    if (text) setSpoken((s) => (s === text ? `${text}\u00a0` : text))
  }
  const focusedItem = (): { kind: 'clip'; id: string } | null => {
    const el = document.activeElement
    if (!(el instanceof HTMLElement)) return null
    if (el.dataset.clipId) return { kind: 'clip', id: el.dataset.clipId }
    return null
  }
  const focusItem = (id: string) => document.querySelector<HTMLElement>(`[data-clip-id="${CSS.escape(id)}"]`)?.focus()
  const chordsWord = (ids: string[]) => {
    const one = ids.length === 1 ? clips.find((c) => c.id === ids[0]) : undefined
    return one ? (one.chord ? chordName(one.chord) : 'empty spot') : `${ids.length} chords`
  }

  // --- Audio Scheduling (ONE transport, ONE playhead!) ------------------------------------

  useEffect(() => setTransportBpm(bpm), [bpm])
  useEffect(() => setMetronome(metronomeOn, metronomeVolume), [metronomeOn, metronomeVolume])
  useEffect(() => setAudioGroove(groove), [groove])

  const stop = () => {
    stopPlayback()
    setPlayState('stopped')
    setPlayhead(activeLoopRange ? activeLoopRange.start : 0)
  }
  const stopRef = useRef(stop)
  useEffect(() => {
    stopRef.current = stop
  })

  const segments = useMemo(() => songSegments(song.value), [song.value])

  useEffect(() => {
    if (restartRef.current) {
      restartRef.current = false
      seekPlayback(activeLoopRange ? activeLoopRange.start : 0)
    }
    schedule({
      segments,
      totalTicks: totalSongTicks,
      sig,
      loop,
      loopRange: activeLoopRange,
      onEnd: () => stopRef.current(),
    })
  }, [segments, totalSongTicks, sig, loop, activeLoopRange])

  const endOfPlayback = () => segmentsEnd(segments)
  const pastEnd = (ticks: number) => !loop && ticks >= endOfPlayback()

  const pause = () => {
    setPlayhead(pausePlayback() % Math.max(totalSongTicks, 1))
    setPlayState('paused')
  }

  const play = () => {
    let from = playheadPos
    if (loop && activeLoopRange && (from < activeLoopRange.start || from >= activeLoopRange.end)) {
      from = activeLoopRange.start
    } else if (pastEnd(from)) {
      from = 0
    }
    stopPreview()
    ensureAudio()
    setPlayhead(from)
    startPlayback(from)
    setPlayState('playing')
  }

  const togglePlay = () => (isPlaying ? pause() : play())

  const seek = (ticks: number) => {
    if (totalSongTicks <= 0) return
    const t = Math.min(Math.max(ticks, 0), totalSongTicks - 1)
    if (isPlaying && pastEnd(t)) {
      pausePlayback()
      setPlayState('paused')
    } else if (isPlaying) {
      seekPlayback(t)
    }
    setPlayhead(t)
  }

  const playheadAt = (): number | null => playheadTicks() % Math.max(totalSongTicks, 1)

  // --- Chord edits -------------------------------------------------------------------------

  const duplicateSelected = () => {
    const copyIds = Object.fromEntries(selectedIds.map((id) => [id, crypto.randomUUID()]))
    const result = planDuplicate(clips, selectedIds, copyIds, canvasTicks, gridTicks, barTicks)
    if (!result) return
    setClips(() => result.clips)
    select({ ids: result.placedIds, anchor: result.placedId })
    announce(`Duplicated ${chordsWord(selectedIds)}`)
  }

  const nudgeSelected = (dir: -1 | 1) => {
    const moved = nudgeClips(clips, selectedIds, dir, gridTicks, canvasTicks, beatTicks, barTicks)
    if (!moved) return
    setClips(() => moved)
    announce(`Moved ${chordsWord(selectedIds)} ${dir < 0 ? 'earlier' : 'later'}`)
  }

  const clearSelected = () => {
    setClips((c) => c.map((x) => (selectedIds.includes(x.id) ? { ...x, chord: null } : x)))
    announce(`Cleared ${chordsWord(selectedIds)}`)
    setDockTab((t) => (t === 'flavors' ? 'ideas' : t))
  }

  const resizeFrom = useRef<{ clips: Clip[]; ids: string[]; origin: number } | null>(null)
  const startResize = (id: string, edge: 'start' | 'end') => {
    track.beginGesture()
    const grabbed = clips.find((c) => c.id === id)
    const group = selectedIds.length > 1 && selectedIds.includes(id)
    resizeFrom.current = group && grabbed ? { clips, ids: selectedIds, origin: edge === 'end' ? clipEnd(grabbed) : grabbed.start } : null
    if (!group) selectOnly(id)
  }
  const resizeTo = (id: string, edge: 'start' | 'end', ticks: number) => {
    const from = resizeFrom.current
    song.updateGesture((s) => {
      const next = from
        ? resizeClips(from.clips, from.ids, edge, ticks - from.origin, canvasTicks)
        : resizeClip(s.clips, id, edge, ticks, canvasTicks)
      if (sameClips(next, s.clips)) return s
      const maxEnd = next.reduce((m, c) => Math.max(m, clipEnd(c)), 0)
      return ensureBars({ ...s, clips: next }, Math.ceil(maxEnd / barTicks))
    })
  }

  const createEmptyAt = (ticks: number) => {
    const id = crypto.randomUUID()
    const next = addEmptyClip(clips, id, ticks, canvasTicks, barTicks)
    if (next === clips) return
    setClips(() => next)
    select({ ids: [id], anchor: id })
    setTimeRange(null)
  }

  // --- Group operations --------------------------------------------------------------------

  const [groupColorAt, setGroupColorAt] = useState<{ id: string; x: number; y: number } | null>(null)
  const [groupMenuAt, setGroupMenuAt] = useState<{ group: Group; x: number; y: number } | null>(null)
  const [createGroupMenuAt, setCreateGroupMenuAt] = useState<{ start: number; end: number; x: number; y: number } | null>(null)

  /** Span for creating a group from the current selection (timeRange or multi-selected chords). */
  const groupSpanFromSelection = (): { start: number; end: number } | null => {
    if (timeRange && timeRange.end > timeRange.start) return timeRange
    if (selectedClips.length > 0) {
      const start = Math.min(...selectedClips.map((c) => c.start))
      const end = Math.max(...selectedClips.map((c) => clipEnd(c)))
      if (end > start) return { start, end }
    }
    return null
  }

  const makeGroup = (label: string, start: number, end: number, renameImmediately = false) => {
    const id = crypto.randomUUID()
    song.commit((s) => createGroup(s, id, label, start, end - start))
    setSelectedGroupId(id)
    setSelection(EMPTY_SELECTION)
    setTimeRange(null)
    if (renameImmediately) setRenamingGroupId(id)
    announce(`Created group ${label}`)
  }

  const openCreateGroupPicker = (start: number, end: number, x: number, y: number) => {
    setCreateGroupMenuAt({ start, end, x, y })
  }

  const createGroupMenuGroups = (start: number, end: number): ChordMenuGroup[] => [
    GROUP_LABELS.map((l) => ({
      id: l.kind,
      label: l.label,
      title: l.hint,
      onSelect: () => makeGroup(l.label, start, end),
    })),
    [
      {
        id: 'other',
        label: 'Custom name…',
        title: 'Create a group and name it right away',
        onSelect: () => makeGroup(OTHER_GROUP, start, end, true),
      },
    ],
  ]

  const duplicateGroupById = (id: string, atStart?: number) => {
    const newId = crypto.randomUUID()
    let createdId: string | null = null
    song.commit((s) => {
      const res = duplicateGroup(s, id, newId, () => crypto.randomUUID(), atStart)
      if (!res) return s
      createdId = res.groupId
      return res.song
    })
    if (createdId) {
      setSelectedGroupId(createdId)
      announce('Duplicated group')
    }
  }

  const loopGroup = (g: Group) => {
    setLoopRange({ start: g.start, end: groupEnd(g) })
    setLoop(true)
    setPlayhead(g.start)
    if (isPlaying) seekPlayback(g.start)
    announce(`Looping ${g.name}`)
  }

  const groupMenuGroups = (g: Group): ChordMenuGroup[] => [
    [
      { id: 'loop', label: 'Loop this group', title: 'Set the ruler loop bracket around this group', onSelect: () => loopGroup(g) },
      {
        id: 'fill-prog',
        label: 'Fill with progression…',
        title: `Load a progression into ${g.name}'s bars`,
        onSelect: () => {
          setSelectedGroupId(g.id)
          setBrowsing(true)
        },
      },
    ],
    [
      { id: 'rename', label: 'Rename', onSelect: () => setRenamingGroupId(g.id) },
      {
        id: 'color',
        label: 'Color…',
        onSelect: () => groupMenuAt && setGroupColorAt({ id: g.id, x: groupMenuAt.x, y: groupMenuAt.y }),
      },
      { id: 'duplicate', label: 'Duplicate', shortcut: DUPLICATE_KEY, title: 'Independent copy of this group and its chords', onSelect: () => duplicateGroupById(g.id) },
    ],
    [
      {
        id: 'ungroup',
        label: 'Ungroup',
        title: 'Remove the group frame and keep all chords on the timeline',
        onSelect: () => {
          song.commit((s) => ungroup(s, g.id))
          setSelectedGroupId(null)
          announce(`Ungrouped ${g.name}`)
        },
      },
      {
        id: 'delete',
        label: 'Delete group & chords',
        shortcut: IS_MAC ? '⌫' : 'Del',
        danger: true,
        onSelect: () => {
          song.commit((s) => deleteGroupWithChords(s, g.id))
          setSelectedGroupId(null)
          announce(`Deleted ${g.name}`)
        },
      },
    ],
  ]

  // --- Decoupled Bass & Drums clip operations ----------------------------------------------

  const [instMenuAt, setInstMenuAt] = useState<{ kind: InstTrackKind; id: string; x: number; y: number; atTick: number } | null>(null)

  const editBassClips = (fn: (list: BassClip[]) => BassClip[], gesture = false) => {
    const apply = (s: Song): Song => {
      const current = materializeSpans(effectiveBassClips(s), () => crypto.randomUUID())
      const next = fn(current)
      if (next === current) return s
      const maxEnd = next.reduce((m, c) => Math.max(m, c.start + c.length), 0)
      return ensureBars({ ...s, bassClips: next }, Math.ceil(maxEnd / barTicks))
    }
    if (gesture) song.updateGesture(apply)
    else song.commit(apply)
  }

  const editDrumClips = (fn: (list: DrumClip[]) => DrumClip[], gesture = false) => {
    const apply = (s: Song): Song => {
      const current = materializeSpans(effectiveDrumClips(s), () => crypto.randomUUID())
      const next = fn(current)
      if (next === current) return s
      const maxEnd = next.reduce((m, c) => Math.max(m, c.start + c.length), 0)
      return ensureBars({ ...s, drumClips: next }, Math.ceil(maxEnd / barTicks))
    }
    if (gesture) song.updateGesture(apply)
    else song.commit(apply)
  }

  const selectInstClip = (kind: InstTrackKind, id: string) => {
    // Materialize if clicking an implicit full-song clip so it has a stable id for editing.
    let realId = id
    if (id.startsWith('__implicit_')) {
      const fresh = crypto.randomUUID()
      realId = fresh
      if (kind === 'bass') editBassClips((list) => list.map((c, i) => (i === 0 ? { ...c, id: fresh } : c)))
      else editDrumClips((list) => list.map((c, i) => (i === 0 ? { ...c, id: fresh } : c)))
    }
    setSelectedInstRef({ kind, id: realId })
    setSelection(EMPTY_SELECTION)
    setSelectedGroupId(null)
    setDockTab('instruments')
  }

  const addInstClip = (kind: InstTrackKind, atTick: number) => {
    const id = crypto.randomUUID()
    if (kind === 'bass') {
      editBassClips((list) =>
        addSpanClip(list, atTick, barTicks, canvasTicks, (start, length) => ({
          id,
          start,
          length,
          sound: groove.bass.sound,
          pattern: groove.bass.pattern,
        })),
      )
    } else {
      editDrumClips((list) =>
        addSpanClip(list, atTick, barTicks, canvasTicks, (start, length) => ({
          id,
          start,
          length,
          pattern: groove.drums.pattern,
        })),
      )
    }
    setSelectedInstRef({ kind, id })
    setDockTab('instruments')
  }

  const splitInstClip = (kind: InstTrackKind, id: string, atTick?: number) => {
    const newId = crypto.randomUUID()
    const snapBar = (c: { start: number; length: number }) => {
      const raw = atTick ?? c.start + c.length / 2
      const bar = Math.round(raw / barTicks) * barTicks
      return bar > c.start && bar < c.start + c.length ? bar : Math.round(c.start + c.length / 2)
    }
    if (kind === 'bass') {
      editBassClips((list) => {
        const target = list.find((x) => x.id === id) ?? list[0]
        return target ? splitSpanClip(list, target.id, snapBar(target), newId) : list
      })
    } else {
      editDrumClips((list) => {
        const target = list.find((x) => x.id === id) ?? list[0]
        return target ? splitSpanClip(list, target.id, snapBar(target), newId) : list
      })
    }
  }

  const duplicateInstClip = (kind: InstTrackKind, id: string) => {
    const newId = crypto.randomUUID()
    if (kind === 'bass') {
      editBassClips((list) => {
        const target = list.find((x) => x.id === id) ?? list[0]
        return (target && duplicateSpanClip(list, target.id, newId, canvasTicks)) || list
      })
    } else {
      editDrumClips((list) => {
        const target = list.find((x) => x.id === id) ?? list[0]
        return (target && duplicateSpanClip(list, target.id, newId, canvasTicks)) || list
      })
    }
  }

  const removeInstClip = (kind: InstTrackKind, id: string) => {
    if (kind === 'bass') editBassClips((list) => list.filter((c) => c.id !== id && !id.startsWith('__implicit_')))
    else editDrumClips((list) => list.filter((c) => c.id !== id && !id.startsWith('__implicit_')))
    if (selectedInstRef?.id === id) setSelectedInstRef(null)
  }

  const instMenuGroups = (kind: InstTrackKind, id: string, atTick: number): ChordMenuGroup[] => [
    [
      { id: 'split', label: 'Split clip here', onSelect: () => splitInstClip(kind, id, atTick) },
      { id: 'duplicate', label: 'Duplicate', shortcut: DUPLICATE_KEY, onSelect: () => duplicateInstClip(kind, id) },
    ],
    [
      {
        id: 'delete',
        label: 'Delete clip',
        shortcut: IS_MAC ? '⌫' : 'Del',
        danger: true,
        title: 'Remove this clip (leaves silence in its place)',
        onSelect: () => removeInstClip(kind, id),
      },
    ],
  ]

  // --- Right-click empty space & Chord menu ------------------------------------------------

  const [spaceMenu, setSpaceMenu] = useState<{ ticks: number; x: number; y: number } | null>(null)
  const spaceMenuGroups = (ticks: number): ChordMenuGroup[] => {
    const fill = fillSpace(clips, ticks, totalSongTicks)
    const filler = fill && clips.find((c) => c.id === fill.id)
    const fillerName = filler?.chord ? chordName(filler.chord) : 'the empty spot'
    const rangeForGroup =
      timeRange && timeRange.end > timeRange.start
        ? timeRange
        : { start: Math.floor(ticks / barTicks) * barTicks, end: Math.min(canvasTicks, (Math.floor(ticks / barTicks) + 4) * barTicks) }
    const canGroup = canPlaceGroup(groups, rangeForGroup.start, rangeForGroup.end - rangeForGroup.start)
    return [
      [
        {
          id: 'create-group',
          label: timeRange ? 'Create group from highlight…' : 'Create group here…',
          disabled: !canGroup,
          title: canGroup ? 'Wrap this span in a named, movable group' : 'Overlaps an existing group',
          onSelect: () => spaceMenu && openCreateGroupPicker(rangeForGroup.start, rangeForGroup.end, spaceMenu.x, spaceMenu.y),
        },
        {
          id: 'add-spot',
          label: 'Add blank chord here',
          title: 'Insert an empty spot at this bar to pick a chord for',
          onSelect: () => createEmptyAt(ticks),
        },
        {
          id: 'fill',
          label: fill ? `Extend ${fillerName} over gap` : 'Extend chord over gap',
          disabled: !fill,
          title: fill ? `Stretch ${fillerName} to fill this empty space` : 'Add a chord first',
          onSelect: () => {
            if (!fill) return
            setClips(() => fill.clips)
            announce(`${fillerName} fills the space`)
          },
        },
      ],
    ]
  }

  const scaleSelected = (factor: number) => {
    const next = scaleClips(clips, selectedIds, factor, totalSongTicks)
    if (!next) return
    setClips(() => next)
    announce(`${chordsWord(selectedIds)}: ${factor > 1 ? 'double' : 'half'} length`)
  }

  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null)
  const openChordMenu = (clip: Clip, x: number, y: number) => {
    if (!selectedIds.includes(clip.id)) selectOnly(clip.id)
    setMenuAt({ x, y })
  }

  const removeSelected = () => {
    if (selectedIds.length === 0) return
    setClips((c) => c.filter((clip) => !selectedIds.includes(clip.id)))
    clearSelection()
    announce(`Deleted ${chordsWord(selectedIds)}`)
  }

  // --- Undo / Redo -------------------------------------------------------------------------

  const undo = () => {
    if (!song.canUndo) return
    song.undo()
    announce('Undone')
  }
  const redo = () => {
    if (!song.canRedo) return
    song.redo()
    announce('Redone')
  }

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest(KEEPS_SELECTION)) return
      clearSelection()
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [clearSelection])

  const selectClip = (clip: Clip, mods: ClickMods = { shift: false, toggle: false }) => {
    setTimeRange(null)
    select(clickSelect(selection, clips, clip.id, mods))
    if (!isPlaying && clip.chord) previewChord(clip.chord)
  }

  const stepSelection = (dir: -1 | 1, focusedId?: string) => {
    if (selectedIds.length === 0 && !focusedId) return false
    const from = focusedId ?? (selection.anchor && selectedIds.includes(selection.anchor) ? selection.anchor : selectedIds[0])
    const sorted = [...clips].sort((a, b) => a.start - b.start)
    const next = sorted[sorted.findIndex((c) => c.id === from) + dir]
    if (next) {
      selectClip(next)
      if (focusedId) focusItem(next.id)
    }
    return true
  }

  const nudgePlayhead = (dir: -1 | 1) => {
    const target = stepGrid(playheadPos, dir, gridTicks || TICKS_PER_BEAT / 4, barTicks)
    if (target >= 0 && target < totalSongTicks) seek(target)
  }

  const otherChords = (exceptId?: string) =>
    chordClips(sortedClips)
      .filter((c) => c.id !== exceptId)
      .map((c) => c.chord)

  const editChords = (ids: string[], update: (chord: Chord) => Chord) => {
    const first = chordClips(sortedClips).find((c) => ids.includes(c.id))
    if (!first) return
    setClips((c) => updateChords(c, ids, update))
    if (!isPlaying) previewChord(update(first.chord))
  }

  const setInspectedChord = (clip: Clip, chord: Chord, fresh = false) => {
    const voiced = fresh ? fitOctave(chord, otherChords(clip.id)) : chord
    setClips((c) => c.map((x) => (x.id === clip.id ? { ...x, chord: voiced } : x)))
  }

  const octaveTargets = chordClips(selectedClips.length > 0 ? selectedClips : sortedClips)
  const canInvertAll = (dir: 1 | -1) => octaveTargets.length > 0 && octaveTargets.every((c) => canInvert(c.chord, dir))
  const voicingScope =
    octaveTargets.length === 0
      ? 'No chords yet'
      : selectedClips.length === 0
        ? `All ${octaveTargets.length} chord${octaveTargets.length === 1 ? '' : 's'}`
        : selectedClips.length === 1
          ? chordName(octaveTargets[0]!.chord)
          : `${selectedClips.length} selected chords`

  const invertChords = (dir: 1 | -1) => {
    if (!canInvertAll(dir)) return
    announce(`${voicingScope}: ${dir > 0 ? 'higher' : 'lower'} inversion`)
    editChords(
      octaveTargets.map((c) => c.id),
      (c) => invert(c, dir),
    )
  }

  const invertSingleClip = (id: string, dir: 1 | -1) => {
    const target = clips.find((c) => c.id === id)
    if (!target?.chord || !canInvert(target.chord, dir)) return
    announce(`${chordName(target.chord)}: ${dir > 0 ? 'higher' : 'lower'} inversion`)
    editChords([id], (c) => invert(c, dir))
  }

  const octaveShifted = (dir: 1 | -1) => {
    const moved = octaveTargets.map((c) => shiftOctave(c.chord, dir))
    return moved.length > 0 && moved.every((c) => c !== null) ? moved : null
  }
  const shiftOctaves = (dir: 1 | -1) => {
    const moved = octaveShifted(dir)
    if (!moved) return
    announce(`${voicingScope}: octave ${dir > 0 ? 'up' : 'down'}`)
    const byId = new Map(octaveTargets.map((c, i) => [c.id, moved[i]!]))
    setClips((c) => c.map((clip) => (byId.has(clip.id) ? { ...clip, chord: byId.get(clip.id)! } : clip)))
    if (!isPlaying) previewChord(moved[0]!)
  }

  const chordMenuGroups = (): ChordMenuGroup[] => {
    const one = selectedClips.length === 1 ? selectedClips[0] : null
    const withChords = selectedClips.filter((c) => c.chord)
    const showTab = (tab: InspectorTab) => {
      if (!one) return
      setTab(tab)
    }
    const needOne = 'Select one chord to see its ideas'
    const invertable = (dir: 1 | -1) => withChords.length > 0 && withChords.every((c) => c.chord && canInvert(c.chord, dir))
    const shiftable = (dir: 1 | -1) => withChords.length > 0 && withChords.every((c) => c.chord && shiftOctave(c.chord, dir))
    const canDouble = scaleClips(clips, selectedIds, 2, totalSongTicks) !== null
    const canHalve = scaleClips(clips, selectedIds, 0.5, totalSongTicks) !== null
    const selSpan = groupSpanFromSelection()
    const canGroupSel = selSpan !== null && canPlaceGroup(groups, selSpan.start, selSpan.end - selSpan.start)
    return [
      [
        {
          id: 'create-group',
          label: 'Create group…',
          disabled: !canGroupSel,
          title: canGroupSel ? 'Wrap these chords in a movable group' : 'Overlaps an existing group',
          onSelect: () => selSpan && menuAt && openCreateGroupPicker(selSpan.start, selSpan.end, menuAt.x, menuAt.y),
        },
        { id: 'ideas', label: 'Ideas for this spot', disabled: !one, title: one ? undefined : needOne, onSelect: () => showTab('ideas') },
        {
          id: 'variations',
          label: 'Variations (7ths, sus, minor…)',
          disabled: !one?.chord,
          title: one?.chord ? undefined : one ? 'Pick a chord first' : needOne,
          onSelect: () => showTab('flavors'),
        },
      ],
      [
        { id: 'inv-up', label: 'Higher inversion', shortcut: '↑', disabled: !invertable(1), onSelect: () => invertChords(1) },
        { id: 'inv-down', label: 'Lower inversion', shortcut: '↓', disabled: !invertable(-1), onSelect: () => invertChords(-1) },
        { id: 'oct-up', label: 'Octave up', shortcut: '⇧↑', disabled: !shiftable(1), onSelect: () => shiftOctaves(1) },
        { id: 'oct-down', label: 'Octave down', shortcut: '⇧↓', disabled: !shiftable(-1), onSelect: () => shiftOctaves(-1) },
      ],
      [
        {
          id: 'double',
          label: 'Double length',
          disabled: !canDouble,
          title: canDouble ? 'Twice as long; the chords after slide along' : 'No room: make the song longer first',
          onSelect: () => scaleSelected(2),
        },
        {
          id: 'half',
          label: 'Half length',
          disabled: !canHalve,
          title: canHalve ? 'Half as long; the chords after move up' : 'Too short to halve',
          onSelect: () => scaleSelected(0.5),
        },
      ],
      [
        { id: 'duplicate', label: 'Duplicate', shortcut: DUPLICATE_KEY, onSelect: duplicateSelected },
        {
          id: 'clear',
          label: 'Clear chord',
          disabled: withChords.length === 0,
          title: 'Remove the chord but keep its place, so you can pick another',
          onSelect: clearSelected,
        },
        { id: 'delete', label: 'Delete', shortcut: IS_MAC ? '⌫' : 'Del', danger: true, onSelect: removeSelected },
      ],
    ]
  }
  const menuTitle =
    selectedClips.length === 1 ? (selectedClips[0]!.chord ? chordName(selectedClips[0]!.chord) : 'Empty spot') : `${selectedClips.length} chords`

  const smoothTargets = chordClips(selectedClips.length > 1 ? selectedClips : sortedClips)
  const smoothen = () => {
    const voiced = smoothVoicing(smoothTargets.map((c) => c.chord))
    const byId = new Map(smoothTargets.map((c, i) => [c.id, voiced[i]]))
    setClips((c) => c.map((clip) => (byId.has(clip.id) ? { ...clip, chord: byId.get(clip.id)! } : clip)))
    announce(`Smoothed voicing for ${selectedClips.length > 1 ? `${selectedClips.length} selected chords` : 'all chords'}`)
  }

  const lastProgression = useRef<Progression | null>(null)
  /** Active target range for Browse Progressions / Random: selected group, else highlighted time range, else whole song. */
  const progressionRange = selectedGroup
    ? { start: selectedGroup.start, end: groupEnd(selectedGroup) }
    : timeRange && timeRange.end > timeRange.start
      ? timeRange
      : undefined
  const outsideTargetHasChords = progressionRange
    ? clips.some((c) => c.chord !== null && (clipEnd(c) <= progressionRange.start || c.start >= progressionRange.end))
    : false

  const takeProgression = (prog: Progression, parts: ProgressionParts, keepBpm = false) => {
    lastProgression.current = prog
    stopPreview()
    if (parts.chords) {
      if (isPlaying) restartRef.current = true
      else stop()
      if (!progressionRange) setPlayhead(0)
      setSelection(EMPTY_SELECTION)
    }
    song.commit((s) => songWithProgression(s, prog, parts, { range: progressionRange, keepBpm }))
  }

  const randomProgression = (instruments: boolean) =>
    takeProgression(pickRandom(PROGRESSIONS, lastProgression.current), { chords: true, instruments }, outsideTargetHasChords)
  const randomGroove = () => setGroove(applyGroove(groove, pickRandom(RANDOM_GROOVES, matchingGroove(groove))))

  const previewSeconds = Math.min((barTicks / TICKS_PER_BEAT) * (60 / bpm), MAX_PREVIEW_SECONDS)
  const hearInContext = (clip: Clip, chord: Chord, fresh = false) => {
    if (isPlaying) return
    const voiced = fresh ? fitOctave(chord, otherChords(clip.id)) : chord
    previewProgression(inContext(spotOf(clip.id), voiced), previewSeconds)
  }

  // --- Global Keyboard Shortcuts -----------------------------------------------------------

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target
      const typing = (t instanceof HTMLInputElement && t.type !== 'range') || t instanceof HTMLSelectElement
      if (typing) return
      if (document.querySelector('.modal-backdrop, .chord-menu')) return
      if (t instanceof Element && t.closest('.dropdown, input[type="range"]') && e.key !== ' ') return
      const shortcut = shortcutFor(e)
      if (!shortcut) return
      e.preventDefault()
      if (e.target instanceof HTMLButtonElement) e.target.blur()
      switch (shortcut.type) {
        case 'undo':
          return undo()
        case 'redo':
          return redo()
        case 'playPause':
          return togglePlay()
        case 'stop':
          return stop()
        case 'step': {
          const focused = focusedItem()
          if (!stepSelection(shortcut.dir, focused?.id)) nudgePlayhead(shortcut.dir)
          return
        }
        case 'invert':
          return invertChords(shortcut.dir)
        case 'octave':
          return shiftOctaves(shortcut.dir)
        case 'toggleLoop':
          return setLoop((l) => !l)
        case 'toggleMetronome':
          ensureAudio()
          return setMetronomeOn((m) => !m)
        case 'remove':
          if (selectedGroup) {
            song.commit((s) => deleteGroupWithChords(s, selectedGroup.id))
            setSelectedGroupId(null)
            return
          }
          if (selectedInstRef) return removeInstClip(selectedInstRef.kind, selectedInstRef.id)
          return removeSelected()
        case 'deselect':
          return clearSelection()
        case 'selectAll':
          return select(selectAll(clips, selection))
        case 'duplicate':
          if (selectedGroup) return duplicateGroupById(selectedGroup.id)
          if (selectedInstRef) return duplicateInstClip(selectedInstRef.kind, selectedInstRef.id)
          return duplicateSelected()
        case 'nudge':
          return nudgeSelected(shortcut.dir)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const newChord = () => {
    const id = crypto.randomUUID()
    const next = addNextEmptyClip(clips, id, totalSongTicks, barTicks)
    if (!next) return
    setClips(() => next)
    select({ ids: [id], anchor: id })
  }

  const trackRef = useRef<HTMLDivElement>(null)
  const [browsing, setBrowsing] = useState(false)
  const browseTrigger = useRef<HTMLButtonElement>(null)
  const closeBrowser = () => {
    setBrowsing(false)
    browseTrigger.current?.focus()
  }

  const plan = (d: DragState) =>
    d.overTicks === null ? null : planDrop(clips, { ...d.held, copy: d.copy }, d.overTicks, canvasTicks, d.free ? 0 : gridTicks, barTicks)

  const { drag, begin: beginDrag } = useChordDrag({
    trackRef,
    totalTicks: canvasTicks,
    onDrop: (d) => {
      const result = plan(d)
      if (!result) return
      setClips(() => result.clips)
      announce(doneLabel(describeDrop({ ...d.held, copy: d.copy }, result, true, clips)))
      select({ ids: result.placedIds, anchor: result.placedId })
      const placed = result.clips.find((c) => c.id === result.placedId)?.chord ?? d.held.chord
      if (placed) previewChord(placed)
    },
    onClick: (held, mods) => {
      const clip = clips.find((c) => c.id === held.id)
      if (clip) selectClip(clip, mods)
    },
  })
  const preview = drag ? plan(drag) : null
  const isOverTrack = drag?.overTicks != null
  const dropChangeMap = drag && preview ? dropChanges(clips, preview, drag.held.id) : null
  const dropLabel = drag ? describeDrop({ ...drag.held, copy: drag.copy }, preview, isOverTrack, clips) : null
  const dragHue = (drag?.held.chord && rootDegree(drag.held.chord, tonic, mode)) ?? undefined

  const changeHome = (to: Home) => {
    if (to.tonic === tonic && to.mode === mode) return
    const from = activeOffer ? activeOffer.from : { tonic, mode }
    song.commit((s) => ({ ...s, ...to }))
    setHomeOffer(songHasChords(song.value) ? { from, to, clips } : null)
  }

  const applyDetectedKey = (to: Home) => {
    if (to.tonic === tonic && to.mode === mode) return
    song.commit((s) => ({ ...s, ...to }))
    setHomeOffer(null)
  }

  const moveChordsHome = () => {
    if (!activeOffer) return
    const { from, to } = activeOffer
    song.commit((s) => mapSongChords(s, (chord) => chordToKey(chord, from, to)))
    setHomeOffer(null)
  }

  const changeBars = (n: number) => {
    song.commit((s) => setSongBars(s, n))
    if (n <= 8 && viewStart === 0 && Math.abs(visibleBars - bars) < 0.25) {
      setView({ start: 0, end: n })
    }
  }

  const changeSig = (next: TimeSignature) => {
    const factor = sigBarTicks(next) / barTicks
    song.commit((s) => rescaleSong(s, next))
    const scaled = Math.round(playheadPos * factor)
    setPlayhead(scaled)
    if (loopRange) setLoopRange({ start: Math.round(loopRange.start * factor), end: Math.round(loopRange.end * factor) })
    if (isPlaying) seekPlayback(scaled)
  }

  const subExportScope = selectedGroup
    ? { label: selectedGroup.name, range: { start: selectedGroup.start, end: groupEnd(selectedGroup) } }
    : activeLoopRange
      ? { label: 'Loop range', range: activeLoopRange }
      : null

  async function exportMusic({ format, scope, parts, stem }: ExportChoice) {
    const useSub = scope === 'section' && subExportScope !== null
    const exportRange = useSub ? subExportScope.range : undefined
    const exportSegs = songSegments(song.value, exportRange)
    const name = exportFileName({
      session: sessions.currentName,
      section: useSub ? subExportScope.label : undefined,
      part: stem ? PART_LABELS[parts[0]] : undefined,
      ext: format === 'wav' ? 'wav' : 'mid',
    })
    if (format === 'midi') {
      const markers = useSub
        ? []
        : groups.map((g) => ({ tick: g.start, text: g.name }))
      downloadMidi({ segments: exportSegs, markers, bpm, sig, parts }, name)
      return
    }
    if (renderAbort.current) return
    const abort = new AbortController()
    renderAbort.current = abort
    setExportJob({ name, progress: 0 })
    try {
      const rendered = await renderAudio(
        { segments: exportSegs, sig, bpm, parts },
        {
          signal: abort.signal,
          onProgress: (f) =>
            setExportJob((job) =>
              job && !job.failed && Math.floor(f * 100) !== Math.floor(job.progress * 100) ? { ...job, progress: f } : job,
            ),
        },
      )
      downloadFile(renderedWav(rendered) as BlobPart, 'audio/wav', name)
      setExportJob(null)
    } catch (e) {
      if (abort.signal.aborted) return
      console.error(e)
      setExportJob({ name, progress: 0, failed: true })
    } finally {
      if (renderAbort.current === abort) renderAbort.current = null
    }
  }

  const cancelExport = () => {
    renderAbort.current?.abort()
    renderAbort.current = null
    setExportJob(null)
  }

  const selSpan = groupSpanFromSelection()
  const canCreateGroupNow = selSpan !== null && canPlaceGroup(groups, selSpan.start, selSpan.end - selSpan.start)
  const barChoiceValues = BAR_OPTIONS.includes(bars as (typeof BAR_OPTIONS)[number]) ? BAR_OPTIONS : [...BAR_OPTIONS, bars].sort((a, b) => a - b)

  return (
    <main className="studio">
      {/* 1. UNIFIED TOP BAR */}
      <header className="top-bar">
        <div className="top-left">
          <img className="logo-icon" src={`${import.meta.env.BASE_URL}favicon.svg`} alt="chords are fun" width="22" height="22" />
          <h1 className="visually-hidden">chords are fun</h1>
          {sessionMenu(() => isPlaying && pause())}
        </div>

        <div className="top-center">
          <div className="transport-lcd">
            <div className="transport-controls">
              <button
                className="play"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              >
                {isPlaying ? <PauseIcon /> : <PlayIcon />}
              </button>
              <button className="icon" onClick={stop} aria-label="Stop" title="Stop and return to the start (Shift+Space)">
                <StopIcon />
              </button>
              <button className="toggle icon" aria-pressed={loop} onClick={() => setLoop((l) => !l)} aria-label="Loop" title="Loop (L)">
                <LoopIcon />
              </button>
              <button
                className="toggle icon"
                aria-pressed={metronomeOn}
                onClick={() => {
                  ensureAudio()
                  setMetronomeOn((m) => !m)
                }}
                aria-label="Metronome"
                title="Metronome (M)"
              >
                <MetronomeIcon />
              </button>
            </div>
            <span className="lcd-divider" aria-hidden />
            <SongMenu
              home={{ tonic, mode }}
              suggestion={homeSuggestion}
              detected={detectedKeys}
              onChange={changeHome}
              onDetect={applyDetectedKey}
              bpm={bpm}
              onBpm={setBpm}
              sig={sig}
              onSig={changeSig}
              metronomeOn={metronomeOn}
              onMetronome={() => {
                ensureAudio()
                setMetronomeOn((m) => !m)
              }}
              metronomeVolume={metronomeVolume}
              onMetronomeVolume={setMetronomeVolume}
            />
          </div>
        </div>

        <div className="top-right">
          <div className="history-group">
            <button className="icon ghost" onClick={undo} disabled={!song.canUndo} aria-label="Undo" title="Undo (⌘Z / Ctrl+Z)">
              <UndoIcon />
            </button>
            <button className="icon ghost" onClick={redo} disabled={!song.canRedo} aria-label="Redo" title="Redo (⇧⌘Z / Ctrl+Y)">
              <RedoIcon />
            </button>
          </div>
          <ExportMenu
            groove={groove}
            subScopeLabel={subExportScope?.label}
            disabled={!songHasChords(song.value)}
            rendering={exportJob !== null && !exportJob.failed}
            onExport={exportMusic}
          />
          <ShareMenu song={song.value} name={sessions.currentName} disabled={!songHasChords(song.value)} />
          <HelpTip />
        </div>
      </header>

      <div className="visually-hidden" role="status" aria-live="polite">
        {spoken}
      </div>

      <div className="floating-notices">
        <SaveWarning onBackup={onBackup} />
        <UpdateNotice onFlush={() => flushRef.current()} />
        {shareOutcome && (
          <ShareNotice
            outcome={shareOutcome}
            onPlay={() => {
              play()
              onShareDone()
            }}
            onDismiss={onShareDone}
          />
        )}
        {exportJob && <ExportStatus job={exportJob} onCancel={cancelExport} />}
        {activeOffer && (
          <HomeNotice
            from={activeOffer.from}
            to={activeOffer.to}
            outside={chordClips(clips).filter((c) => !isDiatonic(c.chord, tonic, mode)).length}
            onMove={moveChordsHome}
            onDismiss={() => setHomeOffer(null)}
          />
        )}
      </div>

      {/* 2. THE STAGE: Stage Strip · DAW Zoom-Pan Overview · Single Unified Timeline (+ Voicing + Bass & Drums) */}
      <section className="stage" data-playhead-scope>
        <div className="stage-strip">
          <div className="stage-group">
            <button className="tinted small add-chord" onClick={newChord} title="Add an empty chord spot in the first free space">
              <PlusIcon />
              Add chord
            </button>
            <button
              ref={browseTrigger}
              className={clips.length === 0 ? 'small progressions-trigger accent' : 'small progressions-trigger'}
              aria-haspopup="dialog"
              aria-expanded={browsing}
              title={selectedGroup ? `Browse progressions to fill ${selectedGroup.name}` : 'Browse over 180 progressions by genre'}
              onClick={() => setBrowsing(true)}
            >
              Progressions
            </button>
            <RandomMenu
              onChords={() => randomProgression(false)}
              onInstruments={randomGroove}
              onBoth={() => randomProgression(true)}
            />
            <span className="stage-sep" aria-hidden />
            <label className="stage-select" title="Active length of the song in bars">
              <select value={bars} aria-label="Song length" onChange={(e) => changeBars(Number(e.target.value))}>
                {barChoiceValues.map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'bar' : 'bars'}
                  </option>
                ))}
              </select>
            </label>
            <label className="stage-select" title="Grid snap for dragging and resizing">
              <span className="muted">Grid</span>
              <select value={gridKey} aria-label="Grid snap" onChange={(e) => setGridKey(e.target.value as GridKey)}>
                {GRIDS.map((g) => (
                  <option key={g.key} value={g.key}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
            {activeLoopRange && (
              <span className="loop-range-pill">
                Loop bars {Math.round(activeLoopRange.start / barTicks) + 1}–{Math.round(activeLoopRange.end / barTicks)}
                <button aria-label="Clear loop range" title="Clear loop range" onClick={() => setLoopRange(null)}>
                  ×
                </button>
              </span>
            )}
          </div>

          <div className="stage-group stage-group-right">
            <button
              className="toggle small voicing-toggle"
              aria-pressed={voicingOpen}
              title="Show or hide the voice-leading piano roll directly beneath the chords"
              onClick={() => setVoicingOpen((o) => !o)}
            >
              <VoicingIcon />
              Voicing
            </button>
            <button
              className="small"
              onClick={smoothen}
              disabled={smoothTargets.length < 2}
              title={`Pick inversions so chords move as little as possible (${
                selectedClips.length > 1 ? `${selectedClips.length} selected chords` : 'all chords'
              })`}
            >
              {selectedClips.length > 1 ? `Smooth ${selectedClips.length}` : 'Smooth voicing'}
            </button>
            <button
              className="toggle small tracks-toggle"
              aria-pressed={tracksOpen}
              title="Show or hide separate Bass and Drums clip tracks"
              onClick={() => setTracksOpen((o) => !o)}
            >
              <SlidersIcon />
              Bass &amp; Drums
            </button>
          </div>
        </div>

        {/* DAW Interactive Zoom & Pan Overview Bar */}
        <ZoomNavigator
          canvasBars={canvasBars}
          songBars={bars}
          barTicks={barTicks}
          viewStart={viewStart}
          viewEnd={viewEnd}
          onViewChange={setViewWindow}
          onCanvasBars={setExtraCanvasBars}
          clips={clips}
          groups={groups}
          tonic={tonic}
          mode={mode}
        />

        {/* Single Unified DAW Timeline Card */}
        <div className={tracksOpen ? 'timeline-card daw-shell with-headers' : 'timeline-card daw-shell'}>
          {tracksOpen && (
            <TrackHeaders
              groove={groove}
              hasGroups={groups.length > 0}
              voicingHeight={voicingHeight}
              onTogglePart={(part) => setGroove({ ...groove, [part]: { ...groove[part], on: !groove[part].on } })}
              onSlideStart={track.beginGesture}
              onVolume={(part, volume) => slideGroove({ ...groove, [part]: { ...groove[part], volume } })}
            />
          )}

          <div
            ref={viewportRef}
            className="daw-viewport"
            onScroll={(e) => {
              if (syncingScroll.current) return
              const vp = e.currentTarget
              if (vp.scrollWidth <= 0) return
              const nextStart = (vp.scrollLeft / vp.scrollWidth) * canvasBars
              setView((prev) => {
                const span = prev.end - prev.start
                return Math.abs(prev.start - nextStart) < 0.02 ? prev : { start: nextStart, end: Math.min(canvasBars, nextStart + span) }
              })
            }}
          >
            <div className="daw-canvas" style={{ width: `${(canvasBars / visibleBars) * 100}%` }}>
              <Timeline
                trackRef={trackRef}
                clips={preview ? preview.clips : clips}
                groups={groups}
                selectedGroupId={selectedGroupId}
                renamingGroupId={renamingGroupId}
                totalTicks={canvasTicks}
                songTicks={totalSongTicks}
                gridTicks={gridTicks}
                barTicks={barTicks}
                beatTicks={beatTicks}
                tonic={tonic}
                mode={mode}
                selectedIds={selectedIds}
                inspectedId={!multiSelected && !selectedGroup ? inspectedId : null}
                isPlaying={isPlaying}
                playhead={playheadPos}
                playheadAt={playheadAt}
                onSeek={seek}
                loop={loop}
                loopRange={activeLoopRange}
                onLoopRange={(r) => {
                  setLoopRange(r)
                  if (r) setLoop(true)
                }}
                timeRange={timeRange}
                onTimeRange={setTimeRange}
                onSongBars={(nextBars) => {
                  song.commit((s) => setSongBars(s, nextBars))
                }}
                dragging={drag !== null}
                placingIds={preview?.placedIds ?? []}
                liftedIds={drag?.held.existing && !drag.copy && !preview ? (drag.held.groupIds ?? [drag.held.id]) : []}
                invalid={isOverTrack && !preview}
                changes={dropChangeMap}
                onSelect={(id) => (id ? selectOnly(id) : clearSelection())}
                onActivate={selectClip}
                onClipPointerDown={(clip, e, grabOffset) => {
                  const group = selectedIds.length > 1 && selectedIds.includes(clip.id) ? selectedIds : undefined
                  const copyIds = Object.fromEntries((group ?? [clip.id]).map((id) => [id, crypto.randomUUID()]))
                  const held: HeldChord = { id: clip.id, chord: clip.chord, existing: true, grabOffset, groupIds: group, copyIds }
                  beginDrag(held, e)
                }}
                onResizeStart={startResize}
                onResize={resizeTo}
                onMarquee={(ids) => select({ ids, anchor: ids[0] ?? null })}
                onSpaceMenu={(ticks, x, y) => setSpaceMenu({ ticks, x, y })}
                onMenu={openChordMenu}
                onRemove={(id) => {
                  if (selectedIds.includes(id)) removeSelected()
                  else setClips((c) => removeClip(c, id))
                }}
                onQuickType={(clip, chord, fresh) => {
                  setInspectedChord(clip, chord, fresh)
                  if (!isPlaying) previewChord(fresh ? fitOctave(chord, otherChords(clip.id)) : chord)
                }}
                onGroupSelect={(id) => {
                  setSelectedGroupId(id)
                  setSelection(EMPTY_SELECTION)
                  setSelectedInstRef(null)
                  setTimeRange(null)
                  if (dockTab === 'instruments') setDockTab(lastChordTab.current)
                }}
                onGroupLoop={loopGroup}
                onGroupMenu={(group, x, y) => setGroupMenuAt({ group, x, y })}
                onGroupRename={(id, name) => {
                  if (name) song.commit((s) => renameGroup(s, id, name))
                  setRenamingGroupId(null)
                }}
                onGroupMoveStart={song.beginGesture}
                onGroupMove={(id, start) => song.updateGesture((s) => moveGroup(s, id, start))}
                onGroupCopyDrop={(id, start) => duplicateGroupById(id, start)}
                onGroupResizeStart={song.beginGesture}
                onGroupResize={(id, edge, tick) => song.updateGesture((s) => resizeGroup(s, id, edge, tick, gridTicks || barTicks))}
                emptyState={
                  <>
                    <span className="track-empty-title">Start your progression</span>
                    <span className="track-empty-actions">
                      <button className="primary" onClick={() => setBrowsing(true)}>
                        Start from a progression
                      </button>
                      <button onClick={newChord}>Add a chord</button>
                    </span>
                    <span className="track-empty-hint">or double-click anywhere on the track, or pick a quick starter below</span>
                  </>
                }
                onCreateEmpty={createEmptyAt}
                attachedLane={
                  <>
                    {voicingOpen && (
                      <div ref={voicingWrapRef}>
                        <NotesLane
                          clips={preview ? preview.clips : clips}
                          groups={groups}
                          totalTicks={canvasTicks}
                          songTicks={totalSongTicks}
                          tonic={tonic}
                          mode={mode}
                          selectedIds={selectedIds}
                          bassOn={groove.bass.on}
                          onSelect={(id, mods) => {
                            const clip = clips.find((c) => c.id === id)
                            if (clip) selectClip(clip, mods)
                          }}
                          onVoiceStart={track.beginGesture}
                          onVoiceChange={(id, nextChord) => {
                            track.updateGesture(withClips((c) => c.map((x) => (x.id === id ? { ...x, chord: nextChord } : x))))
                            if (!isPlaying) previewChord(nextChord)
                          }}
                          onInvert={invertSingleClip}
                        />
                      </div>
                    )}
                    {tracksOpen && (
                      <InstrumentLanes
                        bassClips={bassClips}
                        drumClips={drumClips}
                        groove={groove}
                        canvasTicks={canvasTicks}
                        songTicks={totalSongTicks}
                        barTicks={barTicks}
                        gridTicks={gridTicks}
                        selected={selectedInstRef}
                        onSelect={selectInstClip}
                        onAdd={addInstClip}
                        onMoveStart={song.beginGesture}
                        onMove={(kind, id, start) => {
                          if (kind === 'bass') editBassClips((list) => moveSpanClip(list, id, start, canvasTicks), true)
                          else editDrumClips((list) => moveSpanClip(list, id, start, canvasTicks), true)
                        }}
                        onResizeStart={song.beginGesture}
                        onResize={(kind, id, edge, tick) => {
                          const minLen = gridTicks || beatTicks
                          if (kind === 'bass') editBassClips((list) => resizeSpanClip(list, id, edge, tick, minLen, canvasTicks), true)
                          else editDrumClips((list) => resizeSpanClip(list, id, edge, tick, minLen, canvasTicks), true)
                        }}
                        onMenu={(kind, id, x, y, atTick) => setInstMenuAt({ kind, id, x, y, atTick })}
                        onRemove={removeInstClip}
                      />
                    )}
                  </>
                }
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. UNIFIED TABBED BOTTOM DOCK */}
      <BottomDock
        tab={dockTab}
        onTab={setTab}
        inspected={inspected}
        multiSelected={multiSelected}
        selectedGroup={
          selectedGroup
            ? {
                group: selectedGroup,
                barTicks,
                chordCount: chordClips(clipsInRange(clips, selectedGroup.start, groupEnd(selectedGroup))).length,
                onLoop: () => loopGroup(selectedGroup),
                onFillProgression: () => setBrowsing(true),
                onRename: () => setRenamingGroupId(selectedGroup.id),
                onColor: (x, y) => setGroupColorAt({ id: selectedGroup.id, x, y }),
                onDuplicate: () => duplicateGroupById(selectedGroup.id),
                onUngroup: () => {
                  song.commit((s) => ungroup(s, selectedGroup.id))
                  setSelectedGroupId(null)
                },
                onDelete: () => {
                  song.commit((s) => deleteGroupWithChords(s, selectedGroup.id))
                  setSelectedGroupId(null)
                },
              }
            : null
        }
        highlightedRange={
          timeRange && selectedIds.length === 0
            ? {
                start: timeRange.start,
                end: timeRange.end,
                barTicks,
                canGroup: canPlaceGroup(groups, timeRange.start, timeRange.end - timeRange.start),
                onCreateGroup: () => makeGroup('Verse', timeRange.start, timeRange.end, true),
                onAddChord: () => createEmptyAt(timeRange.start),
              }
            : null
        }
        clipCount={clips.length}
        spot={inspected ? spotOf(inspected.id) : null}
        tonic={tonic}
        groove={groove}
        onGroove={setGroove}
        onSlideStart={track.beginGesture}
        onSlideGroove={slideGroove}
        selectedInstClip={selectedInstClip}
        barTicks={barTicks}
        onUpdateBassClip={(id, patch) => editBassClips((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)))}
        onUpdateDrumClip={(id, patch) => editDrumClips((list) => list.map((c) => (c.id === id ? { ...c, ...patch } : c)))}
        onSplitInstClip={() => selectedInstRef && splitInstClip(selectedInstRef.kind, selectedInstRef.id)}
        onDuplicateInstClip={() => selectedInstRef && duplicateInstClip(selectedInstRef.kind, selectedInstRef.id)}
        onDeleteInstClip={() => selectedInstRef && removeInstClip(selectedInstRef.kind, selectedInstRef.id)}
        onClearInstClip={() => setSelectedInstRef(null)}
        onChordChange={(chord, fresh) => inspected && setInspectedChord(inspected, chord, fresh)}
        onChordRestore={(chord) => inspected && setClips((c) => c.map((x) => (x.id === inspected.id ? { ...x, chord } : x)))}
        onChordMenu={(x, y) => inspected && openChordMenu(inspected, x, y)}
        onPreview={(chord, fresh) =>
          !isPlaying && inspected && previewChord(fresh ? fitOctave(chord, otherChords(inspected.id)) : chord)
        }
        onHearInContext={(chord, fresh) => inspected && hearInContext(inspected, chord, fresh)}
        batch={{
          clips: selectedClips,
          canInvertUp: canInvertAll(1),
          canInvertDown: canInvertAll(-1),
          canOctaveUp: octaveShifted(1) !== null,
          canOctaveDown: octaveShifted(-1) !== null,
          canSmooth: chordClips(selectedClips).length >= 2,
          canDouble: scaleClips(clips, selectedIds, 2, totalSongTicks) !== null,
          canHalve: scaleClips(clips, selectedIds, 0.5, totalSongTicks) !== null,
          hasChords: chordClips(selectedClips).length > 0,
          canCreateGroup: canCreateGroupNow,
          onCreateGroup: () => selSpan && makeGroup('Verse', selSpan.start, selSpan.end, true),
          onInvert: invertChords,
          onOctave: shiftOctaves,
          onSmooth: smoothen,
          onScale: scaleSelected,
          onDuplicate: duplicateSelected,
          onClear: clearSelected,
          onDelete: removeSelected,
        }}
        onUseStarter={(prog, parts) => takeProgression(prog, parts, outsideTargetHasChords)}
        onBeforePreview={() => isPlaying && pause()}
        onOpenBrowser={() => setBrowsing(true)}
        onAddChord={newChord}
      />

      {browsing && (
        <ProgressionBrowser
          tonic={tonic}
          groove={groove}
          bpm={bpm}
          multiSection={outsideTargetHasChords}
          onUse={(prog, parts, keepBpm) => {
            takeProgression(prog, parts, keepBpm)
            closeBrowser()
          }}
          onBeforePreview={() => isPlaying && pause()}
          onClose={closeBrowser}
        />
      )}

      {groupMenuAt && (
        <ChordMenu
          x={groupMenuAt.x}
          y={groupMenuAt.y}
          title={groupMenuAt.group.name}
          groups={groupMenuGroups(groupMenuAt.group)}
          onClose={() => setGroupMenuAt(null)}
        />
      )}

      {createGroupMenuAt && (
        <ChordMenu
          x={createGroupMenuAt.x}
          y={createGroupMenuAt.y}
          title="Create group"
          groups={createGroupMenuGroups(createGroupMenuAt.start, createGroupMenuAt.end)}
          onClose={() => setCreateGroupMenuAt(null)}
        />
      )}

      {groupColorAt && groups.find((g) => g.id === groupColorAt.id) && (
        <ColorMenu
          x={groupColorAt.x}
          y={groupColorAt.y}
          title={groups.find((g) => g.id === groupColorAt.id)!.name}
          color={groups.find((g) => g.id === groupColorAt.id)!.color}
          onPick={(color) => song.commit((s) => setGroupColor(s, groupColorAt.id, color))}
          onLiveStart={song.beginGesture}
          onLive={(color) => song.updateGesture((s) => setGroupColor(s, groupColorAt.id, color))}
          onClose={() => setGroupColorAt(null)}
        />
      )}

      {instMenuAt && (
        <ChordMenu
          x={instMenuAt.x}
          y={instMenuAt.y}
          title={instMenuAt.kind === 'bass' ? 'Bass clip' : 'Drums clip'}
          groups={instMenuGroups(instMenuAt.kind, instMenuAt.id, instMenuAt.atTick)}
          onClose={() => setInstMenuAt(null)}
        />
      )}

      {spaceMenu && (
        <ChordMenu x={spaceMenu.x} y={spaceMenu.y} title="Empty space" groups={spaceMenuGroups(spaceMenu.ticks)} onClose={() => setSpaceMenu(null)} />
      )}

      {menuAt && selectedClips.length > 0 && (
        <ChordMenu x={menuAt.x} y={menuAt.y} title={menuTitle} groups={chordMenuGroups()} onClose={() => setMenuAt(null)} />
      )}

      {drag && (
        <div
          className={isOverTrack ? 'drag-ghost over' : 'drag-ghost'}
          style={{ left: drag.x, top: drag.y, '--hue': dragHue === undefined ? undefined : (dragHue * 360) / 7 } as CSSProperties}
          data-diatonic={dragHue === undefined ? 'no' : 'yes'}
        >
          <span className="ghost-symbol">
            {drag.copy && drag.held.existing && <span aria-hidden>+ </span>}
            {heldName(drag.held)}
          </span>
          {dropLabel && <span className="ghost-label">{dropLabel}</span>}
        </div>
      )}
    </main>
  )
}

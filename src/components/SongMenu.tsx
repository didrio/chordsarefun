import { useEffect, useRef } from 'react'
import { keyName } from '../music/theory'
import type { Home, RankedHome } from '../music/home'
import { sigLabel, type TimeSignature } from '../music/timeline'
import { KeyPanel } from './KeyPanel'
import { MetronomeIcon } from './Icons'
import { TempoInput } from './OptionsMenu'
import { TimeSignatureControl } from './TimeSignatureControl'
import { useDropdown } from './useDropdown'

type Props = {
  home: Home
  /** A home the chords fit clearly better, if any (a dot on the trigger). */
  suggestion: Home | null
  /** Keys detected from the chords, best first (keyCandidates); empty with no chords. */
  detected: RankedHome[]
  onChange: (home: Home) => void
  onDetect: (home: Home) => void
  bpm: number
  onBpm: (bpm: number) => void
  sig: TimeSignature
  onSig: (sig: TimeSignature) => void
  metronomeOn: boolean
  onMetronome: () => void
  metronomeVolume: number
  onMetronomeVolume: (volume: number) => void
}

/**
 * Song-wide settings behind one LCD-style readout ("D minor · 118 BPM · 4/4"):
 * Key & mood on the left, tempo, time signature and metronome volume on the right.
 * Per-section length and timeline snap grid live on the stage strip above the track.
 */
export function SongMenu({
  home,
  suggestion,
  detected,
  onChange,
  onDetect,
  bpm,
  onBpm,
  sig,
  onSig,
  metronomeOn,
  onMetronome,
  metronomeVolume,
  onMetronomeVolume,
}: Props) {
  const { open, setOpen, rootRef } = useDropdown()
  const panelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) panelRef.current?.querySelector<HTMLElement>('.home-moods [aria-selected="true"]')?.focus()
  }, [open])

  const key = keyName(home.tonic, home.mode)
  return (
    <div className="dropdown song-menu" ref={rootRef}>
      <button
        className="dropdown-trigger song-lcd-trigger"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Song settings: ${key}, ${bpm} BPM, ${sigLabel(sig)}`}
        title={`Key, tempo, time signature and metronome volume. ${home.tonic} is home: colors, numerals and "in key" are measured against it.`}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="trigger-value">
          <span className="trigger-key">{key}</span>
          <span className="trigger-sep" aria-hidden>
            {' · '}
          </span>
          <span className="trigger-bpm">{bpm} BPM</span>
          <span className="trigger-sep trigger-time" aria-hidden>
            {' · '}
          </span>
          <span className="trigger-time">{sigLabel(sig)}</span>
        </span>
        {suggestion && <span className="suggest-dot" aria-label="(suggestion available)" />}
        <span className="caret" aria-hidden>
          ▾
        </span>
      </button>
      {open && (
        <div className="dropdown-panel song-panel" role="dialog" aria-label="Song settings" ref={panelRef}>
          <div className="song-col song-col-key">
            <KeyPanel home={home} detected={detected} onChange={onChange} onDetect={onDetect} onDone={() => setOpen(false)} />
          </div>
          <div className="song-col song-col-rest">
            <div className="home-section-label">Tempo and time</div>
            <label className="field" title="Tempo in beats (quarter notes) per minute">
              Tempo
              <span className="tempo-field">
                <TempoInput bpm={bpm} onBpm={onBpm} />
                <span className="tempo-unit">BPM</span>
              </span>
            </label>
            <span className="field field-time">
              <TimeSignatureControl sig={sig} onChange={onSig} />
            </span>
            <div className="home-section-label">Metronome</div>
            <div className="field">
              <button
                className="toggle"
                aria-pressed={metronomeOn}
                aria-label="Metronome"
                onClick={onMetronome}
                title="Metronome (M)"
              >
                <MetronomeIcon />
                {metronomeOn ? 'On' : 'Off'}
              </button>
              <input
                type="range"
                className="volume"
                min={0}
                max={1}
                step={0.01}
                value={metronomeVolume}
                onChange={(e) => onMetronomeVolume(Number(e.target.value))}
                aria-label="Metronome volume"
                title="Metronome volume"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

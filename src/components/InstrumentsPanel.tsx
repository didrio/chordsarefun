import type { ReactNode } from 'react'
import { applyGroove, describeGroove, GROOVES, matchingGroove, type GrooveSettings } from '../music/grooves'
import { BASS_PATTERNS, CHORD_PATTERNS, DRUM_PATTERNS, type PatternInfo } from '../music/patterns'
import { GENRES } from '../music/progressions'
import { BASS_SOUNDS, CHORD_SOUNDS, chordSound, type Instrument } from '../music/sound'
import type { BassClip, DrumClip } from '../song'

export type SelectedInstClip =
  | { kind: 'bass'; clip: BassClip }
  | { kind: 'drums'; clip: DrumClip }

export type InstrumentsProps = {
  groove: GrooveSettings
  /** Selected Bass or Drum clip from the decoupled timeline lanes, if any. */
  selectedClip?: SelectedInstClip | null
  barTicks?: number
  onUpdateBassClip?: (id: string, patch: Partial<Pick<BassClip, 'sound' | 'pattern'>>) => void
  onUpdateDrumClip?: (id: string, patch: Partial<Pick<DrumClip, 'pattern'>>) => void
  onSplitClip?: () => void
  onDuplicateClip?: () => void
  onDeleteClip?: () => void
  onClearClipSelection?: () => void
  /** A discrete change (toggle, picker, preset): one undo step. */
  onChange: (groove: GrooveSettings) => void
  /** A slider is grabbed (pointer down or a key press): what follows until it's let go is one undo step. */
  onSlideStart: () => void
  /** A slider moved (part of the step onSlideStart began). */
  onSlide: (groove: GrooveSettings) => void
}

const find = <T extends { id: string }>(list: T[], id: string) => list.find((x) => x.id === id) ?? list[0]

/** A native select with the chosen option's description under it. */
function Picker({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: (PatternInfo | Instrument)[]
  onChange: (id: string) => void
}) {
  return (
    <div className="picker">
      <label>
        {label}
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <p className="menu-desc">{find(options, value).description}</p>
    </div>
  )
}

/**
 * A 0–1 slider whose drag is one undo step (like resizing a chord): grabbing it (pointer
 * down, or each key press) starts the step, every move updates it.
 */
function Slider({
  value,
  step = 0.01,
  onStart,
  onSlide,
  ...rest
}: {
  value: number
  step?: number
  onStart: () => void
  onSlide: (v: number) => void
  className?: string
  title?: string
  'aria-label'?: string
}) {
  return (
    <input
      type="range"
      min={0}
      max={1}
      step={step}
      value={value}
      onPointerDown={onStart}
      onKeyDown={onStart}
      onChange={(e) => onSlide(Number(e.target.value))}
      {...rest}
    />
  )
}

/** One part (like a DAW track header): on/off, volume, then its pickers. */
function Part(props: {
  name: string
  on: boolean
  volume: number
  onToggle: () => void
  onSlideStart: () => void
  onVolume: (v: number) => void
  children: ReactNode
}) {
  return (
    <div className={props.on ? 'part' : 'part off'}>
      <div className="part-head">
        <button className="toggle" aria-pressed={props.on} onClick={props.onToggle} title={`${props.name} on/off`}>
          {props.name}
        </button>
        <Slider
          className="volume"
          value={props.volume}
          onStart={props.onSlideStart}
          onSlide={props.onVolume}
          aria-label={`${props.name} volume`}
          title={`${props.name} volume`}
        />
      </div>
      <div className="part-pickers">{props.children}</div>
    </div>
  )
}

/** "Just chords" (plain held chords) isn't a genre's own, so it sits above the genre groups. */
const PLAIN = GROOVES.filter((g) => g.id === 'just')

/** Compact grouped preset picker: works right inside the Bottom Dock's tab bar without leaving Ideas/Notes. */
export function PresetSelect({
  groove,
  onChange,
  className = 'preset-select',
}: {
  groove: GrooveSettings
  onChange: (groove: GrooveSettings) => void
  className?: string
}) {
  const preset = matchingGroove(groove)
  return (
    <select
      className={className}
      aria-label="Instrument preset"
      title={preset ? describeGroove(preset) : 'Custom mix (you tweaked a part)'}
      value={preset?.id ?? 'custom'}
      onChange={(e) => {
        const next = GROOVES.find((g) => g.id === e.target.value)
        if (next) onChange(applyGroove(groove, next))
      }}
    >
      {!preset && (
        <option value="custom" disabled>
          Custom
        </option>
      )}
      {PLAIN.map((g) => (
        <option key={g.id} value={g.id}>
          {g.name}
        </option>
      ))}
      {GENRES.map((genre) => (
        <optgroup key={genre} label={genre}>
          {GROOVES.filter((g) => g.genre === genre && g.id !== 'just').map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  )
}

/**
 * The Instruments mixer inside the Bottom Dock's Instruments tab: three DAW strips
 * (Chords, Bass, Drums) and Swing. Presets set every part's sound, pattern, on/off,
 * volume and swing (never the tempo); any part can then be tweaked freely.
 */
export function InstrumentsBody({
  groove,
  selectedClip,
  barTicks = 1920,
  onUpdateBassClip,
  onUpdateDrumClip,
  onSplitClip,
  onDuplicateClip,
  onDeleteClip,
  onClearClipSelection,
  onChange,
  onSlideStart,
  onSlide,
}: InstrumentsProps) {
  const { chords, bass, drums } = groove
  const set = <K extends 'chords' | 'bass' | 'drums'>(part: K, patch: Partial<GrooveSettings[K]>) =>
    onChange({ ...groove, [part]: { ...groove[part], ...patch } })
  const slide = <K extends 'chords' | 'bass' | 'drums'>(part: K, patch: Partial<GrooveSettings[K]>) =>
    onSlide({ ...groove, [part]: { ...groove[part], ...patch } })

  const clipBarsLabel = (c: { start: number; length: number }) => {
    const s = Math.round(c.start / barTicks) + 1
    const e = Math.round((c.start + c.length) / barTicks)
    return e > s ? `bars ${s}–${e}` : `bar ${s}`
  }

  return (
    <div className="instruments-dock">
      {selectedClip ? (
        <div className={`inst-clip-editor inst-clip-editor-${selectedClip.kind}`}>
          <div className="inst-clip-editor-head">
            <strong>
              {selectedClip.kind === 'bass' ? 'Bass clip' : 'Drums clip'} ({clipBarsLabel(selectedClip.clip)})
            </strong>
            <span className="inst-clip-editor-actions">
              {onSplitClip && (
                <button className="small" onClick={onSplitClip} title="Split this clip in half">
                  Split
                </button>
              )}
              {onDuplicateClip && (
                <button className="small" onClick={onDuplicateClip} title="Duplicate right after">
                  Duplicate
                </button>
              )}
              {onDeleteClip && (
                <button className="small danger" onClick={onDeleteClip} title="Delete clip (leaves silence)">
                  Delete
                </button>
              )}
              {onClearClipSelection && (
                <button className="small ghost" onClick={onClearClipSelection} title="Back to song mix">
                  Done
                </button>
              )}
            </span>
          </div>
          <div className="inst-clip-editor-fields">
            {selectedClip.kind === 'bass' ? (
              <>
                <Picker
                  label="Clip sound"
                  value={selectedClip.clip.sound}
                  options={BASS_SOUNDS}
                  onChange={(sound) => onUpdateBassClip?.(selectedClip.clip.id, { sound })}
                />
                <Picker
                  label="Clip pattern"
                  value={selectedClip.clip.pattern}
                  options={BASS_PATTERNS}
                  onChange={(pattern) => onUpdateBassClip?.(selectedClip.clip.id, { pattern })}
                />
              </>
            ) : (
              <Picker
                label="Clip pattern"
                value={selectedClip.clip.pattern}
                options={DRUM_PATTERNS}
                onChange={(pattern) => onUpdateDrumClip?.(selectedClip.clip.id, { pattern })}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="instruments-dock-head">
          <span className="instruments-dock-title">Instruments</span>
          <span className="muted">Master mix for chords, bass and drums — toggle Bass &amp; Drums tracks above to arrange separate clips</span>
        </div>
      )}
      <div className="mixer">
        <Part
          name="Chords"
          on={chords.on}
          volume={chords.volume}
          onToggle={() => set('chords', { on: !chords.on })}
          onSlideStart={onSlideStart}
          onVolume={(volume) => slide('chords', { volume })}
        >
          <Picker
            label="Sound"
            value={chords.sound}
            options={CHORD_SOUNDS}
            onChange={(sound) => set('chords', { sound, brightness: chordSound(sound).brightness ?? chords.brightness })}
          />
          <Picker label="Pattern" value={chords.pattern} options={CHORD_PATTERNS} onChange={(pattern) => set('chords', { pattern })} />
          <label className="slider-row">
            Brightness
            <span className="muted">dark</span>
            <Slider value={chords.brightness} onStart={onSlideStart} onSlide={(brightness) => slide('chords', { brightness })} />
            <span className="muted">bright</span>
          </label>
        </Part>
        <Part
          name="Bass"
          on={bass.on}
          volume={bass.volume}
          onToggle={() => set('bass', { on: !bass.on })}
          onSlideStart={onSlideStart}
          onVolume={(volume) => slide('bass', { volume })}
        >
          <Picker label="Sound" value={bass.sound} options={BASS_SOUNDS} onChange={(sound) => set('bass', { sound })} />
          <Picker label="Pattern" value={bass.pattern} options={BASS_PATTERNS} onChange={(pattern) => set('bass', { pattern })} />
        </Part>
        <Part
          name="Drums"
          on={drums.on}
          volume={drums.volume}
          onToggle={() => set('drums', { on: !drums.on })}
          onSlideStart={onSlideStart}
          onVolume={(volume) => slide('drums', { volume })}
        >
          <Picker label="Pattern" value={drums.pattern} options={DRUM_PATTERNS} onChange={(pattern) => set('drums', { pattern })} />
        </Part>
      </div>
      <label className="slider-row swing-row">
        Swing
        <span className="muted">straight</span>
        <Slider
          step={0.05}
          value={groove.swing}
          onStart={onSlideStart}
          onSlide={(swing) => onSlide({ ...groove, swing })}
          title="Pushes the in-between 8th notes late, for a shuffled, swung feel"
        />
        <span className="muted">swung</span>
      </label>
    </div>
  )
}

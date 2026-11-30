import { useRef, useState } from 'react'
import { COPY_KEY, FREE_KEY, NUDGE_KEY } from '../platform'
import { install, installHint, isAppleMobile, isInstalled, usePwa } from '../pwa'
import { HelpIcon } from './Icons'
import { Modal } from './Modal'

/** [what you do, what happens] rows, grouped. Keep in sync with shortcuts.ts and AGENTS.md. */
const KEYS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Play',
    rows: [
      ['Space', 'Play / pause the timeline'],
      ['Shift + Space', 'Stop and go back to the start (or loop start)'],
      ['L · M', 'Loop on / off · Metronome on / off'],
      ['Shift + drag ruler', 'Set a loop bracket over any bar range'],
      ['← →', 'Move the playhead one grid step (or step to the previous / next chord)'],
    ],
  },
  {
    title: 'Select',
    rows: [
      ['Click', 'Select a chord and open it in the dock below'],
      ['Double-click chord name', 'Type any chord right in place (Am7, C E G, bVII)'],
      ['Shift + click', 'Select everything from the last chord to this one'],
      ['⌘ / Ctrl + click', 'Add or remove one chord from the selection'],
      ['⌘ / Ctrl + A', 'Select all chords'],
      ['Drag across empty space', 'Select every chord it touches (Shift or ⌘ / Ctrl adds to the selection)'],
      ['Tab · ← → · Enter', 'From the keyboard: Tab to the track, ← → to move, Enter to select'],
      ['Shift + F10', 'Actions menu on the focused chord or part'],
      ['Right-click · ⋯', 'Chord actions: ideas, variations, inversion, octave, double/half length, duplicate, clear, delete'],
      ['Right-click empty space', 'Extend previous chord over the gap, or add a blank spot there'],
      ['Esc', 'Deselect'],
    ],
  },
  {
    title: 'Edit & Voicing',
    rows: [
      ['Delete / Backspace', 'Remove the selected chords'],
      ['⌘ / Ctrl + D', 'Duplicate the selected chords right after them'],
      [`${NUDGE_KEY} + ← →`, 'Move the selected chords one grid step (into empty space only)'],
      ['↑ ↓ · Drag Voicing ↕', 'Next / previous inversion (selected chords, or all)'],
      ['Shift + ↑ ↓', 'Octave up / down (selected chords, or all)'],
      ['⌘ / Ctrl + Z · ⇧⌘Z', 'Undo · Redo'],
    ],
  },
  {
    title: 'Groups & Tracks',
    rows: [
      ['Drag timeline → Right-click', 'Highlight any chords and/or empty space, then Create group (Verse, Chorus, Bridge…)'],
      ['Drag group header', 'Move the group and all chords inside it (hold copy key to duplicate independently)'],
      ['Double-click group header', 'Loop just that group on the ruler'],
      ['Zoom bar · ⌘/Ctrl + wheel', 'Drag overview edges to zoom in/out, drag middle to pan across the full song'],
      ['Bass & Drums toggle', 'Reveal separate Bass and Drums clip lanes to arrange beats, basslines & dropouts'],
    ],
  },
  {
    title: 'While dragging',
    rows: [
      [COPY_KEY, 'Copy instead of move'],
      [FREE_KEY, 'Ignore the grid (also when resizing or scrubbing)'],
      ['Esc', 'Cancel the drag'],
    ],
  },
]

/**
 * The (?) help button in the top bar: opens a clean, scrollable modal with how it works and
 * every shortcut. Dismisses cleanly with Esc, backdrop click, or ×.
 */
export function HelpTip() {
  const [open, setOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  const close = () => {
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <>
      <button
        ref={triggerRef}
        className="icon ghost help-trigger"
        aria-label="How it works and keyboard shortcuts"
        aria-haspopup="dialog"
        aria-expanded={open}
        title="How it works & shortcuts"
        onClick={() => setOpen(true)}
      >
        <HelpIcon />
      </button>
      {open && (
        <Modal className="help-modal" labelledBy="help-modal-title" dialogRef={dialogRef} initialFocus={closeRef} onClose={close}>
          <header className="help-modal-head">
            <div className="help-modal-brand">
              <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="20" height="20" />
              <h2 id="help-modal-title">chords are fun</h2>
              <span className="muted">chord progression &amp; songwriting studio</span>
            </div>
            <button ref={closeRef} className="session-close" aria-label="Close" title="Close (Esc)" onClick={close}>
              ×
            </button>
          </header>
          <div className="help-modal-body">
            <div>
              <h3>How it works</h3>
              <ol>
                <li>
                  <b>Pick a Key &amp; Tempo</b> in the center bar: a home note and mood. Chords are colored by how they fit,
                  and anything outside the key is explained in plain words, never forbidden.
                </li>
                <li>
                  <b>Start fast.</b> Load one of the <b>Quick Starters</b>, open <b>Progressions</b> (180+ curated grooves),
                  roll the <b>Random</b> dice, or press <b>+ Add chord</b> / double-click empty space.
                </li>
                <li>
                  <b>Shape each chord</b> in the dock below: audition <b>Ideas</b> in context, explore <b>Variations</b>,
                  sculpt notes &amp; slash bass on the <b>Notes &amp; Shape</b> keyboard, or type any chord name, note list,
                  or numeral.
                </li>
                <li>
                  <b>Voice it.</b> Toggle <b>Voicing</b> to unfold the voice-leading piano roll right beneath your chords.
                  Drag a chord&apos;s notes up/down to invert live, or click <b>Smooth voicing</b>.
                </li>
                <li>
                  <b>Dial in Instruments</b> on the dock&apos;s <b>Instruments</b> tab (or swap presets right from its tab
                  pill). Each section keeps its own sounds and groove.
                </li>
                <li>
                  <b>Grow into a song.</b> Click <b>+ Section</b> when you&apos;re ready for a Chorus, Verse, or Bridge.
                  Toggle <b>Section | Song</b> (or press <b>S</b>) to zoom between one progression and the whole song—one
                  timeline, one playhead, and <b>Space</b> always plays what you&apos;re looking at.
                </li>
                <li>
                  <b>Save, Export &amp; Share.</b> Everything autosaves to your browser. Click the session name (top left)
                  for folders, favorites, previews, and backups; <b>Export</b> bounces 24-bit WAV or MIDI; <b>Share</b>{' '}
                  creates a private song link.
                </li>
              </ol>
            </div>
            <div>
              <h3>Shortcuts</h3>
              {KEYS.map((g) => (
                <section key={g.title}>
                  <h4>{g.title}</h4>
                  <dl>
                    {g.rows.map(([k, v]) => (
                      <div key={k + v}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
          </div>
          <footer className="help-modal-foot">
            <InstallLine />
            <br />
            Your sessions stay in this browser: no account, no cookies, nothing uploaded. Back up now and then (Sessions →
            Back up all sessions).{' '}
            <a href="./licenses.txt" target="_blank" rel="noreferrer">
              Open-source licenses
            </a>
          </footer>
        </Modal>
      )}
    </>
  )
}

/** The help footer's word on offline and installing (T33): what this browser can do, in its own terms. */
function InstallLine() {
  const { canInstall } = usePwa()
  switch (installHint(isInstalled(), canInstall, isAppleMobile())) {
    case 'installed':
      return <>Works offline: this is the installed app.</>
    case 'prompt':
      return (
        <>
          Works offline once loaded, and installs like an app:{' '}
          <button className="small" onClick={() => void install()}>
            Install app
          </button>
        </>
      )
    case 'ios':
      return <>Works offline once loaded. To install it: Share → Add to Home Screen.</>
    case 'menu':
      return (
        <>
          Works offline once loaded. To install it like an app: the install icon in Chrome&apos;s or Edge&apos;s address bar,
          or File → Add to Dock in Safari.
        </>
      )
  }
}

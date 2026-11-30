import type { ReactNode } from 'react'

/** Small stroke/fill icons for the timeline's side buttons (all 18px, currentColor). */
const Svg = ({ children }: { children: ReactNode }) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 18 18"
    aria-hidden
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {children}
  </svg>
)

export const PlayIcon = () => (
  <Svg>
    <path d="M5 3.2v11.6L14.5 9z" fill="currentColor" />
  </Svg>
)
export const PauseIcon = () => (
  <Svg>
    <path d="M6 3.5v11M12 3.5v11" strokeWidth="2.6" />
  </Svg>
)
export const StopIcon = () => (
  <Svg>
    <rect x="4" y="4" width="10" height="10" rx="1.5" fill="currentColor" />
  </Svg>
)
export const LoopIcon = () => (
  <Svg>
    <path d="M3 8.5V8a3 3 0 0 1 3-3h8.5M12 2.5 14.5 5 12 7.5M15 9.5V10a3 3 0 0 1-3 3H3.5M6 15.5 3.5 13 6 10.5" />
  </Svg>
)
export const PlusIcon = () => (
  <Svg>
    <path d="M9 3.5v11M3.5 9h11" />
  </Svg>
)
export const UndoIcon = () => (
  <Svg>
    <path d="M6.5 3.5 3 7l3.5 3.5M3.5 7H11a3.5 3.5 0 0 1 0 7H8" />
  </Svg>
)
/** Share: a box with an arrow leaving it (the usual "send this somewhere" sign). */
export const ShareIcon = () => (
  <Svg>
    <path d="M9 11V2.5M6 5.5l3-3 3 3M6.5 8H4.5v7.5h9V8h-2" />
  </Svg>
)
export const RedoIcon = () => (
  <Svg>
    <path d="M11.5 3.5 15 7l-3.5 3.5M14.5 7H7a3.5 3.5 0 0 0 0 7h3" />
  </Svg>
)

/** A simple metronome glyph (pyramid body and pendulum). */
export function MetronomeIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
      <path d="M5.5 1.5h5l3 13h-11z" />
      <path d="M8 11 12 3.5" strokeLinecap="round" />
      <path d="M3.6 10.5h8.8" />
    </svg>
  )
}

/** Piano roll / notes icon for the Voicing toggle. */
export const VoicingIcon = () => (
  <Svg>
    <rect x="2.5" y="4" width="5" height="2.4" rx="1" fill="currentColor" stroke="none" />
    <rect x="9.5" y="7.8" width="6" height="2.4" rx="1" fill="currentColor" stroke="none" />
    <rect x="4" y="11.6" width="6.5" height="2.4" rx="1" fill="currentColor" stroke="none" />
    <path d="M7.5 5.2 9.5 9M10.5 12.8l2-3.5" strokeWidth="1.1" opacity="0.6" />
  </Svg>
)

/** Sliders / mixer icon for Instruments. */
export const SlidersIcon = () => (
  <Svg>
    <path d="M4.5 3.5v11M9 3.5v11M13.5 3.5v11" strokeWidth="1.4" opacity="0.6" />
    <circle cx="4.5" cy="7" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="9" cy="11.5" r="1.8" fill="currentColor" stroke="none" />
    <circle cx="13.5" cy="6" r="1.8" fill="currentColor" stroke="none" />
  </Svg>
)

/** Clean question mark icon for Help. */
export const HelpIcon = () => (
  <Svg>
    <path d="M6.8 6.8a2.2 2.2 0 1 1 3.5 1.8c-.8.5-1.3 1-1.3 1.9v.5" />
    <circle cx="9" cy="13.8" r="0.9" fill="currentColor" stroke="none" />
  </Svg>
)

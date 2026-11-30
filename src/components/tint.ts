import type { CSSProperties } from 'react'

/** A section's color as a `--tint` (gray for unnamed and other sections from before colors): chips, song blocks, the drag ghost. */
export const tint = (color: string | null) => ({ '--tint': color ?? 'var(--muted)' }) as CSSProperties

# AGENTS.md

Context for AI agents (and humans) working on this repo. **Keep it current**: when a
behavior, decision, or file layout changes, update the matching section here in the
same change.

## What we're building

A browser app that helps musicians come up with chord progressions. It must be
**equally intuitive for people who know no music theory and can't read sheet music**
(e.g. producers who play keys by ear in Ableton) and for people who do. Theory is
there to help, never required: always show the plain chord name and the actual notes,
and treat roman numerals / theory labels as extra info, never the only info.

It's also a **brainstorming tool**: guided by default (ideas for each spot, progression library,
variations that fit the key), free when you want (any chord, any note, inversions).
Going outside the key is information, never an error: the app says what a chord is
and how it's used, in plain words.

The feel is **a single DAW track** (Ableton-like): clips, a grid, a playhead, a
transport, keyboard shortcuts, multi-select. Where there's a DAW convention, follow it
unless it conflicts with the fixed-length model below.

Static site only: no backend, no accounts. State is saved in the browser's
localStorage, as sessions (see Sessions). Hosted on Cloudflare (Workers static assets:
`wrangler.jsonc` serves `dist`; Workers Builds runs `npm run build` then `npx wrangler deploy`
on every push to `main`). GitHub Actions only checks: `.github/workflows/ci.yml` runs
`npm run check` on pushes to `main` and on pull requests. (GitHub Pages was never enabled;
its deploy job was removed.)

## Working with the owner

- The owner is a fullstack (React) developer and long-time Ableton/keyboard producer
  with little formal theory. Explain things with DAW analogies, not theory jargon.
- They describe what they want and explicitly invite pushback: give an honest opinion,
  propose a simpler/more consistent model when there is one, then build it and say
  clearly where you deviated from their ask.
- Intuitive and predictable beats clever. Prefer one consistent rule over several
  position-dependent behaviors, and make every drag/edit explain its result before it
  happens.
- Layouts must not jump: panels keep their size and position as content changes
  (fixed heights, anchored controls, rows that hide/show in place, paging instead of
  long lists). Similar views (e.g. a chord vs an empty clip) share one layout.
- Verify UI changes in a real browser before calling them done (see Verifying).

## How work flows: tickets and sessions

Work is planned in **`TICKETS.md`**, an ordered, living backlog (T1, T2, …), and done **one ticket per session**:

1. **`/start T5`** (or `/start` to get a recommendation): read `TICKETS.md`, then only the files the ticket
   points to, and work toward its **Done when** checklist.
2. **`/ticket …`** at any point captures new ideas or scope creep as tickets instead of growing the current one.
3. **`/wrap`**: `npm run check`, a quick look at changed UI, `AGENTS.md` kept current, `TICKETS.md` updated
   (outcomes, handoff notes, new tickets, the **Next:** pick with recommended model, effort and plan mode), then
   commit and push. **Pushing `main` deploys the live site**; the owner typing `/wrap` is the go-ahead for that.
   The owner then runs `/clear` and starts the next session.

Whoever wraps a session has the most context, so they write the handoff. That keeps every new session small,
focused and cheap. The playbooks are plain Markdown in `.claude/skills/<name>/SKILL.md` (`start`, `wrap`,
`ticket`): without slash commands, follow them when asked to start or wrap. Keep the owner oriented throughout:
say what's done, and suggest the next step or command.

## The paradigm: Home, palette, chord

Everything is organized around one **Home** (key + mood), in three layers:

- **Song**: Home and Instruments, the context everything is measured against.
- **Palette**: chord options around home (the inspector's Ideas and Flavors, the
  progression library).
- **Chord**: one chord up close (the inspector).

**Home is context, not content: nothing on the track changes unless you ask.** Every
chord anywhere (track, ideas, flavors, inspector, progression browser) uses the same
colors, fit dots and plain-language reasons, always relative to Home.

## Explaining theory

- Plain words first, theory term second, as extra info ("Borrowed from C minor ...
  Theory: borrowed chord (modal interchange)").
- Descriptive, never judgmental: "outside the key", "clashing", not "wrong".
- **"Out of key" and "dissonant" are separate questions** (`analysis.ts`): fit is how
  a chord relates to the key; tension is half-step rubs inside the chord. A chord can be
  outside the key and smooth, or in key and clashing.

## Core model: the workspace

- **A session is a song** (`src/song.ts`, T23): one or more **sections** (a progression with a label: Intro,
  Verse, Chorus…; `Section = { id, name, clips, bars, groove }`) and, from T24, an **arrangement** (`Block[]`,
  `{ id, section }`: where sections play in the song; two blocks of one section are the same music). **Shared
  song-wide**: key (tonic + mood), tempo, time signature (the "C minor · 120 BPM · 4/4" button is the song's).
  **Per section**: chords, length (bars), instruments. A session from before songs is one unnamed section (id
  `main`, shown as "Progression") with nothing arranged: exactly the app as it was.
- **One section is edited at a time, as a `Track`**: `sectionTrack(song, id)` is the section seen with the song's
  shared settings, `withSectionTrack(song, id, track)` writes it back (shared fields → song, the rest → section;
  other sections keep their objects; the same song back when nothing changed). So `planDrop`, `progressionTrack`
  and every chord edit work on a Track and never know about songs. Song-wide changes (key, meter, moving every
  chord to a new key) are song functions (`rescaleSong`, `mapSongChords`).
- **One workspace**: a single horizontal track = the chord progression of the section being edited.
- **Fixed length** in bars of a chosen time signature (1, 2, 4 or 8 bars). Playback
  time depends only on bars, time signature and BPM, **never on how many chords there
  are**. Adding chords subdivides the same span; it never makes the track longer.
- Each chord is a **clip** (`{ id, chord, start, length }`). Clips never overlap and
  never extend past the track. Gaps (silence) are allowed. `chord: null` is an **empty
  clip**: a silent placeholder waiting for a chord (see Empty clips); analysis, home
  detection and playback skip it (`chordClips`).
- A **chord is a description, not raw notes** (`src/music/chord.ts`):
  `{ root, type, add, omit, inversion, bass? }`. Notes, name ("Cmaj7(no 5)/E") and voicing are
  derived. `type` is one of `CHORD_TYPES`; `fromIntervals` keeps it canonical (adding
  B♭ to C gives C7, not "C add ♭7"). Voicing = close position from the root in octave 3,
  then `inversion`: k = q whole octaves + r rotations (lowest note up an octave), so
  inversion ± note count is always exactly an octave, even for chords wider than an
  octave. Kept within MIDI 36–88. Every name `chordName` produces parses back (`parseChord`).
- **Inversion and bass note are separate.** `inversion` only shapes the chords part's
  voicing (which note is on the bottom of the hands); it never changes the name or the
  bass. `bass` (absent = root) is a deliberate slash chord: "C/E" only when a bass is
  set (`withBass`). The Bass part plays `bass ?? root`; when the Bass part is off, a
  slash chord's bass note is played by the chords part as one low note under the
  voicing (`chordPartVoicing`), so a slash chord is always heard. A slash bass outside
  the chord (the G of F/G) counts as part of the sound for fit and home detection
  (`soundingNotes`). `bassNote` = the bass; `lowestNote` = the voicing's bottom note.
- Times are integer **ticks**, `TICKS_PER_BEAT = 480` per **quarter note** (MIDI PPQ),
  to avoid float drift and map straight to MIDI. BPM is always quarter notes per minute.

## Behavior

### Adding chords

- **The palette (7 in-key chords), the Spice row and the Triads/7ths/9ths toggle were
  removed**: the inspector's Ideas and Flavors tabs cover chord ideas now. The 1–7
  shortcuts went with them. Chords get on the track via the progression browser, double-click
  empty clips + Ideas / typing a chord in the inspector, copy-drag of clips and ⌘D.
  The palette's code (`Palette.tsx`, `SpiceRow`, `diatonicChords`, `addChord`/`dropChord`,
  its CSS) was deleted in T4; it's in git history before that commit if it's ever wanted.
  `spiceChords` stays: it feeds the "Add color" ideas.
- Ideas use triads (the size toggle is gone; `flavor` is a constant in `App.tsx`).
- Previews of a **new** chord (an idea, a typed chord, a picked root) are played in the octave
  it would be placed in (`fitOctave`: nearest the chords on the track, around C4 on an empty
  track), so you hear it in the register you're working in. Chords already on the track
  (clicking them, ▶, flavor/bass/inversion edits) play their real voicing.
- Previews (clicking a chord anywhere) play it as the track would: the chord on the
  chord instrument plus its bass note on the bass instrument when the Bass part is on.
- **Every preview replaces the one still running** (a chord preview cuts off the rest of a
  progression or in-place preview: `previewChord` calls `stopPreview`), and pressing Play
  stops a running preview so it never plays over the track.
- The drop rules (`planDrop`) still accept a *new* chord dragged in (`held.existing`
  false: insert or replace), but nothing in the UI starts one since the palette went.

### Chord inspector, notes lane, progressions

- The **details panel** (like Ableton's detail view) is **always there**, under Voicing and Instruments
  (the owner's choice: it stays there), at a fixed height (25rem on desktop). It has no X
  (`panelOpen` is retired; its key stays in `SESSION_KEYS` for cleanup). It shows the **inspected
  clip**: the last clip selected on its own. Selecting a clip, adding one (double-click, + New, copy)
  or stepping with ←/→ switches it; clicking elsewhere or Esc only deselects (so nothing jumps). With
  no chord inspected, an empty track, or several clips selected, **the same frame shows an empty state**
  (`p.details-hint` in `App.tsx`, dashed): "Click a chord to hear it and see ideas for that spot" ("Tap" on
  touch screens, `TAP`), what a selection can do (drag, copy-drag, duplicate, inversion, delete), or
  "Chord details show up here once there's a chord on the track". The group voicing buttons are in
  Voicing. The inspected clip gets a dashed outline on the track while it isn't selected.
- Inspector (`ChordInspector.tsx`): **one layout for chords and empty clips**: a header
  strip, then three tabs. The panel is **always the same height** (25rem on desktop):
  the tab content scrolls inside it.
  - **Header** (always visible): ▶, name ("Pick a chord" for an empty one), roman, notes
    (+ "bass E"), and **one line** under the name: the fit badge, a tension badge only
    when it bites, and the plain explanation (`analysis.fit.detail`, truncated, full text
    on hover and in Notes); for an empty clip, where it sits ("After F, at the end…").
    On the right: **↺ Back to Cm** (only once the chord changed since it was selected: the
    inspector remembers the chord it opened with and puts it back, one undo step), **Type a
    chord** (its reading shows in a popover under the box, so the header never changes
    height) and **⋯**, which opens the chord menu (`ChordMenu`, same rows as right-click;
    Clear chord lives there, not next to anything that closes).
  - Tabs, in this order: **Ideas for this spot** (the songwriter's question, so first) |
    **Variations of {root}** (disabled on an empty clip: no root yet) | **Notes**.
    The spot's context ("Between C and Am.") sits at the right end of the tab bar.
  - **The tab is sticky**: it stays on whatever you used last (saved per session, default
    Ideas), like a DAW's device view. An empty clip on Variations shows Ideas; Clear chord
    on Variations switches the saved tab to Ideas.
  - **Ideas**: all four kinds side by side (Feel at home, Build tension, Flow smoothly,
    Add color; two columns under 900px), each with its short hint and up to 3 cards (name,
    numeral, plain why clamped to two lines, full text on hover). A kind with nothing to offer keeps its column ("Nothing obvious
    here."), so the layout never shifts.
  - **Variations** (code: flavors): other chords on the same root, under three fit headings (In key ·
    Common moves · Outside the key, with the fit dot). Each card shows the name and its
    **feel** in plain words (`ChordType.feel`: "Soft and dreamy"). Within each group the
    most expected come first (`flavors.ts`); the first 6 per group show (plus the current
    flavor wherever it ranks), "Show all N" reveals the rest.
  - **Clicking an idea or variation uses it and plays it in place** (T22): the chord before the
    spot, the card's chord, then the chord after (`inContext` in `suggest.ts`: empty spots skipped,
    nothing before at the start, the loop's first chord after the end of a looping track). Each
    chord sounds as long as in a progression preview (a bar, at most 1.5 s); ideas play in the
    track's octave (`fitOctave`), variations in the clip's own voicing. While the track plays you
    hear it in the loop instead (the preview is skipped). The tooltip spells the sequence out; undo
    restores. There's no separate ▶ on cards any more.
  - **Notes**: left, the Root picker (for an empty clip it sets a major chord)
    and the one-octave keyboard (lit = in the chord; note names outside the key in
    yellow, as a yellow pill on lit keys; each lit note's role (R, 3, b7…) small and
    gray above its name; click to add/remove, min 2 notes; on an empty clip, two clicked
    notes make the chord) with a one-line legend. Right, for chords: the **Bass note** row
    (chord tones as buttons, root first, plus "Other note…"; the slash-chord explanation shows
    only when a slash bass is set), the **Shape** row (inversion "1st inversion (E on the
    bottom)" with ↓/↑ and octave ↓/↑ buttons; "the bass note stays C" is in the tooltips), and **Why
    it sounds like this**: fit badge, explanation, theory term, out-of-key notes, tension.
- **Type any chord** (`parse.ts`, `readChordInput`) is forgiving and shows how it reads
  the text while typing ("→ C#m7 (C# E G# B)", "Those notes make C", "bVII in C major
  is Bb"); Enter sets it. It reads chord names in any common spelling (CM7, CΔ, C^7,
  Cmin7, C-7, Cdom7, Cm7-5, C7(b9), C7+5, Cø, Co7, "c sharp minor 7", "E flat major",
  "C over E", alterations Tonal lacks like Cmaj7b5 or C7sus2), note lists ("C E G",
  "c-e-g", "ceg": every note tried as root, first note wins ties, typed order kept as
  the voicing), and roman numerals in the home ("IV", "ii7", "bVII", "V7/ii": plain
  numerals are degrees of the home scale, ♭/♯ ones are measured from the major scale).
  A slash always sets the bass, never an inversion. Typed chords and ideas are moved to
  the octave nearest the other chords (like dropped chords; `fitOctave`); the inversion
  you chose is kept.
- Notes lane (`NotesLane.tsx`, in the **Voicing** panel): a piano roll (**clicking a chord's notes selects that chord**,
  same modifiers as the track: Shift range, ⌘/Ctrl toggle; the lane is in `KEEPS_SELECTION`) on the
  track's time axis showing what the
  chords part plays for each clip (its voicing, plus a slash chord's low bass note when
  the Bass part is off; empty clips show nothing), out-of-key notes striped, lines from each note to the nearest note of
  the next chord. Individual notes are edited only in the inspector; the Voicing buttons
  adjust **whole chords**:
  - The Voicing panel's **header bar holds only Smooth voicing** (it works while collapsed); the rest of the bar is
    the collapse button, right up to it (T35: the owner removed the Inversion/Octave buttons and the scope label).
    Inversion and octave live in the chord menu and on the keys: ↓/↑ and Shift+↓/↑ (`shiftOctave` = inversion ±
    note count) act on the selection, or every chord when nothing is selected; they move together (if any can't,
    none do; announced with `voicingScope`). Clips have no buttons of their own.
  - "Smooth voicing" picks inversions so chords move least (`smoothVoicing`): the
    selection if 2+ clips are selected, else the whole track.
  - The lane fits the notes: 3 empty rows above the highest and below the lowest note.
    Rows keep a fixed height, so the lane grows and shrinks (one octave = compact,
    chords far apart = taller). Notes start after a small left gutter so they never
    cover the octave labels.
- **New chords land in the track's octave**: any chord added (dropped, typed, an idea, built
  on the keyboard) keeps its inversion and is shifted by whole octaves so its notes are
  centered nearest the average of all the other chords (`fitOctave`), in the drag preview
  too. With no other chords it centers around C4 (middle C), not C3.
  Existing chords are never re-voiced automatically (that's the Smooth voicing button).
- **The progression browser** (`ProgressionBrowser.tsx`, T19; opened by **Browse progressions** on the right of
  the main toolbar, or the empty track's "Start from a progression"): a modal window like the sessions window
  (`Modal.tsx`). ~180 progressions (no two with the same chords in the same mood; a test enforces it), curated
  most common first within each genre (`progressions.ts`), genres ordered most common first. Left: **All** + the
  9 genres with counts (chips on phones; the picked chip scrolls fully into view, also on open). Head: search (`searchProgressions`: every word must appear in the name,
  feel, chords in the current key, numerals or preset name; ♭/♯ read as b/#; within the chosen genre, with
  "Search all genres" when nothing matches) and **Hear with: Its instruments | Your instruments** (saved
  globally as `progressionHearWith`; "yours" = the open session's groove and BPM). Rows read plain words first:
  name and its "feel" ("Sweet '50s nostalgia"), the chords in the current tonic as colored chips, its sound on
  the right ("Motown soul · 112 BPM"), then the numerals (relative to the major scale, ♭VII etc.) and scale
  muted (plus the genre in the All view). **Clicking a row selects it and plays it** on a loop
  (`previewSession`, until ■; the sounding chip lights up, like hearing a session; it pauses the song first);
  ↑/↓ (from the search box too) move the selection and keep playing if something was playing. The footer
  (always there; buttons disabled until a row is selected) takes what you like, each one undo step
  (`progressionTrack`, through `songWithProgression`: always into the section being edited) that closes the
  window: **Use chords** (its chords, **an octave up**, around C4, root
  position, `progressionChords`, one chord per bar repeated while it fits or shared evenly on shorter tracks,
  on your length and meter, in its scale; your instruments and tempo stay), **Use instruments** (its preset +
  its tempo; your chords stay), **Use both** (the primary button; also Enter and double-clicking a row). Its
  tempo becomes the song's; its scale becomes the song's mood **only when no other section has chords** (the
  key is shared, and the other sections were written in it). Random acts on the edited section the same way. Taking
  chords returns the playhead to the start and, if playing, playback continues from there (the seek happens
  when the new clips are scheduled). Previews stop on close, on use, on Play and on opening a session.
- **Every progression knows how it's meant to sound** (T18): a groove preset and a tempo (`groove`, `bpm` on
  `Progression`), chosen per progression so each genre spreads over several presets; never "Just chords" or the
  3/4 waltz, the tempo always inside the preset's range (tests enforce all three). `progressionMusic(prog, tonic,
  groove?, bpm?)` turns one into a `SessionMusic` (one bar per chord, 4/4) with its own preset and tempo, or the
  ones passed in ("Your instruments"), so it plays through `previewSession` like a stored session.
- **Rich dropdowns** (`useDropdown.ts`): custom popovers instead of native selects where
  options need descriptions (Key, time/length/grid, MIDI). Click outside / Esc closes; ↑/↓
  move; the app's shortcuts ignore keys inside `.dropdown`.
- Clips show a fit tag ("borrowed", "→ Dm",
  "outside", "clash") when not plainly in key.

### Empty clips and ideas (`suggest.ts`)

- **Wording: users never see the word "clip".** In the UI (labels, tooltips, the how-to)
  it's always "chord"; an empty one is a "spot" ("Pick a chord", "blank spot", "empty
  spot"). "Clip" is only our internal name in code and in this file.
- **+ Add chord** (tinted, labeled, in the transport row after Undo/Redo; also "Add a chord" on an
  empty track; `addNextEmptyClip`) adds an empty spot in the
  first gap on the track, never longer than a bar even if the gap is bigger. With no gap
  it goes at the end, taking up to half of (and shortening) the last chord. It ignores
  the playhead on purpose (unexpected results). It's selected right away. **+ New
  session** (in the sessions window) shares the tint (`button.tinted`).
- **An empty track says where to start**: "Start your progression" with **Start from a
  progression** (the one accent button; opens the progression browser) and **Add a chord**
  (+ New), plus "or double-click anywhere on the track". The buttons are passed into
  `Timeline` as `emptyState` and don't seek or add a spot when clicked. While the track is
  empty the Browse progressions trigger is highlighted too.
- **Double-click empty track space** to add an empty clip: the whole gap if it's a bar
  or less, else the part of the gap inside the clicked bar (`emptyClipSpan`). It's
  selected right away. Empty clips are dashed "?" clips: silent, resizable, movable,
  copyable, deletable; drop a chord on one to fill it.
- The panel for an empty clip shows **ideas for the spot** (Ideas tab) plus the "type a
  chord" box, and the keyboard in Notes (click notes; two or more make the chord via
  `chordFromNotes`).
- `suggestForSpot` looks at the nearest chords before/after (empty clips skipped),
  whether it's the start or the end, and (at the end of a looping track) the chord the
  loop returns to. Four groups, up to 3 ideas each, never repeating a chord or the
  chords beside the spot, each with a plain reason and a numeral read in context:
  - **Feel at home**: the home chord (strongest after a V; "starting/ending at home"),
    and its relative major/minor as a softer landing (a deceptive cadence after the V).
  - **Build tension**: the V of the next chord (or of the loop's first chord, or home:
    a half cadence at the end), the diminished chord a half step below it, the tritone
    sub (7ths/9ths ideas only), the sus4 V. If the plain V is already beside the spot, its
    7th is offered (C _ F → C7).
  - **Flow smoothly**: key chords sharing the most notes with both neighbors
    (diminished chords ranked last, chords sharing nothing left out); IV/V/vi on an
    empty track.
  - **Add color**: Spice chords (`spiceChords`), the ones that pull into or share notes
    with the next chord first.

### Selection (`src/selection.ts`)

- Click: select one clip (opens the inspector and plays it). It does **not** move the
  playhead: opening a chord to work on it shouldn't jump the song.
- Shift+click: range from the anchor (last plain/⌘-clicked clip) to the clicked one.
- ⌘/Ctrl+click: toggle one clip. ⌘A/Ctrl+A: select all. Esc: deselect.
- **Marquee** (T35): pressing on empty track space moves the playhead there (as before); dragging from it (past 4px)
  draws a band across the track and selects every chord it touches, live (Shift or ⌘/Ctrl: added to the selection).
  The track captures the pointer; double-click still adds a spot.
- Clicking anywhere non-interactive (anything but clips, controls, panels, the ruler)
  deselects. Ctrl+click's context menu is suppressed on clips.
- Delete/Backspace, or the × on any selected clip, removes all selected clips (× on
  an unselected clip removes just that one).
- **Chord menu** (`ChordMenu.tsx`, T21): right-click a chord (or long-press on touch) or the **⋯** on a selected
  chord opens a menu of *actions*, with shortcuts right-aligned: Ideas for this spot, Variations (open the details
  tab; one chord only) · Higher/Lower inversion (↑/↓), Octave up/down (⇧↑/⇧↓) · Duplicate (⌘D), Clear chord (keeps
  the spot), Delete (⌫). A right-click on an unselected chord selects it first, so the menu always acts on the
  selection; its title names it ("Cm", "3 chords"). Disabled rows say why in their tooltip. Esc, a click outside
  or the window resizing closes it (Esc doesn't also deselect; the app's shortcuts are off while it's open; it's
  in `KEEPS_SELECTION`). On a Mac, Ctrl+click still toggles the selection (`menuOnContext` ignores the
  contextmenu event it fires). T35 added **Double length / Half length** (`scaleClips`, see Resizing) after the
  octave rows, disabled with the reason when there's no room or a chord would get too short.
- **Right-click on empty track space** (T35) opens the same menu titled "Empty space" with **Fill space**
  (`fillSpace`): the chord before the gap stretches to the next chord (or the track end); with none before it, the
  chord after it stretches back to the gap's start; disabled with no chords. More rows can join it later. `ChordMenu` is presentational (the app builds the rows in `chordMenuGroups`), so the
  chord details can open the same menu. The ideas themselves are not in the menu: menus close after one pick,
  and trying ideas one after another is the core loop.

### Dragging (`useChordDrag` + `planDrop` / `planGroupDrop`)

One pointer-based drag system for clips (the rules also handle a new chord dragged in,
called "palette chord" below, though nothing in the UI starts one now), with a **live preview**:
the track renders the planned result (other clips slide out of the way) before
release. The dragged chip shows a plain-words label ("Swap C ⇄ Am", "Move C after Am",
"Move 3 chords after F", "Add Em before G", "Replace F with Em", "No room here",
"Release to cancel"), and affected clips get tags: ⇄ swap, ← / → shift, ⇤ squeeze,
↻ replace (`dropChanges`, `describeDrop`).

Drop target is decided by the **pointer position** (zones are fractions of the clip's
width, independent of the grid):

- **Outer ~30% of a clip** (each side): before/after that clip.
  - Moving existing clip(s): a **reorder** (`reorderClips`): the spots they left close
    up, clips in between slide over, every clip keeps its length, nothing outside that
    range moves. E.g. 1 2 3 4, drag 1 to the end of 3 → 2 3 1 4; to the start of 2 →
    unchanged.
  - Palette chord: an insert that makes room (below).
- **Middle of a clip**: swap chords (moving one clip) or replace the chord (palette).
  Groups have no middle zone: left half = before, right half = after.
- **Empty space**: place at the pointer (minus where you grabbed it), snapped. This is
  how you deliberately leave a gap.
- **Groups** (dragging any clip of a multi-selection) move as one block in track order;
  scattered selections are gathered into one block. In empty space the block must fit
  at full length or the drop is invalid.
- **Making room** (`insertClip`, empty-space drops and palette edge drops): only clips
  to the right move, in this order: (1) pushed right using up gaps, keeping lengths;
  (2) the dropped clip shrinks to one grid step; (3) right-hand clips are squeezed,
  last first, to one grid step. Near the track end the dropped clip first slides left
  within its gap. If nothing works the drop is invalid (red track border) and does
  nothing.
- A new palette chord gets the length of the gap it lands in (max 1 bar), or 1 bar
  at a clip boundary with no gap.
- **Copy-drag** (Option on Mac, Ctrl on Windows, as in Ableton; `platform.ts`): the
  originals stay and copies drop like palette chords of the same length (edges insert
  and make room, the middle replaces the chord; a group is one block that must fit at
  full length). The modifier can be pressed or released mid-drag; the label says
  "Copy F after Am" and the ghost shows "+". The copies end up selected.
- **⌘ (Mac) / Alt (Windows)** while dragging, resizing or scrubbing ignores the grid
  (Ableton's keys; it used to be Alt everywhere). Esc cancels a drag.

### Resizing

Drag a clip's edge. Neighbors in the direction of travel are trimmed; once at minimum
length (1/32 note) they're pushed; nothing leaves the track. A whole resize drag is
one undo step.

- **Several selected** (T35, `resizeClips`): dragging an edge of one of them moves that edge of every selected chord
  by the same amount (the grabbed one snaps; computed from the clips as they were when the drag began). A selected
  chord that's reached is pushed (it's being resized too); others are trimmed then pushed, as above. The shortest
  stops at the minimum; growth is cut short so nothing leaves the track. Grabbing an unselected chord's edge
  resizes it alone (and selects it).
- **Double / Half length** (T35, `scaleClips`, chord menu): as if that stretch of the progression played at half or
  double speed. Each selected chord's length is scaled, and so is the space *between two selected* chords; every
  chord after them slides by the difference, keeping its gaps, so chords that touched still touch (halving one
  chord pulls the rest in). Chords before never move. If the end runs past the track, gaps after the selection
  close up from the end; still too long, or a halved chord under the minimum: not allowed (the row is disabled).
  The track never gets longer (fixed length).

### Duplicate and nudge from the keyboard (T3)

- **⌘D / Ctrl+D** duplicates the selection (`planDuplicate`): exactly a copy-drag dropped
  on the right edge of the last selected chord. One chord inserts right after itself and
  makes room (`insertClip`: push into gaps, then shrink the copy to a grid step, then
  squeeze the right-hand chords), so on a full track the copy is short; several chords are
  copied as one block after the last of them and must fit at full length. No room: nothing
  happens. The copies end up selected (one copy: inspected). One undo step. The browser's
  bookmark shortcut is prevented.
- **⌥←/→ (Mac) / Ctrl+←/→ (Windows/Linux)** nudges the selection (`nudgeClips`): all
  selected chords move together, keeping their spacing, by one grid step measured from the
  first of them (to the previous/next grid point, bar lines included, like `stepGrid`; one
  beat with the grid off). Into empty space only: if any would overlap a chord that isn't
  moving or leave the track, nothing happens; nothing is pushed. One undo step per press.
  Not Alt on Windows (Alt+← is the browser's Back) nor ⌘ on a Mac (⌘← is Back too):
  `nudgeKey` in `platform.ts`.
- `stepGrid` (playhead nudge, chord nudge) steps by bars when the grid is coarser than a bar
  (a 1/4 grid in 1/8), so it never jumps over a bar line.

### Grid, time signature, length

- Tempo (`TempoInput`, in the song popover): typed freely; a value in range (30–300) applies as soon as it's
  complete (so typing 127 works), and on blur/Enter out-of-range values are clamped and
  unreadable ones restored.
- Time signature, length and grid are rows of the song popover (`SongMenu`, `TimingFields` in
  `OptionsMenu.tsx`); the song button reads "C minor · 127 BPM · 4/4" (the length is only in the popover).
- Grid: 1 bar, 1/2, 1/4, 1/8, 1/16, Off. "1 bar" = the current bar length. The grid
  **restarts at every bar line** (`snap(..., barTicks)`), so odd meters stay aligned;
  bar lines are always snap points. Grid Off draws beat lines dotted.
- Time signature: presets 4/4, 3/4, 2/4, 5/4, 6/8, 7/8, 9/8, 12/8, or Custom (beats
  1–16 / note value 2, 4, 8, 16, chosen from menus so half-typed values never apply).
  Changing it **rescales every section's clips with the bars** (`rescaleSong`): one chord per bar stays
  one per bar. Part of undo.
- Length is per section ("Length of Chorus" in the song popover once there are 2+ sections). A change trims/drops
  clips past the new end (`fitToLength`). Part of undo.

### Home (`home.ts`, `KeyPanel.tsx`, `HomeNotice.tsx`)

- **On screen it's called "Key"** (the word people walk in knowing); "home" is how the
  app explains it ("C is home", "Home note") and what the code and this file call it.
  The key is the left half of the song popover (`KeyPanel.tsx`, opened from the "C minor · 127 BPM ·
  4/4" button; the suggestion dot sits on that button): detected keys, 12 "Home note" buttons
  over the moods (most common first: Major, Minor, Dorian, Mixolydian, Lydian, Phrygian,
  Locrian), each described in plain words (`MODE_INFO`). Picking a note keeps the menu
  open; picking a mood closes it.
- **Changing home only re-labels** (colors, numerals, fit); chords never change. Part of
  undo.
- The key is the song's: detection, the suggestion dot and the move below cover **every section's chords**
  (`songClips` lays the sections end to end for detection).
- Right after, a notice (`HomeNotice`, a floating bar pinned bottom-center of the window in `.floating-notices`, `position: fixed`, so showing or dismissing it never moves the page; z-index 15; clicking it keeps the selection; an export's progress stacks above it) offers to move the chords, worded for what it does
  (`homeMove`): "Transpose chords to D major" (same mood), "Reshape chords for Dorian"
  (same key), "Move chords to D Dorian" (both). It uses `chordToKey`: chords all in the
  old key keep their scale degree (V stays V, Em in C major → E♭ in C minor; sizes,
  edits, inversion kept); others move by the tonic distance. Every section moves (`mapSongChords`). One undo step. For
  relative homes (same notes, e.g. C major ↔ A minor) it says the chords still fit
  instead. The offer lasts while every section is untouched (same `sections` array); repeated home changes offer
  a move from the home the chords were written in. Not saved.
- **Detect from your chords** (top of the Key menu; `keyCandidates`, `homeReason`): the best match
  ("Best match") plus up to two major/minor second opinions that fit nearly as well (within 5%; usually the
  relative key), each with a plain reason ("Every note fits · starts and ends on Am"); the current key is
  marked "Current". Rare moods (Lydian…) only show when they're the best match. Picking one **only
  re-labels, with no offer to move the chords** (`applyDetectedKey`: they're already in that key). With no
  chords: "Add chords and the key can be detected from them." `rankHomes` scores every key × mood: fit, then
  the home chord's presence (first/last chord), then mood commonness; `detectHome` is its first.
- **Home suggestion** (`suggestHome`): if the chords fit another home noticeably better
  (>5% more of the note-time in its scale), the Key trigger shows a dot. Equal fits (relative keys) never
  nag.

### The song timeline (`SongPanel.tsx`, `useBlockDrag.ts`, arrangement edits in `song.ts`; T24)

- **The Song panel** (`Panel`, title "Song", `songOpen` per session, closed by default) sits between the toolbar
  and the chord track. Its bar (works collapsed) holds the section chips and "+ Section" (`SectionBar`), then
  **▶ Song** and the song's length ("2:08", bars in the tooltip). Its body is the **song timeline**: a bar ruler
  (numbers at block starts, its own playhead, `--song-playhead`; click/drag to seek, snapped to bars, ⌘/Alt free)
  over the lane of **blocks**: the sections in the order they play, back to back, as wide as they are long
  (`blockSpans`), over at least 16 bars of width (`MIN_SONG_BARS`, so a short song isn't one giant block and
  there's room to drop), at least 1.75rem per bar (it scrolls sideways when long). A block shows the section's name
  in its color, its bars and its chord names. **Blocks of the edited section have a dashed outline** (linked repeats
  at a glance); the sounding one is outlined while the song plays. On screen a block is "a part of the song";
  "block" is internal. Empty: "Drag sections here, or [Add every section in order]".
- **Linked repeats**: a block only points at a section (`Block = { id, section }`), so two Chorus blocks are the
  same music. "Make a new section from this" on a block (`forkBlock`) copies the section and makes *that block*
  play the copy (Ableton's "make unique"); the other repeats stay linked. On a chip it only adds the copy.
- **Edits** (pure, tested, one undo step each, never switching the edited section): `insertBlocks`, `moveBlocks`
  (the selection gathered into one run, at a **gap** 0…n counted before it's lifted out; same order = same song, no
  step), `duplicateBlocks` (linked copies right after the last selected), `removeBlocks` (the sections stay),
  `stepGap` (⌥←/→). Deleting a section removes its blocks.
- **Dragging** (`useBlockDrag`, a small hook: the song has an order, no grid or lengths): drag a **chip** onto the
  lane to add its section, or drag **blocks** to move them (Option/Ctrl copies them, linked). The target is the gap
  nearest the pointer (`blockGap`: the first half of a block is before it), shown as an accent line; moved blocks
  fade; the ghost says what will happen (`describeBlockDrop`: "Add Chorus after Verse", "Move Chorus before Verse",
  "Move 2 parts after Intro", "Already here", "Release to cancel", "Open Song to arrange" when the panel is
  collapsed). Esc cancels. A chip's own click is ignored only when it ends a drag.
- **Selection** (`selection.ts` works on anything with `{ id, start }`): click a block to select it **and edit its
  section** (Shift range, ⌘/Ctrl toggle); clicking the lane's background deselects. Block and chord selections are
  exclusive: selecting one clears the other. Right-click (or ⋯ on a selected block) selects it *without* switching
  section and opens `ChordMenu`: Edit this section · Duplicate (⌘D), Make a new section from this (one block) ·
  Remove from song (⌫). With blocks selected the keys act on them (see Keyboard).
- **Key detection hears the song**: `songClips` lays out the arranged sections in song order (repeats count again),
  then the sections that aren't in it.

### Transport, playhead, metronome

- **Opening a session is silent and never plays by itself**: the leaving workspace calls `silenceAll`
  (`audio.ts`): stops the transport and previews (their pending chords too), fades the output out over 30 ms
  and disposes the whole sound graph, which also kills the notes Tone already queued ahead (PolySynth keeps
  them on timers that `releaseAll` doesn't cancel). A `generation` counter makes sounds still waiting for
  `Tone.start()` bail. Stop/Pause keep normal release tails.
- **One transport, two things it can play** (`playScope`, not saved): the transport's Play plays the **edited
  section** (shows ⏸ only while the section plays); **▶ Song** (Song bar) plays the **arrangement** (disabled with no
  blocks). Starting one stops the other (its position kept) and starts once the new one is scheduled
  (`pendingStart`). **Space** pauses whatever plays, or resumes the one used last; **Stop** (Shift+Space, always
  enabled) returns that one to its start. Loop and the metronome apply to both. Each has its own playhead (section
  ticks, song ticks). Seeking a ruler (or clicking empty track space) while stopped makes that scope the one Space
  plays; while the other one plays it only moves that playhead. A song that loses its last block falls back to the
  section. Play works on an empty track (metronome only), like a DAW.
- **The editor never jumps while the song plays**: the edited section stays, and the chord track (and notes lane)
  shows its playhead and lit chord only while a block of the edited section is sounding (`playheadAt`; otherwise
  `data-playhead-off` hides it). Editing the section while the song plays is heard live in every block of it.
- Loop toggle (L) loops the whole track. Play once ends at the end of the last clip,
  or the track end when empty (`playbackEnd`), then the playhead returns to the start.
- BPM changes and edits apply live while playing. Starting or seeking into the middle
  of a clip sounds that chord for its remaining length (with the levels of the block under the playhead).
- **How it's scheduled** (`schedule` in `audio.ts`, `segments.ts`): what plays is a list of **segments** (`{ start,
  length, clips, groove }`): one for the section (`sectionSegments`), one per block for the song (`songSegments`).
  `renderSegments` renders each with its own patterns, swing and parts (`renderTrack`, restarting per block), offset
  by its start; parts that are off (or at volume 0) play nothing there. **One synth per sound in use** (chords and
  bass, each through its own trim `Volume` for `trimDb`), and every note goes to its own section's synth, so
  nothing is swapped or disposed mid-song (tails ring out, no stuck notes); unused sounds are disposed a few seconds
  after nothing refers to them. At each block start a transport callback ramps (20 ms) the part volumes and the
  chord brightness to that block's; parts off in a block are left alone so the notes before ring out. While
  stopped or paused the levels are the edited section's (previews use them).
- Playhead: triangle in the ruler band plus a line through the track, always visible.
  Click/drag anywhere on the ruler to move it (only the triangle shows a pointer
  cursor). Clicking empty track space moves it there; clicking a clip doesn't move it. Snaps to the grid (free with grid Off or ⌘/Alt). ← / → move it one
  grid step when nothing is selected (`stepGrid`, never skips bar lines).
- Metronome (toggle + volume slider in the song popover, M anywhere): clicks every beat of the time signature
  (quarters in x/4, eighths in x/8), accented on the 1; compound meters (6/8, 9/8,
  12/8, x/16 equivalents) also get a lighter accent every 3 beats; irregular meters
  (e.g. 7/8) accent only the downbeat (`metronomeClicks`).
- Metronome and the groove (below) are separate: the metronome is never in MIDI.

### Instruments (code: groove): chords, bass, drums (`InstrumentsPanel.tsx`, `grooves.ts`, `patterns.ts`, `sound.ts`)

- Three parts, like three DAW tracks: **Chords**, **Bass**, **Drums**. Each has on/off,
  volume and a pattern; chords and bass also pick a sound (synth presets, no samples:
  piano, electric piano, organ, soft synth, pad, pluck, bells, sine, square, saw,
  synth strings, supersaw, clav, mallets, harpsichord; round, sub, synth, pluck,
  electric, upright, reese, acid bass); chords also have brightness (low-pass cutoff).
  **Picking a chord sound resets brightness to that sound's best value**
  (`Instrument.brightness`). Plus **swing** (8th offbeats pushed late, up to triplet
  feel).
- **Presets** ("groove presets" in code, 64, most common first, from pop/rock/hip-hop/electronic through
  soul, jazz, blues, country, world, cinematic and classical) set every part's sound,
  pattern, on/off **and volume** (`mix`), plus swing and chord brightness: presets own
  the mix, like loading a DAW preset. Volume/brightness tweaks afterwards don't make it
  "Custom".
- **Instruments and tempo are part of undo** (T16): every groove change and tempo change is
  an undo step. Toggles, pickers, presets, the random buttons and the tempo field use `commit`; the
  volume, brightness and swing sliders (`Slider` in `InstrumentsPanel.tsx`) are gestures, so a
  whole drag is one step (each arrow-key press one step; grabbing and letting go in place,
  none). Undo while playing changes the sound live.
  Each also has a home genre and natural tempo range (metadata for future smart
  randomizing; `randomBpm` exists but is unused). The preset picker
  shows the matching preset, or "Custom" once a part is changed (`matchingGroove`); no
  two presets may be identical. **Default: Pop** (all parts on); "Just chords" (held
  chords only) stays first in the list.
- **Random** (`pickRandom`): one connected group at the right of the transport row, "🎲 Random:
  Chords | Instruments | Both". Chords takes a random progression's chords (like Use chords);
  Both takes its chords, instruments and tempo (exactly like Use both); neither repeats the
  progression used last. Instruments picks a random preset (not Just chords or the 3/4 waltz)
  and keeps the tempo. The key and time signature are never randomized. Under 400px wide the
  word "Random" hides (the dice stays).
- **Instruments belong to a section**: the panel edits the section being edited (its hint names it, "for Chorus",
  once there are 2+ sections); a new section starts with the instruments of the one you were on.
- **The Instruments section** (`InstrumentsPanel.tsx`, built on `Panel.tsx`, **under Voicing**; open
  state saved per session as `instrumentsOpen`, closed by default). Its bar holds a native preset
  `<select>` grouped by genre (`<optgroup>`; "Just chords" first) that works while collapsed and reads
  "Custom" when a part was changed; picking a preset never changes the tempo. Opened: three strips side
  by side (Chords, Bass, Drums: on/off, volume, Sound and Pattern with their descriptions, Chords'
  brightness; stacked on phones), then Swing. `Panel` takes an `actions` prop for controls in its bar
  that sit outside the collapse button. Selects ignore Space (they're native: Space opens them);
  sliders still let Space play/pause.
- **Patterns are pure** (`renderTrack`): chord patterns (19: whole chord, once per
  bar, every beat, pulsing 8ths, driving 16ths, pop 3-3-2, ballad, strum, broken chord,
  arpeggios up/down/up-down/16ths, offbeat stabs, backbeat stabs, jazz comping, bossa,
  tresillo, funk) work on the clip's voicing; bass patterns (12, incl. walking bass that
  steps into the next chord, rolling offbeat, tresillo, gallop) play the chord's bass
  note (root or slash bass, never moved by inversions; `bassNoteFor`) in A1–G#2; drum patterns (20, incl. Motown, train beat, dembow,
  Afrobeats, 2-step garage, breakbeat, drum & bass, punk, jazz brushes) are 16-step
  strings per voice. Rhythms sit on the
  bar grid and restart at every bar line (cut short in 3/4, repeating in 5/4); chord
  and bass patterns always sound at a chord change (except offbeat stabs). Notes never
  leave their clip.
- **Levels are measured, not guessed.** Offline renders (Tone.Offline in headless
  Chrome, importing the app's own `makePoly`/`makeKit` and patterns from the dev
  server) of a test progression (Pop anthem in C, 120 BPM), metered with a K-weighted,
  gated loudness (LUFS-style); the matching measure is halfway between integrated
  loudness and the loudest 400 ms (fair to fading sounds like piano):
  - Instrument `trimDb`: every chord and bass sound playing held chords/notes matches
    the Soft synth (trims span about −7 to +12.5 dB; raw sounds differed by ~23 dB).
    `DRUM_TRIM_DB`: a pop beat matches too.
  - `KIT_LEVELS`: single-hit peaks relative to the kick: snare −1, rim −9, hats −10,
    ride −12, open hat −12.
  - Preset `mix`: each part at volume 1 is measured with the preset's sound/pattern/
    brightness/swing, then set so chords ≈ −18.5, drums ≈ −19.5, bass ≈ −20.5 (chords
    lead; ~−15 combined). Parts that need more than 1.0 are capped (all within 1 dB). These are each part
    **alone**; together, dense presets peak 3–6 dB over full scale (kick, bass and a plucky chord on one beat),
    which the master limiter takes off (below).
  - **The master limiter** (`limiter.ts`, T28): a lookahead brickwall, like a DAW's master limiter, in an
    AudioWorklet after the three parts: the audio is delayed 5 ms, so it sees each peak coming and turns the gain
    down smoothly before it arrives (no clipping, no crunch), then back up with a 50 ms release; **nothing ever goes
    over −1 dBFS** (a guarantee by construction, tested), and audio under it passes untouched. Measured over every
    preset (16 bars of C G Am F at 120 BPM): before, everything with drums peaked +1 to +6 dBFS (the browser and the
    WAV clipped it); now all peak at exactly −1.00 dBFS with no sample over. The cost is loudness on the busiest
    presets, roughly what the clipping used to hide: median −0.55 dB, Pop −0.7, worst Clav funk −2.2 and Country
    train −2.0; drum presets now sit around −14 LUFS integrated (streaming loudness). Presets without drums are
    unchanged. A shorter release barely helps (10 ms: still −1.5 on Clav funk) and grits up bass.
  - Slow-attack sounds (strings, pad) on short-note patterns barely sound (measured
    ~−30): don't pair them in presets.
  - **When adding a sound, drum voice or preset, measure it the same way** (rebuild the
    script if needed; it isn't in the repo) rather than eyeballing levels.
- **Every chord plays at the same loudness** regardless of note count: per-note
  velocity = accent × 1/√(notes struck together) (`chordVelocity`), with the master limiter
  as the safety net. MIDI velocities use the accent only.
### Undo/redo (`src/history.ts`)

Buttons plus ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Y). The undoable document is the **Song** (`src/song.ts`): key, scale,
time signature, BPM, and every section (clips, bars, groove) plus adding, renaming, copying and deleting sections.
**One history for the whole song.** A step that changes another section opens that section first
(`changedSection`: the edited one stays when it changed or only shared settings did; undoing "+ Section" goes to
the section before it; a section that comes back opens), so undo never changes something off screen. The
`previous` / `next` values from `useHistory` say where undo/redo would go. Which section is edited is not history.
Discrete edits use `commit` (one step each); continuous drags (resizing a chord, the groove
sliders) use `beginGesture`/`updateGesture` (one step per drag). No-op edits add no step
(`withMusic` returns the same track when the groove or tempo didn't really change, comparing
grooves field by field with `sameGroove`). Max 500 steps (saved with the session). Grid, loop,
metronome (on/off and volume), selection, panels and playhead are not part of history.

### Keyboard (`src/shortcuts.ts`)

Ignored while typing in inputs/selects; modifier combos not listed are left to the
browser.

| Keys | Action |
|---|---|
| Space · Shift+Space | Play/pause (what played last: the section or the song) · stop |
| L · M | Loop · metronome on/off |
| ← / → | Previous/next clip (with a selection), else move playhead one grid step |
| ↑ / ↓ | Selected chords (or all) one inversion higher/lower |
| Shift+↑ / Shift+↓ | Selected chords (or all) an octave up/down |
| Delete/Backspace · Esc | Remove selected · deselect |
| ⌘D / Ctrl+D | Duplicate the selected chords right after them |
| ⌥← / ⌥→ (Mac) · Ctrl+← / Ctrl+→ | Nudge the selected chords one grid step (into empty space only) |
| ⌘A / Ctrl+A | Select all |
| Tab · Enter | Reach the chord track (or the song lane): one Tab stop each · select the focused chord/part, as a click |
| Shift+F10 (or the Menu key) | The chord menu for the focused chord or part |
| ⌘Z · ⇧⌘Z / Ctrl+Y | Undo · redo |

With **blocks of the song selected** instead of chords: ← / → previous/next block (selected and edited, like a
click), ⌘D / Ctrl+D linked copies right after them, Delete/Backspace out of the song, ⌥← / ⌥→ (Ctrl on
Windows/Linux) one place earlier/later, ⌘A every block, Esc deselect. ↑/↓ still act on the chords.

**Keyboard and screen readers** (T31): the chord track and the song lane are each **one Tab stop** (a roving
tabindex: `role="listbox"`, each chord/block a `role="option"` with `aria-selected`; the stop is the inspected
chord, else the first selected, else the first; for the song, the first selected block, else the first of the
edited section). With focus on a chord or block, ←/→ step from *it* and focus follows the selection
(`focusedItem` / `focusItem` in `App`); Enter does what a click does (Shift/⌘ too). Names are read in plain words
(`clipSpokenName`, `blockSpokenName` in `dropLabel.ts`): "Cm7, bar 1, in key", "Eb, bar 2, beat 3, borrowed from
C minor", "Empty spot, bar 3", "Chorus, bars 5 to 8". The × and ⋯ inside them are `tabIndex=-1` (Delete and the
menu do the same). A polite live region (`role="status"`, `.visually-hidden`, `announce` in `App`) says what just
happened: drops (`doneLabel` of the drag label: "Moved C after Am", "Added Chorus after Verse"), duplicate, nudge,
delete, clear, inversion/octave ("Cm: higher inversion"), undo/redo. The focus ring on chords and blocks has no
offset (they sit 2px apart in a track that clips).

The (i) tooltip next to the logo (`HelpTip.tsx`: how it works + every shortcut, shown on hover/focus) lists these; keep it in sync.

### Sessions (`src/session.ts`, `SessionBrowser.tsx`, `src/backup.ts`)

- A session is the whole workspace: the Song with its undo history (sections, groove and BPM included),
  the section being edited (`section`), grid, loop, metronome, notes lane, the selection, the inspected clip,
  the details panel (open/collapsed, tab) (`SESSION_KEYS`), so it reopens exactly as it was left.
- You're always in one session and **every change is saved to it as you go**, like a DAW project that
  never loses work. **Every session is a real, listed one**: there's no "Unsaved session" any more. On load,
  `prepareSessions` upgrades old data: work in the old scratch (unprefixed keys) becomes a listed "Untitled
  session" (copied, checked, then the scratch keys are removed), old list entries get their new fields
  (`migrateMeta`), and with nothing to open a new empty session is made. Idempotent (StrictMode runs it twice).
- The song bar's trigger reads like the document's name and opens the **sessions window**
  (`SessionBrowser.tsx`, a modal (`Modal.tsx`), portalled to `body`; full screen on phones, the views as chips): views on
  the left (**All sessions**, **★ Favorites**, **Folders**, one level, + to add), search, **+ New session**
  (made in the folder being viewed) and a sort select (Last edited · Name · Date created, saved globally as
  `sessionSort`). Rows: ☆/★ · ▶ · name with an "Open" badge, and under it the session's chords ("C F G Am",
  every chord in track order; at least half the line, fading out at the right when they don't fit) with "C minor ·
  folder · edited 3 min ago" kept at the right (on phones it goes on a line of its own under the chords) (folder only outside that folder's view; "No chords yet" for a blank one) · ⋯ menu (also right-click): Rename (inline; Enter/blur saves, Esc cancels), Duplicate ("<name> copy" in the
  same folder, highlighted), Move to (No folder, folders, New folder…), Delete… (an inline confirm in the row).
  Clicking a row opens it and closes the window. Keys: ↑/↓ between rows (from the search box too), Enter
  opens, F2 renames, Esc closes (or closes a menu/confirm first); Tab stays inside; the app's shortcuts are
  off while it's open (focus that falls out of it is taken back). Folder ⋯: Rename, Delete (its sessions are
  kept, back to no folder).
- **Hear a session** (the row's ▶, ■ while it plays): a song with blocks plays the **whole song once**, start to
  finish, then ■ turns back into ▶ (`sessionMusic` returns `segments`; `previewSession` with `passes: 1`). Its row
  says so with a **"Song · 2:08" tag** (`formatDuration`) before its parts, "Intro · Verse · Chorus", one per
  block, each lit as it starts; ▶'s tooltip reads "Hear the whole song (2:08)". Otherwise it plays the section
  being edited (or the first with chords), lists its chords and **loops until stopped** ("Hear its chords on a
  loop"; handy for singing over). Either way there's no metronome, and it plays exactly as its own Play would: its tempo, time signature, patterns, swing, chord/bass sounds, brightness, mix and parts
  on/off (`sessionMusic` reads them from the stored track, migrated like the workspace's; `previewSession` in `audio.ts` renders it with
  `renderSegments` on a **separate sound graph**, with a synth per sound in use and the part levels and brightness
  ramped at each block's start (`setPartLevels`), as the main graph does, so the open session's sounds
  are untouched; each pass is scheduled on the audio clock when the one before starts, so loops are seamless;
  the graph is thrown away when it stops). While
  it plays, the sounding chord in the row's chord list lights up (`chordTimes`). It pauses the song if it's playing,
  replaces any other preview, and stops on ■, on closing the window, or on opening a session. Disabled for
  sessions with no chords.
- **Blank sessions don't pile up**: leaving a session that still has its automatic name ("Untitled session N"),
  isn't starred and has no chords and nothing to undo (a tempo or sound change counts) removes it. Deleting the open session opens the most
  recently edited other one (or a new blank one). Stored values of a session that's being left are removed
  only after its workspace unmounted (it saves its history on unmount): `pendingRemoval` in `useSessions`.
- **Backups** (`backup.ts`): "Back up all sessions" downloads `chords-backup-YYYY-MM-DD.json`, a plain copy of
  every `chords:v1:*` value (so a hand-made localStorage copy imports the same way). "Import backup…" adds the
  file's sessions (`planImport`): new ids, so nothing is ever overwritten; a taken name becomes "Name
  (imported)"; folders are matched by name (made if missing); favorites and dates are kept; the old scratch
  inside a backup comes in as "Untitled session". If storage is full, nothing is added. A shared link adds its
  song the same way (`planShared`, see Sharing); `importSessions(plan, open)` can also open the new session.
- Each session's values live under its own key prefix (`session:<id>:`). `App` keys the `Workspace` by
  session, so switching remounts it and everything loads from storage (the history flushes on unmount;
  `silenceAll` stops every sound). The list, folders, sort and current session are global (`sessions`,
  `folders`, `sessionSort`, `currentSession`).

### Persistence (`src/persist.ts`)

Everything is saved to localStorage under `chords:v1:*` (per session, see above; a backup file is a copy of all of it): the
Song **with its full undo/redo history** (debounced, and flushed on page hide, on
unmount and on demand; the groove and BPM are inside it), grid, loop, notes-lane toggle,
metronome on/off and volume, the selection, the section being edited and panels. Loaded data is validated (`isSong`, type checks; note
names via `isNoteName`, since Tonal returns NaN, not undefined, for nonsense);
invalid or corrupt data falls back to defaults. A failed save never breaks the app, but it's **shown**: `save` /
`saveRaw` / `copyKeys` record a `SaveStatus` (`'full'` on `QuotaExceededError`, else `'blocked'`), and `SaveWarning`
(in `.floating-notices`) says so with **Back up all sessions** until a save works again (T30). On
shape changes, **migrate old data on load** so saved work survives: the song lives under the same `track` key
(`songHistory` in `session.ts`); a stored Track (every session from before songs) becomes a song with one unnamed
section with the fixed id `main` (`migrateSong`, step by step across the whole undo history), after `migrateTrack`
turns old `symbol: "Dm7"` clips into chords. **The history is saved packed** (`packSongHistory` /
`unpackSongHistory`, via `Persist.encode` / `decode` in `history.ts`): each section version is stored once in a
`pool` and steps point at it, since an edit changes one section and keeps the others. Unpacking restores the
shared objects. Without it a 4-section song's 500 steps would be ~2.9 MB of the browser's ~5 MB; packed it's
about one section per step (~0.7 MB). Old unpacked histories pass through `decode` untouched. The groove and
BPM used to be stored beside the track (`groove2`, `bpm`); history entries without them get
that session's old values (`legacyMusic` in `session.ts`, passed into the pure `migrateTrack`;
defaults if none), so undo never changes how old work sounds. Those keys are no longer
written but stay in `SESSION_KEYS`, so old backups import and copying/deleting cleans up.
`readHistory` calls `migrate` with one argument (never map's index). Bump
`VERSION` in `persist.ts` only for changes that can't be migrated. **Shared links are stored songs too**: a link
made today must keep opening after any change to the song's shape (`migrateSong` runs on it; `share.test.ts` has a
frozen v1 link that must keep decoding), and `SHARE_VERSION` in `share.ts` goes up when an older app would misread
a newer link (it then says "too new"). The old palette size
key (`flavor`) is no longer read; it stays in `SESSION_KEYS` so copying and deleting
sessions still cleans it up. Old chords have no
`bass`, so they read as their root (inverted chords once named "F/C" are now plain F,
as intended). Playhead and play state are not saved.

### Sharing (`share.ts`, `ShareMenu.tsx`, `ShareNotice.tsx`; T32)

- **A link holds the song itself**, in its hash: `https://chordsarefun.com/#song=<payload>`, the payload being
  `{ v, name, song }` as JSON, deflated (`CompressionStream('deflate-raw')`) and base64url. No server: the hash
  is never sent with a request, so a link is private to whoever has it, and link previews (Messages, Discord)
  fetch the bare page, so the usual `og.png` card shows. What's in it: the song (key, tempo, time signature, every
  section's chords, length and instruments, the arrangement) and the session's name; not the undo history or view
  settings. **Ids are left out** (`toShared`: sections by index; fresh UUIDs on opening): they were most of the
  size. Measured: one 4-chord progression ≈ 400 characters, 4 sections / 28 chords / 8 blocks ≈ 800 (with
  UUIDs it was ≈ 2,100; Discord won't send a message over 2,000). Tests keep both under 600 / 1,200.
- **Share** (the song bar's right end, after Export; icon only on phones; disabled with no chords) opens a panel:
  what's in the link, the link (read-only, selects on focus), **Copy link** ("Copied ✓" for 2 s; if the clipboard
  refuses, the link is selected and it says "Press ⌘C to copy it"), **Share…** where the browser has a share
  sheet (`navigator.share`, phones), "Nothing is uploaded", and a note when a link is over 2,000 characters. The
  link is made when the panel opens (and remade if the song changes while it's open), so Copy writes it inside the
  click, as Safari requires.
- **Opening a link** (`App`, on load and on `hashchange` for a link pasted into an open tab): `decodeShare` →
  `planShared` → `importSessions(plan, open)`: always a **new session**, named after the shared one ("Name
  (shared)" if taken, "Shared song" for an automatic name), its history starting at the song, the Song panel open
  when it's arranged; never overwriting anything. A blank current session is cleaned up as on any switch. Then
  the hash is cleared (`history.replaceState`). While a link from the page load is read (a few ms) the shell
  renders nothing, so the last session never flashes. Opening the same link twice makes two copies.
- **A link is someone else's data**, so it's checked harder than stored songs (`isSafeSong`; `isSong` itself
  stays as it is so saved work is never rejected): lengths from the length picker, clips in order, inside their
  section and not overlapping (fractional ticks from meter changes allowed), real intervals, `|inversion| ≤ 64`,
  a tonic that's a note, ≤ 100 sections and 1,000 blocks; payloads over 32k characters are refused and inflating
  stops at 1 MB (a tiny link could unpack to gigabytes). Clips are sorted by start before checking.
- **What it says** (`ShareNotice`, in the floating notices): "Opened “Summer demo” from a link. It's one of your
  sessions now…" with **▶ Play** (the song if arranged, else the section) and Got it; it also leaves at the first
  edit (the song compared with the one it opened with). A bad or cut-off link: "This link doesn't open a song…";
  a link from a newer version: "…shared from a newer version… Reload to update, and it opens" (that link stays in
  the URL so the reload opens it; Got it clears it); no `DecompressionStream` (Safari < 16.4): "This browser can't
  open shared songs"; storage full: says so.

### Export (`ExportMenu.tsx`, `midi.ts`, `bounce.ts`, `wav.ts`, `renderAudio` in `audio.ts`; T25–T26)

- **⤓ Export** (the song bar's right end) is one menu for **Audio (WAV) | MIDI** (a toggle at the top, remembered
  globally as `exportFormat`, default Audio). **Once the song has blocks** a second toggle picks **Whole song |
  This section**. Then the same rows for both formats: **All parts that are on** (WAV: mixed into one file; MIDI:
  one file, a track each, which Ableton splits into tracks) and **Chords / Bass / Drums only** (WAV: a stem, at
  its level in the mix; MIDI: that part's track). A part that's off (or at volume 0) everywhere in the scope is
  disabled, its tooltip saying so. "On" means on in any block; a part that's off in a block is silent there.
- **Exactly what you hear**: both render segments (`renderSegments`, as playback): patterns, swing, voicings,
  each block's own instruments. Whole song = `songSegments`; This section = `sectionSegments` of the edited one.
- **File names** come from the session (`exportFileName` in `names.ts`): `My song.wav`, `My song - Chorus.wav`
  (one section, once there are 2+ sections), `My song - Bass.mid` (one part); characters a file name can't hold
  are dropped. Both formats share the rule.
- **MIDI** (`songMidi`): tempo and time signature; drums on channel 10 with General MIDI notes; for the whole song
  the blocks' notes at their song times as one arrangement, plus a MIDI **marker** at each block start named after
  its section (a DAW shows them as locators). `trackMidi` (one progression) is `songMidi` of one segment.
- **Audio** is a "bounce" rendered in the browser, faster than real time, without touching what's playing (the
  song keeps playing). `bouncePlan` (pure, tested) turns segments into notes, drum hits and level moves in
  seconds, plus `BOUNCE_TAIL` (2 s) so the last chord rings out; `renderAudio` plays it on a graph of its own
  (`makeGraph`, a synth per sound via `ownSynths`, shared with `previewSession`, the kit, `setPartLevels` at each
  block start) in an offline audio context at 44.1 kHz stereo; the limiter stays (its worklet module is loaded on
  the offline context before building); no metronome. `renderedWav` skips the limiter's 5 ms delay at the start
  (`Rendered.offset`), cuts the silent end (never before the last bar, so the file starts on bar 1 and covers every
  bar) and `encodeWav` writes 24-bit PCM. No MP3 (not worth a library). The `e2e` export case checks the WAV peaks
  at or under −1 dBFS and starts with the first chord.
- **Progress and Cancel**: while it renders, a floating bar (`ExportStatus.tsx`, in `.floating-notices` with the
  key notice, so nothing moves) reads "Rendering My song.wav… 40%" with a progress bar and **Cancel**. One render
  at a time (the audio rows are disabled meanwhile); opening another session cancels it. A failure shows "Couldn't
  render" with Got it. About 16–25× real time: a 3-minute song takes ~7–11 s.
- **How the render works** (why not `Tone.Offline`): Tone.Offline plays every note of the song into the synths
  before rendering a sample, so each synth carries the whole song's automation and rendering slows with the square
  of the length (3 minutes: ~75 s). `renderAudio` builds the graph in a `Tone.OfflineContext` wrapped around a
  native `OfflineAudioContext` (set as Tone's context only while building, synchronously), then renders with
  `suspend()` every second of audio: at each pause it reports progress and runs Tone's clock (`_currentTime` +
  "tick", as Tone's own render loop does) 0.1 s past the next pause, so notes are set up just before they sound.
  Measured identical to Tone.Offline's output. A cancelled render is never resumed. This leans on a Tone internal;
  the `e2e` export case renders a real WAV, so a Tone upgrade that breaks it shows there.
- **Never over −1 dBFS** (T28): playback, previews and the WAV all go through the master limiter (see Instruments
  → Levels), so dense presets no longer clip on drum hits.

## Visual design

- Dark UI. The rule is **the song on top, then the chords, then one chord**. Top to bottom:
  - **Song bar** (`header.song-bar`): the piano icon + "create a chord progression", the (i)
    help tooltip headed "chords are fun", the sessions trigger (opens the sessions window; reads like the document's
    name); right: the **song button** "C minor · 127 BPM · 4/4 ▾" (`SongMenu.tsx`: its popover holds
    the Key on the left and tempo, time signature, length, grid and the metronome on the right; it
    scrolls inside itself on short windows), a compact "⤓ Export" (audio or MIDI) and **Share** (a link to the
    song, T32). On narrow windows the right group wraps under.
  - **Main toolbar** (dashed line above, solid below), like Ableton's transport bar: Play
    (accent tint), Stop, Loop · Undo, Redo (ghost) · **+ Add chord** (tinted) on the left;
    Browse progressions and the Random group (Chords | Instruments | Both) on the right (fixed-width trigger).
  - **Song panel** (`SongPanel.tsx`, `.song-arranger`; see The song timeline), whose bar holds the
    **sections bar** (`SectionBar.tsx`, `.sections-bar`): one chip per section (its kind's color from
    `SECTION_LABELS`, gray for unnamed/other; the edited one lit, color only so nothing shifts; "Progression" for a
    lone unnamed one), then **+ Section ▾** (the labels with what each is for and the name it'll get, "Verse 2";
    Other… adds "Section" and starts renaming it). Clicking a chip edits that section (selection and chord details
    start fresh; playback keeps going with it). A chip's ▾ or right-click opens `ChordMenu`: Rename (inline),
    **Duplicate** (T35, was "Make a new section from this": an independent numbered copy right after it, opened),
    **Color…** (`ColorMenu.tsx`: 12 swatches, the section kinds' colors among them, plus "Custom…", the browser's
    color picker, whose drag is one undo step via a gesture), Delete section (undoable; never the last one; its
    blocks go too). The chips scroll sideways when they don't fit, keeping the edited one in view (only the row
    scrolls, never the page). Chips drag onto the song timeline, or **along the chips row to reorder them**
    (T35, `moveSection`, `useBlockDrag`'s `chipGap`: an accent line inside the chip marks the spot, the label says
    "Move Chorus before Verse"; one undo step; the arrangement doesn't change).
  - **Section colors** (T35, `color.ts`): a section stores its color (`Section.color`, "#rrggbb", validated strictly
    since it goes into CSS and links carry it). A new section (+ Section, Duplicate, a block's "Make a new section
    from this") gets `distinctColor`: its kind's color (Chorus pink) if nothing near it is taken, else the swatch or
    in-between hue farthest from every other section's color in OKLab, so a dozen or so all look different.
    Sections from before T35 have none and use their kind's color, or gray (`sectionColor`). Renaming keeps the
    color.
  - **The timeline** (no panel around it) runs the full width; the notes lane lines up with it.
  - Three panels under the track (`Panel.tsx`), Voicing, Instruments and the chord details:
    - **Voicing** (collapsible, closed by default, saved per session as `moreOpen`): the **header bar** holds
      Smooth voicing, usable while collapsed; the title button fills the bar up to it. Expanded: a one-line legend (what the lines
      mean, "click a chord's notes to select it"), then the notes lane, lined up with the track above (the
      lane runs to the panel's left edge, like the track; `--side` is the right column).
    - **Instruments** (collapsible, closed by default, `instrumentsOpen`; see Instruments above), directly
      under Voicing.
    - **Chord details** (`section.details-panel`, no title bar), under Instruments: not collapsible and
      always there (see Chord inspector); it shows an empty state when no single chord is inspected.
  The playhead CSS variable lives on the `.panels` wrapper (`data-playhead-scope`), so the
  timeline and the notes lane share one playhead.
- **Type scale**: every font size is one of six CSS variables in `:root` (`--fs-micro` 0.6rem
  only for labels drawn inside graphics: keys, lane, tags on chords; then `--fs-xs` 0.75,
  `--fs-sm` 0.85, `--fs-md` 1, `--fs-lg` 1.25 (chord names on the track), `--fs-xl` 1.6). Don't
  add raw sizes.
- **Three button weights**: accent (Play, + New, the empty track's "Start from a
  progression"; at most one filled `button.primary` in view), bordered (the default: menus,
  settings), ghost (undo, redo: no border until hovered).
- Helper text belongs in tooltips and the help popover, not always on screen: panels show
  state, and a sentence appears only when it says something about *this* chord (e.g. the
  slash-chord note).
- There is no Clear button: start over with + New session.
- **Chord color = scale degree of the root** (hue = degree × 360/7), identical in
  ideas, flavors, clips, lane and progression browser, so Dm, Dm7 and D (V/V) in C share the "2" color; how
  far a chord strays is shown by its fit tag, not its color. Roots outside the key are
  gray.
- Fit colors: green in key, blue common move (borrowed/leading), orange outside;
  tension yellow (some bite) / red (clashing).
- Clips are drawn 2px inside their real start/end (`CLIP_GAP_PX` in `Timeline.tsx`), so neighbors and the
  track edge never touch; this is visual only, the times are unchanged.
- Clips show chord name, roman numeral, and notes; narrow clips hide details via
  container queries.
- On/off settings (Loop, Metronome, the Instruments parts) are toggle buttons that light up,
  not checkboxes. Avoid explanatory text that isn't needed; prefer showing state.
- **Phones (≤ 600px)**, one media block at the end of `index.css`: the song bar is two
  rows that never re-wrap, whatever the key or session is called: the logo icon (its title is
  visually hidden) and the session (takes the room left); then the song button (takes the room
  left), Export and the Share icon. To get there `.song-settings` becomes `display: contents`, its items are placed
  with `order`, and an empty `::after` flex item between the rows forces the break. Long names
  shorten with an ellipsis rather than move anything; the song popover is a one-column sheet.
  The transport row wraps when it doesn't fit (Add chord drops to its own line at 320px). The
  toolbar wraps (Browse progressions and the Random group each get a full-width row), the Voicing bar stays one
  line, every dropdown (and the help
  popover) opens as a sheet spanning its bar instead of hanging off its trigger, the
  Instruments strips stack (one column, the preset picker stays in the bar), the chord details header puts
  "Type a chord" on its own row, and the tabs scroll sideways instead of wrapping (the
  spot's context is hidden). No horizontal page scroll down to 320px, also with an arranged song open (the Song bar's
  chips and the song timeline scroll sideways inside themselves; the Export menu stays on screen; `e2e` checks it). Touch drags are untested
  on a real device.
- **Narrow windows and tablets (≤ 1000px)**: the main toolbar wraps, Browse progressions and
  Random sharing a full-width row under the transport (its two halves need ~985px side by
  side; it was 800px until T23's wrap found it overflowing at 900). Otherwise tablets use the desktop layout. `e2e` checks ten widths from 320 to 1280px
  for sideways overflow and an off-screen progression browser, and the phone header's rows.

## Site basics (T30)

The public site is **https://chordsarefun.com** (a Workers custom domain). What's around the app:

- **`index.html` head**: title "chords are fun · chord progression generator & songwriting tool" (the search term
  people use), meta description, canonical, `theme-color`, Open Graph + Twitter card (`summary_large_image`, image
  `https://chordsarefun.com/og.png`: absolute, as the spec needs), JSON-LD `WebApplication`, and a `<noscript>`
  paragraph. Keep the description and the share text in step with what the app does.
- **`public/`**: `og.png` (1200×630 share card), `apple-touch-icon.png` (180), `icon-192/512.png` (all rendered from
  `favicon.svg` / an HTML card with headless Chrome; the card's source isn't in the repo, re-make it the same way),
  `site.webmanifest`, `robots.txt`, `sitemap.xml`, `_headers`.
- **Installable and offline (T33)**: `site.webmanifest` is `display: "standalone"` (`id`/`scope` `./`), so Chrome
  and Edge offer to install it and iPhone's Add to Home Screen opens it as an app. **The iPhone catch**: on iPhone,
  iPad and Safari's Add to Dock, an installed app gets its own, empty storage, apart from the browser's. So the
  installed app opening on **fresh storage** (`isFreshStorage` in `session.ts`, read before `prepareSessions`;
  `isInstalled` in `pwa.ts`; not when a shared link is opening) shows a welcome (`InstalledWelcome.tsx`, a `Modal`):
  why the sessions aren't here, how to bring them (the browser's Back up all sessions), **Import backup…** (opens the
  most recently edited imported session; `readImport` in `backup.ts`, shared with the sessions window) and **Start
  fresh**. Only on the first launch. (Bonus: iOS doesn't clear a home-screen app's storage after 7 days unused.)
- **The offline copy** (`serviceWorker.ts`, `pwa.ts`): the build writes `dist/sw.js` (a plugin in `vite.config.ts`,
  `closeBundle`) listing every built file (`precacheList`: not `og.png`, `robots.txt`, `sitemap.xml`,
  `licenses.txt`, `_headers`; `index.html` as `./`) with a version hashed from their contents (`buildVersion`), so
  every deploy that changes anything is a new worker. The worker: the page **network first** (a 3 s timeout, then
  the saved copy), so whoever's online always gets the latest deploy; every other saved file **cache first** (new
  hashed `assets/` saved as fetched; `ignoreVary`, since the saved copy was fetched without the Origin header a
  module script sends); cross-origin requests and other pages (`licenses.txt`) left alone. A new worker takes over
  at once (`skipWaiting`, `clients.claim`, old `chords-*` caches deleted: safe because nothing is lazily loaded), and
  an open tab then shows **"A new version of the app is ready" · Reload · Later** (`UpdateNotice.tsx`, in
  `.floating-notices`; Reload saves first; nothing reloads by itself). Long-open tabs check for a new worker when shown
  again, at most hourly. Registered only in production builds (`import.meta.env.PROD`): dev has no `sw.js`.
- **Installing, in the help popover's footer** (`InstallLine` in `HelpTip.tsx`, `installHint`): "Works offline once
  loaded" plus an **Install app** button where the browser offered one (`beforeinstallprompt`, kept by `pwa.ts`),
  Share → Add to Home Screen on iPhone/iPad, the browser's menu otherwise, or "this is the installed app".
- **`_headers`** (Workers static assets read it; it isn't served): hashed `/assets/*` cached for a year
  (`immutable`), `/sw.js`, `/` and `/index.html` `no-cache` (always checked with the server), plus `nosniff` and a
  referrer policy. **No CSP on purpose**: Tone and the limiter load AudioWorklets
  from `blob:` URLs, and a wrong policy breaks audio in production only (dev doesn't use `_headers`).
- **Licenses**: the repo's `LICENSE` is all rights reserved (owner's call: public to read, not to reuse). The
  bundled libraries' notices (MIT) are emitted by Vite's `build.license` as `/licenses.txt`, linked from the help
  popover's footer (it 404s in dev; it only exists in the build).
- **Privacy**: no cookies, no accounts, nothing uploaded; sessions live in localStorage. The help popover's footer
  says so and recommends backups. Shared links carry the song in the URL hash, which never reaches the server
  (nor analytics). Cloudflare Web Analytics (cookieless) may be on, set up in the dashboard.
- **Not losing work**: `ErrorBoundary` (around `App` in `main.tsx`) replaces a blank page after a crash with
  Reload, **Download a backup** (`downloadBackup` reads storage directly) and **Open a blank session**
  (`openBlankOnNextLoad`: forgets the current session id, so `prepareSessions` makes a new one; nothing deleted).
  Save failures show `SaveWarning` (see Persistence). Once a session has chords the app asks the browser to keep
  its storage (`askToKeepStorage`: `navigator.storage.persist()`, once per load; Firefox may ask the user).
- **iPhone audio**: `ensureAudio` sets `navigator.audioSession.type = 'playback'` where it exists, so the ring/silent
  switch doesn't mute the app (like any music app; it pauses other audio).
- **Accessibility basics**: one global `:focus-visible` ring (2px accent; menus draw their own highlight), and
  `prefers-reduced-motion` turns transitions off (`scrollMotion()` in `platform.ts` for `scrollIntoView`). Every
  button has an accessible name (icon buttons use `aria-label`); keep it that way. Chords and song blocks are
  reachable by keyboard (T31, see Keyboard).

## Design decisions (and why)

These were discussed and chosen deliberately; don't "fix" them without asking.

- **Moving a clip onto another clip's edge reorders** (closes the gap it left) rather
  than pushing and leaving a hole: one predictable rule, lengths never change. Leaving
  a gap is done by dropping into empty space.
- **Resizing trims neighbors** (then pushes) instead of overwriting them like Ableton:
  nothing is destroyed by a resize.
- **Groups have no swap zone**, and scattered selections are gathered into a block:
  swapping is one-to-one, and keeping scattered spacing would fight the no-overlap rule.
- **Time signature changes rescale clips** rather than cutting the track.
- **BPM is quarter-note based** in every meter (DAW standard), so 6/8 at 120 clicks
  eighths at 240/min.
- **Grid Off is kept**: drop zones don't depend on the grid, so it adds no edge cases.
- **Inverting never makes a slash chord.** Inversion = the chord's shape (voicing), the
  bass note = a separate, deliberate choice in the inspector. The owner asked for this:
  smooth voicing used to rename chords "F/C", "G/B" and move the bass line. With the
  Bass part off, the chords part plays a slash chord's bass itself (one low note), so
  slash chords are audible in "Just chords" too, while plain chords sound unchanged.
- **Ableton's drag modifiers** (copy: Option/Ctrl; ignore grid: ⌘/Alt) rather than
  our own; on Mac this moved "ignore grid" from Alt to ⌘.
- **The details panel is always there** (T22: no X; an empty state in the same frame when there's nothing to show), chords and empty clips share one layout (header + tabs), and the panel has a fixed
  height with the tab content scrolling inside, so adding or switching clips never makes
  it jump.
- **The inspector shows the songwriter's answer first.** Ideas ("what could go here?") is
  the first tab and the default; Flavors (same root, other kinds) second; hands-on notes,
  inversion and bass third. The owner asked for the UI to make sense to musicians with no
  theory; the expert controls are all still one click away. The tab is sticky (one rule)
  rather than chosen per clip type.
- **"Key" on screen, "home" in explanations and code.** Nobody walks in knowing the word
  "home"; everyone knows "key". The Home paradigm itself is unchanged.
- **Transport in a top bar, not beside the track** (Ableton puts play, loop and undo
  together); nothing sits beside the track any more, so it gets the full width. Undo, Redo
  and a labeled "+ Add chord" joined Play/Stop/Loop (T15); the metronome moved into the song popover.
- **Ideas are clicked in, not dragged**: an empty clip's target is obvious, and the
  inspector keeps showing ideas so trying several is one click each (undo restores).
- **Sessions autosave; naming is optional**, like a DAW project that never loses
  work. New session never asks "are you sure", and there's no Clear button: a new
  session is the way to start over. **Every session is listed** (the old "Unsaved session" next to
  "Untitled session" confused people), blank ones clean themselves up, and the sessions live in a **modal
  window**, not a dropdown: folders, favorites, sort and search need the room, and it's what people know
  from "Open project" screens. Delete confirms inline (no browser dialogs); import never overwrites.
- **A detected key only re-labels**: the chords are already in it, so offering to transpose them (as a
  hand-picked key does) would be the opposite of what was asked.
- **Home is context, not content.** Changing home re-labels; moving chords is an
  explicit, offered action. (Earlier, key changes rewrote the chords, which made
  C major → A minor turn C into Am despite identical notes.) Home and time signature
  are part of undo.
- **Borrowing happens chord by chord** (Ideas' Add color, Flavors), never by changing home.
- **Chords are descriptions, not note lists**: keeps names readable, lets key changes
  keep roles, makes every edit one clear change. Note edits are pitch-class based; a
  name can't capture every voicing (Cadd9 with the D moved down still reads "Cadd9").
- **Song settings behind one button that shows their values** (`SongMenu.tsx`: `KeyPanel.tsx`,
  `TempoInput` and `TimingFields` in `OptionsMenu.tsx`): the key, tempo and meter are read
  often and changed rarely, so one "C minor · 127 BPM · 4/4" button replaces five controls and
  the rows below stay still. The owner chose a button that shows values over an icon.
- **Transport buttons are icons only** (tooltips explain them); "+ Add chord" is the one
  with a label, since adding a chord is the main verb.
- **Custom dropdowns only where native selects can't show enough** (descriptions,
  submenus); simple value pickers (Key, Length, Grid) stay native.
- **⌘D reuses the copy-drag rule** (a copy dropped on the last chord's right edge)
  instead of a new insert rule, and **nudge only moves into empty space** (never pushes):
  one rule each, the same as with the mouse. On a full track ⌘D makes a short copy and
  squeezes the end, as a copy-drag would.
- **Clicking an idea uses it and plays it in place** (T22, reversing T2's separate ▶): trying ideas
  one after another is the core loop, so one click does both; undo and "↺ Back to Cm" restore.
- **Loading a progression switches the scale** to the progression's, so its chords
  read as in key rather than all borrowed.
- **The hint under the track is an empty state, not always-on help**: it exists only while
  no chord's details are open, which is exactly when a newcomer has no next step on screen
  (right after loading a progression). It's one line and dashed, like an empty spot, and it
  leaves as soon as a chord is clicked.
- **Progressions come with their instruments, and you choose what to take.** A progression
  is heard the way it's meant to sound (its preset and tempo), because "Pop anthem" on a
  harpsichord at 60 BPM doesn't sell it. But your instruments may already be right, so the
  browser offers chords, instruments or both (and "Hear with: Your instruments" to audition
  chords in your own sound). One undo step each.
- **The progression browser is a window, not a dropdown**: ~180 rows, genres, search and
  looping previews need the room, like the sessions window (and they share `Modal.tsx`).
- **The progression browser leads with the feel, not the numerals**: people who can't read
  "I – V – vi – IV" choose by "Uplifting and familiar"; the numerals stay visible for those
  who can.

- **Songs are sections sharing one key, tempo and meter** (owner, T23–T25): you write a chorus and try verses
  against it, so the parts must agree on key and tempo; chords, length and instruments differ per section.
  **Repeats are linked** (two Chorus blocks are one Chorus; "Make a new section from this" forks an independent
  copy). **The song area is on top** (song, then chords, then one chord).
- **The song timeline isn't the chord timeline** (T24): chords live on a fixed length with gaps, resizing and a
  grid; the song is an ordered list of back-to-back blocks with none of those, so it has its own small drag hook
  (`useBlockDrag`) and shares only selection, the menu, panel and ruler styling.
- **Song MIDI is one arrangement with markers, not one file per section** (T25): Ableton imports it as the whole
  song on its timeline, with a locator at every part; "This section" stays for taking just one part.
- **One Export menu, audio and MIDI with the same choices** (T26): the format is a toggle, not a second menu,
  so "whole song / this section" and "mix / one part" mean the same in both. Files are named after the session.
- **Sharing is a link that holds the song, in the hash** (T32): no server or accounts to run, nothing uploaded, and
  the link is private to whoever has it. The cost: links are long-ish (≈ 800 characters for a 4-section song) and
  a shared song is a copy, not a live document. Ids are left out of it (size), but the song's own field names are
  kept rather than a compact custom codec (≈ 35% shorter, but one more format to keep reading forever).
- **Share is its own button with a panel, not a row in Export** (owner's call, T32): Export is about files (its
  Audio/MIDI and Whole song/This section toggles mean nothing for a link), and the panel has room to say what's
  shared and to fall back when the clipboard is blocked.
- **Audio is rendered in the browser, as 24-bit WAV only** (T26): no server and no library; every DAW imports
  it. The render drives Tone's offline clock in slices instead of `Tone.Offline` (see Export) for speed,
  progress and Cancel.
- **`Track` stays as "one section seen with the song's settings"** (lenses) rather than every function learning
  about songs: the chord editing rules didn't change at all.
- **One undo history for the song**, and undo opens the section it changes, rather than a history per section
  (which would make undoing a key change ambiguous).
- **One scheduler for a section and the song** (T24, instead of a separate `scheduleSong`): a section is a song of
  one block, so the two can't drift apart.
- **A synth per sound, not a synth swap at each block start** (T24): swapping disposes the old synth, which cuts its
  tails and races the notes Tone already queued ahead; keeping one per sound in use avoids both.
- **"Make a new section from this" on a block makes that block unique** (T24): the natural reading on a timeline
  (Ableton's "make unique"); the other repeats stay linked to the original.
- **Right-click on a block doesn't switch section; a click does**, so the menu's "Edit this section" means something
  and right-clicking around the song doesn't move the editor.
- **A lookahead limiter in an AudioWorklet, not Web Audio's compressor, a clipper or quieter presets** (owner's
  call, T28): `DynamicsCompressorNode` (behind `Tone.Limiter`) has a soft knee, a ratio of at most 20 and automatic
  makeup gain, so it's never a brickwall (a hard-knee one still peaked +2 dBFS); a clipper crunches kicks; turning
  every preset down ~5 dB makes everything quieter. The limiter costs some loudness on the busiest presets (see
  Levels) and 5 ms of playback latency (not compensated; the WAV is).
- **The offline copy is a ~100-line worker of our own, not Workbox / vite-plugin-pwa** (T33): one page and a few
  hashed files need two rules (page network first, files cache first), and no dependency to keep up. **Network first
  for the page** means a deploy reaches everyone online on their next load; **skipWaiting + a Reload notice** (owner's
  call) means an open tab is never reloaded under someone mid-song.
- **Standalone everywhere, with a welcome for the iPhone catch** (owner's call, T33, reversing T30's `display:
  browser`): the alternative, `minimal-ui` (installable on computers and Android, a Safari bookmark on iPhone),
  couldn't be checked without a device and isn't an app on iPhone.
- **Double/Half ripple the chords after them, and never grow the track** (T35): "as if that stretch played at a
  different speed" keeps touching chords touching; growing the section's length instead would break the
  fixed-length model, so a Double that doesn't fit is disabled with the reason.
- **A section's color is fixed when it's made** (T35), not derived from its name or position: renaming or
  reordering never repaints it, and duplicates can differ from the original.
- **The saved history stores each section once** (owner's call in T23): plain copies would let one big song fill the
  browser's storage, and full storage silently stops saving.

## Planned / possible next

Lives in `TICKETS.md` (Up next, then Backlog), not here.

## Tech stack

- Vite + React 19 + TypeScript, Vitest (tests), oxlint (lint).
- `tonal`: theory (keys, modes, chords, notes).
- `tone`: audio via `Tone.getTransport()` (PolySynth for chords, a separate synth for
  the metronome).
- `@tonejs/midi`: MIDI export.

## Architecture

Logic lives in **pure, tested modules**; React components and `audio.ts` only wire
them up.

- `src/music/` (framework-free)
  - `timeline.ts`: track model and **all editing rules** as pure functions
    `(clips, ...) => clips`: resize, insert, reorder, drop planning (single and group),
    duplicate (`planDuplicate`), nudge (`nudgeClips`), group resize (`resizeClips`), `fillSpace`, Double/Half
    (`scaleClips`), add/replace/remove, fit/rescale; time signatures (`sigBarTicks`, `sigBeatTicks`),
    grids (`gridStep`, `snap`, `stepGrid`), `playbackEnd`, `metronomeClicks`, `chordTimes` (a track's chords in
    seconds, for hearing a session).
    Clips treat their chord as opaque; `planGroupDrop` is an internal helper of `planDrop`.
  - `chord.ts`: the chord model: types, names, notes, voicing/inversions, slash bass
    (`withBass`, `bassNote`, `soundingNotes`), note toggling (`fromIntervals` canonicalizes).
  - `parse.ts`: reading typed chords: names (`parseChord`), note lists
    (`chordFromNotes`), roman numerals (`parseNumeral`), all via `readChordInput`.
  - `suggest.ts`: ideas for a spot in the progression (`suggestForSpot`), and the chords
    heard around it (`inContext`).
  - `theory.ts`: scales/modes (`MODE_INFO`), the key's chords (`degreeChord`, sizes in
    `FLAVORS`), `romanNumeral`, `rootDegree`, `chordToKey`, `stackChord` (chords from any scale).
  - `home.ts`: Home: what a home change means (`homeMove`, `sameNotes`), detection
    (`rankHomes`, `detectHome`, `keyCandidates`, `homeReason`, `suggestHome`), and Spice chords
    (`spiceChords`, for "Add color").
  - `analysis.ts`: fit to the key (diatonic / borrowed / secondary dominant / passing
    diminished / tritone sub / outside) and tension, in plain words.
  - `voicing.ts`: `smoothVoicing` (voice leading via inversions), `fitOctave`.
  - `flavors.ts`: the Flavors tab, grouped by fit and ordered most expected first.
  - `progressions.ts`: the progression library (genres, each progression's preset and tempo), its layout on
    a track, `progressionMusic` (a progression ready to hear), `progressionTrack` (taking its chords,
    instruments or both) and `searchProgressions` (the browser's list).
  - `segments.ts`: what plays as segments (a section, or one per song block): `renderSegments`, `segmentAt`,
    `segmentsEnd`, pure (playback, MIDI and audio export share it).
  - `bounce.ts`: what an audio export plays, in seconds (`bouncePlan`: notes, drum hits, level moves, the tail), pure.
  - `wav.ts`: WAV files (`encodeWav`: 24-bit PCM; `trimTail`; `renderedWav`), pure.
  - `limiter.ts`: the master limiter's DSP (`createLimiter`: lookahead brickwall, −1 dBFS ceiling), pure and
    tested, and `limiterWorkletSource` (the AudioWorklet module as text, built from `createLimiter`'s own source:
    Tone's context wraps worklet modules in a function, so they can't `import`; Tone ships its worklets the same
    way). `createLimiter` must stay self-contained (only its arguments and globals).
  - `audio.ts`: Tone.js playback of the three parts (a synth per sound in use, drum kit, per-part
    volume, the master limiter: `makeLimiter`, loaded once per audio context by `loadLimiter`, passing audio straight
    through until its module is ready), one `schedule` for a section or the song, seeking, metronome. The only module
    touching Web Audio.
    Previews (`previewChord`, `previewProgression`, `previewSession`: loops, or `passes` times) and `silenceAll`.
    `renderAudio`: the audio export, offline (see Export).
  - `patterns.ts`: chord/bass/drum patterns and `renderTrack` (all notes played), pure.
  - `grooves.ts`: groove settings, presets, matching, validation.
  - `sound.ts`: instrument presets (Tone options as data), brightness → cutoff, levels.
  - `midi.ts`: MIDI export of any parts, from `renderSegments` (`songMidi`; `trackMidi` is one segment), with markers.
- `src/song.ts`: the `Song` document (sections, arrangement, shared key/tempo/meter), validation (`isSong`),
  migration from tracks (`migrateSong`), packed history storage, the lenses (`sectionTrack`, `withSectionTrack`),
  section edits (add / rename / copy / remove), labels and colors, `changedSection`, song-wide changes, the
  arrangement (`blockSpans`, `songTicks`, `songSegments`, `insertBlocks`, `moveBlocks`, `duplicateBlocks`,
  `removeBlocks`, `forkBlock`, `blockGap`, `stepGap`) and `formatDuration`.
- `src/track.ts`: the `Track` type (one section seen with the song's settings: chords, key, meter, groove, BPM;
  tempo bounds), defaults, validation, migration of stored tracks, `withMusic`.
- `src/color.ts`: section colors (`distinctColor`, `SECTION_SWATCHES`, `colorDistance` in OKLab, `isHexColor`).
- `src/names.ts`: `uniqueName` ("Verse 2", "Untitled session 3"), `exportFileName` ("My song - Bass.wav").
- `src/download.ts`: `downloadFile` (save bytes as a file: backups, MIDI, WAV).
- `src/history.ts`: undo/redo (pure transitions + `useHistory`, optionally persisted, with `encode`/`decode`).
- `src/persist.ts`: localStorage helpers + `usePersistentState`, `copyKeys`/`removeKeys`, the save status
  (`useSaveStatus`) and `askToKeepStorage`.
- `src/session.ts`: sessions (keys, list, folders, favorites, sort/filter, migration `prepareSessions`,
  summaries; `useSessions`).
- `src/backup.ts`: backup files (`downloadBackup`, `readBackup`, `planImport`).
- `src/share.ts`: share links (`toShared` / `fromShared`, `isSafeSong`, `encodeShare` / `decodeShare` with their
  size caps, `shareUrl`, `sharedPayload`, `planShared`); the codec is async (`CompressionStream`), the rest pure.
- `src/serviceWorker.ts`: the offline copy's worker as text (`serviceWorkerSource`), what it saves (`precacheList`)
  and its version (`buildVersion`), pure; `vite.config.ts` writes it as `dist/sw.js`.
- `src/pwa.ts`: registers the worker (production only), the "update ready" state, the install prompt (`usePwa`,
  `install`), `isInstalled`, `installHint`.
- `src/platform.ts`: Mac vs Windows modifiers (`copyKey`, `freeKey`, `nudgeKey`), `scrollMotion` (reduced motion).
- `src/selection.ts`: selection rules (`clickSelect`, `selectAll`, `pruneSelection`), for clips and song blocks.
- `src/shortcuts.ts`: key → action (`shortcutFor`); App executes actions.
- `src/dropLabel.ts`: drag preview labels (`describeDrop`, `heldName`; `describeBlockDrop` for the song), and what a
  screen reader hears (`clipSpokenName`, `blockSpokenName`, `spokenPosition`, `doneLabel`).
- `src/components/`
  - `Timeline.tsx`: ruler + playhead, track, clips, resize handles, drag preview tags,
    and the empty track's start buttons (passed in as `emptyState`).
    Converts pointer positions to ticks; holds no editing rules.
  - `useChordDrag.ts`: pointer drag for clips (click vs drag threshold, Esc cancel,
    click modifiers, live copy/free modifiers).
  - `TimeSignatureControl.tsx`: preset menu + Custom pickers.
  - `SongMenu.tsx`: the song button and popover; `KeyPanel.tsx` (the key, its left half) and
    `OptionsMenu.tsx` (`TempoInput`, `TimingFields`: time signature, length, grid) fill it.
  - `Panel.tsx`: the collapsible panel (Song, Voicing, Instruments). The chord details are a plain
    `section.details-panel` (no X).
  - `Modal.tsx`: the modal window both browsers use (portal, backdrop, Esc, Tab kept inside, focus taken
    back; the app's shortcuts are off while a `.modal-backdrop` exists).
  - `ChordMenu.tsx`: the right-click / ⋯ menu of actions on chords (rows come from `App`), reused for sections and
    empty track space. `ColorMenu.tsx`: a section's color (same frame).
  - `SectionBar.tsx`: the section chips and "+ Section" (see Visual design); `tint.ts` their color.
  - `SongPanel.tsx` (the Song panel and song timeline) + `useBlockDrag.ts` (see The song timeline).
  - `ChordInspector.tsx`, `NotesLane.tsx`, `ProgressionBrowser.tsx` (the progression window),
    `HomeNotice.tsx`, `SaveWarning.tsx` (storage refused a save), `ErrorBoundary.tsx` (the crash screen),
    `SessionBrowser.tsx` (the sessions trigger + window),
    `InstrumentsPanel.tsx`, `ExportMenu.tsx` + `ExportStatus.tsx`, `ShareMenu.tsx` + `ShareNotice.tsx`,
    `UpdateNotice.tsx` + `InstalledWelcome.tsx` (see Site basics)
    (+ `useDropdown.ts`): see Behavior.
    The lane renders inside `Timeline` and follows the playhead via the `--playhead`
    CSS variable set on `.timeline`.
- `e2e/`: browser smoke tests (`harness.ts` starts Vite + Chrome, seeds tracks, `openLink` opens a URL in a fresh
  browser; `smoke.e2e.ts`), and `offline.e2e.ts` (a real production build served by `vite preview`: offline
  reload, a rebuild playing a deploy, the installed app's welcome).
- `src/App.tsx`: `App` (the sessions shell, which also opens shared links) and `Workspace` (state: the song history and the edited section,
  edited through a small `track` adapter over the lenses,
  settings, selection, play state, playhead; wiring and layout), keyed by session. Drag previews are `planDrop(...)` rendered in place of the clips.

## Conventions

- Run `npm run check` (lint, tests, then typecheck + production build) before calling
  work done. While working, `npm test` and `npx tsc -b` are the fast checks.
- `npm run e2e` runs the browser smoke tests (`e2e/*.e2e.ts`, `vitest.e2e.config.ts`): a real
  headless Chrome drives drags, resize, the ruler and keyboard edits. Not in `npm run check`,
  but CI runs it as its own `e2e` job (ubuntu, `CHROME_PATH=/usr/bin/google-chrome`); run it
  locally after touching drag, resize, playhead or shortcut code.
- Any rule change gets a test next to its module (`*.test.ts`). `timeline.test.ts`
  checks invariants for **every** custom time signature; keep it passing when touching
  meters, snapping, or rescaling.
- Asset paths are relative (`base: './'` in `vite.config.ts`) so the build works on
  any static host; don't add absolute `/` asset URLs.
- Audio must be started from a user gesture (`Tone.start()` / `ensureAudio()`).
- Match existing code style: small pure functions with doc comments explaining *why*,
  no editing logic in components.

## Verifying

- Unit tests cover the rules; they can't see layout or hear audio. `npm run e2e` (about 40 s: smoke ~35 s, offline ~7 s)
  covers the real-pointer flows: it starts its own Vite server on a free port, uses
  `playwright-core` with the installed Chrome (`CHROME_PATH` overrides; Mac and Linux paths are
  tried), seeds `chords:v1:track` in localStorage (`seedTrack` in `e2e/harness.ts`) and reads
  clips from the DOM. Add a case there when a new pointer or keyboard flow lands. It also
  checks the layout at ten widths (no sideways scroll, the progression browser on screen) and
  that the phone header keeps its two rows. `offline.e2e.ts` builds the app (in production mode: Vitest sets
  `NODE_ENV=test`, which would leave out the worker) into a temp folder and rebuilds it to play deploys.
- The service worker only runs in a build: `npm run build`, then the `chords-prod` preview (port 4173). It stays
  registered for that origin in the browser pane; it's network first, so a new build shows on reload.
- For UI: run the dev server and drive the installed Chrome headlessly, e.g.
  `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new
  --screenshot=out.png --window-size=1280,800 http://localhost:5173/`, or a
  `playwright-core` script (no browser download; `executablePath` = that Chrome) for
  clicks, drags, and keys. Use a scratch directory for these, not the repo. Wait for
  `.track` before interacting. To screenshot a populated track, seed it
  temporarily (e.g. edit `DEFAULT_TRACK`) and revert.
- Audio (timing, sound, metronome feel) can't be verified by an agent; say so and ask
  the owner to listen.

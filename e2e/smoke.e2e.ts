import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Page } from 'playwright-core'
import { barPoint, clips, CMD, COPY, drag, names, NUDGE, open, openLink, pointIn, seedTrack, startApp, stopApp, type App } from './harness.ts'

/** Four chords, one per bar: C F G Am. */
const full = () => seedTrack([{ chord: 'C', bar: 0 }, { chord: 'F', bar: 1 }, { chord: 'G', bar: 2 }, { chord: 'Am', bar: 3 }])
/** One C in the first bar, the rest of the track empty. */
const sparse = () => seedTrack([{ chord: 'C', bar: 0 }])

let app: App
let page: Page | undefined
beforeAll(async () => {
  app = await startApp()
})
afterAll(() => stopApp(app))

/** Each test gets a fresh browser context with its own saved track. */
async function start(history: unknown) {
  await page?.context().close()
  const fresh = await open(app, history)
  page = fresh
  return fresh
}
afterAll(() => page?.context().close())

/** Batch bar → + Create group: it's named "Verse" with its name field open; Enter keeps the name. */
async function createGroup(p: Page) {
  await p.getByRole('button', { name: '+ Create group' }).click()
  await p.locator('.group-name-input').waitFor()
  await p.keyboard.press('Enter')
  await p.locator('.group-name-input').waitFor({ state: 'detached' })
}

/** Like start, but a fresh browser with nothing saved opening a link (a shared song). */
async function startAt(url: string) {
  await page?.context().close()
  const fresh = await openLink(app, url)
  page = fresh
  return fresh
}

describe('dragging', () => {
  it("dropping on a chord's edge reorders", async () => {
    const p = await start(full())
    // C onto the right edge of G: F G C Am.
    await drag(p, await pointIn(p, 0, 0.5), await pointIn(p, 2, 0.92))
    expect(await names(p)).toEqual(['F', 'G', 'C', 'Am'])
  })

  it("dropping on a chord's middle swaps", async () => {
    const p = await start(full())
    await drag(p, await pointIn(p, 0, 0.5), await pointIn(p, 2, 0.5))
    expect(await names(p)).toEqual(['G', 'F', 'C', 'Am'])
  })

  it('copy-drag copies instead of moving', async () => {
    const p = await start(full())
    // A copy dropped on F's middle replaces F; the original C stays.
    await drag(p, await pointIn(p, 0, 0.5), await pointIn(p, 1, 0.5), COPY)
    expect(await names(p)).toEqual(['C', 'C', 'G', 'Am'])
  })
})

describe('resizing', () => {
  it("a longer chord trims its neighbor and doesn't move the far end", async () => {
    const p = await start(full())
    const before = await clips(p)
    const handle = await p.locator('.track .clip').nth(0).locator('.handle.end').boundingBox()
    if (!handle) throw new Error('No handle')
    const y = handle.y + handle.height / 2
    const x = handle.x + handle.width / 2
    const half = (before[0].right - before[0].left) / 2
    await drag(p, [x, y], [x + half, y])
    const after = await clips(p)
    expect(after[0].right).toBeGreaterThan(before[0].right + half * 0.6)
    expect(after[1].left).toBeGreaterThan(before[1].left + half * 0.6)
    expect(after[1].right).toBeCloseTo(before[1].right, 0)
    expect(after[2].left).toBeCloseTo(before[2].left, 0)
  })
})

describe('selecting and stretching several chords (T35)', () => {
  /** C in bar 1 and G in bar 3, bars 2 and 4 empty. */
  const gappy = () => seedTrack([{ chord: 'C', bar: 0 }, { chord: 'G', bar: 2 }])
  const barX = barPoint

  it('dragging across empty space selects every chord it touches', async () => {
    const p = await start(gappy())
    await drag(p, await barX(p, 3.5), await barX(p, 0.5))
    expect((await clips(p)).map((c) => c.selected)).toEqual([true, true])
    // The band stays as a highlighted time range (for grouping or looping it), no longer a live marquee.
    expect(await p.locator('.marquee:not(.time-range)').count()).toBe(0)
    // Starting in empty space and touching only G selects only G.
    await drag(p, await barX(p, 1.5), await barX(p, 2.5))
    expect((await clips(p)).map((c) => c.selected)).toEqual([false, true])
  })

  it("dragging one selected chord's edge stretches every selected chord the same amount", async () => {
    const p = await start(full())
    await p.mouse.click(...(await pointIn(p, 0, 0.5)))
    await p.keyboard.down(CMD)
    await p.mouse.click(...(await pointIn(p, 2, 0.5)))
    await p.keyboard.up(CMD)
    const before = await clips(p)
    const handle = await p.locator('.track .clip').nth(0).locator('.handle.end').boundingBox()
    if (!handle) throw new Error('No handle')
    const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height / 2]
    const quarter = (before[0].right - before[0].left) / 4
    await drag(p, [x, y], [x + quarter, y])
    const after = await clips(p)
    expect(after.map((c) => c.selected)).toEqual([true, false, true, false])
    expect(after[0].right - before[0].right).toBeCloseTo(quarter, -1)
    expect(after[2].right - before[2].right).toBeCloseTo(quarter, -1)
    expect(after[1].left - before[1].left).toBeCloseTo(quarter, -1)
    expect(after[3].right).toBeCloseTo(before[3].right, 0)
    // One undo step.
    await p.keyboard.press(`${CMD}+z`)
    expect((await clips(p)).map((c) => Math.round(c.right))).toEqual(before.map((c) => Math.round(c.right)))
  })

  it('right-click on empty space: Extend chord stretches the chord before it', async () => {
    const p = await start(gappy())
    await p.mouse.click(...(await barX(p, 1.5)), { button: 'right' })
    const menu = p.locator('.chord-menu')
    expect(await menu.locator('.chord-menu-title').textContent()).toBe('Empty space')
    await menu.getByRole('menuitem', { name: /Extend .* over gap/ }).click()
    const [c, g] = await clips(p)
    expect(g.left - c.right).toBeLessThan(6)
  })

  it('Half length on a chord pulls the chords after it in; Double makes it whole again', async () => {
    const p = await start(full())
    const before = await clips(p)
    await p.mouse.click(...(await pointIn(p, 1, 0.5)), { button: 'right' })
    await p.getByRole('menuitem', { name: 'Half length' }).click()
    const half = await clips(p)
    expect(half[1].right - half[1].left).toBeCloseTo((before[1].right - before[1].left) / 2 - 2, -1)
    expect(half[2].left - half[1].right).toBeLessThan(6)
    // A full track can't double the first chord… but F has room now.
    await p.mouse.click(...(await pointIn(p, 1, 0.5)), { button: 'right' })
    await p.getByRole('menuitem', { name: 'Double length' }).click()
    expect((await clips(p)).map((c) => Math.round(c.left))).toEqual(before.map((c) => Math.round(c.left)))
    await p.mouse.click(...(await pointIn(p, 0, 0.5)), { button: 'right' })
    expect(await p.getByRole('menuitem', { name: 'Double length' }).isDisabled()).toBe(true)
  })
})

describe('playhead', () => {
  it('clicking the ruler moves it there', async () => {
    const p = await start(full())
    const ruler = await p.locator('.ruler').boundingBox()
    if (!ruler) throw new Error('No ruler')
    const [x] = await barPoint(p, 2) // the start of bar 3 (a grid point)
    await p.mouse.click(x, ruler.y + ruler.height / 2)
    const line = await p.locator('.track .playhead').boundingBox()
    expect(Math.abs((line?.x ?? -999) - x)).toBeLessThan(4)
  })
})

describe('keyboard editing', () => {
  it('Tab reaches the chords as one stop; Enter selects, ←/→ move focus and selection; drops are announced', async () => {
    const p = await start(full())
    const focused = () => p.locator(':focus').getAttribute('aria-label')
    // Back from the first tab of the Bottom Dock after the track: the track is one stop, on its first chord.
    await p.getByRole('tab', { name: 'Ideas for this spot' }).focus()
    await p.keyboard.press('Shift+Tab')
    expect(await focused()).toBe('C, bar 1, in key')
    expect((await clips(p)).some((c) => c.selected)).toBe(false)
    await p.keyboard.press('Enter')
    expect((await clips(p))[0].selected).toBe(true)
    await p.keyboard.press('ArrowRight')
    expect(await focused()).toBe('F, bar 2, in key')
    expect((await clips(p)).map((c) => c.selected)).toEqual([false, true, false, false])
    // Only one chord is a Tab stop.
    expect(await p.locator('.track [tabindex="0"]').count()).toBe(1)
    // A drop says what it did, politely.
    await drag(p, await pointIn(p, 0, 0.5), await pointIn(p, 2, 0.5))
    expect(await p.locator('[role="status"]').textContent()).toBe('Swapped C ⇄ G')
  })

  it('⌘D duplicates the selection and ⌘Z undoes it', async () => {
    const p = await start(full())
    await p.mouse.click(...(await pointIn(p, 0, 0.5)))
    expect((await clips(p))[0].selected).toBe(true)
    await p.keyboard.press(`${CMD}+d`)
    const dup = await names(p)
    expect(dup).toHaveLength(5)
    expect(dup.slice(0, 2)).toEqual(['C', 'C'])
    await p.keyboard.press(`${CMD}+z`)
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am'])
  })

  it('right-click opens the chord menu on that chord; Duplicate adds a copy; Esc closes it', async () => {
    const p = await start(full())
    await p.mouse.click(...(await pointIn(p, 1, 0.5)), { button: 'right' })
    const menu = p.locator('.chord-menu')
    await menu.waitFor()
    // The right-clicked chord got selected, and the menu names it.
    expect((await clips(p))[1].selected).toBe(true)
    expect(await menu.locator('.chord-menu-title').textContent()).toBe('F')
    await p.keyboard.press('Escape')
    expect(await menu.count()).toBe(0)
    expect((await clips(p))[1].selected).toBe(true) // Esc closed the menu, it didn't deselect
    await p.mouse.click(...(await pointIn(p, 1, 0.5)), { button: 'right' })
    await menu.getByRole('menuitem', { name: /^Duplicate/ }).click()
    expect(await menu.count()).toBe(0)
    expect(await names(p)).toEqual(['C', 'F', 'F', 'G', 'Am'])
    await p.keyboard.press(`${CMD}+z`)
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am'])
  })

  it('Ctrl+click toggles the selection instead of opening the menu (Mac)', async () => {
    const p = await start(full())
    await p.mouse.click(...(await pointIn(p, 0, 0.5)))
    await p.keyboard.down('Control')
    await p.mouse.click(...(await pointIn(p, 1, 0.5)))
    await p.keyboard.up('Control')
    expect(await p.locator('.chord-menu').count()).toBe(0)
    expect((await clips(p)).map((c) => c.selected)).toEqual([true, true, false, false])
  })

  it('⌥→ / Ctrl+→ nudges a chord into empty space', async () => {
    const p = await start(sparse())
    await p.mouse.click(...(await pointIn(p, 0, 0.5)))
    const before = (await clips(p))[0]
    await p.keyboard.press(`${NUDGE}+ArrowRight`)
    const after = (await clips(p))[0]
    expect(after.left).toBeGreaterThan(before.left + 1)
    expect(after.right - after.left).toBeCloseTo(before.right - before.left, 0)
  })
})

describe('voicing', () => {
  /**
   * Each chord's shape in the notes lane: the gaps between its notes in px, one string per chord.
   * (Gaps, not positions: the lane grows or shrinks as chords move, shifting every row.)
   */
  const lane = (p: Page) =>
    p.$$eval('.lane-clip', (els) =>
      els.map((el) => {
        const tops = [...el.querySelectorAll('.lane-note')]
          .map((n) => parseFloat(/top:\s*([\d.]+)px/.exec(n.getAttribute('style') ?? '')?.[1] ?? '0'))
          .sort((a, b) => a - b)
        return tops.slice(1).map((t, i) => t - tops[i]).join(',')
      }),
    )

  it('Voicing toggle unfolds the piano roll seamlessly under the track beside Smooth voicing', async () => {
    const p = await start(full())
    const voicing = p.getByRole('button', { name: 'Voicing', exact: true })
    const smooth = p.getByRole('button', { name: 'Smooth voicing' })
    expect(await voicing.getAttribute('aria-pressed')).toBe('false')
    expect(await p.locator('.notes-lane').count()).toBe(0)
    await voicing.click()
    expect(await voicing.getAttribute('aria-pressed')).toBe('true')
    await p.locator('.notes-lane.attached').waitFor()
    expect(await smooth.isEnabled()).toBe(true)
  })

  it('clicking a chord in the notes lane selects it, and ↑ changes only that chord', async () => {
    const p = await start(full())
    await p.getByRole('button', { name: 'Voicing', exact: true }).click()
    await p.locator('.lane-clip').nth(2).waitFor()
    const before = await lane(p)
    const box = await p.locator('.lane-clip').nth(2).boundingBox()
    if (!box) throw new Error('No lane chord')
    await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    expect((await clips(p)).map((c) => c.selected)).toEqual([false, false, true, false])
    await p.keyboard.press('ArrowUp')
    const after = await lane(p)
    expect(after[2]).not.toBe(before[2])
    expect([after[0], after[1], after[3]]).toEqual([before[0], before[1], before[3]])
  })
})

describe('adding and previewing', () => {
  it('double-clicking empty space adds a spot', async () => {
    const p = await start(sparse())
    await p.mouse.dblclick(...(await barPoint(p, 2.8)))
    expect(await names(p)).toEqual(['C', '?'])
  })

  it('clicking an idea changes the chord, and Back restores it', async () => {
    const p = await start(full())
    await p.mouse.click(...(await pointIn(p, 1, 0.5)))
    await p.locator('.ideas-grid').waitFor()
    expect(await p.locator('.card-hear').count()).toBe(0)
    await p.getByRole('button', { name: /^Back to/ }).waitFor({ state: 'detached' })
    await p.locator('.idea:not(.current)').first().click()
    expect(await names(p)).not.toEqual(['C', 'F', 'G', 'Am'])
    await p.getByRole('button', { name: 'Back to F' }).click()
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am'])
  })
})

describe('groups on the single timeline', () => {
  const groupNames = (p: Page) => p.locator('.group-header-name').allTextContents()

  it('creates groups from selected chords, duplicates independently, recolors, loops, and ungroups', async () => {
    const p = await start(full())
    // Fresh progression starts clean with no group rail until a group is created.
    expect(await p.locator('.group-rail').count()).toBe(0)

    // Select all 4 chords -> Batch Bar -> Create group.
    await p.keyboard.press(`${CMD}+a`)
    await createGroup(p)
    await p.locator('.group-rail').waitFor()
    expect(await groupNames(p)).toEqual(['Verse'])

    // Color… from the group header's ⋯ menu, one undo step.
    const tint = () => p.locator('.group-header').first().evaluate((el) => el.getAttribute('style') ?? '')
    const beforeTint = await tint()
    await p.locator('.group-more').first().click()
    await p.getByRole('menuitem', { name: 'Color…' }).click()
    await p.getByRole('radio', { name: 'Green' }).click()
    expect(await tint()).not.toBe(beforeTint)
    await p.keyboard.press(`${CMD}+z`)
    expect(await tint()).toBe(beforeTint)

    // Select group header -> ⌘D duplicates independently and grows the song to 8 bars!
    await p.locator('.group-header').first().click()
    await p.keyboard.press(`${CMD}+d`)
    expect(await groupNames(p)).toEqual(['Verse', 'Verse 2'])
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am', 'C', 'F', 'G', 'Am'])

    // Rename the second group to Chorus.
    await p.locator('.group-more').nth(1).click()
    await p.getByRole('menuitem', { name: 'Rename' }).click()
    await p.locator('.group-name-input').fill('Chorus')
    await p.keyboard.press('Enter')
    expect(await groupNames(p)).toEqual(['Verse', 'Chorus'])

    // Decoupled: editing a chord in Chorus leaves Verse untouched.
    await p.locator('.clip').nth(4).click()
    await p.getByLabel('Type any chord').fill('Dm')
    await p.keyboard.press('Enter')
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am', 'Dm', 'F', 'G', 'Am'])

    // Double-clicking a group header sets the loop bracket around it.
    await p.locator('.group-header').nth(1).dblclick()
    await p.locator('.loop-range-pill').waitFor()
    expect(await p.locator('.loop-range-pill').textContent()).toContain('5–8')

    // Reload keeps both groups and all chords.
    await p.reload()
    await p.waitForSelector('.track')
    expect(await groupNames(p)).toEqual(['Verse', 'Chorus'])
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am', 'Dm', 'F', 'G', 'Am'])

    // Ungroup removes the Chorus frame while keeping its chords.
    await p.locator('.group-more').nth(1).click()
    await p.getByRole('menuitem', { name: 'Ungroup', exact: true }).click()
    expect(await groupNames(p)).toEqual(['Verse'])
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am', 'Dm', 'F', 'G', 'Am'])
  })

  it('highlights empty space on the timeline and creates an empty group via right-click', async () => {
    const p = await start(sparse())
    // Highlight bars 3–4 (empty space to the right of C in bar 1).
    await drag(p, await barPoint(p, 2.2), await barPoint(p, 3.8))
    await p.locator('.marquee.time-range').waitFor()
    // Right-click the highlighted range -> Create group.
    await p.mouse.click(...(await barPoint(p, 3)), { button: 'right' })
    await p.getByRole('menuitem', { name: /Create group/ }).click()
    // A picker of names opens at the menu.
    await p.getByRole('menuitem', { name: 'Verse', exact: true }).click()
    expect(await groupNames(p)).toEqual(['Verse'])
  })
})

describe('zoom navigator, voicing bands, and decoupled bass & drums tracks', () => {
  it('zooms out and fits with ZoomNavigator, shows group bands in Voicing, and splits/deletes instrument clips', async () => {
    const p = await start(full())
    // Default 4-bar view.
    expect(await p.locator('.zoom-btn.active').first().textContent()).toBe('4b')

    // Create a group and duplicate it to 8 bars.
    await p.keyboard.press(`${CMD}+a`)
    await createGroup(p)
    await p.locator('.group-header').first().click()
    await p.keyboard.press(`${CMD}+d`)
    expect(await p.locator('.group-header').count()).toBe(2)

    // Zoom out and Fit whole song.
    await p.getByRole('button', { name: 'Zoom out' }).click()
    await p.getByRole('button', { name: 'Fit' }).click()
    expect(await p.locator('.zoom-btn.active').last().textContent()).toBe('Fit')

    // Voicing shows Group bands across the full song piano roll.
    await p.getByRole('button', { name: 'Voicing', exact: true }).click()
    await p.locator('.notes-lane').waitFor()
    expect(await p.locator('.lane-group-band').count()).toBe(2)

    // Bass & Drums tracks toggle open with aligned track headers & clips.
    await p.getByRole('button', { name: /Bass & Drums/ }).click()
    await p.locator('.track-headers').waitFor()
    await p.locator('.inst-lane-bass .inst-clip').waitFor()
    await p.locator('.inst-lane-drums .inst-clip').waitFor()
    expect(await p.locator('.inst-lane-drums .inst-clip').count()).toBe(1)

    // Click the Drums clip -> opens clip editor in Bottom Dock -> Split into 2 clips -> Delete one -> Undo restores.
    await p.locator('.inst-lane-drums .inst-clip').first().click()
    await p.locator('.inst-clip-editor-drums').waitFor()
    await p.locator('.inst-clip-editor-drums').getByRole('button', { name: 'Split' }).click()
    expect(await p.locator('.inst-lane-drums .inst-clip').count()).toBe(2)
    await p.locator('.inst-clip-editor-drums').getByRole('button', { name: 'Delete' }).click()
    expect(await p.locator('.inst-lane-drums .inst-clip').count()).toBe(1)
    await p.keyboard.press(`${CMD}+z`)
    expect(await p.locator('.inst-lane-drums .inst-clip').count()).toBe(2)
  })
})

describe('chord menu', () => {
  it('closes when you click a chord, and stays closed', async () => {
    const p = await start(full())
    await p.mouse.click(...(await pointIn(p, 1, 0.5)), { button: 'right' })
    await p.locator('.chord-menu').waitFor()
    await p.mouse.click(...(await pointIn(p, 2, 0.5)))
    await p.locator('.chord-menu').waitFor({ state: 'detached' })
    await p.mouse.click(...(await pointIn(p, 2, 0.5)))
    expect(await p.locator('.chord-menu').count()).toBe(0)
  })
})

describe('a grouped multi-track song at every width', () => {
  it('scrolls its timeline sideways inside, never the page; Export and Share stay on screen', async () => {
    const p = await start(full())
    await p.keyboard.press(`${CMD}+a`)
    await createGroup(p)
    await p.locator('.group-header').first().click()
    await p.keyboard.press(`${CMD}+d`)
    await p.getByRole('button', { name: 'Voicing', exact: true }).click()
    await p.getByRole('button', { name: /Bass & Drums/ }).click()
    expect(await p.locator('.group-header').count()).toBe(2)
    const overflow = () => p.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')
    for (const width of [320, 360, 375, 430, 600, 640, 768, 900, 1024, 1280]) {
      await p.setViewportSize({ width, height: 900 })
      expect(await overflow(), `${width}px: no sideways page scroll`).toBeLessThanOrEqual(0)
      await p.locator('.export-menu .dropdown-trigger').click()
      await p.getByRole('button', { name: 'Whole song' }).waitFor()
      const menu = await p.locator('.export-panel').boundingBox()
      if (!menu) throw new Error('No Export menu')
      expect(menu.x, `${width}px: Export menu starts on screen`).toBeGreaterThanOrEqual(0)
      expect(menu.x + menu.width, `${width}px: Export menu ends on screen`).toBeLessThanOrEqual(width)
      expect(await overflow(), `${width}px: nothing runs off with the menu open`).toBeLessThanOrEqual(0)
      await p.keyboard.press('Escape')
      // The Share panel too.
      await p.getByRole('button', { name: 'Share this song' }).click()
      const share = await p.locator('.share-panel').boundingBox()
      if (!share) throw new Error('No Share panel')
      expect(share.x, `${width}px: Share panel starts on screen`).toBeGreaterThanOrEqual(0)
      expect(share.x + share.width, `${width}px: Share panel ends on screen`).toBeLessThanOrEqual(width)
      expect(await overflow(), `${width}px: nothing runs off with the Share panel open`).toBeLessThanOrEqual(0)
      await p.keyboard.press('Escape')
    }
  })
})

describe('layout at every width', () => {
  // Phones (smallest first), the widths between phone and desktop (where the toolbar wraps), tablet, laptop.
  for (const width of [320, 360, 375, 430, 600, 640, 768, 900, 1024, 1280]) {
    it(`${width}px: nothing runs off-screen, the progression browser included`, async () => {
      const p = await start(full())
      await p.setViewportSize({ width, height: 900 })
      // As a string: this file is type-checked for Node, which has no `document`.
      const overflow = () => p.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')
      expect(await overflow()).toBeLessThanOrEqual(0)
      await p.locator('.progressions-trigger').click()
      const panel = await p.locator('.prog-browser').boundingBox()
      if (!panel) throw new Error('No progression browser')
      expect(panel.x).toBeGreaterThanOrEqual(0)
      expect(panel.x + panel.width).toBeLessThanOrEqual(width)
      // The Use buttons stay on screen too.
      const use = await p.getByRole('button', { name: 'Use both' }).boundingBox()
      expect(use!.x + use!.width).toBeLessThanOrEqual(width)
      expect(use!.y + use!.height).toBeLessThanOrEqual(900)
      expect(await overflow()).toBeLessThanOrEqual(0)
    })
  }
})

describe('phone chip rows', () => {
  it('scrolls the picked genre chip fully into view', async () => {
    const p = await start(full())
    await p.setViewportSize({ width: 375, height: 800 })
    await p.locator('.progressions-trigger').click()
    const nav = p.locator('.prog-browser .session-sidebar')
    const last = nav.locator('.session-view').last()
    await last.click()
    await p.waitForTimeout(600) // smooth scroll
    const [row, chip] = [await nav.boundingBox(), await last.boundingBox()]
    if (!row || !chip) throw new Error('No chip row')
    expect(chip.x).toBeGreaterThanOrEqual(row.x - 1)
    expect(chip.x + chip.width).toBeLessThanOrEqual(row.x + row.width + 1)
  })
})

describe('phone header', () => {
  it('stays two clean rows: document & output on top, LCD transport & song settings below', async () => {
    const p = await start(full())
    for (const width of [320, 360, 375, 430, 600]) {
      await p.setViewportSize({ width, height: 800 })
      const top = async (selector: string) => Math.round((await p.locator(selector).boundingBox())!.y)
      const [logo, session, exp] = [await top('.logo-icon'), await top('.session-trigger'), await top('.export-menu .dropdown-trigger')]
      const [play, song] = [await top('.transport-lcd button.play'), await top('.song-menu .dropdown-trigger')]
      expect(Math.abs(logo - session), `${width}px: logo and session share row 1`).toBeLessThan(12)
      expect(Math.abs(session - exp), `${width}px: Export shares row 1`).toBeLessThan(12)
      expect(Math.abs(play - song), `${width}px: Play and song LCD share row 2`).toBeLessThan(8)
      expect(song, `${width}px: LCD row sits cleanly below top row`).toBeGreaterThan(session + 20)
      // The popover opens as a sheet that stays on screen.
      await p.locator('.song-menu .dropdown-trigger').click()
      const panel = await p.locator('.song-panel').boundingBox()
      if (!panel) throw new Error('No song popover')
      expect(panel.x, `${width}px: popover on screen (left)`).toBeGreaterThanOrEqual(0)
      expect(panel.x + panel.width, `${width}px: popover on screen (right)`).toBeLessThanOrEqual(width)
      await p.keyboard.press('Escape')
    }
  })
})

describe('finding the next step', () => {
  it('with no chord open, the dock prompts to click one; clicking one opens its ideas', async () => {
    const p = await start(full())
    await p.locator('.dock-empty-prompt').waitFor()
    await p.mouse.click(...(await pointIn(p, 1, 0.5)))
    await p.locator('.bottom-dock .ideas-grid').waitFor()
    expect(await p.locator('.dock-empty-prompt').count()).toBe(0)
  })
})

describe('progression browser', () => {
  const bpm = (p: Page) => p.locator('.song-menu .trigger-bpm').textContent()
  const preset = (p: Page) => p.locator('select[aria-label="Instrument preset"]').inputValue()
  /** Open the browser and find the Andalusian cadence (Acoustic, 104 BPM; Cm Bb Ab G in C). */
  const findAndalusian = async (p: Page) => {
    await p.locator('.progressions-trigger').click()
    await p.getByRole('searchbox', { name: 'Search progressions' }).fill('andalusian')
  }

  it('hearing one leaves the track alone', async () => {
    const p = await start(full())
    const [bpmBefore, presetBefore] = [await bpm(p), await preset(p)]
    await p.locator('.progressions-trigger').click()
    await p.locator('.prog-open').first().click()
    await p.getByRole('button', { name: 'Stop hearing Pop anthem' }).waitFor()
    await p.keyboard.press('Escape')
    expect(await p.locator('.prog-browser').count()).toBe(0)
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am'])
    expect([await bpm(p), await preset(p)]).toEqual([bpmBefore, presetBefore])
  })

  it('Use chords keeps your instruments and tempo', async () => {
    const p = await start(full())
    const [bpmBefore, presetBefore] = [await bpm(p), await preset(p)]
    await findAndalusian(p)
    await p.locator('.prog-open').first().click()
    await p.getByRole('button', { name: 'Use chords' }).click()
    expect(await p.locator('.prog-browser').count()).toBe(0)
    expect(await names(p)).toEqual(['Cm', 'Bb', 'Ab', 'G'])
    expect([await bpm(p), await preset(p)]).toEqual([bpmBefore, presetBefore])
  })

  it('Use both (↓ then Enter) takes its instruments and tempo too; one ⌘Z restores everything', async () => {
    const p = await start(full())
    const [bpmBefore, presetBefore] = [await bpm(p), await preset(p)]
    await findAndalusian(p)
    await p.keyboard.press('ArrowDown')
    await p.keyboard.press('Enter')
    expect(await p.locator('.prog-browser').count()).toBe(0)
    expect(await names(p)).toEqual(['Cm', 'Bb', 'Ab', 'G'])
    expect([await bpm(p), await preset(p)]).toEqual(['104 BPM', 'acoustic'])
    await p.evaluate('document.activeElement.blur()')
    await p.keyboard.press(`${CMD}+z`)
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am'])
    expect([await bpm(p), await preset(p)]).toEqual([bpmBefore, presetBefore])
  })

  it("the empty track's start button opens it", async () => {
    const p = await start(seedTrack([]))
    await p.getByRole('button', { name: 'Start from a progression' }).click()
    await p.locator('.prog-browser').waitFor()
  })
})

describe('export', () => {
  /** The WAV header's fields and the length of its audio in seconds. */
  const readWav = (bytes: Buffer) => ({
    riff: bytes.toString('ascii', 0, 4) + bytes.toString('ascii', 8, 12),
    channels: bytes.readUInt16LE(22),
    rate: bytes.readUInt32LE(24),
    bits: bytes.readUInt16LE(34),
    seconds: bytes.readUInt32LE(40) / (bytes.readUInt16LE(32) * bytes.readUInt32LE(24)),
  })
  /** The 24-bit samples (−1…1), interleaved. */
  const samples = (bytes: Buffer) => Array.from({ length: (bytes.length - 44) / 3 }, (_, i) => bytes.readIntLE(44 + i * 3, 3) / 0x800000)

  it('renders the mix to a WAV named after the session, and MIDI of one part', async () => {
    const p = await start(full())
    await p.locator('.export-menu .dropdown-trigger').click()
    await p.getByRole('button', { name: 'Audio (WAV)' }).click()
    const [download] = await Promise.all([p.waitForEvent('download'), p.getByRole('menuitem', { name: /All parts that are on/ }).click()])
    expect(download.suggestedFilename()).toBe('Untitled session.wav')
    const { readFile } = await import('node:fs/promises')
    const bytes = await readFile(await download.path())
    const wav = readWav(bytes)
    expect(wav).toMatchObject({ riff: 'RIFFWAVE', channels: 2, rate: 44100, bits: 24 })
    // 4 bars of 4/4 at 120 BPM = 8 s, plus at most 2 s of ring-out.
    expect(wav.seconds).toBeGreaterThanOrEqual(8)
    expect(wav.seconds).toBeLessThanOrEqual(10)
    // The limiter (an AudioWorklet in the offline render) keeps every sample at or under −1 dBFS
    // (Pop peaked at +3 dBFS without it), and its 5 ms delay is cut: the first chord starts the file.
    const audio = samples(bytes)
    const peak = audio.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    expect(peak).toBeLessThanOrEqual(10 ** (-1 / 20) + 1e-6)
    expect(peak).toBeGreaterThan(0.5)
    expect(audio.findIndex((v) => Math.abs(v) > 0.001)).toBeLessThan(2 * 44) // within 1 ms (stereo frames)
    expect(await p.locator('.export-status').count()).toBe(0)

    await p.locator('.export-menu .dropdown-trigger').click()
    await p.getByRole('button', { name: 'MIDI', exact: true }).click()
    const [midi] = await Promise.all([p.waitForEvent('download'), p.getByRole('menuitem', { name: /^Bass only/ }).click()])
    expect(midi.suggestedFilename()).toBe('Untitled session - Bass.mid')
  })

  it('shows progress while rendering, and Cancel stops it with nothing downloaded', async () => {
    // 8 bars at 30 BPM: about a minute of audio, long enough to cancel.
    const slow = full()
    const p = await start({ ...slow, present: { ...slow.present, bars: 8, bpm: 30 } })
    let downloads = 0
    p.on('download', () => downloads++)
    await p.locator('.export-menu .dropdown-trigger').click()
    await p.getByRole('button', { name: 'Audio (WAV)' }).click()
    await p.getByRole('menuitem', { name: /All parts that are on/ }).click()
    const status = p.locator('.export-status')
    await status.waitFor()
    expect(await status.textContent()).toMatch(/Rendering Untitled session\.wav… \d+%/)
    await status.getByRole('button', { name: 'Cancel' }).click()
    expect(await status.count()).toBe(0)
    await p.waitForTimeout(1500)
    expect(downloads).toBe(0)
  })
})

describe('key-change notice', () => {
  it('floats: showing and dismissing it never moves the track, and clicking it keeps the selection', async () => {
    const p = await start(full())
    await p.mouse.click(...(await pointIn(p, 1, 0.5)))
    const top = () => p.evaluate<number>("document.querySelector('.track').getBoundingClientRect().top")
    const before = await top()
    await p.locator('.song-menu .dropdown-trigger').click()
    await p.locator('.home-keys button', { hasText: /^D$/ }).click()
    await p.keyboard.press('Escape')
    const notice = p.locator('.home-notice')
    await notice.waitFor()
    expect(await top()).toBe(before)
    // Clicking the bar's own background must not deselect the chord.
    const box = await notice.boundingBox()
    if (!box) throw new Error('No notice')
    await p.mouse.click(box.x + 6, box.y + box.height / 2)
    expect((await clips(p)).filter((c) => c.selected).length).toBe(1)
    await notice.locator('button', { hasText: 'Keep them' }).click()
    expect(await notice.count()).toBe(0)
    expect(await top()).toBe(before)
  })
})

describe('detect key', () => {
  it('lists keys from the chords and uses one without offering to move them', async () => {
    const p = await start(full())
    await p.locator('.song-menu .dropdown-trigger').click()
    const items = p.locator('.home-detect-item .menu-title')
    expect(await items.allTextContents()).toEqual(['C MajorBest matchCurrent', 'A Minor'])
    await items.nth(1).click()
    expect(await p.locator('.song-menu .trigger-value').textContent()).toContain('A minor')
    expect(await p.locator('.home-notice').count()).toBe(0)
  })
})

describe('song popover', () => {
  it('changes the tempo and toggles the metronome, with the trigger showing the values', async () => {
    const p = await start(full())
    await p.locator('.song-menu .dropdown-trigger').click()
    await p.locator('.song-panel input[aria-label="Tempo (BPM)"]').fill('93')
    const metronome = p.locator('.song-panel button[aria-label="Metronome"]')
    expect(await metronome.getAttribute('aria-pressed')).toBe('false')
    await metronome.click()
    expect(await metronome.getAttribute('aria-pressed')).toBe('true')
    await p.keyboard.press('Escape')
    expect(await p.locator('.song-menu .trigger-bpm').textContent()).toBe('93 BPM')
    // M still toggles it from the keyboard.
    // Shortcuts ignore keys while a dropdown has focus, so let go of the trigger first.
    await p.evaluate('document.activeElement.blur()')
    await p.keyboard.press('m')
    await p.locator('.song-menu .dropdown-trigger').click()
    expect(await metronome.getAttribute('aria-pressed')).toBe('false')
  })
})

describe('undo covers instruments and tempo', () => {
  const undoKey = async (p: Page) => {
    await p.keyboard.press('Escape')
    await p.evaluate('document.activeElement.blur()')
    await p.keyboard.press(`${CMD}+z`)
  }

  it('one ⌘Z restores a typed tempo', async () => {
    const p = await start(full())
    const bpm = p.locator('.song-menu .trigger-bpm')
    const before = await bpm.textContent()
    await p.locator('.song-menu .dropdown-trigger').click()
    await p.locator('.song-panel input[aria-label="Tempo (BPM)"]').fill('93')
    await undoKey(p)
    expect(await bpm.textContent()).toBe(before)
  })

  it('a preset picked in the collapsed Instruments bar keeps the tempo; one ⌘Z undoes it', async () => {
    const p = await start(full())
    const bpm = p.locator('.song-menu .trigger-bpm')
    const bpmBefore = await bpm.textContent()
    const select = p.locator('select[aria-label="Instrument preset"]')
    const before = await select.inputValue()
    await select.selectOption({ label: 'Just chords' })
    expect(await select.inputValue()).toBe('just')
    expect(await bpm.textContent()).toBe(bpmBefore)
    await undoKey(p)
    expect(await select.inputValue()).toBe(before)
  })

  it('a whole volume drag is one undo step', async () => {
    const p = await start(full())
    const volume = p.locator('input[aria-label="Chords volume"]')
    await p.getByRole('tab', { name: 'Instruments' }).click()
    const before = await volume.inputValue()
    const box = await volume.boundingBox()
    if (!box) throw new Error('No slider')
    const y = box.y + box.height / 2
    await drag(p, [box.x + box.width * 0.9, y], [box.x + box.width * 0.1, y])
    expect(Number(await volume.inputValue())).toBeLessThan(Number(before))
    await undoKey(p)
    expect(await volume.inputValue()).toBe(before)
  })
})

describe('sharing', () => {
  const groupNames = (p: Page) => p.locator('.group-header-name').allTextContents()
  const sessionName = (p: Page) => p.locator('.session-trigger').textContent()
  const notice = (p: Page, text: string | RegExp) => p.locator('.share-notice', { hasText: text })
  const sessionList = async (p: Page) => {
    await p.locator('.session-trigger').click()
    await p.locator('.session-browser').waitFor()
    const list = await p.locator('.session-row .session-title').allTextContents()
    await p.keyboard.press('Escape')
    return list
  }

  it('copies a link that opens the song as a new session in a fresh browser, never overwriting anything', async () => {
    const p = await start(full())
    // Name the session, group bars 1–4 as Verse, duplicate it into bars 5–8 and rename to Chorus.
    await p.locator('.session-trigger').click()
    await p.getByRole('button', { name: 'More options for Untitled session', exact: true }).click()
    await p.locator('.session-popup button', { hasText: 'Rename' }).click()
    await p.keyboard.type('Summer demo')
    await p.keyboard.press('Enter')
    await p.keyboard.press('Escape')
    await p.keyboard.press(`${CMD}+a`)
    await createGroup(p)
    await p.locator('.group-header').first().click()
    await p.keyboard.press(`${CMD}+d`)
    await p.locator('.group-more').nth(1).click()
    await p.getByRole('menuitem', { name: 'Rename' }).click()
    await p.locator('.group-name-input').fill('Chorus')
    await p.keyboard.press('Enter')

    // Share → Copy link.
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await p.getByRole('button', { name: 'Share this song' }).click()
    const field = p.getByLabel('Link to this song')
    await expect.poll(() => field.inputValue()).toMatch(/#song=[A-Za-z0-9_-]+$/)
    const link = await field.inputValue()
    expect(link.length).toBeLessThan(2_000)
    await p.getByRole('button', { name: 'Copy link' }).click()
    await p.getByRole('button', { name: 'Copied ✓' }).waitFor()
    expect(await p.evaluate<string>('navigator.clipboard.readText()')).toBe(link)

    // Someone else opens it: a browser with nothing saved.
    const q = await startAt(link)
    await notice(q, /Opened .Summer demo. from a link/).waitFor()
    expect(await sessionName(q)).toContain('Summer demo')
    expect(await groupNames(q)).toEqual(['Verse', 'Chorus'])
    expect(await names(q)).toEqual(['C', 'F', 'G', 'Am', 'C', 'F', 'G', 'Am'])
    expect(await q.evaluate<string>('location.hash')).toBe('')
    // The blank session made on arrival is gone: only the shared one is listed.
    expect(await sessionList(q)).toEqual(['Summer demo'])
    // Editing the song dismisses the notice.
    await q.keyboard.press('ArrowUp')
    await notice(q, 'from a link').waitFor({ state: 'detached' })

    // The same link pasted into the open tab: a second copy, the first untouched.
    await q.evaluate(`location.hash = ${JSON.stringify(new URL(link).hash)}`)
    await notice(q, /Opened .Summer demo \(shared\). from a link/).waitFor()
    expect(await sessionName(q)).toContain('Summer demo (shared)')
    expect((await sessionList(q)).sort()).toEqual(['Summer demo', 'Summer demo (shared)'])

    // A broken link says so and leaves everything as it was.
    await q.evaluate(`location.hash = '#song=cut-off'`)
    await notice(q, "This link doesn't open a song").waitFor()
    expect(await sessionName(q)).toContain('Summer demo (shared)')
    expect(await q.evaluate<string>('location.hash')).toBe('')
    expect((await sessionList(q)).length).toBe(2)
  })
})

describe('sessions window', () => {
  const sessionNames = (p: Page) => p.locator('.session-row .session-title').allTextContents()
  const openWindow = async (p: Page) => {
    await p.locator('.session-trigger').click()
    await p.locator('.session-browser').waitFor()
  }
  const rowMenu = async (p: Page, name: string, item: string | RegExp) => {
    await p.getByRole('button', { name: `More options for ${name}`, exact: true }).click()
    await p.locator('.session-popup button', { hasText: item }).click()
  }

  it('makes, renames, stars, files, sorts, copies and deletes sessions', async () => {
    const p = await start(full())
    // The old unsaved work arrives as a listed session.
    expect(await p.locator('.session-trigger').textContent()).toContain('Untitled session')
    await openWindow(p)
    await p.locator('button.session-new').click()
    expect(await p.locator('.session-browser').count()).toBe(0)
    expect(await names(p)).toEqual([])
    expect(await p.locator('.session-trigger').textContent()).toContain('Untitled session 2')

    // Leaving a blank, untouched session throws it away.
    await openWindow(p)
    await p.locator('.session-open', { hasText: /^Untitled session(?! 2)/ }).click()
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am'])
    await openWindow(p)
    expect(await sessionNames(p)).toEqual(['Untitled session'])

    // Rename inline.
    await rowMenu(p, 'Untitled session', 'Rename')
    await p.keyboard.type('My song')
    await p.keyboard.press('Enter')
    expect(await sessionNames(p)).toEqual(['My song'])
    expect(await p.locator('.session-trigger').textContent()).toContain('My song')

    // Star it.
    await p.getByRole('button', { name: 'Add My song to favorites' }).click()
    await p.locator('.session-view', { hasText: 'Favorites' }).click()
    expect(await sessionNames(p)).toEqual(['My song'])

    // A folder, then move the session into it from its menu.
    await p.getByRole('button', { name: 'New folder', exact: true }).click()
    await p.keyboard.type('Album')
    await p.keyboard.press('Enter')
    await p.locator('.session-view', { hasText: 'All sessions' }).click()
    await rowMenu(p, 'My song', 'Album')
    await p.locator('.session-view', { hasText: 'Album' }).click()
    expect(await sessionNames(p)).toEqual(['My song'])

    // Duplicate stays in the folder; sort by name.
    await rowMenu(p, 'My song', 'Duplicate')
    expect((await sessionNames(p)).sort()).toEqual(['My song', 'My song copy'])
    await p.locator('.session-sort select').selectOption('name')
    expect(await sessionNames(p)).toEqual(['My song', 'My song copy'])

    // Delete asks first, in place.
    await rowMenu(p, 'My song copy', 'Delete')
    await p.locator('.session-row.confirming button', { hasText: 'Delete' }).click()
    expect(await sessionNames(p)).toEqual(['My song'])

    // Esc closes and keeps the session open.
    await p.keyboard.press('Escape')
    expect(await p.locator('.session-browser').count()).toBe(0)
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am'])
  })

  it("lists a session's chords; ▶ plays them and ■ stops it", async () => {
    const p = await start(full())
    await openWindow(p)
    expect(await p.locator('.session-chords > span').allTextContents()).toEqual(['C', 'F', 'G', 'Am'])
    expect(await p.locator('.session-info').textContent()).toMatch(/^C major · edited /)
    await p.getByRole('button', { name: 'Hear Untitled session', exact: true }).click()
    await p.getByRole('button', { name: 'Stop hearing Untitled session' }).click()
    expect(await p.locator('.session-chords > span').allTextContents()).toEqual(['C', 'F', 'G', 'Am'])
    await p.getByRole('button', { name: 'Hear Untitled session', exact: true }).waitFor()
  })

  it('backs up everything to one file and imports it without overwriting', async () => {
    const p = await start(full())
    await openWindow(p)
    const [download] = await Promise.all([
      p.waitForEvent('download'),
      p.locator('button', { hasText: 'Back up all sessions' }).click(),
    ])
    expect(download.suggestedFilename()).toMatch(/^chords-backup-\d{4}-\d\d-\d\d\.json$/)
    const file = await download.path()
    await p.locator('.session-backup input[type="file"]').setInputFiles(file)
    await p.locator('.session-browser-foot [role="status"]', { hasText: 'Imported 1 session' }).waitFor()
    expect((await sessionNames(p)).sort()).toEqual(['Untitled session', 'Untitled session (imported)'])
    // The copy has the chords.
    await p.locator('.session-open', { hasText: '(imported)' }).click()
    expect(await names(p)).toEqual(['C', 'F', 'G', 'Am'])
  })
})

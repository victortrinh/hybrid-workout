import { expect, test, type Page } from '@playwright/test'
import { expectNoAxeViolations, WEEK_3 } from './axe'
import { caughtUp, serveHistory, weekDone } from './history'
import { aMinuteBefore } from './today'

/**
 * HYROX and Race simulation Live sessions under a controlled clock. The
 * server is stood in for, so these write nothing to the shared database;
 * the test reads what the page synced.
 */

const live = (page: Page) => {
  const band = page.locator('header')
  return {
    heading: page.getByRole('heading', { level: 1 }),
    block: band.locator('p').first(),
    target: band.locator('.stripe-num'),
    timer: page.getByRole('timer'),
    line: band.locator('[aria-live]'),
    stations: band.getByRole('list', { name: 'Stations' }).getByRole('listitem'),
    /** A HYROX session's rounds, every one listed. */
    rounds: band.getByRole('list', { name: 'Rounds' }).getByRole('listitem'),
    /** A round timed leg by leg, as HYROX once ran: never shown now. */
    legs: band.getByRole('list', { name: 'Legs' }).getByRole('listitem'),
    /** The one tap that ends a HYROX session's rounds. */
    stop: page.getByRole('button', { name: 'Stop', exact: true }),
    finished: page.getByRole('button', { name: /^(Skip block|Done|Finished .+)$/ }),
    /** Start, on the Ready screen before a round or the first run. */
    start: page.getByRole('button', { name: 'Start', exact: true }),
  }
}

/** A line of the page as a pattern, whatever its spaces are: the app keeps units and numbers together with no-break spaces. */
const words = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*'))

/** axe waits on timers of its own, so the clock runs while it scans, then stops again at `then`. */
async function scan(page: Page, then?: Date) {
  await page.clock.resume()
  await expectNoAxeViolations(page)
  if (then) await page.clock.pauseAt(then)
}

const bucketOf = (page: Page) => page.getByRole('list').filter({ hasText: 'Strength' })

/** Week 2 done, and Week 3's Strength, HYROX B and Run on its Monday: Wednesday of Week 3 has HYROX A, its Key session, Up next. */
const WEEK_2 = [
  ...weekDone(2, ['hyrox-a', 'hyrox-b', 'compromised-run-test', 'strength'], '2026-11-18'),
  ...weekDone(3, ['strength', 'hyrox-b', 'run'], '2026-11-23'),
]

test('a six-round HYROX session: Set up off the clock, then every round listed on one stopwatch from Start to Stop', async ({ page }) => {
  const sent = await serveHistory(page, caughtUp(1, WEEK_2))
  const start = new Date(WEEK_3.getTime() + 1000)
  await page.clock.install({ time: aMinuteBefore(WEEK_3) })
  await page.goto('/')

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('HYROX A, 6 rounds')
  // Set up isn't in the minutes: it shows beside them. It also says the history has
  // loaded (Week 1's HYROX A would read "Week 1 · Late"), so only now is the clock
  // paused: paused first, a slow first load waits on a retry timer that never fires.
  await expect(page.getByText(/^30\smin\s\+\s~5′\ssetup/).filter({ visible: true }).first()).toBeVisible()
  await page.clock.pauseAt(start)
  await page.getByRole('button', { name: 'Start HYROX A' }).click()

  await expect(page).toHaveURL('/live')
  const s = live(page)
  await expect(s.heading).toHaveText('HYROX A, 6 rounds')
  await expect(s.block).toHaveText('Warm-up · 5 min')
  await expect(s.timer).toHaveText('05:00')
  const blocks = page.getByRole('list', { name: 'Blocks' }).getByRole('listitem')
  // The rounds are one Block: no lane per round, nothing to tap between them.
  await expect(blocks).toHaveText([/^Warm-up\s*5 min$/, /^Set up\s*4 Stations$/, /^6 rounds\s*Start to Stop$/, /^Cooldown\s*4 min$/])

  // The jog runs its 5 minutes.
  await page.clock.fastForward('05:00')

  // Set up: every Station of the Session at Race load, on a stopwatch that's never training time.
  await expect(s.block).toHaveText('Set up · 4 Stations')
  await expect(s.stations).toHaveText([
    'Sled push 335 lb plates (7 × 45 + 20)',
    'Sled pull 225 lb plates (5 × 45)',
    'Farmers carry 2 × 55 lb',
    'Sandbag lunges 45 lb',
  ])
  await expect(s.line).toHaveText('Load every Station now. This clock isn’t training. Tap Done when it’s all set.')
  await expect(s.timer).toHaveText('00:00')
  await page.clock.fastForward('04:00')
  await expect(s.timer).toHaveText('04:00')
  await expect(s.finished).toHaveText('Done')
  await s.finished.click()

  // The rounds hold on Ready until Start.
  await expect(s.block).toHaveText('Ready? Up next: 6 rounds · Start to Stop')
  await s.start.click()
  await expect(s.block).toHaveText('6 rounds · Start to Stop')
  // The whole workout, listed: each round's run, then its Station at its volume and Race load.
  await expect(s.rounds).toHaveText([
    words('Round 1: 400 m run, then Sled push 25 m · 335 lb plates (7 × 45 + 20)'),
    words('Round 2: 400 m run, then Sled pull 25 m · 225 lb plates (5 × 45)'),
    words('Round 3: 400 m run, then Farmers carry 100 m · 2 × 55 lb'),
    words('Round 4: 400 m run, then Sandbag lunges 25 m · 45 lb'),
    // Rounds 5 and 6: the last two Stations again.
    words('Round 5: 400 m run, then Farmers carry 100 m · 2 × 55 lb'),
    words('Round 6: 400 m run, then Sandbag lunges 25 m · 45 lb'),
  ])
  await expect(page.locator('header')).toContainText(/Runs\sat\sRace\srun\space\s·\sRPE\s7–8/)
  await expect(s.line).toHaveText('Work down the list, straight on. Tap Stop after the last Station.')
  // One stopwatch, counting up: no leg to tap, no Station timed, nothing to beat.
  await expect(s.timer).toHaveText('00:00')
  await expect(s.legs).toHaveCount(0)
  await expect(page.locator('header')).not.toContainText('Station target')
  await expect(page.getByRole('button', { name: /^Finished/ })).toHaveCount(0)
  await scan(page, new Date(start.getTime() + 9.5 * 60_000))
  await page.clock.fastForward('30:30')
  await expect(s.timer).toHaveText('31:00')
  await s.stop.click()

  // Stop: straight on to the cooldown, with nothing asked about the rounds.
  await expect(s.block).toHaveText('Cooldown · 4 min')
  await expect(page.getByRole('region', { name: /as written\?$/ })).toHaveCount(0)
  await expect(blocks.nth(2)).toHaveText(/^6 rounds, done\s*Start to Stop · 31:00$/)

  await page.clock.fastForward('04:00')
  await expect(page.getByText('Session over')).toBeVisible()
  await expect(page.locator('header')).toContainText('31:00')
  // Runs between Stations: no console total to ask for.
  await expect(page.getByRole('textbox', { name: /Console distance/ })).toHaveCount(0)
  await page.getByRole('radio', { name: '7', exact: true }).check({ force: true })
  await scan(page)
  await page.getByRole('button', { name: 'Save log' }).click()

  await expect(page).toHaveURL('/')
  await expect(bucketOf(page).getByRole('listitem').nth(3)).toHaveText(/^HYROX A.*Done, Wed$/)
  // The jog, the rounds and the cooldown, Set up left out; no Station logs.
  await expect.poll(() => sent.at(-1)).toMatchObject({
    week: 3,
    sessionId: 'hyrox-a',
    status: 'done',
    minutes: 40,
    rpe: 7,
    distanceMeters: null,
    intervals: [],
    stations: [],
  })
})

test('on an iPhone SE the listed rounds fit: the clock and Stop without scrolling the page, the list from its top', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 })
  await serveHistory(page, caughtUp(1, WEEK_2))
  await page.clock.install({ time: aMinuteBefore(WEEK_3) })
  await page.goto('/')
  // HYROX A Up next says the served history has loaded; only then is the clock paused.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('HYROX A, 6 rounds')
  await page.clock.pauseAt(new Date(WEEK_3.getTime() + 1000))
  await page.getByRole('button', { name: 'Start HYROX A' }).click()

  const s = live(page)
  const blockList = page.getByRole('list', { name: 'Blocks' })
  const scrollBlocksDown = () =>
    // The band too, in case a long Block let it scroll.
    blockList.evaluate((list) => {
      const rest = list.parentElement!
      rest.scrollTop = rest.scrollHeight
      rest.previousElementSibling!.scrollTop = rest.previousElementSibling!.scrollHeight
    })

  await expect(s.block).toHaveText('Warm-up · 5 min')
  await scrollBlocksDown()
  await s.finished.click()
  await expect(s.block).toHaveText('Set up · 4 Stations')
  await scrollBlocksDown()
  await s.finished.click()
  await s.start.click()

  await expect(s.block).toHaveText('6 rounds · Start to Stop')
  // The page itself never scrolls; the list scrolls inside the field.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0)
  for (const el of [s.timer, s.stop, s.rounds.first()]) await expect(el).toBeInViewport({ ratio: 1 })
  await expect(page.locator('header')).toHaveJSProperty('scrollTop', 0)
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
  // The last round is a scroll of the field away.
  await s.rounds.last().scrollIntoViewIfNeeded()
  await expect(s.rounds.last()).toBeInViewport({ ratio: 1 })
  await expect(s.stop).toBeInViewport({ ratio: 1 })
})

test('a split too quick to be true is asked about before saving, and saved as put right', async ({ page }) => {
  // Wednesday of Week 16: the Race simulation, Up next, times every run and Station.
  const wednesday = new Date('2027-02-24T12:00:00-05:00')
  const sent = await serveHistory(
    page,
    caughtUp(15, [
      ...weekDone(15, ['hyrox', 'run', 'strength'], '2027-02-17'),
      ...weekDone(16, ['strength', 'run'], '2027-02-22'),
    ]),
  )
  await page.clock.install({ time: aMinuteBefore(wednesday) })
  await page.goto('/')
  // The Up next heading says the served history has loaded; only then is the clock paused.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Race simulation, half A')
  await page.clock.pauseAt(new Date(wednesday.getTime() + 1000))
  await page.getByRole('button', { name: /^Start / }).click()

  const s = live(page)
  await s.finished.click()
  await s.start.click()

  // The thumb slipped: the 1 km run tapped at 0:20, so the SkiErg took the rest.
  await page.clock.fastForward('00:20')
  await s.finished.click()
  await page.clock.fastForward('07:00')
  await s.finished.click()
  await page.getByRole('button', { name: 'End' }).click()

  const quick = page.getByRole('region', { name: 'Too quick to be right' })
  const run = quick.getByRole('textbox', { name: 'Run 1 · 1 km' })
  await expect(run).toHaveValue('0:20')
  await expect(quick).toContainText('0:20 for 1 km is a slipped thumb, not a split.')
  await page.getByRole('radio', { name: '8', exact: true }).check({ force: true })
  // Saving as it is isn't an option: the time has to be put right or cleared.
  await page.getByRole('button', { name: 'Save log' }).click()
  await expect(quick).toContainText('0:20 can’t be right. Put the real time, or clear it to leave it untimed.')
  await expect(page).toHaveURL('/live')
  await run.fill('4:50')
  await scan(page)
  await page.getByRole('button', { name: 'Save log' }).click()

  await expect(page).toHaveURL('/')
  await expect.poll(() => (sent.at(-1) as { stations: unknown[] } | undefined)?.stations.slice(0, 2)).toEqual([
    { round: 1, part: 'run', pounds: null, meters: 1000, reps: null, seconds: 290 },
    { round: 1, part: 'skierg', pounds: null, meters: 1000, reps: null, seconds: 420 },
  ])
})

test('half simulation A logs a split for every run and Station, in race order', async ({ page }) => {
  // Wednesday of Week 16, the first of Race specific, Week 15 done and Week 16's Strength and Run
  // on its Monday: the Race simulation, its Key session, Up next.
  const wednesday = new Date('2027-02-24T12:00:00-05:00')
  const sent = await serveHistory(
    page,
    caughtUp(15, [
      ...weekDone(15, ['hyrox', 'run', 'strength'], '2027-02-17'),
      ...weekDone(16, ['strength', 'run'], '2027-02-22'),
    ]),
  )
  await page.clock.install({ time: aMinuteBefore(wednesday) })
  await page.goto('/')
  // Until the served history is in, the bare Week 16 reads Strength: the Up next heading says it has loaded,
  // and only then is the clock paused (a paused clock never fires the load's retry timer).
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Race simulation, half A')
  await page.clock.pauseAt(new Date(wednesday.getTime() + 1000))
  await page.getByRole('button', { name: /^Start / }).click()

  const s = live(page)
  await expect(s.block).toHaveText('Warm-up · 10 min')
  await s.finished.click()
  await expect(s.block).toHaveText('Ready? Up next: Run 1 · 1 km')
  await s.start.click()

  await expect(s.block).toHaveText('Run 1 · 1 km')
  await expect(s.target).toHaveText('1')
  await expect(s.line).toHaveText('Run 1. Conservative. The race is long.')
  await page.clock.fastForward('04:30')
  await s.finished.click()

  await expect(s.block).toHaveText('SkiErg · 1 km')
  await expect(s.target).toHaveText('1')
  // The page never scrolls sideways on a phone.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await page.clock.fastForward('04:15')
  await expect(s.finished).toHaveText('Finished SkiErg')
  await s.finished.click()
  await page.getByRole('region', { name: 'SkiErg: as written?' }).getByRole('button', { name: 'As written' }).click()

  await expect(s.line).toHaveText('Run 2. RPE 8, not all-out.')
  await page.clock.fastForward('04:45')
  await s.finished.click()
  await expect(s.block).toHaveText('Sled push · 50 m')
  await expect(page.locator('header').getByText('335 lb plates (7 × 45 + 20)')).toBeVisible()
  await page.clock.fastForward('03:00')
  await s.finished.click()
  // The sled push went with 315 lb.
  const sled = page.getByRole('region', { name: 'Sled push: as written?' })
  await sled.getByRole('button', { name: 'Changed' }).click()
  await sled.getByRole('textbox', { name: 'Sled push, lb' }).fill('315')
  await sled.getByRole('button', { name: 'Save' }).click()

  for (const [time, next] of [
    ['04:45', 'Sled pull · 50 m'],
    ['03:30', 'Run 4 · 1 km'],
    ['05:00', 'Burpee broad jumps · 80 m'],
    ['06:00', 'Cooldown · 5 min'],
  ] as const) {
    await page.clock.fastForward(time)
    await s.finished.click()
    await expect(s.block).toHaveText(next)
  }
  const blocks = page.getByRole('list', { name: 'Blocks' }).getByRole('listitem')
  await expect(blocks.nth(1)).toHaveText(/^Run 1, done\s*1 km · 4:30$/)
  await expect(blocks.nth(4)).toHaveText(/^Sled push, done\s*50 m · 3:00$/)
  // Ten seconds of warm-up and 35:45 of runs and Stations: the scan ends a minute into the cooldown.
  await scan(page, new Date(wednesday.getTime() + 37 * 60_000))

  // Ended in the cooldown: every run and Station was done, so it's Done.
  await page.getByRole('button', { name: 'End' }).click()
  await expect(page.getByText('Ended early')).toBeVisible()
  await page.getByRole('radio', { name: '8', exact: true }).check({ force: true })
  await page.getByRole('button', { name: 'Save log' }).click()

  await expect(page).toHaveURL('/')
  const split = (round: number, part: string, meters: number, seconds: number, pounds: number | null = null) => ({
    round,
    part,
    pounds,
    meters,
    reps: null,
    seconds,
  })
  await expect.poll(() => sent.at(-1)).toMatchObject({
    week: 16,
    sessionId: 'race-simulation',
    status: 'done',
    rpe: 8,
    stations: [
      split(1, 'run', 1000, 270),
      split(1, 'skierg', 1000, 255),
      split(2, 'run', 1000, 285),
      split(2, 'sled-push', 50, 180, 315),
      split(3, 'run', 1000, 285),
      split(3, 'sled-pull', 50, 210, 225),
      split(4, 'run', 1000, 300),
      split(4, 'burpee-broad-jumps', 80, 360),
    ],
  })
})

/** HYROX A done in Weeks 1 and 2 at RPE 6, every Station at Race load and Foundation volume, each run timed. */
const hyroxA = (week: number, date: string, sled: number, runs: number[]) => ({
  week,
  sessionId: 'hyrox-a',
  date,
  status: 'done' as const,
  rpe: 6,
  stations: [
    { round: 1, part: 'sled-push', pounds: 335, meters: 25, reps: null, seconds: sled },
    { round: 2, part: 'sled-pull', pounds: 225, meters: 25, reps: null, seconds: 150 },
    { round: 3, part: 'farmers-carry', pounds: 55, meters: 100, reps: null, seconds: 60 },
    { round: 4, part: 'sandbag-lunges', pounds: 45, meters: 25, reps: null, seconds: 90 },
    ...runs.map((seconds, i) => ({ round: i + 1, part: 'run', pounds: null, meters: 400, reps: null, seconds })),
  ],
})

test('no Station has a time to beat, on the Session sheet or the listed rounds; an older log still shows the Fade', async ({ page }) => {
  const history = [
    hyroxA(1, '2026-11-10', 180, [100, 104, 106, 108]),
    hyroxA(2, '2026-11-17', 170, [100, 104, 108, 112]),
    ...weekDone(2, ['hyrox-b', 'compromised-run-test', 'strength'], '2026-11-18'),
    // Week 3's other required Sessions on Monday, so HYROX A is Up next on Wednesday.
    ...weekDone(3, ['strength', 'hyrox-b', 'run'], '2026-11-23'),
  ]
  await serveHistory(page, caughtUp(2, history))
  await page.clock.install({ time: aMinuteBefore(WEEK_3) })
  await page.goto('/')
  // Up next without "Week 1 · Late" says the served history has loaded, so only now
  // is the clock paused: paused first, a slow first load waits on a retry timer that never fires.
  // Still 30 minutes: the logged sled times are slower than the defaults, but not by enough to move the nearest 5.
  await expect(page.getByText(/^30\smin\s\+\s~5′\ssetup/).filter({ visible: true }).first()).toBeVisible()
  await page.clock.pauseAt(new Date(WEEK_3.getTime() + 1000))

  // Two logs at each volume, both easy: still no time to beat on any Station.
  await page.getByRole('button', { name: 'Show the Prescription' }).click()
  const sheet = page.getByRole('dialog', { name: /^HYROX A, / })
  await expect(sheet.getByRole('listitem').filter({ hasText: /^Sled\spush\s·\s25\sm/ })).toHaveText(/^Sled\spush\s·\s25\sm\s·\s335\slb\splates\s\(7\s×\s45\s\+\s20\)$/)
  await expect(sheet.getByText(/Station target/)).toHaveCount(0)
  await page.keyboard.press('Escape')

  // Live lists the rounds on one stopwatch: no Station is timed there either.
  await page.getByRole('button', { name: 'Start HYROX A' }).click()
  const s = live(page)
  await s.finished.click()
  await expect(s.block).toHaveText('Set up · 4 Stations')
  await s.finished.click()
  await s.start.click()
  await expect(s.rounds).toHaveCount(6)
  await expect(page.locator('header')).not.toContainText('Station target')
  await scan(page)

  // Week 2's runs went from 250 to 280 s/km: the log says so.
  await page.goto('/plan/week/2')
  await expect(page.getByText(/Fade\s\+30\ss\/km/)).toBeVisible()
})

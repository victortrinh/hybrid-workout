import { describe, expect, it } from 'vitest'
import { localDate } from './calendar'
import { coach, findWeek } from './coach'
import type { SessionLog, StationLog } from './log'
import {
  clock,
  clockInput,
  consoleDistance,
  consoleMeters,
  currentPaces,
  fade,
  formatPace,
  latestRunTest,
  paceFor,
  parseClock,
  parseThresholdFaster,
  runTarget,
  runTestResult,
  speedFor,
  trainingPaces,
  type RunContext,
} from './paces'
import { describeExercise, describeSession } from './program/describe'
import { program } from './program/program'
import type { Session } from './program/types'

const TEST_STATIONS = ['skierg', 'sled-push', 'row', 'wall-balls'] as const

/** A Compromised run test's Station logs as Live writes them: each round a 1 km run, then its Station. */
function testLines(splits: (number | null)[], stationSeconds = 150): StationLog[] {
  return splits.flatMap((seconds, i): StationLog[] => [
    { round: i + 1, part: 'run', pounds: null, meters: 1000, reps: null, seconds },
    { round: i + 1, part: TEST_STATIONS[i], pounds: null, meters: null, reps: null, seconds: stationSeconds },
  ])
}

function testLog(week: number, date: string, splits: (number | null)[], extra: Partial<SessionLog> = {}): SessionLog {
  return {
    id: `log-test-${week}-${date}`,
    week,
    sessionId: 'compromised-run-test',
    date: localDate(date),
    status: 'done',
    minutes: 45,
    rpe: 9,
    notes: null,
    resultSeconds: null,
    environment: 'indoor',
    distanceMeters: null,
    recoveryPace: null,
    intervals: [],
    sets: [],
    stations: testLines(splits),
    updatedAt: `${date}T20:00:00.000Z`,
    ...extra,
  }
}

describe('Training paces', () => {
  it('take Race run pace as the base: Threshold 15 s/km faster, Easy 60 to 90 s/km slower', () => {
    const paces = trainingPaces(5 * 60 + 7)
    expect(clock(paces.raceRun)).toBe('5:07')
    expect(clock(paces.threshold)).toBe('4:52')
    expect(paces.easy.map(clock)).toEqual(['6:07', '6:37'])
    expect(speedFor(paces.threshold, 'kmh')).toBe(12.3)
    expect(paces.estimate).toBe(false)
  })
})

describe('the Threshold adjustment', () => {
  it('moves Threshold pace only, faster or slower', () => {
    const faster = trainingPaces(307, { thresholdFaster: 10 })
    expect(clock(faster.threshold)).toBe('4:42')
    expect(faster).toMatchObject({ raceRun: 307, easy: trainingPaces(307).easy, thresholdFaster: 10 })
    expect(clock(trainingPaces(307, { thresholdFaster: -15 }).threshold)).toBe('5:07')
  })

  it('applies to paces from a test and from an estimate alike', () => {
    const logs = [testLog(2, '2026-11-18', [290, 300, 305, 313])]
    expect(currentPaces(logs, est(330), localDate('2026-11-18'), 10)?.threshold).toBe(302 - 15 - 10)
    expect(currentPaces([], est(330), localDate('2026-11-10'), -5)).toMatchObject({ threshold: 320, estimate: true })
  })

  it('reaches the Coach’s paces and the Run’s target', () => {
    const startingPoint = { splitSeconds: 307, weights: {}, updatedAt: '2026-11-05T12:00:00.000Z' }
    const day = coach({ program, today: localDate('2026-11-10'), startingPoint, thresholdFaster: 10 })
    expect(day.paces?.threshold).toBe(282)
    const context: RunContext = { paces: day.paces, environment: 'indoor', unit: 'kmh' }
    expect(describeSession(findWeek(program, 3)!.sessions.find((s) => s.id === 'run')!, context).target).toBe(
      '12.8 km/h · 4:42/km · 1% incline · RPE 6–7 · 90″ jog',
    )
  })

  it('is a whole number of 5 s steps within 30 s/km, or nothing', () => {
    expect([10, -30, 30, 0].map(parseThresholdFaster)).toEqual([10, -30, 30, 0])
    expect([35, -45, 7, 2.5, '10', null, Number.NaN].map(parseThresholdFaster)).toEqual([0, 0, 0, 0, 0, 0, 0])
  })
})

describe('the Compromised run test', () => {
  const splits = [290, 300, 305, 313]

  it('sets Race run pace to the mean of its four run splits, to the second', () => {
    expect(runTestResult(testLog(2, '2026-11-18', splits))).toEqual({
      week: 2,
      date: '2026-11-18',
      splits,
      raceRun: 302,
      fade: 23,
    })
  })

  it('shows the Fade, the fourth split less the first: negative when the last run was the fastest', () => {
    expect(runTestResult(testLog(2, '2026-11-18', [300, 298, 296, 294]))!.fade).toBe(-6)
    expect(fade(testLines(splits))).toBe(23)
    expect(fade(testLines([300]))).toBeNull()
  })

  it('measures a HYROX Session’s Fade from its first run to its last: run 1 against run 6 of 6 rounds', () => {
    // 400 m runs at Race run pace, the fifth eased to recover: it's logged as run, and counts like any other.
    const seconds = [126, 124, 128, 130, 150, 135]
    const lines = seconds.flatMap((s, i): StationLog[] => [
      { round: i + 1, part: 'run', pounds: null, meters: 400, reps: null, seconds: s },
      { round: i + 1, part: 'skierg', pounds: null, meters: 250, reps: null, seconds: 60 },
    ])
    // 126 s / 0.4 km = 315 s/km; 135 s / 0.4 km = 338 s/km (337.5, to the second).
    expect(fade(lines.toReversed())).toBe(338 - 315)
  })

  it('counts only a Done test with all four runs timed', () => {
    expect(runTestResult(testLog(2, '2026-11-18', splits, { status: 'partial' }))).toBeNull()
    expect(runTestResult(testLog(2, '2026-11-18', [290, 300, 305, null]))).toBeNull()
    expect(runTestResult(testLog(2, '2026-11-18', [290, 300, 305]))).toBeNull()
    expect(runTestResult({ ...testLog(2, '2026-11-18', splits), sessionId: 'hyrox-a' })).toBeNull()
  })

  it('is the latest Done one on or before today', () => {
    const logs = [testLog(9, '2027-01-06', [280, 285, 290, 295]), testLog(2, '2026-11-18', splits)]
    expect(latestRunTest(logs, localDate('2026-11-17'))).toBeNull()
    expect(latestRunTest(logs, localDate('2026-11-18'))!.week).toBe(2)
    expect(latestRunTest(logs, localDate('2027-01-05'))!.week).toBe(2)
    expect(latestRunTest(logs, localDate('2027-01-06'))!.raceRun).toBe(288)
  })
})

/** A Starting point split, set before any log here unless a time is given. */
const est = (splitSeconds: number | null, updatedAt = '2026-11-05T12:00:00.000Z') => ({ splitSeconds, updatedAt })

describe('current Training paces', () => {
  it('come from the latest Done test, from its day on, whatever the estimate', () => {
    const logs = [testLog(2, '2026-11-18', [290, 300, 305, 313])]
    expect(currentPaces(logs, est(330), localDate('2026-11-18'))).toEqual(trainingPaces(302))
    expect(currentPaces(logs, est(330), localDate('2026-11-17'))).toEqual(trainingPaces(330, { estimate: true }))
  })

  it('before any test, are estimated from the Starting point’s split exactly as from a test', () => {
    expect(currentPaces([], est(330), localDate('2026-11-10'))).toEqual({ ...trainingPaces(330), estimate: true })
  })

  it('take a split set after the latest test was logged, as an estimate, until the next test', () => {
    const logged = '2026-11-18T23:00:00.000Z'
    const logs = [testLog(2, '2026-11-18', [290, 300, 305, 313], { updatedAt: logged })]
    const day = localDate('2026-11-30')
    expect(currentPaces(logs, est(285, '2026-11-30T15:00:00.000Z'), day)).toEqual(trainingPaces(285, { estimate: true }))
    // Emptied again, the test stands; so does it over a split from before it.
    expect(currentPaces(logs, est(null, '2026-11-30T16:00:00.000Z'), day)).toEqual(trainingPaces(302))
    expect(currentPaces(logs, est(285, '2026-11-18T12:00:00.000Z'), day)).toEqual(trainingPaces(302))
    // The Week 9 test, logged later, replaces the split in its turn.
    const next = testLog(9, '2027-01-06', [280, 285, 290, 293], { updatedAt: '2027-01-06T23:00:00.000Z' })
    expect(currentPaces([...logs, next], est(285, '2026-11-30T15:00:00.000Z'), localDate('2027-01-06'))).toEqual(trainingPaces(287))
  })

  it('stay null without a test or an estimate, so runs go by RPE', () => {
    expect(currentPaces([], null, localDate('2026-11-10'))).toBeNull()
  })

  it('reach the Coach, which shows them for the runs', () => {
    const week2 = localDate('2026-11-17')
    const startingPoint = { splitSeconds: 330, weights: {}, updatedAt: '2026-11-05T12:00:00.000Z' }
    expect(coach({ program, today: week2, startingPoint }).paces).toEqual(trainingPaces(330, { estimate: true }))
    expect(coach({ program, today: week2 }).paces).toBeNull()
    const logs = [testLog(2, '2026-11-17', [290, 300, 305, 313])]
    expect(coach({ program, today: week2, startingPoint, logs }).paces).toEqual(trainingPaces(302))
  })
})

describe('paceFor', () => {
  const paces = trainingPaces(307)

  it('reads each pace reference, and faster-than offsets', () => {
    expect(paceFor({ pace: 'race-run' }, paces)).toEqual([paces.raceRun, paces.raceRun])
    expect(paceFor({ pace: 'threshold' }, paces)).toEqual([paces.threshold, paces.threshold])
    expect(paceFor({ pace: 'easy' }, paces)).toEqual(paces.easy)
    expect(paceFor({ pace: 'threshold', secondsPerKmFaster: 5 }, paces)).toEqual([paces.threshold - 5, paces.threshold - 5])
  })

  it('leaves efforts by feel alone, except controlled, which is Threshold', () => {
    expect(paceFor({ feel: 'hard' }, paces)).toBeNull()
    expect(paceFor({ feel: 'all-out' }, paces)).toBeNull()
    expect(paceFor({ feel: 'controlled' }, paces)).toEqual([paces.threshold, paces.threshold])
  })
})

describe('units', () => {
  it('converts a pace to treadmill speed in km/h and mph, to one decimal', () => {
    expect(speedFor(240, 'kmh')).toBe(15)
    expect(speedFor(240, 'mph')).toBe(9.3)
    expect(speedFor(292, 'kmh')).toBe(12.3)
    expect(speedFor(292, 'mph')).toBe(7.7)
    expect(speedFor(360, 'kmh')).toBe(10)
    expect(speedFor(360, 'mph')).toBe(6.2)
  })

  it('reads a console distance in the treadmill units and stores meters', () => {
    expect(consoleMeters(5, 'kmh')).toBe(5000)
    expect(consoleMeters(3.1, 'mph')).toBe(4989)
    expect(consoleMeters(Number.NaN, 'mph')).toBeNull()
    expect(consoleDistance(5000, 'kmh')).toBe(5)
    expect(consoleDistance(4989, 'mph')).toBe(3.1)
    expect(consoleDistance(null, 'mph')).toBeNaN()
  })

  it('reads and writes clock times', () => {
    expect(parseClock('23:00')).toBe(1380)
    expect(parseClock(' 9:05 ')).toBe(545)
    expect(parseClock('23:60')).toBeNull()
    expect(parseClock('23')).toBeNull()
    expect(parseClock('1:23:00')).toBeNull()
    expect(clock(1380)).toBe('23:00')
    expect(clock(545)).toBe('9:05')
  })

  it('reads clock times typed on a number pad, with no colon', () => {
    expect(parseClock('1945')).toBe(1185)
    expect(parseClock('452')).toBe(292)
    expect(parseClock('1960')).toBeNull()
    expect(parseClock('12345')).toBeNull()
    expect(clockInput('1')).toBe('1')
    expect(clockInput('45')).toBe('45')
    expect(clockInput('452')).toBe('4:52')
    expect(clockInput('1945')).toBe('19:45')
    expect(clockInput('19456')).toBe('19:45')
  })
})

describe('Indoor versus Outdoor', () => {
  it('reads Indoor as speed, pace per km and 1% incline, Outdoor as pace per km', () => {
    expect(formatPace([292, 292], 'indoor', 'kmh')).toBe('12.3 km/h · 4:52/km · 1% incline')
    expect(formatPace([292, 292], 'indoor', 'mph')).toBe('7.7 mph · 4:52/km · 1% incline')
    expect(formatPace([292, 292], 'outdoor', 'kmh')).toBe('4:52/km')
    expect(formatPace([292, 292], 'outdoor', 'mph')).toBe('4:52/km')
  })

  it('reads a range slow to fast on the treadmill and fast to slow outside', () => {
    expect(formatPace([367, 397], 'indoor', 'kmh')).toBe('9.1–9.8 km/h · 6:07–6:37/km · 1% incline')
    expect(formatPace([367, 397], 'outdoor', 'kmh')).toBe('6:07–6:37/km')
  })

  it('has nothing exact to say without Training paces', () => {
    expect(runTarget({ pace: 'threshold' }, { paces: null, environment: 'indoor', unit: 'kmh' })).toBeNull()
  })
})

// ---------------------------------------------------------------------------
// The Coach and Session descriptions with paces.

const session = (week: number, id: string): Session => findWeek(program, week)!.sessions.find((s) => s.id === id)!
const indoor = (raceRun: number): RunContext => ({ paces: trainingPaces(raceRun), environment: 'indoor', unit: 'kmh' })
const outdoor = (raceRun: number): RunContext => ({ ...indoor(raceRun), environment: 'outdoor' })

describe('without an estimate', () => {
  it('sets no paces, and the Run goes by effort and RPE', () => {
    const day = coach({ program, today: localDate('2026-11-09'), logs: [] })
    expect(day.paces).toBeNull()
    expect(describeSession(session(1, 'run'), { paces: day.paces, environment: 'indoor', unit: 'kmh' }).target).toBe(
      'Threshold effort, RPE 6–7 · 90″ jog',
    )
  })
})

describe('run Prescriptions with Training paces', () => {
  it('give Threshold reps an exact speed indoors and pace outdoors', () => {
    expect(describeSession(session(3, 'run'), indoor(307)).target).toBe('12.3 km/h · 4:52/km · 1% incline · RPE 6–7 · 90″ jog')
    expect(describeSession(session(3, 'run'), { ...indoor(307), unit: 'mph' }).target).toBe(
      '7.7 mph · 4:52/km · 1% incline · RPE 6–7 · 90″ jog',
    )
    expect(describeSession(session(3, 'run'), outdoor(307)).target).toBe('4:52/km · RPE 6–7 · 90″ jog')
  })

  it('give Compromised intervals Race run pace', () => {
    expect(describeSession(session(6, 'run'), outdoor(307)).target).toBe('1 km, then Wall balls, each round · Race load · 5:07/km')
    expect(describeSession(session(6, 'run'), indoor(307)).target).toBe(
      '1 km, then Wall balls, each round · Race load · 11.7 km/h · 5:07/km · 1% incline',
    )
  })

  it('give the Easy run an easy range', () => {
    expect(describeSession(session(3, 'easy'), indoor(307)).target).toBe('9.1–9.8 km/h · 6:07–6:37/km · 1% incline · RPE 2–4')
  })

  it('leave efforts by feel as they are: the test’s runs are all-out', () => {
    expect(describeSession(session(2, 'compromised-run-test'), indoor(307)).target).toBe('1 km, then Station, each round · Race load · all-out')
  })

  it('reach every run in a Week’s Session list, warm-ups included', () => {
    const warmUp = session(3, 'run').blocks[0].exercises[0]
    expect(describeExercise(warmUp, program.stations, outdoor(307)).detail).toBe('10 min · 6:07–6:37/km · RPE 2–4')
  })
})

describe('Deload weeks', () => {
  it('replace the Run with 35 minutes at Easy pace', () => {
    expect(findWeek(program, 5)!.deload).toBe(true)
    expect(describeSession(session(5, 'run'), outdoor(307))).toMatchObject({ summary: '35 min easy', target: '6:07–6:37/km · RPE 2–4' })
  })
})

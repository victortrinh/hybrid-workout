import { describe, expect, it } from 'vitest'
import { addDays, isoWeekday } from '../calendar'
import { programStart } from '../coach'
import { describeExercise, describeSession, poundsWords, SESSION_TYPES, stationLoad } from './describe'
import { program } from './program'
import type { Exercise, Session, StationId, Week } from './types'

const weeks: Week[] = program.phases.flatMap((p) => p.weeks)
const weekNumbers = (match: (w: Week) => boolean) => weeks.filter(match).map((w) => w.number)
const byNumber = (n: number) => weeks.find((w) => w.number === n)!
const session = (n: number, id: string) => byNumber(n).sessions.find((s) => s.id === id)!
const exercises = (s: Session): Exercise[] => s.blocks.flatMap((b) => b.exercises)
/** A Session's rounds, each leg in order: "run 400 → sled-push 25". */
const rounds = (s: Session) =>
  s.blocks
    .filter((b) => b.main)
    .map((b) =>
      b.exercises
        .map(({ prescription: rx }) =>
          rx.kind === 'station' ? `${rx.station} ${rx.meters ?? rx.reps}` : rx.kind === 'run' ? `run ${rx.meters}` : rx.kind,
        )
        .join(' → '),
    )

describe('Program invariants', () => {
  it('has 24 Weeks, numbered in order, from Monday 9 November 2026, each starting on the Monday after the last', () => {
    expect(weeks.map((w) => w.number)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1))
    expect(program.weekCount).toBe(24)
    weeks.forEach((week, i) => {
      expect(isoWeekday(week.startDate)).toBe(1)
      expect(week.startDate).toBe(addDays(programStart(program), 7 * i))
    })
    expect(weeks[0].startDate).toBe('2026-11-09')
  })

  it('puts Race day, Thursday 22 April 2027, in Week 24', () => {
    expect(program.raceDay).toBe('2027-04-22')
    expect(isoWeekday(program.raceDay)).toBe(4)
    const last = weeks.at(-1)!
    expect(last.number).toBe(24)
    expect(last.race).toBe(true)
    expect(last.startDate).toBe('2027-04-19')
    expect(last.sessions.find((s) => s.date === program.raceDay)).toMatchObject({ id: 'race', key: true })
    expect(weekNumbers((w) => w.race)).toEqual([24])
  })

  it('groups the Weeks into Foundation 1–5, Build 6–15, Race specific 16–21 and Taper 22–24, without gaps', () => {
    expect(program.phases.map((p) => [p.name, p.firstWeek, p.lastWeek])).toEqual([
      ['Foundation', 1, 5],
      ['Build', 6, 15],
      ['Race specific', 16, 21],
      ['Taper', 22, 24],
    ])
    let next = 1
    for (const phase of program.phases) {
      expect(phase.firstWeek).toBe(next)
      expect(phase.weeks.map((w) => w.number)).toEqual(
        Array.from({ length: phase.lastWeek - phase.firstWeek + 1 }, (_, i) => phase.firstWeek + i),
      )
      next = phase.lastWeek + 1
    }
    expect(next).toBe(25)
  })

  it('deloads Weeks 5, 10, 15 and 20', () => {
    expect(weekNumbers((w) => w.deload)).toEqual([5, 10, 15, 20])
  })

  it('has one Key session in every non-Deload Week and none in a Deload', () => {
    for (const week of weeks) {
      const keys = week.sessions.filter((s) => s.key)
      expect({ week: week.number, keys: keys.length }).toEqual({ week: week.number, keys: week.deload ? 0 : 1 })
    }
  })

  it('marks one Key session a Week: the Run, a test, HYROX or a Race simulation', () => {
    const key = (n: number) => byNumber(n).sessions.find((s) => s.key)?.id ?? null
    expect(Object.fromEntries(weeks.map((w) => [w.number, key(w.number)]))).toEqual({
      1: 'run',
      2: 'compromised-run-test',
      3: 'hyrox-a',
      4: 'hyrox-b',
      5: null,
      6: 'hyrox',
      7: 'run',
      8: 'hyrox',
      9: 'compromised-run-test',
      10: null,
      11: 'hyrox',
      12: 'run',
      13: 'hyrox',
      14: 'compromised-run-test',
      15: null,
      16: 'race-simulation',
      17: 'hyrox',
      18: 'race-simulation',
      19: 'compromised-run-test',
      20: null,
      21: 'race-simulation',
      22: 'hyrox',
      23: 'run',
      24: 'race',
    })
  })

  it('gives every Session a Session type, a unique id and something to do', () => {
    for (const week of weeks) {
      expect(new Set(week.sessions.map((s) => s.id)).size).toBe(week.sessions.length)
      for (const s of week.sessions) {
        expect(SESSION_TYPES[s.type]).toBeDefined()
        expect(s.blocks.length).toBeGreaterThan(0)
        expect(s.blocks.some((b) => b.main)).toBe(true)
        expect(s.key && s.optional).toBe(false)
      }
    }
  })

  it('keeps every Optional session to an Easy run, but for Race week’s Station touch', () => {
    for (const s of weeks.flatMap((w) => w.sessions).filter((s) => s.optional && s.id !== 'station-touch')) {
      expect(s.type).toBe('easy')
    }
  })

  it('holds a Bucket of Strength, HYROX B, Run, HYROX A and an Optional Easy run in Weeks 1 to 4', () => {
    for (const week of weeks.filter((w) => w.number <= 4)) {
      const run = week.compromisedRunTest ? 'test' : 'run'
      expect(week.sessions.map((s) => SESSION_TYPES[s.type].lane)).toEqual(['strength', 'hyrox', run, 'hyrox', 'easy'])
      expect(week.sessions.map((s) => s.name)).toEqual([undefined, 'HYROX B', undefined, 'HYROX A', undefined])
    }
  })

  it('holds three required Sessions from Week 5, an Easy run between each: Strength, Easy run, the Run, second Easy run, HYROX', () => {
    for (const week of weeks.filter((w) => w.number >= 5 && !w.race)) {
      const run = week.compromisedRunTest ? 'test' : 'run'
      // Two Easy runs every Week; the Taper cuts volume and keeps the one before HYROX.
      const ids = week.number <= 21 ? ['strength', 'easy', run, 'easy-2', 'hyrox'] : ['strength', run, 'easy', 'hyrox']
      const lane = (id: string) => (id === 'easy-2' ? 'easy' : id)
      expect({ week: week.number, lanes: week.sessions.map((s) => SESSION_TYPES[s.type].lane) }).toEqual({ week: week.number, lanes: ids.map(lane) })
      expect(week.sessions.map((s) => s.optional)).toEqual(ids.map((id) => id.startsWith('easy')))
      const last = week.sessions.at(-1)!
      expect(last.id).toBe(week.raceSimulation ? 'race-simulation' : 'hyrox')
      // One HYROX, so it needs no name of its own.
      expect(last.name).toBeUndefined()
    }
  })

  it('keeps every required Session inside the Session cap, Set up excluded: 60 minutes for HYROX, 45 for the rest, the Race simulations exempt', () => {
    for (const s of weeks.flatMap((w) => w.sessions).filter((s) => !s.date && !s.optional)) {
      if (s.type === 'race-simulation') expect(s.minutes).toBeGreaterThan(60)
      else expect({ id: s.id, minutes: s.minutes <= (s.type === 'hyrox' ? 60 : 45) }).toEqual({ id: s.id, minutes: true })
      const timed = s.blocks.filter((b) => !b.setup && b.minutes !== undefined).reduce((sum, b) => sum + b.minutes!, 0)
      expect(timed).toBeLessThanOrEqual(s.minutes + 0.001)
    }
  })

  it('offers a second Easy run of 25 to 30 minutes in every Week from 5 to 21, never Key', () => {
    const seconds = weeks.filter((w) => w.sessions.some((s) => s.id === 'easy-2'))
    expect(seconds.map((w) => w.number)).toEqual(Array.from({ length: 17 }, (_, i) => i + 5))
    for (const s of seconds.map((w) => w.sessions[3])) {
      expect(s).toMatchObject({ id: 'easy-2', type: 'easy', optional: true, key: false, headline: '25–30′' })
      expect(s.minutes).toBeGreaterThanOrEqual(25)
      expect(s.minutes).toBeLessThanOrEqual(30)
    }
  })

  it('has only the HYROX Program’s Session types', () => {
    const types = new Set(weeks.flatMap((w) => w.sessions).map((s) => s.type as string))
    expect([...types].sort()).toEqual(['compromised-run-test', 'easy', 'hyrox', 'race-simulation', 'run', 'strength'])
  })
})

describe('the plan’s marked Weeks', () => {
  it('tests in Weeks 2, 9, 14 and 19 with the Compromised run test, in place of the Run', () => {
    expect(weekNumbers((w) => w.compromisedRunTest)).toEqual([2, 9, 14, 19])
    for (const n of [2, 9, 14, 19]) {
      expect(byNumber(n).sessions.some((s) => s.type === 'run')).toBe(false)
      expect(session(n, 'compromised-run-test')).toMatchObject({ key: true, minutes: 45 })
    }
    expect(session(2, 'compromised-run-test').headline).toBe('baseline')
  })

  it('runs the test as 4 × (1 km at full effort → Station at Race load, half race volume)', () => {
    const test = session(2, 'compromised-run-test')
    expect(rounds(test)).toEqual(['run 1000 → skierg 500', 'run 1000 → sled-push 25', 'run 1000 → row 500', 'run 1000 → wall-balls 50'])
    for (const block of test.blocks.filter((b) => b.main)) {
      expect(block.exercises[0].prescription).toMatchObject({ kind: 'run', effort: { feel: 'all-out' } })
    }
  })

  it('simulates the race in Weeks 16 (half A), 18 (half B) and 21 (full run), in place of HYROX', () => {
    expect(weekNumbers((w) => w.raceSimulation)).toEqual([16, 18, 21])
    for (const n of [16, 18, 21]) {
      expect(byNumber(n).sessions.some((s) => s.type === 'hyrox')).toBe(false)
      expect(session(n, 'race-simulation')).toMatchObject({ key: true })
    }
    expect([16, 18, 21].map((n) => session(n, 'race-simulation').headline)).toEqual(['half A', 'half B', 'full run'])
  })

  it('runs half simulation A over Stations 1–4 and B over 5–8, at race volume', () => {
    const stationsOf = (n: number) =>
      exercises(session(n, 'race-simulation')).flatMap((e) =>
        e.prescription.kind === 'station' ? [[e.prescription.station, e.prescription.meters ?? e.prescription.reps]] : [],
      )
    expect(stationsOf(16)).toEqual([
      ['skierg', 1000],
      ['sled-push', 50],
      ['sled-pull', 50],
      ['burpee-broad-jumps', 80],
    ])
    expect(stationsOf(18)).toEqual([
      ['row', 1000],
      ['farmers-carry', 200],
      ['sandbag-lunges', 100],
      ['wall-balls', 100],
    ])
  })

  it('runs Week 21 as eight 1 km runs with every Station at half race volume', () => {
    expect(rounds(session(21, 'race-simulation'))).toEqual([
      'run 1000 → skierg 500',
      'run 1000 → sled-push 25',
      'run 1000 → sled-pull 25',
      'run 1000 → burpee-broad-jumps 40',
      'run 1000 → row 500',
      'run 1000 → farmers-carry 100',
      'run 1000 → sandbag-lunges 50',
      'run 1000 → wall-balls 50',
    ])
  })

  it('tapers in Weeks 22 and 23 with every Session type kept and each shorter, then races in Week 24', () => {
    for (const n of [22, 23]) {
      expect(byNumber(n).sessions.map((s) => s.type)).toEqual(['strength', 'run', 'easy', 'hyrox'])
    }
    expect(byNumber(22).sessions.map((s) => s.minutes)).toEqual([30, 30, 30, 35])
    expect(byNumber(23).sessions.map((s) => s.minutes)).toEqual([20, 25, 20, 25])
    expect(rounds(session(22, 'hyrox'))).toEqual([
      'run 400 → skierg 500',
      'run 400 → sled-push 25',
      'run 400 → sled-pull 25',
      'run 400 → burpee-broad-jumps 40',
      'run 400 → sandbag-lunges 50',
      'run 400 → wall-balls 50',
    ])
    expect(rounds(session(23, 'hyrox'))).toEqual(['run 400 → skierg 500', 'run 400 → sled-push 25', 'run 400 → sandbag-lunges 50', 'run 400 → wall-balls 50'])
    expect(describeSession(session(22, 'run')).heading).toBe('Run, 3 × 5′')
    expect(describeSession(session(23, 'run')).heading).toBe('Run, 20′ easy + 4 × 1′')
    expect(byNumber(24).sessions.map((s) => s.id)).toEqual(['shakeout', 'station-touch', 'race'])
    expect(rounds(session(24, 'station-touch'))).toEqual(['sled-push 25 → wall-balls 20'])
    expect(byNumber(24).notes).toEqual([
      'Wednesday 21 April: rest. Prepare kit; familiar meals and hydration; confirm the start time.',
      'Thursday 22 April: race.',
      'Friday: recovery, walking only as comfortable.',
    ])
  })

  it('grows the Easy run into a 60-minute long run by Week 17', () => {
    const easy = weeks.filter((w) => !w.race).map((w) => session(w.number, 'easy').minutes)
    expect(easy).toEqual([25, 25, 30, 30, 25, 35, 35, 40, 40, 30, 45, 45, 50, 50, 35, 55, 60, 50, 60, 35, 40, 30, 20])
    expect(weeks.find((w) => session(w.number, 'easy')?.minutes === 60)!.number).toBe(17)
  })
})

describe('HYROX', () => {
  it('in Weeks 1 to 4 trains the sleds and carries in A and the ergs, the jumps and the ball in B, in race order, wall balls last', () => {
    const a = ['run 400 → sled-push 25', 'run 400 → sled-pull 25', 'run 400 → farmers-carry 100', 'run 400 → sandbag-lunges 25']
    const b = ['run 400 → skierg 250', 'run 400 → burpee-broad-jumps 20', 'run 400 → row 250', 'run 400 → wall-balls 25']
    // Six rounds: the four Stations, then the last two again.
    expect(rounds(session(1, 'hyrox-a'))).toEqual([...a, ...a.slice(2)])
    expect(rounds(session(1, 'hyrox-b'))).toEqual([...b, ...b.slice(2)])
    for (const s of weeks.flatMap((w) => w.sessions).filter((s) => s.id === 'hyrox-b' || s.id === 'hyrox')) {
      expect(rounds(s).at(-1)).toMatch(/→ wall-balls \d+$/)
    }
  })

  it('goes through all eight Stations in race order from Week 5, the Station volume climbing Phase by Phase', () => {
    const volumes = (n: number) => rounds(session(n, 'hyrox'))
    expect(volumes(6)).toEqual([
      'run 600 → skierg 500',
      'run 600 → sled-push 25',
      'run 600 → sled-pull 25',
      'run 600 → burpee-broad-jumps 40',
      'run 600 → row 500',
      'run 600 → farmers-carry 100',
      'run 600 → sandbag-lunges 50',
      'run 600 → wall-balls 50',
    ])
    expect(volumes(11)).toEqual([
      'run 400 → skierg 750',
      'run 400 → sled-push 50',
      'run 400 → sled-pull 50',
      'run 400 → burpee-broad-jumps 60',
      'run 400 → row 750',
      'run 400 → farmers-carry 200',
      'run 400 → sandbag-lunges 75',
      'run 400 → wall-balls 75',
    ])
    expect(volumes(17)).toEqual([
      'run 400 → skierg 1000',
      'run 400 → sled-push 50',
      'run 400 → sled-pull 50',
      'run 400 → burpee-broad-jumps 80',
      'run 400 → row 1000',
      'run 400 → farmers-carry 200',
      'run 400 → sandbag-lunges 100',
      'run 400 → wall-balls 100',
    ])
    expect(volumes(19)).toEqual(volumes(17))
  })

  it('alternates Build late: a Stations week with short runs, then a Runs week of 800 m runs at half race volume', () => {
    expect(rounds(session(13, 'hyrox'))).toEqual(rounds(session(11, 'hyrox')))
    for (const n of [12, 14]) {
      expect(rounds(session(n, 'hyrox'))).toEqual([
        'run 800 → skierg 500',
        'run 800 → sled-push 25',
        'run 800 → sled-pull 25',
        'run 800 → burpee-broad-jumps 40',
        'run 800 → row 500',
        'run 800 → farmers-carry 100',
        'run 800 → sandbag-lunges 50',
        'run 800 → wall-balls 50',
      ])
      expect(session(n, 'hyrox').note).toMatch(/^A Runs week/)
    }
    expect(session(11, 'hyrox').note).toMatch(/^A Stations week/)
  })

  it('is 6 rounds in Weeks 1 to 4, then 8, and 6 in every Deload, Race load kept; Week 20 at half volume', () => {
    for (const week of weeks.filter((w) => w.number <= 21)) {
      for (const s of week.sessions.filter((s) => s.type === 'hyrox')) {
        const expected = week.deload || week.number <= 4 ? 6 : 8
        expect({ week: week.number, id: s.id, rounds: rounds(s).length }).toEqual({ week: week.number, id: s.id, rounds: expected })
      }
    }
    // The row and the farmers carry are left out until the logs say otherwise.
    expect(rounds(session(5, 'hyrox'))).toEqual([
      'run 400 → skierg 250',
      'run 400 → sled-push 25',
      'run 400 → sled-pull 25',
      'run 400 → burpee-broad-jumps 20',
      'run 400 → sandbag-lunges 25',
      'run 400 → wall-balls 25',
    ])
    expect(rounds(session(15, 'hyrox')).at(-2)).toBe('run 400 → sandbag-lunges 75')
    expect(rounds(session(20, 'hyrox')).at(-1)).toBe('run 400 → wall-balls 50')
    expect(session(5, 'hyrox').spareRounds?.map((b) => b.exercises[1].name)).toEqual(['Row', 'Farmers carry'])
  })

  it('runs every HYROX run at Race run pace, RPE 7–8, with no rest prescribed between rounds', () => {
    for (const s of weeks.flatMap((w) => w.sessions).filter((s) => ['hyrox-a', 'hyrox-b', 'hyrox'].includes(s.id))) {
      for (const block of s.blocks.filter((b) => b.main)) {
        const run = block.exercises.find((e) => e.prescription.kind === 'run')!
        expect(run.prescription).toMatchObject({ effort: { pace: 'race-run', rpe: [7, 8] } })
        expect(block.exercises.map((e) => e.prescription.kind)).toEqual(['run', 'station'])
      }
    }
  })

  it('calculates HYROX minutes at the default Race run pace and Station times, not a flat hour', () => {
    expect([session(1, 'hyrox-a').minutes, session(1, 'hyrox-b').minutes]).toEqual([30, 30])
    const minutes = (...ns: number[]) => ns.map((n) => session(n, 'hyrox').minutes)
    expect(minutes(5, 10, 15, 20)).toEqual([30, 35, 45, 35])
    expect(minutes(6, 11, 12, 17)).toEqual([50, 55, 60, 60])
  })

  it('reads as rounds of a run at Race run pace then a Station, at Race load', () => {
    expect(describeSession(session(1, 'hyrox-a'))).toMatchObject({
      heading: 'HYROX A, 6 rounds',
      summary: '6 × (400 m + Station)',
      target: '400 m, then Station, each round · Race load · Race run effort, RPE 7–8',
      meta: '30 min + ~5′ setup',
    })
  })

  it('sets up once, untimed, before round 1, so it’s in neither the minutes nor the Training load', () => {
    const blocks = session(4, 'hyrox-a').blocks
    expect(blocks.map((b) => b.name)).toEqual(['Warm-up', 'Set up', 'Round 1', 'Round 2', 'Round 3', 'Round 4', 'Round 5', 'Round 6', 'Cooldown'])
    expect(blocks.find((b) => b.setup)!.minutes).toBeUndefined()
    expect(session(11, 'hyrox').blocks.map((b) => b.name)).toEqual(['Warm-up', 'Set up', ...Array.from({ length: 8 }, (_, i) => `Round ${i + 1}`), 'Cooldown'])
    expect(session(11, 'hyrox').blocks.find((b) => b.setup)!.minutes).toBeUndefined()
    expect(session(1, 'hyrox-a').blocks.filter((b) => b.setup)).toHaveLength(1)
  })

  it('lists every Station the Session loads once, at Race load, and says when the rest have nothing to load', () => {
    const setUp = (n: number, id: string) => session(n, id).blocks.find((b) => b.setup)!
    const loads = (n: number, id: string) =>
      setUp(n, id)
        .exercises.map((e) => describeExercise(e, program.stations))
        .map((l) => `${l.name}: ${l.detail}`)
    expect(loads(1, 'hyrox-a')).toEqual([
      'Sled push: 335 lb plates (7 × 45 + 20)',
      'Sled pull: 225 lb plates (5 × 45)',
      'Farmers carry: 2 × 55 lb',
      'Sandbag lunges: 45 lb',
    ])
    expect(setUp(1, 'hyrox-a').note).toBeUndefined()
    expect(loads(1, 'hyrox-b')).toEqual(['Wall balls: 13 lb ball'])
    expect(setUp(1, 'hyrox-b').note).toBe('Nothing else to load.')
    expect(loads(6, 'hyrox')).toEqual([...loads(1, 'hyrox-a'), ...loads(1, 'hyrox-b')])
    expect(setUp(6, 'hyrox').note).toBe('Nothing else to load.')
  })

  it('is the only Session type with a Set up', () => {
    const all = weeks.flatMap((w) => w.sessions)
    expect(all.filter((s) => s.blocks.some((b) => b.setup)).every((s) => s.type === 'hyrox')).toBe(true)
    expect(all.filter((s) => s.type === 'hyrox' && !s.date).every((s) => s.blocks.some((b) => b.setup))).toBe(true)
  })
})

describe('the Run', () => {
  it('is Threshold intervals in every Week but the tests and the Deloads', () => {
    const runs = weeks.filter((w) => w.number <= 21).map((w) => [w.number, byNumber(w.number).sessions.find((s) => s.type === 'run')?.headline ?? null])
    expect(Object.fromEntries(runs)).toEqual({
      1: '3 × 7′',
      2: null,
      3: '3 × 8′',
      4: '4 × 6′',
      5: '35′ easy',
      6: '4 × 6′',
      7: '3 × 8′',
      8: '4 × 7′',
      9: null,
      10: '35′ easy',
      11: '3 × 9′',
      12: '4 × 7′',
      13: '3 × 10′',
      14: null,
      15: '35′ easy',
      16: '3 × 8′',
      17: '4 × 7′',
      18: '4 × 6′',
      19: null,
      20: '35′ easy',
      21: '3 × 6′',
    })
  })

  it('runs Threshold reps at Threshold pace with a 90″ jog, never racing', () => {
    expect(describeExercise(exercises(session(1, 'run')).find((e) => e.name === 'Threshold reps')!, program.stations)).toMatchObject({
      detail: '3 × 7′ / 90″ jog · Threshold effort, RPE 6–7',
      note: 'Never racing.',
    })
  })
})

describe('Strength', () => {
  const names = (n: number) => exercises(session(n, 'strength')).map((e) => e.name)
  const line = (n: number, name: string) => describeExercise(exercises(session(n, 'strength')).find((e) => e.name === name)!, program.stations)

  it('carries the heavy farmers carry in place of the pull-up and push-up superset', () => {
    expect(names(2)).toEqual([
      'Bike, movement prep and ramp-up sets',
      'Back squat',
      'Romanian deadlift',
      'Bulgarian split squat',
      'Heavy farmers carry',
      'Standing calf raise',
      'Seated calf raise',
    ])
    expect(line(2, 'Heavy farmers carry').detail).toBe('3 × 40 m · RPE 7')
  })

  it('calibrates every lift in Week 1', () => {
    for (const { prescription: rx } of exercises(session(1, 'strength')).filter((e) => e.prescription.kind === 'sets')) {
      expect(rx.kind === 'sets' && rx.load.kind).toBe('find-working-weight')
    }
  })

  it('switches to 2 × 4 at RPE 7–8 without the split squat from Week 16', () => {
    expect(line(15, 'Back squat').detail).toBe('2 × 5 · 85–90% of Working weight · RPE ≤ 6 · 90–120″ rest')
    expect(line(14, 'Back squat').detail).toBe('3 × 5 · RPE 7 · 90–120″ rest')
    for (const n of [16, 17, 18, 19, 21]) {
      expect(line(n, 'Back squat').detail).toBe('2 × 4 · RPE 7–8 · 90–120″ rest')
      expect(line(n, 'Romanian deadlift').detail).toBe('2 × 4 · RPE 7–8')
      expect(line(n, 'Heavy farmers carry').detail).toBe('2 × 40 m · RPE 7')
      expect(names(n)).not.toContain('Bulgarian split squat')
    }
  })
})

describe('Race loads', () => {
  it('holds the Men’s Open Race loads, with sled loads as plate weight', () => {
    const { stations } = program
    expect(stations['sled-push'].raceLoad).toEqual({ meters: 50, pounds: 335 })
    expect(stations['sled-pull'].raceLoad).toEqual({ meters: 50, pounds: 227 })
    expect(stations['farmers-carry'].raceLoad).toEqual({ meters: 200, pounds: 53, implements: 2 })
    expect(stations['sandbag-lunges'].raceLoad).toEqual({ meters: 100, pounds: 44 })
    expect(stations['wall-balls'].raceLoad).toEqual({ reps: 100, pounds: 13, fixedLoad: true })
  })

  it('prescribes every Station at Race load in pounds, rounded to 5 lb, sled loads as plates, the ball as it is', () => {
    const { stations } = program
    expect(stationLoad(stations['sled-push'])).toBe('335 lb plates (7 × 45 + 20)')
    expect(stationLoad(stations['sled-pull'])).toBe('225 lb plates (5 × 45)')
    expect(stationLoad(stations['farmers-carry'])).toBe('2 × 55 lb')
    expect(stationLoad(stations['sandbag-lunges'])).toBe('45 lb')
    expect(stationLoad(stations['wall-balls'])).toBe('13 lb ball')
    expect(stationLoad(stations.skierg)).toBe('')
    const detail = (id: StationId) =>
      describeExercise(session(17, 'hyrox').blocks.filter((b) => b.main).flatMap((b) => b.exercises).find((e) => e.prescription.kind === 'station' && e.prescription.station === id)!, program.stations).detail
    expect(detail('sled-push')).toBe('50 m · 335 lb plates (7 × 45 + 20)')
    expect(detail('farmers-carry')).toBe('200 m · 2 × 55 lb')
  })

  it('counts a sled load in 45 lb plates, whatever was actually used', () => {
    const sled = program.stations['sled-push']
    expect(poundsWords(sled, 90)).toBe('90 lb plates (2 × 45)')
    expect(poundsWords(sled, 200)).toBe('200 lb plates (4 × 45 + 20)')
    expect(poundsWords(sled, 25)).toBe('25 lb plates')
  })
})

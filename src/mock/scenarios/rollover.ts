import { history } from './history'
import { scenario } from './scenario'

const h = history()
for (const week of [1, 2, 3, 4, 5]) h.week(week)
h.log(6, 'hyrox', '2026-12-14')
  // Squats all at RPE 7: the Working weight Suggestion stays open, since Week 7's Strength was Skipped.
  .log(6, 'strength', '2026-12-16', 'done', { undecided: true })
  // Early: Week 7's HYROX, on the Sunday before it.
  .log(7, 'hyrox', '2026-12-20')
  // Late: Week 6's Run, made up on Monday of Week 7, the last training for a week.
  .log(6, 'run', '2026-12-21')
  .log(7, 'strength', '2026-12-23', 'skipped')

/**
 * Monday 28 December 2026, the first day of Week 8, after a Week 7 with its
 * Strength Skipped and its Run, the Key session, never done, so Late: Up next
 * until it's done, one Session behind. Nothing trained for 7 days, so two
 * Suggestions wait: the rest of Week 7 a lighter re-entry, and Week 6's squat
 * going up. Week 6's Run was done late, Week 7's HYROX early.
 */
export default scenario({
  name: 'rollover',
  summary: 'Monday after a week off: a Late Key session, pending Suggestions',
  today: '2026-12-28',
  time: '06:45',
  server: {
    sessionLogs: h.logs,
    suggestionDecisions: h.decisions,
  },
})

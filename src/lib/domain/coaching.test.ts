import { expect, it } from 'vitest'
import { BASE_EXERCISES, BASE_EXERCISE_BY_ID } from '../content'
import { OPENING_LINES, repertoire } from '../content/openings'
import { readDecision, recentDecisions, scheduleRetry } from './coaching'
import { gameFromPgn } from './games'
import { createEmptyState } from './mastery'
import { buildSessionPlan, flattenPlan } from './planner'
import type { AttemptRecord, Decision } from './types'

const now = Date.UTC(2026, 11, 30)

it('matches opening, side and most specific move order even with one unrated game', () => {
  for (const [side, expected] of [['w', 'line-open-sicilian'], ['b', 'line-sicilian-black']] as const) {
    const state = createEmptyState(now)
    const game = gameFromPgn('[Event "Casual"]\n\n1.e4 c5 2.Nf3 d6 3.d4 *', { source: 'chess.com', now, learnerSide: side })!
    game.analyzedAt = now
    state.games.push(game)
    expect(repertoire(state.games, OPENING_LINES)[0]?.id).toBe(expected)
    const plan = buildSessionPlan(state, BASE_EXERCISES, 5, now)
    const items = flattenPlan(plan)
    expect(items[0]?.exerciseId).toBe(expected)
    expect(items.some((i) => i.block === 'application' && BASE_EXERCISE_BY_ID[i.exerciseId]?.alternatives?.length)).toBe(true)
    expect(items.some((i) => i.mode === 'rules')).toBe(false)
    expect(plan.estimatedSec).toBeLessThanOrEqual(300)
  }
  for (const e of OPENING_LINES) expect(e.openingLine?.goals).toHaveLength((e.solution.length + 1) / 2)
})

it('keeps failed diagnostic positions and retries once without another introduction', () => {
  const state = createEmptyState(now)
  const ex = BASE_EXERCISE_BY_ID['strategy-opening-1']!
  state.diagnostic = { estimates: [], skipped: [], completedAt: now, ruleKnowledge: 'solid', missedIds: [ex.id] }
  const plan = buildSessionPlan(state, BASE_EXERCISES, 15, now)
  expect(flattenPlan(plan).some((i) => i.exerciseId === ex.id)).toBe(true)
  expect(flattenPlan(plan).some((i) => i.mode === 'rules')).toBe(false)
  state.activeSession = { cursor: 1, attempts: [], completed: false, itemStartedAt: now, startedAt: now, plan }
  scheduleRetry(state, ex)
  scheduleRetry(state, ex)
  expect(flattenPlan(plan).filter((i) => i.retry).map((i) => i.exerciseId)).toEqual([ex.id])
})

it('requires independent reports and keeps timing descriptive, even across duplicate and legacy attempts', () => {
  const state = createEmptyState(now)
  const competencyId = 'calculation.candidates'
  const attempt = (exerciseId: string, decision?: Decision): AttemptRecord => ({
    exerciseId, competencyId, at: now, outcome: 0.5, timeSec: 60, wasNew: false, mode: 'calculation', usedHint: false, decision
  })
  const attempts = [attempt('legacy'), attempt('a', { firstSec: 1, missAt: 2, reflection: 'rush' }),
    attempt('a', { firstSec: 2, missAt: 2, reflection: 'rush' }), attempt('b', { firstSec: 4, missAt: 1 })]
  state.history.push({ id: 's', startedAt: now, endedAt: now, plannedMinutes: 5, blocks: [], attempts })
  expect(recentDecisions(state, competencyId)).toMatchObject({ count: 2, median: 3, later: 1, repeated: undefined })
  attempts.push(attempt('c', { firstSec: 130, missAt: 3, reflection: 'rush' }))
  expect(recentDecisions(state, competencyId)).toMatchObject({ count: 3, median: 4, later: 2, repeated: 'rush' })
  expect(readDecision({ firstSec: -1, missAt: 0, reflection: 'rush' })).toEqual({})
})

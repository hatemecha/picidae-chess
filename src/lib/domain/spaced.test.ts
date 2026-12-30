import { describe, expect, it } from 'vitest'
import {
  GRADE_AGAIN,
  GRADE_EASY,
  GRADE_GOOD,
  GRADE_HARD,
  createCard,
  dueTime,
  elapsedDaysSince,
  gradeForAttempt,
  isDue,
  reviewStoredCard
} from './spaced'

const T0 = Date.UTC(2026, 0, 1)

describe('FSRS wrapper', () => {
  it('grades attempts deterministically', () => {
    expect(gradeForAttempt(0, true, 10, 40)).toBe(GRADE_AGAIN)
    expect(gradeForAttempt(0.5, false, 10, 40)).toBe(GRADE_HARD)
    expect(gradeForAttempt(0.5, true, 10, 40)).toBe(GRADE_HARD)
    expect(gradeForAttempt(1, false, 35, 40)).toBe(GRADE_GOOD)
    expect(gradeForAttempt(1, false, 10, 40)).toBe(GRADE_EASY)
    expect(gradeForAttempt(1, false, 10, 40, true)).toBe(GRADE_GOOD)
  })

  it('creates a card and schedules reviews into the future', async () => {
    const card = await createCard(T0, 'ex1')
    expect(card.cardId).toBe('ex1')
    expect(card.reps).toBe(0)
    const good = await reviewStoredCard(card, GRADE_GOOD, T0, 'ex1')
    expect(good.reps).toBe(1)
    expect(good.lastReviewAt).toBe(new Date(T0).toISOString())
    expect(dueTime(good)).toBeGreaterThan(T0)
    expect(isDue(good, T0)).toBe(false)
    expect(isDue(good, dueTime(good) + 1)).toBe(true)
    expect(good.stability).toBeGreaterThan(0)
  })

  it('a failed review schedules sooner than a passed review', async () => {
    const good = await reviewStoredCard(undefined, GRADE_GOOD, T0, 'ex2')
    const again = await reviewStoredCard(undefined, GRADE_AGAIN, T0, 'ex2')
    expect(dueTime(again)).toBeLessThan(dueTime(good))
  })

  it('is deterministic for the same inputs', async () => {
    const a = await reviewStoredCard(undefined, GRADE_EASY, T0, 'ex3')
    const b = await reviewStoredCard(undefined, GRADE_EASY, T0, 'ex3')
    expect({ ...a, dueAt: 'x' }).toEqual({ ...b, dueAt: 'x' })
  })

  it('computes elapsed days from the last review', async () => {
    const card = await reviewStoredCard(undefined, GRADE_GOOD, T0, 'ex4')
    expect(elapsedDaysSince(card, T0 + 3 * 86400000)).toBeCloseTo(3, 5)
    expect(elapsedDaysSince(undefined, T0)).toBeUndefined()
  })
})

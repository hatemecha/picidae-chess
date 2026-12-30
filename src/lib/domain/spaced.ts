import { DefaultScheduler, Rating } from 'ts-fsrs'
import type { StoredCard } from './types'

type Scheduler = Awaited<ReturnType<typeof DefaultScheduler>>

/** Shape of the card produced at runtime by the default ts-fsrs scheduler (camelCase API). */
interface RuntimeCard {
  stability: number
  stabilityFast?: number
  difficulty: number
  state: number
  scheduleStatus?: string
  dueAt: Date
  lastReviewAt: Date | null
  cardId: string
  reps: number
  lapses: number
  scheduledDays: number
  learningStep?: number
}

let schedulerPromise: Promise<Scheduler> | null = null

export function getScheduler(): Promise<Scheduler> {
  if (!schedulerPromise) {
    schedulerPromise = DefaultScheduler({
      desiredRetention: 0.9,
      enableFuzz: false,
      maximumInterval: 365
    })
  }
  return schedulerPromise
}

export type Grade = 1 | 2 | 3 | 4

export const GRADE_AGAIN: Grade = 1
export const GRADE_HARD: Grade = 2
export const GRADE_GOOD: Grade = 3
export const GRADE_EASY: Grade = 4

function reviveCard(stored: StoredCard): RuntimeCard {
  return {
    ...stored,
    dueAt: new Date(stored.dueAt),
    lastReviewAt: stored.lastReviewAt ? new Date(stored.lastReviewAt) : null
  }
}

function serializeCard(card: RuntimeCard): StoredCard {
  const due = new Date(card.dueAt)
  const last = card.lastReviewAt ? new Date(card.lastReviewAt) : null
  return {
    stability: card.stability,
    ...(card.stabilityFast !== undefined ? { stabilityFast: card.stabilityFast } : {}),
    difficulty: card.difficulty,
    state: card.state,
    ...(card.scheduleStatus !== undefined ? { scheduleStatus: card.scheduleStatus } : {}),
    dueAt: due.toISOString(),
    lastReviewAt: last ? last.toISOString() : null,
    cardId: card.cardId,
    reps: card.reps,
    lapses: card.lapses,
    scheduledDays: card.scheduledDays,
    ...(card.learningStep !== undefined ? { learningStep: card.learningStep } : {})
  }
}

export async function createCard(now: number, id: string): Promise<StoredCard> {
  const scheduler = await getScheduler()
  const card = scheduler.newCard({ now: new Date(now) }) as unknown as RuntimeCard
  return serializeCard({ ...card, cardId: id })
}

export async function reviewStoredCard(
  stored: StoredCard | undefined,
  grade: Grade,
  now: number,
  id: string
): Promise<StoredCard> {
  const scheduler = await getScheduler()
  const base: RuntimeCard = stored
    ? reviveCard(stored)
    : { ...(scheduler.newCard({ now: new Date(now) }) as unknown as RuntimeCard), cardId: id }
  const result = scheduler.review({
    card: base as never,
    grade: gradeToRating(grade) as never,
    now: new Date(now)
  }) as unknown as { card: RuntimeCard }
  return serializeCard({ ...result.card, cardId: id })
}

function gradeToRating(grade: Grade): Rating {
  switch (grade) {
    case 1:
      return Rating.Again
    case 2:
      return Rating.Hard
    case 3:
      return Rating.Good
    case 4:
      return Rating.Easy
  }
}

/** Map an attempt's outcome to a grade: failed -> Again, helped/retried -> Hard, solid -> Good, fast first-try -> Easy. */
export function gradeForAttempt(outcome: number, usedHint: boolean, timeSec: number, expectedSec: number, noPressure = false): Grade {
  if (outcome < 0.5) return GRADE_AGAIN
  if (usedHint || outcome < 0.75) return GRADE_HARD
  if (!noPressure && timeSec > 0 && timeSec <= expectedSec * 0.6) return GRADE_EASY
  return GRADE_GOOD
}

export function dueTime(stored: StoredCard): number {
  return new Date(stored.dueAt).getTime()
}

export function isDue(stored: StoredCard, now: number): boolean {
  return dueTime(stored) <= now
}

export function retrievability(stored: StoredCard, now: number): number | undefined {
  // Approximation of the FSRS power-law forgetting curve R = (1 + FACTOR * t / S)^DECAY.
  // Exact curve parameters depend on the model version; this estimate is only shown to the user.
  if (!stored.lastReviewAt || stored.stability <= 0) return undefined
  const elapsedDays = Math.max(0, (now - new Date(stored.lastReviewAt).getTime()) / 86_400_000)
  const factor = 19 / 81
  return Math.pow(1 + factor * (elapsedDays / stored.stability), -0.5)
}

export function elapsedDaysSince(stored: StoredCard | undefined, now: number): number | undefined {
  if (!stored?.lastReviewAt) return undefined
  return Math.max(0, (now - new Date(stored.lastReviewAt).getTime()) / 86_400_000)
}

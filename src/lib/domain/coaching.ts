import type { AttemptRecord, Decision, Exercise, LearnerState, Reflection } from './types'
import { expectedDurationSec, flattenPlan } from './planner'

export const REFLECTIONS: Reflection[] = ['rush', 'overlook', 'unsure']

export function readDecision(raw: Decision | undefined): Decision {
  const result: Decision = {}
  if (raw?.firstSec !== undefined && Number.isFinite(raw.firstSec) && raw.firstSec >= 0) result.firstSec = raw.firstSec
  if (raw?.missAt && Number.isInteger(raw.missAt) && raw.missAt > 0) {
    result.missAt = raw.missAt
    if (raw.reflection && REFLECTIONS.includes(raw.reflection)) result.reflection = raw.reflection
  }
  return result
}

/** Last observation per exercise so drilling one position cannot create a recurring pattern. */
export function recentDecisions(learner: LearnerState, competencyId: string) {
  const recent = new Map<string, Decision>()
  function collect(attempts: AttemptRecord[]) {
    for (let i = attempts.length - 1; i >= 0 && recent.size < 6; i--) {
      const a = attempts[i]
      if (a?.competencyId !== competencyId || recent.has(a.exerciseId) || !a.decision) continue
      const d = readDecision(a.decision)
      if (a.mode !== 'play' && d.firstSec !== undefined) recent.set(a.exerciseId, d)
    }
  }
  collect(learner.activeSession?.attempts ?? [])
  for (let i = learner.history.length - 1; i >= 0 && recent.size < 6; i--) {
    const attempts = learner.history[i]?.attempts
    if (Array.isArray(attempts)) collect(attempts)
  }
  const decisions = [...recent.values()]
  const times = decisions.flatMap((d) => d.firstSec === undefined ? [] : [d.firstSec]).sort((a, b) => a - b)
  const mid = Math.floor(times.length / 2)
  const median = times.length ? (times[mid]! + times[times.length - 1 - mid]!) / 2 : null
  const misses = decisions.filter((d) => d.missAt)
  const repeated = misses.find((m) => m.reflection && misses.filter((d) => d.reflection === m.reflection).length >= 2)?.reflection
  const later = misses.filter((d) => d.missAt! > 1).length
  return { count: decisions.length, misses: misses.length, median, timed: times.length, repeated, later }
}

/** Retarget only an unplayed application slot, preserving all scheduled reviews and the time budget. */
export function adaptApplication(learner: LearnerState, ex: Exercise, bank: Exercise[]) {
  const session = learner.activeSession
  if (!session) return
  const items = flattenPlan(session.plan)
  const slot = items.slice(session.cursor).find((i) => i.block === 'application' && i.competencyId === ex.competencyId)
  if (!slot) return
  const used = new Set(items.filter((i) => i !== slot).map((i) => i.exerciseId))
  const candidates = bank.filter((e) => !e.openingLine && e.competencyId === ex.competencyId && e.mode === slot.mode &&
    !used.has(e.id) && !learner.exerciseStats[e.id] && !learner.cards[e.id] && e.fen !== ex.fen &&
    expectedDurationSec(e) === slot.estimatedSec)
  const match = ex.themes.includes('firstCapture')
    ? candidates.find((e) => e.themes.includes('captureTest') && e.themes[1] === ex.themes[1])
    : candidates.filter((e) => e.kind === ex.kind && e.rating <= ex.rating && !e.themes.includes('firstCapture'))
        .sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id))[0]
  if (match) slot.exerciseId = match.id
}

/** One later retrieval per missed decision. Keep the original FSRS grade and never loop on a retry. */
export function scheduleRetry(state: LearnerState, ex: Exercise) {
  const session = state.activeSession
  if (!session || !(ex.openingLine || ex.source.name === 'personal' || state.diagnostic?.missedIds?.includes(ex.id))) return
  const { plan } = session
  const items = flattenPlan(plan)
  if (items.some((i) => i.retry && i.exerciseId === ex.id) || items.filter((i) => i.retry).length >= 2) return
  const sec = expectedDurationSec(ex)
  plan.blocks.push({
    type: 'practice', competencyId: ex.competencyId, titleKey: 'block.recall', reasonKey: 'reason.recall', estimatedSec: sec,
    items: [{ exerciseId: ex.id, competencyId: ex.competencyId, mode: ex.mode, block: 'practice', estimatedSec: sec, retry: true }]
  })
  plan.estimatedSec += sec
}

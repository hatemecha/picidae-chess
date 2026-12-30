import type { AttemptRecord, Exercise, LearnerState, SessionRecord } from './types'
import { chooseFocus } from './planner'
import { isDue } from './spaced'

export interface SummaryCompetency {
  competencyId: string
  attempts: number
  solved: number
  failed: number
  hinted: number
  firstTryNoHelp: number
  retentionPassed: number
}

export interface ImprovedEntry {
  competencyId: string
  reason: 'novel' | 'retention' | 'solid'
  count: number
}

export interface NeedsWorkEntry {
  competencyId: string
  failed: number
  hinted: number
}

export interface SessionSummary {
  durationMin: number
  worked: SummaryCompetency[]
  improved: ImprovedEntry[]
  needsWork: NeedsWorkEntry[]
  nextGoalId: string | null
}

export function summarizeSession(
  record: SessionRecord,
  stateAfter: LearnerState,
  baseExercises: Exercise[]
): SessionSummary {
  const map = new Map<string, SummaryCompetency>()
  for (const a of record.attempts) {
    let row = map.get(a.competencyId)
    if (!row) {
      row = {
        competencyId: a.competencyId,
        attempts: 0,
        solved: 0,
        failed: 0,
        hinted: 0,
        firstTryNoHelp: 0,
        retentionPassed: 0
      }
      map.set(a.competencyId, row)
    }
    row.attempts++
    // Solved with a hint or after a miss still counts as solved; only a revealed or missed item is unsolved.
    if (a.outcome > 0) row.solved++
    else row.failed++
    if (a.usedHint && a.outcome > 0) row.hinted++
    if (a.outcome === 1 && !a.usedHint) row.firstTryNoHelp++
    if ((a.elapsedDays ?? 0) >= 7 && a.outcome >= 0.75) row.retentionPassed++
  }
  const worked = [...map.values()].sort(
    (a, b) => b.attempts - a.attempts || a.competencyId.localeCompare(b.competencyId)
  )
  const improved: ImprovedEntry[] = []
  const needsWork: NeedsWorkEntry[] = []
  for (const row of worked) {
    if (row.retentionPassed > 0) {
      improved.push({ competencyId: row.competencyId, reason: 'retention', count: row.retentionPassed })
    } else if (row.firstTryNoHelp > 0) {
      improved.push({ competencyId: row.competencyId, reason: 'solid', count: row.firstTryNoHelp })
    }
    if (row.failed > 0 || row.hinted > 0) {
      needsWork.push({ competencyId: row.competencyId, failed: row.failed, hinted: row.hinted })
    }
  }
  // Next goal: use the planner's deterministic focus decision on the updated state.
  const cardDue = (id: string) => {
    const card = stateAfter.cards[id]
    return !!card && isDue(card, record.endedAt)
  }
  const focus = chooseFocus(stateAfter, baseExercises, record.endedAt, cardDue)
  return {
    durationMin: Math.max(1, Math.round((record.endedAt - record.startedAt) / 60000)),
    worked,
    improved,
    needsWork,
    nextGoalId: focus.competencyId
  }
}

export function blockTypeForAttempt(a: AttemptRecord): string {
  return a.mode
}

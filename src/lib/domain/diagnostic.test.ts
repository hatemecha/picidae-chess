import { describe, expect, it } from 'vitest'
import { BASE_EXERCISES } from '../content'
import {
  DIAGNOSTIC_AREAS,
  answerDiagnosticItem,
  buildDiagnosticRecord,
  createDiagnostic,
  finishDiagnosticEarly,
  isDiagnosticCorrect,
  nextDiagnosticItem
} from './diagnostic'
import { createCompetencyState, createEmptyState, updateCompetency } from './mastery'
import { applyDiagnosticToState } from './diagnostic'
import { acceptedFirstMoves } from './chessTools'

function runAdaptive(alwaysCorrect: boolean) {
  let state = createDiagnostic()
  const asked: string[] = []
  for (let i = 0; i < 30; i++) {
    const res = nextDiagnosticItem(state, BASE_EXERCISES)
    state = res.state
    if (!res.exercise) break
    asked.push(res.exercise.id)
    state = answerDiagnosticItem(state, alwaysCorrect, 1000 + i * 1000, BASE_EXERCISES)
  }
  return { state, asked }
}

describe('adaptive diagnostic', () => {
  it('starts with a rules question and is deterministic', () => {
    const a = nextDiagnosticItem(createDiagnostic(), BASE_EXERCISES)
    const b = nextDiagnosticItem(createDiagnostic(), BASE_EXERCISES)
    expect(a.exercise).not.toBeNull()
    expect(a.exercise!.id).toBe(b.exercise!.id)
    expect(['rules.movement', 'rules.check']).toContain(a.exercise!.competencyId)
  })

  it('finishes after at most two questions per area when all answers are correct', () => {
    const { state, asked } = runAdaptive(true)
    expect(state.finished).toBe(true)
    expect(asked.length).toBe(DIAGNOSTIC_AREAS.length * 2)
    expect(new Set(asked).size).toBe(asked.length)
    const rec = buildDiagnosticRecord(state, 9999)
    expect(rec.ruleKnowledge).toBe('solid')
    expect(rec.skipped.length).toBe(0)
    const rules = rec.estimates.find((e) => e.competencyId === 'rules.movement')!
    expect(rules.ability).toBeGreaterThan(0)
  })

  it('stops early for a complete beginner who misses both rules questions', () => {
    const { state, asked } = runAdaptive(false)
    expect(state.finished).toBe(true)
    expect(state.stoppedEarly).toBe(true)
    expect(asked.length).toBe(2)
    expect(state.skippedAreas.length).toBe(DIAGNOSTIC_AREAS.length - 1)
    const rec = buildDiagnosticRecord(state, 9999)
    expect(rec.ruleKnowledge).toBe('unknown')
    expect(rec.missedIds).toEqual(asked)
    const fork = rec.estimates.find((e) => e.competencyId === 'tactics.fork')!
    expect(fork.ability).toBeLessThan(-0.5)
    expect(fork.evidenceCount).toBe(0)
    expect(fork.uncertainty).toBeGreaterThan(1)
  })

  it('can be finished early at any point', () => {
    let state = createDiagnostic()
    const first = nextDiagnosticItem(state, BASE_EXERCISES)
    state = answerDiagnosticItem(first.state, true, 1000, BASE_EXERCISES)
    const ended = finishDiagnosticEarly(state)
    expect(ended.finished).toBe(true)
    expect(ended.stoppedEarly).toBe(true)
    const rec = buildDiagnosticRecord(ended, 2000)
    expect(rec.estimates.length).toBeGreaterThan(20)
  })

  it('rejects a strategy answer that is not among the accepted moves', () => {
    const ex = BASE_EXERCISES.find((e) => e.mode === 'strategy')!
    const wrong = ex.solution[0] === 'e1g1' ? 'a2a3' : 'a2a3'
    expect(isDiagnosticCorrect(ex, { uci: wrong })).toBe(false)
    expect(isDiagnosticCorrect(ex, { uci: acceptedFirstMoves(ex)[0]! })).toBe(true)
  })

  it('seeds competency estimates without overwriting existing practice', () => {
    const { state } = runAdaptive(true)
    const rec = buildDiagnosticRecord(state, 5000)
    const learner = createEmptyState(0)
    // Existing practice in one competency must be preserved.
    learner.competencies['tactics.fork'] = updateCompetency(createCompetencyState('tactics.fork'), {
      exercise: BASE_EXERCISES.find((e) => e.competencyId === 'tactics.fork')!,
      outcome: 1,
      usedHint: false,
      timeSec: 20,
      wasNew: true,
      at: 10
    })
    const before = learner.competencies['tactics.fork']!.ability
    const next = applyDiagnosticToState(learner, rec)
    expect(next.diagnostic).toBeDefined()
    expect(next.competencies['tactics.fork']!.ability).toBe(before)
    expect(next.competencies['rules.movement']!.stage).toBe('practicing')
  })
})

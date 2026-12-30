import { describe, expect, it } from 'vitest'
import { BASE_EXERCISES } from '../content'
import { buildSessionPlan, chooseFocus, flattenPlan, expectedDurationSec } from './planner'
import { createCompetencyState, createEmptyState } from './mastery'
import { makeExercise, stateWithAttempts } from './testHelpers'
import type { LearnerState, PersonalExercise, StoredCard } from './types'

const NOW = Date.UTC(2026, 0, 15, 12, 0, 0)

function dueCard(id: string, dueAt: number): StoredCard {
  return {
    stability: 5,
    difficulty: 5,
    state: 2,
    scheduleStatus: 'review',
    dueAt: new Date(dueAt).toISOString(),
    lastReviewAt: new Date(dueAt - 7 * 86400000).toISOString(),
    cardId: id,
    reps: 2,
    lapses: 0,
    scheduledDays: 7
  }
}

describe('session planner', () => {
  it('builds a deterministic, budgeted first session starting with rules', () => {
    const state = createEmptyState(NOW)
    const plan = buildSessionPlan(state, BASE_EXERCISES, 15, NOW)
    const plan2 = buildSessionPlan(state, BASE_EXERCISES, 15, NOW)
    expect(plan).toEqual(plan2)
    expect(plan.blocks.length).toBeGreaterThan(0)
    expect(plan.estimatedSec).toBeLessThanOrEqual(15 * 60)
    const learn = plan.blocks.find((b) => b.type === 'learn')
    expect(learn).toBeDefined()
    expect(learn!.competencyId).toBe('rules.movement')
    expect(learn!.items.length).toBeGreaterThanOrEqual(2)
    expect(plan.blocks.some((b) => b.type === 'application')).toBe(true)
  })

  it('never exceeds the time budget for 5, 15, 30 and 60 minutes', () => {
    let state = createEmptyState(NOW)
    // Give the learner some activity so the planner has reviews and practice candidates.
    state = stateWithAttempts('tactics.fork', [
      { id: 'lichess-forkx', rating: 1200 },
      { id: 'lichess-forky', rating: 1400 }
    ]).state
    for (const minutes of [5, 15, 30, 60]) {
      const plan = buildSessionPlan(state, BASE_EXERCISES, minutes, NOW)
      expect(plan.estimatedSec).toBeLessThanOrEqual(minutes * 60)
      expect(flattenPlan(plan).length).toBeGreaterThan(0)
      for (const item of flattenPlan(plan)) {
        expect(item.estimatedSec).toBeGreaterThan(0)
      }
    }
  })

  it('chooses rules.check once rules.movement is underway and only when prerequisites are underway', () => {
    const state = createEmptyState(NOW)
    const movementPool = BASE_EXERCISES.filter((e) => e.competencyId === 'rules.movement')
    const st = createCompetencyState('rules.movement')
    st.stage = 'practicing'
    st.attempts = movementPool.length
    st.accuracy = 0.85
    st.recentOutcomes = [1, 1, 1, 1]
    for (const ex of movementPool) {
      st.items[ex.id] = {
        itemId: ex.id,
        seen: 1,
        firstTryNoHelp: 1,
        novelFirstTryNoHelp: 1,
        noHelpBands: [2],
        novelNoHelpBands: [2],
        bestDelayedSuccessDays: 0,
        lastOutcome: 1,
        lastAt: NOW,
        lastUsedHint: false,
        lastMode: 'rules',
        lastBand: 2
      }
    }
    state.competencies['rules.movement'] = st
    const focus = chooseFocus(state, BASE_EXERCISES, NOW, () => false)
    expect(focus.competencyId).toBe('rules.check')
    expect(focus.reason).toBe('new')
    // A coach plan can skip a concept or hold new ones back.
    expect(chooseFocus(state, BASE_EXERCISES, NOW, () => false, undefined, { skip: new Set(['rules.check']) }).competencyId).not.toBe('rules.check')
    expect(chooseFocus(state, BASE_EXERCISES, NOW, () => false, undefined, { allowNew: false }).competencyId).toBe('rules.movement')
    // vision.threats requires vision.squares, which is still unseen.
    state.competencies['vision.squares'] = createCompetencyState('vision.squares')
    expect(state.competencies['vision.squares']!.stage).toBe('unseen')
  })

  it('includes due reviews and personal errors', () => {
    const state = createEmptyState(NOW)
    state.competencies['tactics.fork'] = createCompetencyState('tactics.fork')
    state.competencies['tactics.fork']!.stage = 'practicing'
    const personal = makeExercise({
      id: 'personal-game1-4',
      competencyId: 'tactics.fork',
      rating: 1200
    }) as PersonalExercise
    personal.source = { name: 'personal' }
    personal.origin = {
      gameId: 'game1',
      ply: 4,
      playedSan: 'Qh5',
      bestSan: 'Nf3',
      evalBeforeWhite: 100,
      evalAfterWhite: -300,
      centipawnLoss: 400,
      classification: 'blunder',
      competenceId: 'tactics.fork'
    }
    state.personalExercises = [personal]
    const dueLichess = BASE_EXERCISES.find((e) => e.competencyId === 'tactics.fork' && e.id !== personal.id)!
    state.cards[dueLichess.id] = dueCard(dueLichess.id, NOW - 86400000)
    const plan = buildSessionPlan(state, BASE_EXERCISES, 15, NOW)
    const ids = flattenPlan(plan).map((i) => i.exerciseId)
    expect(ids).toContain(personal.id)
    expect(ids).toContain(dueLichess.id)
    expect(plan.blocks.some((b) => b.type === 'personal')).toBe(true)
    expect(plan.blocks.some((b) => b.type === 'review' || b.type === 'retention')).toBe(true)
    // Skipped by a coach plan: no review of that concept, but the learner's own mistakes stay.
    const skipped = flattenPlan(buildSessionPlan(state, BASE_EXERCISES, 15, NOW, { skip: new Set(['tactics.fork']) })).map((i) => i.exerciseId)
    expect(skipped).toContain(personal.id)
    expect(skipped).not.toContain(dueLichess.id)
  })

  it('builds a Woodpecker cycle for pattern competencies after at least two seen positions', () => {
    const state = createEmptyState(NOW)
    const forkItems = BASE_EXERCISES.filter((e) => e.competencyId === 'tactics.fork' && e.kind === 'move')
    const st = createCompetencyState('tactics.fork')
    st.stage = 'practicing'
    for (const ex of forkItems.slice(0, 2)) {
      st.items[ex.id] = {
        itemId: ex.id,
        seen: 1,
        firstTryNoHelp: 0,
        novelFirstTryNoHelp: 0,
        noHelpBands: [],
        novelNoHelpBands: [],
        bestDelayedSuccessDays: 0,
        lastOutcome: 0,
        lastAt: NOW,
        lastUsedHint: false,
        lastMode: 'pattern',
        lastBand: 2
      }
    }
    st.recentOutcomes = [0, 0]
    state.competencies['tactics.fork'] = st
    // Satisfy the prerequisites so the fork competency is selectable.
    for (const prereq of ['rules.movement', 'vision.squares', 'vision.threats']) {
      const p = createCompetencyState(prereq)
      p.stage = 'learned'
      state.competencies[prereq] = p
    }
    const plan = buildSessionPlan(state, BASE_EXERCISES, 15, NOW)
    const wp = plan.blocks.find((b) => b.type === 'woodpecker')
    expect(wp).toBeDefined()
    expect(wp!.items.length).toBe(5)
    expect(new Set(wp!.items.map((i) => BASE_EXERCISES.find((e) => e.id === i.exerciseId)!.patternSet)).size).toBe(1)
    for (const it of wp!.items) {
      expect(it.exerciseId).not.toBe('')
      expect(it.block).toBe('woodpecker')
    }
  })

  it('keeps a 3-minute session tiny but useful', () => {
    const state = createEmptyState(NOW)
    const plan = buildSessionPlan(state, BASE_EXERCISES, 3, NOW)
    expect(plan.blocks.length).toBeGreaterThan(0)
    expect(plan.estimatedSec).toBeLessThanOrEqual(180)
    expect(plan.blocks[0]!.type).toBe('learn')
  })

  it('expected duration is positive for every base exercise', () => {
    for (const ex of BASE_EXERCISES) {
      expect(expectedDurationSec(ex)).toBeGreaterThanOrEqual(20)
    }
  })
})

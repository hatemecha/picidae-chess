import { describe, expect, it } from 'vitest'
import { COMPETENCIES, centrality, prerequisiteClosure, topoOrder, validateCompetencyGraph } from './competencies'
import {
  applyAttempt,
  applyGameEvidence,
  competencyPriorities,
  createCompetencyState,
  createEmptyState,
  difficultyBand,
  evaluateStage,
  itemDifficulty,
  predictSuccess,
  prerequisiteReady,
  updateCompetency
} from './mastery'
import { makeExercise, stateWithAttempts } from './testHelpers'

describe('competency graph', () => {
  it('is a valid DAG with known prerequisites', () => {
    expect(validateCompetencyGraph()).toEqual([])
    expect(COMPETENCIES.length).toBeGreaterThanOrEqual(24)
    expect(topoOrder().length).toBe(COMPETENCIES.length)
  })

  it('orders prerequisites before dependents', () => {
    const order = topoOrder().map((c) => c.id)
    expect(order.indexOf('rules.movement')).toBeLessThan(order.indexOf('rules.check'))
    expect(order.indexOf('vision.threats')).toBeLessThan(order.indexOf('tactics.fork'))
    expect(order.indexOf('endgame.basics')).toBeLessThan(order.indexOf('endgame.technique'))
  })

  it('computes transitive prerequisites and centrality', () => {
    const prereq = prerequisiteClosure('endgame.technique')
    expect(prereq).toContain('endgame.basics')
    expect(prereq).toContain('tactics.mate-basic')
    expect(prereq).not.toContain('endgame.technique')
    expect(centrality('rules.movement')).toBeGreaterThan(centrality('tactics.backrank'))
  })

  it('every competency has bilingual text', () => {
    for (const c of COMPETENCIES) {
      expect(c.title.es.length).toBeGreaterThan(2)
      expect(c.title.en.length).toBeGreaterThan(2)
      expect(c.description.es.length).toBeGreaterThan(5)
      expect(c.description.en.length).toBeGreaterThan(5)
    }
  })
})

describe('ability update', () => {
  it('is deterministic and monotone in outcome', () => {
    const base = createCompetencyState('tactics.fork')
    const ex = makeExercise({ id: 'a', competencyId: 'tactics.fork', rating: 1400 })
    const input = { exercise: ex, usedHint: false, timeSec: 20, wasNew: true, at: 1000 }
    const win = updateCompetency(base, { ...input, outcome: 1 })
    const lose = updateCompetency(base, { ...input, outcome: 0 })
    const win2 = updateCompetency(base, { ...input, outcome: 1 })
    expect(win.ability).toEqual(win2.ability)
    expect(win.ability).toBeGreaterThan(base.ability)
    expect(lose.ability).toBeLessThan(base.ability)
    expect(win.uncertainty).toBeLessThan(base.uncertainty)
    expect(win.attempts).toBe(1)
    expect(win.accuracy).toBe(1)
    expect(lose.accuracy).toBe(0)
  })

  it('gives partial credit for helped answers but no first-try evidence', () => {
    const base = createCompetencyState('tactics.pin')
    const ex = makeExercise({ id: 'b', competencyId: 'tactics.pin', rating: 1500 })
    const helped = updateCompetency(base, {
      exercise: ex,
      outcome: 0.5,
      usedHint: true,
      timeSec: 30,
      wasNew: true,
      at: 1000
    })
    const ev = helped.items['b']!
    expect(ev.firstTryNoHelp).toBe(0)
    expect(ev.novelFirstTryNoHelp).toBe(0)
    expect(helped.accuracy).toBeLessThan(1)
    expect(helped.retention.checks).toBe(0)
  })

  it('keeps difficulty and prediction consistent', () => {
    expect(difficultyBand(800)).toBe(1)
    expect(difficultyBand(1000)).toBe(2)
    expect(difficultyBand(1400)).toBe(3)
    expect(difficultyBand(1800)).toBe(4)
    expect(difficultyBand(2200)).toBe(5)
    expect(itemDifficulty({ rating: 1400 })).toBe(0)
    expect(predictSuccess(0, 0)).toBeCloseTo(0.5, 5)
    expect(predictSuccess(1, 0)).toBeGreaterThan(0.5)
  })
})

describe('mastery stage rules', () => {
  it('does not promote on memorising a single position', () => {
    const { state } = stateWithAttempts('tactics.fork', [
      { id: 'a', rating: 1000 },
      { id: 'a', rating: 1000, novel: false },
      { id: 'a', rating: 1000, novel: false }
    ])
    const c = state.competencies['tactics.fork']!
    expect(c.stage).toBe('practicing')
    expect(evaluateStage(c).reason).toBe('ongoing')
  })

  it('requires novel positions across bands and delayed retention for learned', () => {
    const { state, now, ex } = stateWithAttempts('tactics.fork', [
      { id: 'a', rating: 900 },
      { id: 'b', rating: 1300 }
    ])
    let c = state.competencies['tactics.fork']!
    expect(c.stage).toBe('practicing')
    // Delayed success on a third unseen position in a second band.
    applyAttempt(state, {
      exercise: ex('c', 900),
      outcome: 1,
      usedHint: false,
      timeSec: 20,
      wasNew: true,
      at: now + 10 * 86400000
    })
    c = state.competencies['tactics.fork']!
    // No delayed review yet even though at is later than previous records.
    expect(c.stage).toBe('practicing')
    applyAttempt(state, {
      exercise: ex('d', 1500),
      outcome: 1,
      usedHint: false,
      timeSec: 20,
      wasNew: false,
      at: now + 12 * 86400000,
      elapsedDays: 8
    })
    c = state.competencies['tactics.fork']!
    expect(c.stage).toBe('learned')
    expect(c.retention.checks).toBe(1)
    expect(c.retention.passed).toBe(1)
  })

  it('requires game evidence and long retention for consolidated', () => {
    const { state, now, ex } = stateWithAttempts('tactics.fork', [
      { id: 'a', rating: 800 },
      { id: 'b', rating: 1200 },
      { id: 'c', rating: 1600 },
      { id: 'd', rating: 2000 }
    ])
    applyAttempt(state, {
      exercise: ex('e', 1000),
      outcome: 1,
      usedHint: false,
      timeSec: 15,
      wasNew: true,
      at: now + 86400000
    })
    applyAttempt(state, {
      exercise: ex('a', 800),
      outcome: 1,
      usedHint: false,
      timeSec: 15,
      wasNew: false,
      at: now + 24 * 86400000,
      elapsedDays: 23
    })
    let c = state.competencies['tactics.fork']!
    expect(c.stage).toBe('learned')
    applyGameEvidence(state, { competencyId: 'tactics.fork', positive: true, at: now + 25 * 86400000 })
    c = state.competencies['tactics.fork']!
    expect(c.stage).toBe('consolidated')
  })

  it('regresses when recent outcomes deteriorate or a retention check fails', () => {
    const { state, now, ex } = stateWithAttempts('tactics.fork', [
      { id: 'a', rating: 800 },
      { id: 'b', rating: 1200 },
      { id: 'c', rating: 1600 },
      { id: 'd', rating: 900 }
    ])
    applyAttempt(state, {
      exercise: ex('e', 1200),
      outcome: 1,
      usedHint: false,
      timeSec: 15,
      wasNew: true,
      at: now + 86400000,
      elapsedDays: 9
    })
    let c = state.competencies['tactics.fork']!
    expect(c.stage).toBe('learned')
    // A failed delayed retention check regresses to practising.
    applyAttempt(state, {
      exercise: ex('a', 800),
      outcome: 0,
      usedHint: true,
      timeSec: 60,
      wasNew: false,
      at: now + 10 * 86400000,
      elapsedDays: 10
    })
    c = state.competencies['tactics.fork']!
    expect(c.stage).toBe('practicing')
    expect(c.stageHistory.at(-1)?.reason).toContain('deterioration')
  })

  it('regresses on two consecutive failures even without a delayed review', () => {
    const c = createCompetencyState('tactics.fork')
    c.stage = 'learned'
    c.items['x'] = {
      itemId: 'x',
      seen: 3,
      firstTryNoHelp: 2,
      novelFirstTryNoHelp: 2,
      noHelpBands: [1, 2],
      novelNoHelpBands: [1, 2],
      bestDelayedSuccessDays: 9,
      lastOutcome: 0,
      lastAt: 100,
      lastUsedHint: false,
      lastMode: 'pattern',
      lastBand: 2
    }
    c.recentOutcomes = [1, 0, 0]
    expect(evaluateStage(c).stage).toBe('practicing')
    expect(evaluateStage(c).reason).toBe('deterioration:recent-failures')
  })
})

describe('prerequisites and priorities', () => {
  it('only allows a competency once every prerequisite is underway', () => {
    const state = createEmptyState(0)
    expect(prerequisiteReady(state, 'rules.movement')).toBe(true)
    expect(prerequisiteReady(state, 'rules.check')).toBe(false)
    state.competencies['rules.movement'] = createCompetencyState('rules.movement')
    state.competencies['rules.movement'].stage = 'practicing'
    expect(prerequisiteReady(state, 'rules.check')).toBe(true)
    expect(prerequisiteReady(state, 'tactics.mate-basic')).toBe(false)
  })

  it('ranks weaker and more central competencies higher and is deterministic', () => {
    const state = createEmptyState(0)
    const exercises = [makeExercise({ id: 'ex1', competencyId: 'tactics.fork', rating: 1200 })]
    const a = competencyPriorities(state, exercises, 0)
    const b = competencyPriorities(state, exercises, 0)
    expect(a).toEqual(b)
    const fork = a.find((x) => x.competencyId === 'tactics.fork')!
    const backrank = a.find((x) => x.competencyId === 'tactics.backrank')!
    expect(fork.hasPool).toBe(true)
    expect(backrank.hasPool).toBe(false)
    expect(fork.score).toBeGreaterThan(0)
    // Unseen competencies have weakness 1.
    expect(fork.weakness).toBe(1)
  })
})

import { describe, expect, it } from 'vitest'
import { assumedForRating, buildProfile, estimateRating, findStageSplit, needWeights, placementFromGames, recencyWeights } from './profile'
import { buildSessionPlan } from './planner'
import { createEmptyState } from './mastery'
import { BASE_EXERCISES } from '../content'
import type { AnalyzedError, GameRecord } from './types'

const NOW = Date.UTC(2026, 5, 1)

function err(ply: number, competenceId: string, classification: AnalyzedError['classification'], extra: Partial<AnalyzedError> = {}): AnalyzedError {
  return {
    ply,
    moveNumber: Math.floor(ply / 2) + 1,
    side: 'w',
    fenBefore: 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    playedUci: 'e2e4',
    playedSan: 'e4',
    bestUci: 'd2d4',
    bestSan: 'd4',
    evalBefore: 0,
    evalAfter: -300,
    cpLoss: 300,
    classification,
    missedWin: false,
    missedDefense: false,
    phase: 'middlegame',
    competenceId,
    competenceConfidence: 'high',
    explanation: { es: '', en: '' },
    pv: [],
    themeHints: [],
    ...extra
  }
}

function game(i: number, errors: AnalyzedError[], extra: Partial<GameRecord> = {}): GameRecord {
  return {
    id: 'g' + i,
    source: 'lichess',
    white: 'me',
    black: 'foe',
    result: '0-1',
    pgn: '',
    importedAt: NOW,
    playedAt: NOW - i * 3600_000,
    learnerSide: 'w',
    learnerResult: 'loss',
    learnerElo: 1600 + i,
    rated: true,
    speed: 'rapid',
    analyzedAt: NOW,
    errors,
    learnerMoves: 30,
    ...extra
  }
}

describe('player profile', () => {
  const games = [0, 1, 2, 3, 4, 5].map((i) =>
    game(i, [err(20, 'tactics.fork', 'blunder'), ...(i % 2 ? [err(30, 'endgame.technique', 'inaccuracy')] : [])])
  )

  it('ranks the recurring, severe error first with evidence', () => {
    const p = buildProfile(games)
    expect(p.gamesAnalyzed).toBe(6)
    expect(p.needs[0]!.competencyId).toBe('tactics.fork')
    expect(p.needs[0]!.score).toBe(1)
    expect(p.needs[0]!.games).toBe(6)
    expect(p.needs[0]!.confidence).not.toBe('low')
    expect(p.severePerGame).toBe(1)
    expect(p.insights.some((x) => x.key === 'insight.topNeed')).toBe(true)
    expect(needWeights(p).get('tactics.fork')).toBe(1)
  })

  it('detects time trouble and hasty errors from clock data', () => {
    const timed = [0, 1, 2, 3].map((i) =>
      game(i, [err(40, 'tactics.pin', 'blunder', { clockLeftSec: 5, timeSpentSec: 3, timeTrouble: true }), err(10, 'vision.threats', 'mistake', { clockLeftSec: 500, timeSpentSec: 1, timeTrouble: false })], {
        clockInitialSec: 600,
        clockIncrementSec: 0,
        clockSeries: [600]
      })
    )
    const p = buildProfile(timed)
    expect(p.time.timeTroubleErrors).toBe(4)
    expect(p.time.hastyErrors).toBe(4)
    expect(p.needs.some((n) => n.competencyId === 'clock.management')).toBe(true)
    // The planner only weighs trainable needs: the strongest one gets the full weight.
    const w = needWeights(p)
    expect(w.has('clock.management')).toBe(false)
    expect(Math.max(...w.values())).toBe(1)
  })

  it('estimates rating from the median of recent rated games and derives placement', () => {
    const r = estimateRating(games)!
    expect(r.source).toBe('lichess')
    expect(r.speed).toBe('rapid')
    expect(r.raw).toBe(1603)
    const pl = placementFromGames(games, NOW)!
    expect(pl.assumed).toContain('rules.movement')
    expect(assumedForRating(500)).toEqual([])
    expect(estimateRating(games.slice(0, 2))).toBeUndefined()
  })

  it('makes the session focus on the need detected in games', () => {
    const state = createEmptyState(NOW)
    state.games = games
    state.placement = placementFromGames(games, NOW)
    const plan = buildSessionPlan(state, BASE_EXERCISES, 20, NOW)
    const focus = plan.rationale.find((r) => r.key.startsWith('rationale.focus'))!
    expect(focus.key).toBe('rationale.focus.games')
    expect(focus.params?.competency).toBe('tactics.fork')
    const forkItems = plan.blocks.flatMap((b) => b.items).filter((i) => i.competencyId === 'tactics.fork')
    expect(forkItems.length).toBeGreaterThanOrEqual(3)
    expect(plan.estimatedSec).toBeGreaterThan(20 * 60 * 0.7)
    expect(plan.estimatedSec).toBeLessThanOrEqual(20 * 60)
  })
})

describe('profile over time', () => {
  // game(i) is i hours before NOW: high i = older.
  const old = [11, 10, 9, 8, 7, 6].map((i) => game(i, [err(20, 'tactics.fork', 'blunder'), err(24, 'tactics.fork', 'mistake')]))
  const recent = [5, 4, 3, 2, 1, 0].map((i) => game(i, i % 2 ? [err(30, 'endgame.technique', 'mistake')] : []))

  it('weighs recent games more', () => {
    const chrono = [...old, ...recent]
    const w = recencyWeights(chrono)
    expect(w.get('g0')).toBeCloseTo(1, 3)
    expect(w.get('g11')!).toBeLessThan(w.get('g5')!)
    expect(recencyWeights(chrono, recent[0]!.playedAt).get('g11')!).toBeLessThan(w.get('g11')! * 0.3)
  })

  it('detects a change of level, marks the old problem as fixed and stops listing it as a need', () => {
    const p = buildProfile([...old, ...recent])
    expect(p.evolution?.detected).toBe(true)
    expect(p.stageStart).toBe(recent[0]!.playedAt)
    expect(p.evolution!.before.severePerGame).toBe(1)
    expect(p.evolution!.now.severePerGame).toBe(0)
    expect(p.evolution!.fixed).toEqual(['tactics.fork'])
    expect(p.needs.some((n) => n.competencyId === 'tactics.fork')).toBe(false)
    expect(p.needs[0]?.competencyId).toBe('endgame.technique')
    expect(p.insights[0]!.key).toBe('insight.stageBetter')
    expect(p.insights.some((i) => i.key === 'insight.fixed')).toBe(true)
  })

  it('without a clear change it only compares halves, and steady problems persist', () => {
    const steady = [9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((i) => game(i, [err(20, 'tactics.pin', 'blunder')]))
    expect(findStageSplit(steady)?.detected).toBe(false)
    // Without a clear change the comparison uses halves, not the noisiest cut.
    expect(findStageSplit(steady)?.index).toBe(Math.floor(steady.length / 2))
    const p = buildProfile(steady)
    expect(p.evolution?.detected).toBe(false)
    expect(p.stageStart).toBeUndefined()
    expect(p.evolution!.persistent).toEqual(['tactics.pin'])
    expect(p.needs[0]!.competencyId).toBe('tactics.pin')
  })
})

import { describe, expect, it } from 'vitest'
import { measureReach, moveFeatures, punishment, reachLimits, reachOf, reachScore, reachWeight, settledDepths, ENGINE_ONLY_WEIGHT } from './reach'
import { buildProfile } from './profile'
import { buildSessionPlan, flattenPlan } from './planner'
import { createPersonalExercises } from './analysis'
import { keyMistakes } from './style'
import { createEmptyState } from './mastery'
import { BASE_EXERCISES } from '../content'
import type { AnalyzedError, GameRecord, ReachMeasure } from './types'

const info = (depth: number, move: string, cp: number) => ({ depth, pv: [move], score: { cp } })
const QUIET = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P1B2/2PBPN2/PP1N1PPP/R2QK2R w KQ - 0 9'

function error(ply: number, reach?: ReachMeasure, over: Partial<AnalyzedError> = {}): AnalyzedError {
  return {
    ply, moveNumber: ply / 2 + 1, side: 'w', fenBefore: QUIET, playedUci: 'h2h3', playedSan: 'h3', bestUci: 'f3e5', bestSan: 'Ne5',
    evalBefore: 40, evalAfter: -260, cpLoss: 300, classification: 'blunder', missedWin: false, missedDefense: false, phase: 'middlegame',
    competenceId: 'calculation.candidates', competenceConfidence: 'high', explanation: { es: 'x', en: 'x' }, pv: ['f3e5'], themeHints: [],
    ...(reach ? { reach } : {}), ...over
  }
}
function game(n: number, errors: AnalyzedError[]): GameRecord {
  return { id: 'g' + n, source: 'lichess', white: 'me', black: 'r', result: '0-1', pgn: '', learnerSide: 'w', importedAt: n, playedAt: n * 1000, analyzedAt: n, learnerMoves: 30, learnerResult: 'loss', errors }
}

describe('reach', () => {
  it('reads when the move and its value stop changing', () => {
    const infos = [info(1, 'a2a3', 0), info(2, 'f3e5', 0), info(3, 'f3e5', 20), info(4, 'f3e5', 300), info(5, 'f3e5', 310)]
    expect(settledDepths(infos, 'f3e5')).toEqual({ settled: 2, valued: 4 })
    // A move that comes back counts only from its last return.
    expect(settledDepths([info(1, 'f3e5', 0), info(2, 'a2a3', 0), info(3, 'f3e5', 0)], 'f3e5')).toEqual({ settled: 3, valued: 3 })
    expect(settledDepths(infos, 'a2a3')).toBeNull()
    expect(settledDepths([], 'a2a3')).toBeNull()
  })

  it('a move that only settles deep scores as harder than one seen at once', () => {
    const at = (d: number) => reachScore(moveFeatures(QUIET, 'f3e5', { settled: d, valued: d })!)
    expect(at(8)).toBeGreaterThan(at(1) + 150)
  })

  it('a hanging piece or an allowed mate is within reach whatever the best move was', () => {
    // 1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6?? allows mate on f7.
    const mate = 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3'
    expect(punishment(mate, 'g8f6')).toBe('mate')
    // The queen goes where a pawn takes it.
    expect(punishment('rnbqkbnr/ppp1pppp/8/3p4/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd1g4')).toBe('piece')
    expect(punishment(QUIET, 'e1g1')).toBeUndefined()
    const m = measureReach({ fenBefore: mate, playedUci: 'g8f6', bestUci: 'g7g6' }, [info(12, 'd8e7', 0)])
    expect(m).toEqual({ punished: 'mate' })
    expect(reachOf({ reach: m }, 900)).toBe('likely')
  })

  it('labels only the extremes, and they move with the level', () => {
    expect(reachOf({}, 1500)).toBe('unknown')
    expect(reachOf({ reach: {} }, 1500)).toBe('unsure')
    expect(reachOf({ reach: { score: 1200 } }, 1500)).toBe('likely')
    expect(reachOf({ reach: { score: 1200 } }, 900)).toBe('unsure')
    expect(reachOf({ reach: { score: 1700 } }, 1200)).toBe('engine')
    expect(reachOf({ reach: { score: 1700 } }, 2000)).toBe('likely')
    for (let r = 600; r <= 2600; r += 100) expect(reachLimits(r).likely).toBeLessThan(reachLimits(r).engine)
    expect(reachWeight({}, 1200)).toBe(1)
    expect(reachWeight({ reach: { score: 2000 } }, 1200)).toBe(ENGINE_ONLY_WEIGHT)
  })

  it('what only an engine sees hardly counts as a need; unmeasured mistakes weigh as before', () => {
    const games = (reach?: ReachMeasure) => [1, 2, 3, 4].map((n) => game(n, [error(20, reach), error(24, { score: 1000 }, { competenceId: 'tactics.fork' })]))
    expect(buildProfile(games({ score: 2000 }), 1200).needs[0]!.competencyId).toBe('tactics.fork')
    const need = (reach?: ReachMeasure) => buildProfile(games(reach), 1200).needs.find((n) => n.competencyId === 'calculation.candidates')!.perGame
    expect(need({ score: 2000 })).toBeCloseTo(need() * ENGINE_ONLY_WEIGHT, 2)
  })

  it('the plan starts with mistakes within reach and leaves out new ones only an engine sees', () => {
    const now = Date.UTC(2026, 11, 1)
    const state = createEmptyState(now)
    const fen = (i: number) => QUIET.replace(' 0 9', ' 0 ' + (9 + i))
    const errs = [error(20, { score: 2000 }, { cpLoss: 900, fenBefore: fen(0) }), error(22, { score: 1400 }, { cpLoss: 800, fenBefore: fen(1).replace('R2QK2R', 'R1BQK2R') }), error(24, { punished: 'piece' }, { cpLoss: 200, fenBefore: fen(2).replace('R2QK2R', 'RN1QK2R') })]
    state.personalExercises = createPersonalExercises(errs, 'g1')
    const ids = flattenPlan(buildSessionPlan(state, BASE_EXERCISES, 30, now)).filter((i) => i.block === 'personal').map((i) => i.exerciseId)
    expect(ids).toEqual(['personal-g1-24', 'personal-g1-22'])
    expect(state.personalExercises.map((e) => e.rating)).toEqual([2000, 1400, 1050])
  })

  it('questions after a game prefer mistakes within reach but never drop an answered one', () => {
    const g = game(1, [error(10, { score: 2000 }, { cpLoss: 900 }), error(12, {}, { cpLoss: 200 }), error(14, {}, { cpLoss: 210 }), error(16, {}, { cpLoss: 220 })])
    expect(keyMistakes(g, 3, 1200).map((e) => e.ply)).toEqual([12, 14, 16])
    expect(keyMistakes({ ...g, reflections: [{ ply: 10, reason: 'rush' }] }, 3, 1200).map((e) => e.ply)).toEqual([10, 14, 16])
  })
})

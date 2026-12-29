import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import {
  analyzePgn,
  classifyMove,
  errorToExercise,
  inferCompetence,
  parsePgnHeaders,
  toWhiteEval,
  winProbability,
  type EvalPoint
} from './analysis'
import { validateExercise } from './chessTools'
import type { EvalProvider, EngineAnalysis } from '../engine/stockfish'

describe('evaluation conversion', () => {
  it('win probability is symmetric and monotone', () => {
    expect(winProbability(0)).toBeCloseTo(0.5, 6)
    expect(winProbability(100)).toBeGreaterThan(0.5)
    expect(winProbability(-100)).toBeLessThan(0.5)
    expect(winProbability(100) + winProbability(-100)).toBeCloseTo(1, 6)
  })

  it('converts UCI scores to White POV including mate scores', () => {
    const white = toWhiteEval('4k3/8/8/8/8/8/8/4K3 w - - 0 1', {
      score: { cp: 50 },
      bestMove: 'e1e2',
      pv: [],
      depth: 10
    })
    expect(white.whiteCp).toBe(50)
    const black = toWhiteEval('4k3/8/8/8/8/8/8/4K3 b - - 0 1', {
      score: { cp: 50 },
      bestMove: 'e8d7',
      pv: [],
      depth: 10
    })
    expect(black.whiteCp).toBe(-50)
    const mate = toWhiteEval('4k3/8/8/8/8/8/8/4K3 b - - 0 1', {
      score: { mate: 2 },
      bestMove: 'e8d7',
      pv: [],
      depth: 10
    })
    expect(mate.mateForWhite).toBe(-2)
    expect(mate.whiteCp).toBeLessThan(-9000)
  })
})

describe('move classification', () => {
  it('ignores noise below the inaccuracy threshold', () => {
    expect(classifyMove(0, -10, 'w').error).toBeNull()
  })

  it('classifies a piece loss from equality as a blunder', () => {
    const c = classifyMove(0, -400, 'w')
    expect(c.error).toBe('blunder')
    expect(c.cpLoss).toBe(400)
    expect(c.wpLoss).toBeGreaterThan(0.25)
  })

  it('classifies the same swing from Black perspective symmetrically', () => {
    const c = classifyMove(0, 400, 'b')
    expect(c.error).toBe('blunder')
  })

  it('does not report errors in already decided positions when the result band does not change', () => {
    expect(classifyMove(800, 500, 'w').error).toBeNull()
    expect(classifyMove(-700, -400, 'w').error).toBeNull()
  })

  it('flags missed wins when a winning advantage is thrown away', () => {
    const c = classifyMove(400, 0, 'w')
    expect(c.missedWin).toBe(true)
    expect(c.error).toBe('blunder')
  })

  it('distinguishes mistake from inaccuracy', () => {
    expect(classifyMove(0, -150, 'w').error).toBe('mistake')
    expect(classifyMove(0, -70, 'w').error).toBe('inaccuracy')
  })

  it('skips moves without a best move', () => {
    expect(classifyMove(0, -500, 'w', { hasBestMove: false }).error).toBeNull()
  })
})

describe('competence inference', () => {
  it('recognises a back-rank mate as the best move', () => {
    const fen = '6k1/5ppp/8/8/8/8/8/4R1K1 w - - 0 1'
    const pt: EvalPoint = {
      fen,
      whiteCp: 9990,
      mateForWhite: 1,
      bestMove: 'e1e8',
      pv: ['e1e8'],
      depth: 10
    }
    const inf = inferCompetence(fen, 'g1f1', 'e1e8', pt, 'w', 30)
    expect(inf.competencyId).toBe('tactics.backrank')
    expect(inf.themes).toContain('backRankMate')
  })

  it('maps endgame errors by phase and evaluation', () => {
    const fen = '8/8/4k3/8/4P3/4K3/8/8 w - - 0 1'
    const pt: EvalPoint = { fen, whiteCp: 300, mateForWhite: null, bestMove: 'e3d4', pv: [], depth: 10 }
    expect(inferCompetence(fen, 'e3f3', 'e3d4', pt, 'w', 40).competencyId).toBe('endgame.technique')
  })
})

describe('PGN analysis pipeline', () => {
  function makeFakeProvider(): { provider: EvalProvider; fehs: string[] } {
    const pgn = '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6'
    const c = new Chess()
    c.loadPgn(pgn)
    const moves = c.history({ verbose: true })
    const positions = [moves[0]!.before, ...moves.map((m) => m.after)]
    const blunderIdx = 4 // before 3.Qh5 (White to move)
    const map = new Map<string, { cpFromSide: number; best: string }>()
    positions.forEach((fen, i) => {
      const side = fen.split(' ')[1]
      const game = new Chess(fen)
      let cpWhite = 0
      if (i === blunderIdx) cpWhite = 150
      if (i >= blunderIdx + 1) cpWhite = -400
      const legal = game.moves({ verbose: true })
      const best = i === blunderIdx ? 'g1f3' : legal[0]!.from + legal[0]!.to + (legal[0]!.promotion ?? '')
      map.set(fen, { cpFromSide: side === 'w' ? cpWhite : -cpWhite, best })
    })
    const provider: EvalProvider = {
      async analyze(fen: string): Promise<EngineAnalysis> {
        const entry = map.get(fen)
        if (!entry) throw new Error('unexpected fen ' + fen)
        return { fen, depth: 8, score: { cp: entry.cpFromSide }, bestMove: entry.best, pv: [entry.best] }
      }
    }
    return { provider, fehs: positions }
  }

  it('parses headers', () => {
    const h = parsePgnHeaders('[Event "Test"]\n[White "Alice"]\n[Black "Bob"]\n[Result "1-0"]\n')
    expect(h.White).toBe('Alice')
    expect(h.Black).toBe('Bob')
    expect(h.Result).toBe('1-0')
  })

  it('analyses a game, finds a blunder for the learner side and builds a valid personal exercise', async () => {
    const { provider } = makeFakeProvider()
    const progress: [number, number][] = []
    const res = await analyzePgn('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6', {
      provider,
      depth: 8,
      learnerSide: 'w',
      onProgress: (d, t) => progress.push([d, t]),
      now: 1000
    })
    expect(res.movesSan).toEqual(['e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6'])
    expect(res.errors.length).toBe(1)
    const err = res.errors[0]!
    expect(err.playedSan).toBe('Qh5')
    expect(err.bestSan).toBe('Nf3')
    expect(err.classification).toBe('blunder')
    expect(err.explanation.es.length).toBeGreaterThan(20)
    expect(err.explanation.en.length).toBeGreaterThan(20)
    expect(res.game.errors?.length).toBe(1)
    expect(progress.at(-1)).toEqual([7, 7])

    const ex = errorToExercise(err, res.game.id)
    expect(ex.id).toContain('personal-')
    expect(ex.fen).toBe(err.fenBefore)
    expect(ex.origin?.playedSan).toBe('Qh5')
    expect(validateExercise(ex)).toEqual([])
  })

  it('filters errors by learner side', async () => {
    const { provider } = makeFakeProvider()
    const res = await analyzePgn('1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6', {
      provider,
      depth: 8,
      learnerSide: 'b',
      now: 2000
    })
    expect(res.errors.length).toBe(0)
  })

  it('rejects invalid PGN', async () => {
    const { provider } = makeFakeProvider()
    await expect(analyzePgn('not a pgn', { provider, depth: 8 })).rejects.toThrow()
  })
})

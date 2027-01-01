import { describe, expect, it } from 'vitest'
import { errorPattern, findPatterns, trainablePositions, type PatternId } from './patterns'
import { buildProfile, changeInterval } from './profile'
import type { AnalyzedError, GameRecord } from './types'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
// White plays the queen to a square a pawn attacks.
const QUEEN = 'rnbqkb1r/ppp1pppp/5n2/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq - 0 3'
// Fool's mate: 2.g4 lets ...Qh4#.
const FOOL = 'rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 2'
// A queen on d5 with no defender, attacked by the knight on c3.
const FREE = '4k3/8/8/3q4/8/2N5/8/4K3 w - - 0 1'

function error(ply: number, over: Partial<AnalyzedError> = {}): AnalyzedError {
  return {
    ply, moveNumber: ply / 2 + 1, side: 'w', fenBefore: START, playedUci: 'a2a3', playedSan: 'a3', bestUci: 'e2e4', bestSan: 'e4',
    evalBefore: 0, evalAfter: -300, cpLoss: 300, classification: 'blunder', missedWin: false, missedDefense: false, phase: 'middlegame',
    competenceId: 'vision.threats', competenceConfidence: 'high', explanation: { es: 'x', en: 'x' }, pv: [], themeHints: [], ...over
  }
}
const hanging = (ply: number, over: Partial<AnalyzedError> = {}) => error(ply, { fenBefore: QUEEN, playedUci: 'd1d3', bestUci: 'g1f3', reach: { punished: 'piece' }, ...over })

function game(n: number, errors: AnalyzedError[], over: Partial<GameRecord> = {}): GameRecord {
  return { id: 'g' + n, source: 'lichess', white: 'me', black: 'r', result: '0-1', pgn: '', learnerSide: 'w', importedAt: n, playedAt: n * 1000, analyzedAt: 1, learnerMoves: 30, learnerResult: 'loss', errors, ...over }
}
const ids = (games: GameRecord[], level?: number): PatternId[] => findPatterns(games, level).map((p) => p.id)

describe('errorPattern', () => {
  it('reads what went wrong from the position', () => {
    expect(errorPattern(error(2, { fenBefore: FOOL, playedUci: 'g2g4', bestUci: 'e2e4' }))).toBe('mateAllowed')
    expect(errorPattern(error(2, { fenBefore: FREE, playedUci: 'e1e2', bestUci: 'c3d5' }))).toBe('freeCapture')
    expect(errorPattern(error(2, { fenBefore: START, themeHints: ['backRankMate'], playedUci: 'b2b3' }))).toBe('mateMissed')
    expect(errorPattern(error(2, { fenBefore: START, themeHints: ['fork'], playedUci: 'h2h3' }))).toBe('forkMissed')
    expect(errorPattern(error(2))).toBeNull()
  })
  it('a piece left where a pawn takes it is a lost piece', () => {
    expect(errorPattern(error(2, { fenBefore: '4k3/2p5/8/8/8/8/3Q4/4K3 w - - 0 1', playedUci: 'd2d6', bestUci: 'd2d5' }))).toBe('hangingPiece')
  })
})

describe('findPatterns', () => {
  it('needs three cases in three games and keeps every position', () => {
    expect(ids([game(1, [hanging(2), hanging(4)]), game(2, [hanging(6)])])).not.toContain('hangingPiece')
    const games = [1, 2, 3, 4, 5].map((n) => game(n, [hanging(n * 2)]))
    const p = findPatterns(games).find((x) => x.id === 'hangingPiece')!
    expect(p.cases).toHaveLength(5)
    expect(p.cases[0]).toEqual({ gameId: 'g5', ply: 10 })
    expect(p.games).toBe(5)
  })

  it('ignores inaccuracies, the opponent and games without analysis', () => {
    const noise = [1, 2, 3].map((n) => game(n, [hanging(2, { classification: 'inaccuracy' }), hanging(3, { side: 'b' })]))
    expect(findPatterns(noise)).toEqual([])
    expect(findPatterns([1, 2, 3].map((n) => { const g = game(n, [hanging(2)]); delete g.analyzedAt; return g }))).toEqual([])
  })

  it('the same bad move in the same position counts from the second game, whatever the move counter', () => {
    const games = [game(1, [error(4)]), game(2, [error(4, { fenBefore: START.replace('0 1', '3 9') })])]
    const p = findPatterns(games)
    expect(p.map((x) => x.id)).toEqual(['repeatedMove'])
    expect(trainablePositions(p[0]!, games)).toEqual([{ gameId: 'g2', ply: 4 }])
  })

  it('sorts by win probability lost and lowers what only an engine sees', () => {
    const fork = (reach: AnalyzedError['reach']) => error(8, { themeHints: ['fork'], playedUci: 'h2h4', evalAfter: -400, ...(reach ? { reach } : {}) })
    const games = (reach?: AnalyzedError['reach']) => [1, 2, 3].map((n) => game(n, [hanging(2), fork(reach)]))
    const order = (g: GameRecord[]) => ids(g, 1200).filter((x) => x !== 'repeatedMove')
    expect(order(games())).toEqual(['forkMissed', 'hangingPiece'])
    expect(order(games({ score: 2000 }))).toEqual(['hangingPiece', 'forkMissed'])
  })

  it('a won game that was not won gives one case: the move that let it go', () => {
    const slip = (ply: number, evalAfter: number) => error(ply, { missedWin: true, evalBefore: 500, evalAfter, playedUci: 'b2b4' })
    const games = [1, 2, 3].map((n) => game(n, [slip(10, 100), slip(20, -200)]))
    const p = findPatterns(games).find((x) => x.id === 'notConverted')!
    expect(p.cases.map((c) => c.ply)).toEqual([20, 20, 20])
    expect(ids(games.map((g) => ({ ...g, learnerResult: 'win' as const })))).not.toContain('notConverted')
  })
})

describe('change interval', () => {
  it('is reproducible and says when the change may be chance', () => {
    const clear = changeInterval([4, 5, 4, 6, 5, 4], [1, 0, 1, 1, 0, 1])
    expect(clear).toEqual(changeInterval([4, 5, 4, 6, 5, 4], [1, 0, 1, 1, 0, 1]))
    expect(clear.clear).toBe(true)
    expect(clear.high).toBeLessThan(0)
    const noisy = changeInterval([0, 5, 1, 4, 0], [1, 4, 0, 5, 1])
    expect(noisy.clear).toBe(false)
    expect(noisy.low).toBeLessThan(0)
    expect(noisy.high).toBeGreaterThan(0)
  })
  it('reaches the before/now comparison', () => {
    const games = Array.from({ length: 12 }, (_, n) => game(n + 1, n < 6 ? [hanging(2), hanging(4)] : []))
    expect(buildProfile(games).evolution!.change).toMatchObject({ diff: -2, clear: true })
  })
})

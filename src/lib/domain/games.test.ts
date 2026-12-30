import { describe, expect, it } from 'vitest'
import {
  chesscomGamesToRecords,
  chesscomToLichess,
  openingNameFromEcoUrl,
  cleanPgn,
  extractClocks,
  extractPgnEvals,
  gameFromPgn,
  isValidUsername,
  parseLichessNdjson,
  speedFromTimeControl,
  splitPgnGames
} from './games'
import { analyzePgn } from './analysis'
import type { EvalProvider } from '../engine/stockfish'

const NOW = Date.UTC(2026, 5, 1)

// 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? 4. Qxf7# with Lichess-style clock and eval comments.
const ANNOTATED = [
  '[Event "Rated blitz game"]',
  '[Site "https://lichess.org/abcd1234"]',
  '[UTCDate "2026.05.20"]',
  '[UTCTime "10:00:00"]',
  '[White "Foe"]',
  '[Black "Learner"]',
  '[Result "1-0"]',
  '[WhiteElo "1500"]',
  '[BlackElo "1450"]',
  '[TimeControl "180+2"]',
  '[ECO "C20"]',
  '[Opening "King\'s Pawn Game"]',
  '[Termination "Normal"]',
  '',
  '1. e4 { [%eval 0.3] [%clk 0:03:00] } 1... e5 { [%eval 0.3] [%clk 0:03:00] } 2. Qh5 { [%eval -0.2] [%clk 0:02:58] }',
  '2... Nc6 { [%eval 0.1] [%clk 0:02:55] } 3. Bc4 { [%eval 0.4] [%clk 0:02:50] } 3... Nf6?? { [%eval #1] [%clk 0:02:54] }',
  '(3... g6 4. Qf3) 4. Qxf7# { [%clk 0:02:49] } 1-0',
  ''
].join('\n')

const ANALYSIS = [
  { eval: 30 },
  { eval: 30 },
  { eval: -20 },
  { eval: 10 },
  { eval: 40 },
  { mate: 1, best: 'g7g6', variation: 'g6 Qf3 Nf6' }
]

describe('PGN helpers', () => {
  it('extracts clocks and evaluations aligned with plies', () => {
    expect(extractClocks(ANNOTATED, 7)).toEqual([180, 180, 178, 175, 170, 174, 169])
    expect(extractClocks(ANNOTATED, 6)).toBeUndefined()
    const evals = extractPgnEvals(ANNOTATED, 7)!
    expect(evals.length).toBe(7)
    expect(evals[0]).toEqual({ cp: 30 })
    expect(evals[5]).toEqual({ mate: 1 })
    expect(evals[6]).toEqual({})
  })

  it('cleans comments, NAGs and variations but keeps headers', () => {
    const clean = cleanPgn(ANNOTATED)
    expect(clean).toContain('[Black "Learner"]')
    expect(clean).not.toContain('%clk')
    expect(clean).not.toContain('g6 4.')
    expect(clean.trim().endsWith('Qxf7# 1-0')).toBe(true)
  })

  it('maps time controls to Lichess speed buckets', () => {
    expect(speedFromTimeControl('60+0')).toBe('bullet')
    expect(speedFromTimeControl('180+2')).toBe('blitz')
    expect(speedFromTimeControl('600+5')).toBe('rapid')
    expect(speedFromTimeControl('1800+20')).toBe('classical')
    expect(speedFromTimeControl('1/86400')).toBe('correspondence')
  })

  it('builds a game record with learner metadata', () => {
    const g = gameFromPgn(ANNOTATED, { source: 'pgn', username: 'learner', now: NOW })!
    expect(g.learnerSide).toBe('b')
    expect(g.learnerResult).toBe('loss')
    expect(g.learnerElo).toBe(1450)
    expect(g.opponentElo).toBe(1500)
    expect(g.speed).toBe('blitz')
    expect(g.rated).toBe(true)
    expect(g.clockInitialSec).toBe(180)
    expect(g.opening?.eco).toBe('C20')
    expect(g.precomputed?.length).toBe(7)
    expect(g.id).toBe(gameFromPgn(ANNOTATED, { source: 'pgn', now: NOW + 1 })!.id)
  })

  it('rejects variants and custom start positions, splits multi-game files', () => {
    expect(gameFromPgn('[Variant "Chess960"]\n\n1. e4 e5', { source: 'pgn', now: NOW })).toBeNull()
    expect(gameFromPgn('[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/8/4K2R w K - 0 1"]\n\n1. Rh8+', { source: 'pgn', now: NOW })).toBeNull()
    const two = '[Event "a"]\n\n1. e4 e5 *\n\n[Event "b"]\n\n1. d4 d5 *\n\n[Event "c"]\n\n1. e4 Ke5 *'
    expect(splitPgnGames(two).length).toBe(2)
  })

  it('validates usernames and converts Chess.com ratings conservatively', () => {
    expect(isValidUsername('DrNykterstein')).toBe(true)
    expect(isValidUsername('a')).toBe(false)
    expect(isValidUsername('bad name')).toBe(false)
    expect(chesscomToLichess(1200)).toBe(1500)
    expect(chesscomToLichess(2400)).toBe(2500)
  })
})

describe('Lichess and Chess.com API parsing', () => {
  const line = JSON.stringify({ id: 'abcd1234', rated: true, variant: 'standard', speed: 'blitz', createdAt: NOW, pgn: ANNOTATED, analysis: ANALYSIS })

  it('parses NDJSON, skips variants and garbage, pads the missing final eval', () => {
    const text = [line, '{not json', JSON.stringify({ id: 'x', variant: 'atomic', pgn: ANNOTATED }), ''].join('\n')
    const games = parseLichessNdjson(text, 'Learner', NOW)
    expect(games.length).toBe(1)
    const g = games[0]!
    expect(g.source).toBe('lichess')
    expect(g.url).toBe('https://lichess.org/abcd1234')
    expect(g.learnerSide).toBe('b')
    expect(g.precomputed?.length).toBe(7)
    expect(g.precomputed?.[5]).toEqual({ mate: 1, best: 'g7g6', variation: 'g6 Qf3 Nf6' })
  })

  it('reuses Lichess evaluations without running an engine', async () => {
    const g = parseLichessNdjson(line, 'Learner', NOW)[0]!
    const res = await analyzePgn(g.pgn, {
      depth: 12,
      learnerSide: 'b',
      precomputed: g.precomputed!,
      clockSeries: g.clockSeries!,
      clockInitialSec: 180,
      clockIncrementSec: 2,
      now: NOW
    })
    expect(res.game.analysisSource).toBe('lichess')
    expect(res.errors.length).toBe(1)
    const err = res.errors[0]!
    expect(err.ply).toBe(5)
    expect(err.classification).toBe('blunder')
    expect(err.bestUci).toBe('g7g6')
    expect(err.playedSan).toBe('Nf6')
    expect(err.competenceId).toBe('vision.threats')
    expect(err.themeHints).toContain('allowedMate')
    expect(err.clockLeftSec).toBe(174)
    expect(err.timeTrouble).toBe(false)
  })

  it('only asks the local engine for positions without evaluations', async () => {
    const g = parseLichessNdjson(line, 'Learner', NOW)[0]!
    const pre = g.precomputed!.map((p, i) => (i === 3 ? {} : p))
    const asked: string[] = []
    const provider: EvalProvider = {
      analyze: async (fen, req) => {
        asked.push(fen)
        return { fen, bestMove: null, pv: [], score: { cp: 10 }, depth: req.depth ?? 10 }
      }
    }
    const res = await analyzePgn(g.pgn, { provider, depth: 10, learnerSide: 'b', precomputed: pre, now: NOW })
    expect(asked.length).toBe(1)
    expect(res.game.analysisSource).toBe('hybrid')
  })

  it('converts Chess.com archive games and ignores variants', () => {
    const recs = chesscomGamesToRecords(
      [
        { pgn: ANNOTATED.replace('Rated blitz game', 'Live Chess'), url: 'https://www.chess.com/game/live/1', rules: 'chess', rated: true, time_class: 'blitz', end_time: 1_780_000_000 },
        { pgn: ANNOTATED, url: 'https://www.chess.com/game/live/2', rules: 'chess960' }
      ],
      'learner',
      NOW
    )
    expect(recs.length).toBe(1)
    expect(recs[0]!.source).toBe('chess.com')
    expect(recs[0]!.rated).toBe(true)
    expect(recs[0]!.playedAt).toBe(1_780_000_000_000)
  })
})

describe('Chess.com opening names', () => {
  it('turns the ECOUrl slug into a readable name with the family before the colon', () => {
    const u = (s: string) => 'https://www.chess.com/openings/' + s
    expect(openingNameFromEcoUrl(u('Queens-Pawn-Opening-Horwitz-Defense'))).toBe("Queen's Pawn Opening: Horwitz Defense")
    expect(openingNameFromEcoUrl(u('Alekhines-Defense-Scandinavian-Variation-3.exd5'))).toBe("Alekhine's Defense: Scandinavian Variation")
    expect(openingNameFromEcoUrl(u('Kings-Pawn-Opening-1...e5'))).toBe("King's Pawn Opening")
    expect(openingNameFromEcoUrl(u('Modern-Defense-with-1-e4-2.d4-Bg7-3.Nf3'))).toBe('Modern Defense')
    expect(openingNameFromEcoUrl(u('Ruy-Lopez-Opening-Birds-Defense-4.Nxd4-exd4-5.Bc4'))).toBe("Ruy Lopez Opening: Bird's Defense")
    expect(openingNameFromEcoUrl(u('Van-t-Kruijs-Opening-1...Nf6'))).toBe("Van 't Kruijs Opening")
    expect(openingNameFromEcoUrl('https://evil.test/openings/X')).toBeUndefined()
    expect(openingNameFromEcoUrl(undefined)).toBeUndefined()
  })
})

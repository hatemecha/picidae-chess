import { Chess, type Square } from 'chess.js'
import { PIECE_VALUE, applyUci, attackersOf, findSimpleRefutation, legalMoves } from './chessTools'
import type { EngineAnalysis } from '../engine/stockfish'
import type { AnalyzedError, ReachMeasure } from './types'

/**
 * Was this mistake within the learner's reach? Two ways of avoiding it are measured and the easier one
 * counts: finding the good move, or seeing how the move played is punished at once.
 *
 * The weights come from scripts/calibrate-reach.ts (Lichess puzzles with their ratings). On held-out
 * puzzles the score separates the extremes but does not rank single positions well, so only the two
 * extremes get a label and no number is ever shown (docs/methodology.md).
 */

/** Depth of the search that measures how soon the engine sees the best move. The same for every game. */
export const REACH_DEPTH = 12

/** 'likely': probably within reach · 'engine': probably only an engine sees it · 'unsure': measured, no label · 'unknown': not measured. */
export type Reach = 'likely' | 'engine' | 'unsure' | 'unknown'

export interface MoveFeatures {
  /** Depth from which the best move no longer changes. */
  settled: number
  /** Depth from which its value no longer changes either. */
  valued: number
  capture: boolean
  check: boolean
  mate: boolean
  /** The moved piece can be lost for at least two points more than it took. */
  sacrifice: boolean
  /** log2 of the number of legal moves. */
  choices: number
}

/** Intercept and weights, in MoveFeatures order (settled and valued also enter squared, divided by ten). */
export const REACH_WEIGHTS = [908, 104, -73, 17, 8, -51, -183, -185, 56, 89]

export function featureVector(f: MoveFeatures): number[] {
  return [1, f.settled, f.settled ** 2 / 10, f.valued, f.valued ** 2 / 10, Number(f.capture), Number(f.check), Number(f.mate), Number(f.sacrifice), f.choices]
}

export function moveFeatures(fen: string, uci: string, depths: { settled: number; valued: number }): MoveFeatures | null {
  const res = applyUci(fen, uci)
  if (!res) return null
  const after = new Chess(res.fen)
  const me = res.move.color
  const opp = me === 'w' ? 'b' : 'w'
  const value = PIECE_VALUE[res.move.promotion ?? res.move.piece]
  const attackers = attackersOf(res.fen, res.move.to, opp).map((sq) => PIECE_VALUE[after.get(sq as Square)!.type])
  const defended = attackersOf(res.fen, res.move.to, me).length > 0
  const risk = attackers.length === 0 ? 0 : defended ? value - Math.min(...attackers) : value
  return {
    ...depths,
    capture: !!res.move.captured,
    check: after.inCheck(),
    mate: after.isCheckmate(),
    sacrifice: risk - (res.move.captured ? PIECE_VALUE[res.move.captured] : 0) >= 2,
    choices: Math.log2(Math.max(1, legalMoves(fen).length))
  }
}

export function reachScore(f: MoveFeatures): number {
  return Math.round(featureVector(f).reduce((s, x, i) => s + x * REACH_WEIGHTS[i]!, 0))
}

function winChance(score: EngineAnalysis['score']): number {
  if (score.mate !== undefined) return score.mate > 0 ? 1 : 0
  return 1 / (1 + Math.exp(-0.00368208 * (score.cp ?? 0)))
}

/** Reads the depth at which the final move, and then its value, stopped changing. */
export function settledDepths(infos: Pick<EngineAnalysis, 'depth' | 'pv' | 'score'>[], best: string): { settled: number; valued: number } | null {
  const byDepth = new Map<number, (typeof infos)[number]>()
  for (const i of infos) if (i.depth > 0 && i.pv[0]) byDepth.set(i.depth, i)
  const depths = [...byDepth.keys()].sort((a, b) => b - a)
  if (depths.length === 0 || byDepth.get(depths[0]!)!.pv[0] !== best) return null
  const final = winChance(byDepth.get(depths[0]!)!.score)
  let settled = depths[0]!
  let valued = depths[0]!
  let steady = true
  for (const d of depths) {
    const info = byDepth.get(d)!
    if (info.pv[0] !== best) break
    settled = d
    if (steady && Math.abs(winChance(info.score) - final) <= 0.1) valued = d
    else steady = false
  }
  return { settled, valued }
}

/** How the opponent punishes the move at once: mate in one, or winning at least two points net. */
export function punishment(fenBefore: string, playedUci: string): ReachMeasure['punished'] {
  const played = applyUci(fenBefore, playedUci)
  if (!played) return undefined
  const reply = findSimpleRefutation(played.fen)
  if (reply.kind === 'mate') return 'mate'
  if (reply.kind !== 'capture') return undefined
  const taken = played.move.captured ? PIECE_VALUE[played.move.captured] : 0
  return (reply.gain ?? 0) - taken >= 2 ? 'piece' : undefined
}

/** Everything that depends only on the position; the label also depends on the learner's level. */
export function measureReach(err: Pick<AnalyzedError, 'fenBefore' | 'playedUci' | 'bestUci'>, infos: Pick<EngineAnalysis, 'depth' | 'pv' | 'score'>[]): ReachMeasure {
  const punished = punishment(err.fenBefore, err.playedUci)
  // When this search prefers another move, several moves are good: the depth says nothing.
  const depths = settledDepths(infos, err.bestUci)
  const features = depths ? moveFeatures(err.fenBefore, err.bestUci, depths) : null
  return { ...(features ? { score: reachScore(features) } : {}), ...(punished ? { punished } : {}) }
}

/** Typical level used when there is no placement yet (same default as the assessment game). */
const DEFAULT_RATING = 1100

/** Score thresholds of the two labels for a learner's (Lichess-equivalent) rating. */
export function reachLimits(rating = DEFAULT_RATING): { likely: number; engine: number } {
  return { likely: Math.max(Math.min(1300, rating + 100), rating - 250), engine: Math.max(1650, rating + 250) }
}

export function reachOf(err: Pick<AnalyzedError, 'reach'>, rating?: number): Reach {
  const m = err.reach
  if (!m) return 'unknown'
  if (m.punished) return 'likely'
  if (m.score === undefined) return 'unsure'
  const limit = reachLimits(rating)
  return m.score <= limit.likely ? 'likely' : m.score >= limit.engine ? 'engine' : 'unsure'
}

/** Weight of a mistake in the needs: what only an engine sees should hardly decide the training. */
export const ENGINE_ONLY_WEIGHT = 0.25

export function reachWeight(err: Pick<AnalyzedError, 'reach'>, rating?: number): number {
  return reachOf(err, rating) === 'engine' ? ENGINE_ONLY_WEIGHT : 1
}

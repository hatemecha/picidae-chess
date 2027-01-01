import { Chess } from 'chess.js'
import type { EvalProvider, EngineAnalysis, EngineScore } from '../engine/stockfish'
import { abortError } from '../engine/stockfish'
import {
  applyUci,
  endangeredPieces,
  findSimpleRefutation,
  gameStatus,
  isBackRankMate,
  isForkMove,
  isPinMove,
  materialFor,
  piecesOf,
  sideToMove,
  totalMaterial,
  uciToSan
} from './chessTools'
import { getCompetency } from './competencies'
import { gameFromPgn, parsePgnHeaders } from './games'
import { clamp, round } from './mastery'
import type {
  AnalyzedError,
  ErrorClass,
  Exercise,
  GamePhase,
  GameRecord,
  LText,
  PersonalExercise,
  PrecomputedEval
} from './types'

export const MATE_CP = 10000

export interface EvalPoint {
  fen: string
  whiteCp: number
  mateForWhite: number | null
  bestMove: string | null
  pv: string[]
  depth: number
}

export function winProbability(cp: number): number {
  return 1 / (1 + Math.exp(-0.00368208 * cp))
}

/** Converts an engine analysis (side-to-move POV) into an evaluation from White's POV. */
export function toWhiteEval(fen: string, analysis: Pick<EngineAnalysis, 'score' | 'bestMove' | 'pv' | 'depth'>): EvalPoint {
  const side = sideToMove(fen)
  const score: EngineScore = analysis.score
  if (score.mate !== undefined) {
    const mateForWhite = side === 'w' ? score.mate : -score.mate
    const sign = Math.sign(mateForWhite) || 1
    return {
      fen,
      whiteCp: sign * (MATE_CP - Math.min(20, Math.abs(mateForWhite)) * 50),
      mateForWhite,
      bestMove: analysis.bestMove,
      pv: analysis.pv,
      depth: analysis.depth
    }
  }
  const cp = score.cp ?? 0
  return {
    fen,
    whiteCp: side === 'w' ? cp : -cp,
    mateForWhite: null,
    bestMove: analysis.bestMove,
    pv: analysis.pv,
    depth: analysis.depth
  }
}

export function terminalEval(fen: string): EvalPoint | null {
  const status = gameStatus(fen)
  const side = sideToMove(fen)
  if (status === 'checkmate') {
    return {
      fen,
      whiteCp: side === 'w' ? -MATE_CP : MATE_CP,
      mateForWhite: side === 'w' ? -1 : 1,
      bestMove: null,
      pv: [],
      depth: 0
    }
  }
  if (status === 'stalemate' || status === 'draw') {
    return { fen, whiteCp: 0, mateForWhite: null, bestMove: null, pv: [], depth: 0 }
  }
  return null
}

export interface MoveClassification {
  error: ErrorClass | null
  cpLoss: number
  wpLoss: number
  moverBeforeCp: number
  moverAfterCp: number
  missedWin: boolean
  missedDefense: boolean
}

function resultBand(wp: number): 'win' | 'draw' | 'loss' {
  if (wp >= 0.8) return 'win'
  if (wp <= 0.2) return 'loss'
  return 'draw'
}

/**
 * Deterministic classification from White-POV evaluations before and after a move.
 * Thresholds are expressed in win-probability loss so that errors in already decided
 * positions are not over-reported (see docs/methodology.md).
 */
export function classifyMove(
  evalBeforeWhite: number,
  evalAfterWhite: number,
  mover: 'w' | 'b',
  options: { hasBestMove?: boolean } = {}
): MoveClassification {
  const before = mover === 'w' ? evalBeforeWhite : -evalBeforeWhite
  const after = mover === 'w' ? evalAfterWhite : -evalAfterWhite
  const cpLoss = round(Math.max(0, before - after), 1)
  const wpBefore = winProbability(before)
  const wpAfter = winProbability(after)
  const wpLoss = round(Math.max(0, wpBefore - wpAfter), 4)
  const missedWin = before >= 250 && wpLoss >= 0.12 && after < 150
  const missedDefense = before <= -100 && wpLoss >= 0.12
  const base = { cpLoss, wpLoss, moverBeforeCp: round(before, 1), moverAfterCp: round(after, 1), missedWin, missedDefense }
  if (options.hasBestMove === false) return { ...base, error: null }
  if (wpLoss < 0.05) return { ...base, error: null }
  // Losing a position that was already completely lost is not a meaningful error.
  if (resultBand(wpBefore) === 'loss') return { ...base, error: null }
  // If the result band does not change (e.g. still clearly winning), the move did not change the outcome.
  if (resultBand(wpBefore) === resultBand(wpAfter) && resultBand(wpBefore) !== 'draw') {
    return { ...base, error: null }
  }
  let error: ErrorClass = wpLoss >= 0.2 ? 'blunder' : wpLoss >= 0.1 ? 'mistake' : 'inaccuracy'
  if (resultBand(wpBefore) === resultBand(wpAfter) && error === 'blunder') error = 'mistake'
  return { ...base, error }
}

export function gamePhase(fen: string, ply: number): GamePhase {
  const mat = totalMaterial(fen)
  if (mat <= 26) return 'endgame'
  if (ply < 20) return 'opening'
  return 'middlegame'
}

export interface CompetenceInference {
  competencyId: string
  confidence: 'high' | 'low'
  themes: string[]
}

function allowsMateInOne(fen: string): boolean {
  const c = new Chess(fen)
  if (c.isGameOver()) return false
  for (const m of c.moves({ verbose: true })) {
    c.move(m)
    const mate = c.isCheckmate()
    c.undo()
    if (mate) return true
  }
  return false
}

/** Heuristic mapping from an error's concrete features to a competency. Never claims certainty. */
export function inferCompetence(
  fenBefore: string,
  playedUci: string,
  bestUci: string,
  evaluation: EvalPoint,
  mover: 'w' | 'b',
  ply: number
): CompetenceInference {
  const themes: string[] = []
  const phase = gamePhase(fenBefore, ply)
  const bestRes = applyUci(fenBefore, bestUci)
  const playedRes = applyUci(fenBefore, playedUci)
  let high: string | null = null

  if (bestRes) {
    const c = new Chess(bestRes.fen)
    if (c.isCheckmate() || isBackRankMate(fenBefore, bestUci)) {
      if (isBackRankMate(fenBefore, bestUci)) {
        themes.push('backRankMate')
        high = 'tactics.backrank'
      } else {
        themes.push('mate')
        high = 'tactics.mate-patterns'
      }
    } else if (c.inCheck()) {
      themes.push('check')
    }
    if (bestRes.move.captured) themes.push('capture')
    if (isForkMove(fenBefore, bestUci)) {
      themes.push('fork')
      if (!high) high = 'tactics.fork'
    }
    if (isPinMove(fenBefore, bestUci)) {
      themes.push('pin')
      if (!high) high = 'tactics.pin'
    }
    if (!bestRes.move.captured && !c.inCheck() && evaluation.mateForWhite === null) themes.push('quiet')
  }
  if (evaluation.mateForWhite !== null) {
    const matesForMover =
      (mover === 'w' && evaluation.mateForWhite > 0) || (mover === 'b' && evaluation.mateForWhite < 0)
    if (matesForMover && !high) {
      themes.push('missedMate')
      high = 'tactics.mate-patterns'
    }
  }
  if (playedRes && !high && allowsMateInOne(playedRes.fen)) {
    // The move ignored the opponent's direct mating threat: a threat-detection failure.
    themes.push('allowedMate')
    high = 'vision.threats'
  }
  if (playedRes) {
    const hanging = endangeredPieces(playedRes.fen, mover)
    if (hanging.length > 0) {
      themes.push('hanging')
      if (!high && phase !== 'endgame') high = 'vision.threats'
    }
  }

  const moverPovBefore = mover === 'w' ? evaluation.whiteCp : -evaluation.whiteCp
  if (!high && phase === 'endgame') {
    if (moverPovBefore >= 100) high = 'endgame.technique'
    else if (moverPovBefore <= -100) high = 'endgame.defense'
    else high = 'endgame.basics'
  }
  if (!high && moverPovBefore <= -80 && evaluation.mateForWhite === null) {
    high = 'defense.defend'
  }
  if (!high && phase === 'opening' && Math.abs(moverPovBefore) < 150 && themes.every((t) => t === 'quiet')) {
    return { competencyId: 'opening.principles', confidence: 'low', themes }
  }
  if (high) return { competencyId: high, confidence: themes.length > 0 ? 'high' : 'low', themes }
  return { competencyId: 'calculation.candidates', confidence: 'low', themes }
}

export function buildErrorExplanation(args: {
  mover: 'w' | 'b'
  moveNumber: number
  playedSan: string
  bestSan: string
  classification: MoveClassification
  competenceId: string
  fenAfterPlayed: string
  inference: CompetenceInference
  pvSan: string[]
}): LText {
  const { classification: cls, mover, moveNumber, playedSan, bestSan, competenceId, fenAfterPlayed, inference } = args
  const loser = mover === 'w' ? 'Blancas' : 'Negras'
  const loserEn = mover === 'w' ? 'White' : 'Black'
  const severityEs = cls.error === 'blunder' ? 'error grave' : cls.error === 'mistake' ? 'error' : 'imprecisión'
  const severityEn = cls.error === 'blunder' ? 'blunder' : cls.error === 'mistake' ? 'mistake' : 'inaccuracy'
  const comp = getCompetency(competenceId)
  const linesEs: string[] = []
  const linesEn: string[] = []
  linesEs.push(
    'Jugada ' + moveNumber + ' (' + loser + '): ' + playedSan + ' es ' + (cls.error === 'inaccuracy' ? 'una ' : 'un ') + severityEs + ' (pierde ' + Math.round(cls.wpLoss * 100) + '% de probabilidad de victoria).'
  )
  linesEn.push(
    'Move ' + moveNumber + ' (' + loserEn + '): ' + playedSan + ' is a ' + severityEn + ' (loses ' + Math.round(cls.wpLoss * 100) + '% win probability).'
  )
  if (cls.missedWin) {
    linesEs.push('Tenías una ventaja ganadora y la dejaste escapar.')
    linesEn.push('You had a winning advantage and let it slip.')
  }
  if (cls.missedDefense) {
    linesEs.push('Estabas en una posición inferior y la jugada facilita la tarea del rival.')
    linesEn.push('You were worse and the move makes the opponent task easier.')
  }
  const refutation = findSimpleRefutation(fenAfterPlayed)
  if (refutation.kind === 'mate') {
    linesEs.push('Consecuencia directa: tu jugada permite mate inmediato con ' + refutation.san + '.')
    linesEn.push('Direct consequence: your move allows an immediate mate with ' + refutation.san + '.')
  } else if (refutation.kind === 'capture') {
    linesEs.push('Consecuencia directa: el rival puede capturar con ' + refutation.san + ' y mejorar su material.')
    linesEn.push('Direct consequence: the opponent can capture with ' + refutation.san + ' and improve their material.')
  }
  linesEs.push('Mejor jugada: ' + bestSan + '. ' + (inference.themes.includes('fork') ? 'Crea un ataque doble.' : inference.themes.includes('pin') ? 'Clava una pieza.' : inference.themes.includes('mate') || inference.themes.includes('backRankMate') ? 'Da mate.' : ''))
  linesEn.push('Best move: ' + bestSan + '. ' + (inference.themes.includes('fork') ? 'It creates a fork.' : inference.themes.includes('pin') ? 'It pins a piece.' : inference.themes.includes('mate') || inference.themes.includes('backRankMate') ? 'It delivers mate.' : ''))
  linesEs.push('Concepto probable: ' + comp.title.es + '.')
  linesEn.push('Likely concept: ' + comp.title.en + '.')
  if (inference.confidence === 'low') {
    linesEs.push('La clasificación conceptual es automática y puede ser imprecisa; revisa la variante antes de sacar conclusiones.')
    linesEn.push('The concept classification is automatic and may be imprecise; review the variation before drawing conclusions.')
  }
  if (args.pvSan.length > 0) {
    linesEs.push('Variante de referencia: ' + args.pvSan.join(' ') + '.')
    linesEn.push('Reference variation: ' + args.pvSan.join(' ') + '.')
  }
  return { es: linesEs.join(' '), en: linesEn.join(' ') }
}

export function pvToSan(fen: string, pv: string[], maxPlies = 6): string[] {
  const out: string[] = []
  let cur = fen
  for (const uci of pv.slice(0, maxPlies)) {
    const res = applyUci(cur, uci)
    if (!res) break
    out.push(res.san)
    cur = res.fen
  }
  return out
}

export interface EngineCache {
  get(key: string): EvalPoint | undefined
  set(key: string, value: EvalPoint): void
}

export function createEngineCache(): EngineCache {
  const map = new Map<string, EvalPoint>()
  return { get: (k) => map.get(k), set: (k, v) => void map.set(k, v) }
}

export async function evaluatePosition(
  fen: string,
  depth: number,
  provider: EvalProvider,
  cache?: EngineCache,
  signal?: AbortSignal,
  onInfo?: (p: EvalPoint) => void
): Promise<EvalPoint> {
  const terminal = terminalEval(fen)
  if (terminal) return terminal
  const key = fen + '|' + depth
  const cached = cache?.get(key)
  if (cached) return cached
  const analysis = await provider.analyze(fen, {
    depth,
    signal,
    onInfo: (partial) => {
      if (partial.depth > 0 && (partial.score.cp !== undefined || partial.score.mate !== undefined)) {
        onInfo?.(toWhiteEval(fen, partial))
      }
    }
  })
  const point = toWhiteEval(fen, analysis)
  cache?.set(key, point)
  return point
}

export interface AnalyzedGame {
  game: GameRecord
  errors: AnalyzedError[]
  evals: EvalPoint[]
  movesSan: string[]
}

export interface AnalyzePgnOptions {
  /** Local engine. Optional when complete external evaluations are supplied. */
  provider?: EvalProvider
  depth: number
  learnerSide?: 'w' | 'b'
  source?: GameRecord['source']
  sourceId?: string
  url?: string
  cache?: EngineCache
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
  now?: number
  /** White-POV evaluations after each ply (e.g. Lichess server analysis). */
  precomputed?: PrecomputedEval[]
  /** Remaining clock in seconds after each ply. */
  clockSeries?: number[]
  clockInitialSec?: number
  clockIncrementSec?: number
}

export { parsePgnHeaders }

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'

/** Time-trouble threshold in seconds: 10 % of the initial time, clamped to 10–60 s (20 s if unknown). */
export function timeTroubleThreshold(initialSec: number | undefined): number {
  if (!initialSec || initialSec <= 0) return 20
  return clamp(initialSec * 0.1, 10, 60)
}

function sanLineToUci(fen: string, sanLine: string | undefined): string[] {
  if (!sanLine) return []
  const out: string[] = []
  const c = new Chess(fen)
  for (const san of sanLine.trim().split(/\s+/)) {
    try {
      const m = c.move(san)
      out.push(m.from + m.to + (m.promotion ?? ''))
    } catch {
      break
    }
  }
  return out
}

function precomputedPoint(fen: string, p: PrecomputedEval | undefined): EvalPoint | null {
  const terminal = terminalEval(fen)
  if (terminal) return terminal
  if (!p) return null
  if (typeof p.mate === 'number' && p.mate !== 0) {
    const sign = Math.sign(p.mate)
    return {
      fen,
      whiteCp: sign * (MATE_CP - Math.min(20, Math.abs(p.mate)) * 50),
      mateForWhite: p.mate,
      bestMove: null,
      pv: [],
      depth: 0
    }
  }
  if (typeof p.cp === 'number') return { fen, whiteCp: p.cp, mateForWhite: null, bestMove: null, pv: [], depth: 0 }
  return null
}

export async function analyzePgn(pgn: string, opts: AnalyzePgnOptions): Promise<AnalyzedGame> {
  const chess = new Chess()
  try {
    chess.loadPgn(pgn)
  } catch (e) {
    throw new Error('PGN inválido / invalid PGN: ' + String(e))
  }
  const moves = chess.history({ verbose: true })
  if (moves.length === 0) throw new Error('El PGN no contiene jugadas / the PGN has no moves')
  const now = opts.now ?? Date.now()
  const base = gameFromPgn(pgn, {
    source: opts.source ?? 'pgn',
    now,
    ...(opts.learnerSide ? { learnerSide: opts.learnerSide } : {}),
    ...(opts.sourceId ? { sourceId: opts.sourceId } : {}),
    ...(opts.url ? { url: opts.url } : {})
  })
  if (!base) throw new Error('Partida no estándar / non-standard game')
  const positions = [moves[0]!.before, ...moves.map((m) => m.after)]
  const pre = opts.precomputed && opts.precomputed.length === moves.length ? opts.precomputed : undefined
  const evals: (EvalPoint | null)[] = positions.map((fen, i) => {
    if (!pre) return terminalEval(fen)
    if (i === 0) return terminalEval(fen) ?? { fen, whiteCp: fen === START_FEN ? 20 : 0, mateForWhite: null, bestMove: null, pv: [], depth: 0 }
    return precomputedPoint(fen, pre[i - 1])
  })
  if (pre) {
    // Attach the source's best move and line to the position where the flagged ply was played.
    for (let i = 0; i < moves.length; i++) {
      const e = evals[i]
      const p = pre[i]
      if (!e || !p?.best) continue
      const pv = sanLineToUci(positions[i]!, p.variation)
      e.bestMove = p.best
      e.pv = pv[0] === p.best ? pv : [p.best]
    }
  }
  const missing = evals.map((e, i) => (e ? -1 : i)).filter((i) => i >= 0)
  let usedLocal = false
  const local = async (i: number): Promise<EvalPoint> => {
    if (!opts.provider) throw new Error('Stockfish no disponible / engine unavailable')
    usedLocal = true
    return evaluatePosition(positions[i]!, opts.depth, opts.provider, opts.cache, opts.signal)
  }
  const totalSteps = missing.length
  for (let k = 0; k < missing.length; k++) {
    if (opts.signal?.aborted) throw abortError()
    evals[missing[k]!] = await local(missing[k]!)
    opts.onProgress?.(k + 1, totalSteps)
  }
  if (opts.signal?.aborted) throw abortError()
  const points = evals as EvalPoint[]
  const errors: AnalyzedError[] = []
  const learnerSide = opts.learnerSide ?? base.learnerSide
  const clocks = opts.clockSeries ?? base.clockSeries
  const initial = opts.clockInitialSec ?? base.clockInitialSec
  const increment = opts.clockIncrementSec ?? base.clockIncrementSec ?? 0
  const threshold = timeTroubleThreshold(initial)
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i]!
    if (learnerSide && m.color !== learnerSide) continue
    const before = points[i]!
    const after = points[i + 1]!
    const playedUci = m.from + m.to + (m.promotion ?? '')
    const cls = classifyMove(before.whiteCp, after.whiteCp, m.color, { hasBestMove: true })
    if (!cls.error) continue
    let bestUci = before.bestMove
    let pv = before.pv
    if (!bestUci || bestUci === playedUci) {
      if (!pre || !opts.provider) {
        if (!bestUci) continue
      } else {
        if (opts.signal?.aborted) throw abortError()
        const refined = await local(i)
        bestUci = refined.bestMove
        pv = refined.pv
      }
    }
    if (!bestUci || bestUci === playedUci) continue
    if (pv[0] && pv[0] === playedUci) continue
    const evalForInference: EvalPoint = { ...before, bestMove: bestUci, pv }
    const inference = inferCompetence(m.before, playedUci, bestUci, evalForInference, m.color, i)
    const bestSan = uciToSan(m.before, bestUci) ?? bestUci
    const pvSan = pvToSan(m.before, pv, 6)
    const moveNumber = Math.floor(i / 2) + 1
    const explanation = buildErrorExplanation({
      mover: m.color,
      moveNumber,
      playedSan: m.san,
      bestSan,
      classification: cls,
      competenceId: inference.competencyId,
      fenAfterPlayed: m.after,
      inference,
      pvSan
    })
    const err: AnalyzedError = {
      ply: i,
      moveNumber,
      side: m.color,
      fenBefore: m.before,
      playedUci,
      playedSan: m.san,
      bestUci,
      bestSan,
      evalBefore: round(m.color === 'w' ? before.whiteCp : -before.whiteCp, 1),
      evalAfter: round(m.color === 'w' ? after.whiteCp : -after.whiteCp, 1),
      cpLoss: cls.cpLoss,
      classification: cls.error,
      missedWin: cls.missedWin,
      missedDefense: cls.missedDefense,
      phase: gamePhase(m.before, i),
      competenceId: inference.competencyId,
      competenceConfidence: inference.confidence,
      explanation,
      pv: pv.slice(0, 8),
      themeHints: inference.themes
    }
    if (clocks && clocks[i] !== undefined) {
      const left = clocks[i]!
      err.clockLeftSec = left
      const prevOwn = i >= 2 ? clocks[i - 2] : initial
      if (prevOwn !== undefined) err.timeSpentSec = round(Math.max(0, prevOwn - left + (i >= 2 ? increment : 0)), 1)
      err.timeTrouble = left < threshold
    }
    errors.push(err)
  }
  const game: GameRecord = {
    ...base,
    analyzedAt: now,
    analysisDepth: opts.depth,
    analysisSource: pre ? (usedLocal ? 'hybrid' : 'lichess') : 'local',
    errors,
    bestMoves: points.slice(0, -1).map((e) => e.bestMove),
    evalSeries: points.map((e) => Math.round(clamp(e.whiteCp, -2000, 2000)))
  }
  delete game.precomputed
  if (learnerSide) game.learnerSide = learnerSide
  return { game, errors, evals: points, movesSan: moves.map((m) => m.san) }
}

/** Difficulty given to an exercise made from a mistake. */
export function exerciseRating(err: AnalyzedError): number {
  return clamp(err.reach?.score ?? 1000 + Math.round(err.cpLoss / 4), 900, 2100)
}

export function errorToExercise(err: AnalyzedError, gameId: string, opts: { rating?: number } = {}): PersonalExercise {
  const side = err.side
  const solution = [err.bestUci]
  // Include the engine's expected reply and continuation when legal.
  const pv = err.pv
  if (pv[0] === err.bestUci) {
    for (let k = 1; k < Math.min(pv.length, 3); k++) solution.push(pv[k]!)
  }
  const comp = getCompetency(err.competenceId)
  const sideEs = side === 'w' ? 'blancas' : 'negras'
  const sideEn = side === 'w' ? 'White' : 'Black'
  // Centipawns say how much a mistake costs, not how hard it was: they only stand in until the difficulty is measured.
  const rating = opts.rating ?? exerciseRating(err)
  return {
    id: 'personal-' + gameId + '-' + err.ply,
    competencyId: err.competenceId,
    mode: err.phase === 'endgame' ? 'conversion' : err.missedDefense ? 'defense' : err.classification === 'inaccuracy' ? 'calculation' : 'pattern',
    kind: 'move',
    fen: err.fenBefore,
    side,
    rating,
    themes: err.themeHints,
    prompt: {
      es: 'Jugada ' + err.moveNumber + ' de tu partida (' + sideEs + '). Juegas ' + (side === 'w' ? 'con blanco' : 'con negras') + ' y en la partida se jugó ' + err.playedSan + '. Encuentra una jugada mejor.',
      en: 'Move ' + err.moveNumber + ' from your game (' + sideEn + '). You play ' + (side === 'w' ? 'White' : 'Black') + ' and ' + err.playedSan + ' was played. Find a better move.'
    },
    solution,
    explanation: err.explanation,
    source: { name: 'personal', id: gameId },
    origin: {
      gameId,
      ply: err.ply,
      playedSan: err.playedSan,
      bestSan: err.bestSan,
      evalBeforeWhite: err.evalBefore,
      evalAfterWhite: err.evalAfter,
      centipawnLoss: err.cpLoss,
      classification: err.classification,
      competenceId: err.competenceId,
      ...(err.reach ? { reach: err.reach } : {})
    }
  }
}

export function createPersonalExercises(errors: AnalyzedError[], gameId: string): PersonalExercise[] {
  return errors.map((e) => errorToExercise(e, gameId))
}

export function compactExplanation(lines: LText[]): LText {
  return { es: lines.map((l) => l.es).join(' '), en: lines.map((l) => l.en).join(' ') }
}


// Re-exported for callers that want raw material values without importing chessTools.
export function materialDifference(fen: string, color: 'w' | 'b'): number {
  return materialFor(fen, color) - materialFor(fen, color === 'w' ? 'b' : 'w')
}

export { piecesOf }

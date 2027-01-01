import { Chess } from 'chess.js'
import { reachOf } from './reach'
import type { AnalyzedError, GameRecord, GameReflection } from './types'

/**
 * Playing tendencies read from the learner's own games: how time, the score and earlier mistakes
 * change the quality of the moves. Pure and deterministic. Every trait needs a minimum amount of
 * evidence and carries the moves that show it; none of this is a psychological diagnosis.
 * Thresholds are documented in docs/methodology.md.
 */

export const GAME_REFLECTIONS: GameReflection[] = ['overlook', 'rush', 'miscalc', 'noplan', 'greed']

export type TraitId =
  | 'impulsive'
  | 'timeTrouble'
  | 'tilt'
  | 'tiltAfterLoss'
  | 'threatBlind'
  | 'greedy'
  | 'relaxWhenWinning'
  | 'panicWhenLosing'
  | 'resignsEarly'
  | 'lateCastling'
  | 'earlyQueen'
  | 'irregular'
  | 'selfReport'
  | 'calmAfterError'
  | 'convertsWell'
  | 'fightsBack'

export interface Trait {
  id: TraitId
  kind: 'risk' | 'strength'
  confidence: 'medium' | 'high'
  params: Record<string, number | string>
  /** Positions that show the trait (game id + ply), most telling first. */
  examples: { gameId: string; ply: number }[]
  /** Competencies the trait makes worth more training. */
  trains: string[]
}

export interface StyleProfile {
  gamesUsed: number
  timedGames: number
  traits: Trait[]
  strengths: Trait[]
}

/** Learner moves of the opening that are left out of time comparisons (book moves are fast for everyone). */
const OPENING_MOVES = 5
const WINNING = 250
const EQUAL = 120
const MATE_ZONE = 1500

interface Move {
  gameId: string
  ply: number
  /** 0-based index among the learner's moves. */
  index: number
  sec?: number
  clockLeft?: number
  /** Learner-POV evaluation before the move. */
  before: number | null
  capture: boolean
  piece: string
  san: string
  err?: AnalyzedError
  serious: boolean
}

interface GameMoves {
  game: GameRecord
  moves: Move[]
  /** Median seconds per learner move after the opening, when times are known. */
  medianSec: number | null
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const v = [...values].sort((a, b) => a - b)
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : 0)
const r1 = (x: number) => Math.round(x * 10) / 10

function readMoves(game: GameRecord): GameMoves | null {
  const side = game.learnerSide
  if (!side || !game.analyzedAt) return null
  let history
  try {
    const c = new Chess()
    c.loadPgn(game.pgn)
    history = c.history({ verbose: true })
  } catch {
    return null
  }
  const errors = new Map((game.errors ?? []).filter((e) => e.side === side).map((e) => [e.ply, e]))
  const sign = side === 'w' ? 1 : -1
  const moves: Move[] = []
  history.forEach((m, ply) => {
    if (m.color !== side) return
    const index = moves.length
    let sec: number | undefined
    let clockLeft: number | undefined
    if (game.moveSeconds) sec = game.moveSeconds[index]
    else if (game.clockSeries) {
      const prev = ply >= 2 ? game.clockSeries[ply - 2] : game.clockInitialSec
      const left = game.clockSeries[ply]
      clockLeft = left
      if (prev !== undefined && left !== undefined) sec = Math.max(0, prev - left + (ply >= 2 ? game.clockIncrementSec ?? 0 : 0))
    }
    const raw = game.evalSeries?.[ply]
    const err = errors.get(ply)
    moves.push({
      gameId: game.id,
      ply,
      index,
      ...(sec !== undefined ? { sec } : {}),
      ...(clockLeft !== undefined ? { clockLeft } : {}),
      before: raw === undefined ? null : raw * sign,
      capture: m.flags.includes('c') || m.flags.includes('e'),
      piece: m.piece,
      san: m.san,
      ...(err ? { err } : {}),
      serious: !!err && err.classification !== 'inaccuracy'
    })
  })
  const times = moves.filter((m) => m.index >= OPENING_MOVES && m.sec !== undefined).map((m) => m.sec!)
  return { game, moves, medianSec: times.length >= 8 ? median(times) : null }
}

function conf(n: number, high: number): 'medium' | 'high' {
  return n >= high ? 'high' : 'medium'
}

const byCost = (a: Move, b: Move) => (b.err?.cpLoss ?? 0) - (a.err?.cpLoss ?? 0)
const ex = (moves: Move[]) => [...moves].sort(byCost).slice(0, 3).map((m) => ({ gameId: m.gameId, ply: m.ply }))

/**
 * Tendencies from analysed games. `since` limits real games to the current stage; assessment games
 * always count, since they carry exact thinking times and the learner's own answers.
 */
export function buildStyle(allGames: GameRecord[], since?: number): StyleProfile {
  const games = allGames
    .filter((g) => g.source === 'assessment' || since === undefined || (g.playedAt ?? g.importedAt) >= since)
    .sort((a, b) => (a.playedAt ?? a.importedAt) - (b.playedAt ?? b.importedAt))
  const parsed = games.map(readMoves).filter((x): x is GameMoves => !!x)
  const all = parsed.flatMap((p) => p.moves)
  const serious = all.filter((m) => m.serious)
  const traits: Trait[] = []
  const strengths: Trait[] = []
  const timed = parsed.filter((p) => p.medianSec !== null)

  // Impulsive: serious mistakes played much faster than the learner's usual pace, with time left.
  {
    let movesN = 0
    let fastN = 0
    const errs: Move[] = []
    const fastErrs: Move[] = []
    for (const p of timed) {
      const initial = p.game.clockInitialSec
      for (const m of p.moves) {
        if (m.index < OPENING_MOVES || m.sec === undefined) continue
        const plenty = m.clockLeft === undefined || !initial || m.clockLeft > initial * 0.3
        if (!plenty) continue
        const fast = m.sec <= Math.max(2, p.medianSec! * 0.35)
        movesN++
        if (fast) fastN++
        if (m.serious) {
          errs.push(m)
          if (fast) fastErrs.push(m)
        }
      }
    }
    const base = movesN ? fastN / movesN : 0
    const share = errs.length ? fastErrs.length / errs.length : 0
    if (errs.length >= 4 && movesN >= 60 && share >= 0.4 && share >= Math.max(base, 0.05) * 1.4) {
      traits.push({
        id: 'impulsive', kind: 'risk', confidence: conf(errs.length, 8),
        params: { fast: fastErrs.length, total: errs.length, base: pct(fastN, movesN) },
        examples: ex(fastErrs), trains: ['vision.threats']
      })
    }
  }

  // Time trouble: serious mistakes made with little time left.
  {
    const withClock = serious.filter((m) => m.err?.clockLeftSec !== undefined)
    const trouble = withClock.filter((m) => m.err?.timeTrouble)
    if (trouble.length >= 3 && trouble.length / withClock.length >= 0.35) {
      traits.push({
        id: 'timeTrouble', kind: 'risk', confidence: conf(withClock.length, 8),
        params: { count: trouble.length, total: withClock.length }, examples: ex(trouble), trains: []
      })
    }
  }

  // Tilt within a game: what happens in the six moves after the first serious mistake.
  {
    let windowMoves = 0
    const windowErrs: Move[] = []
    let windowGames = 0
    const inWindow = new Set<Move>()
    const speed: number[] = []
    for (const p of parsed) {
      const first = p.moves.find((m) => m.serious)
      if (!first) continue
      const after = p.moves.slice(first.index + 1, first.index + 7)
      if (after.length < 4) continue
      windowGames++
      inWindow.add(first)
      for (const m of after) {
        inWindow.add(m)
        windowMoves++
        if (m.serious) windowErrs.push(m)
      }
      const t = after.slice(0, 3).flatMap((m) => (m.sec === undefined ? [] : [m.sec]))
      const med = median(t)
      if (p.medianSec && med !== null) speed.push(med / p.medianSec)
    }
    const rest = all.filter((m) => !inWindow.has(m) && m.index >= OPENING_MOVES)
    const baseRate = rest.length ? rest.filter((m) => m.serious).length / rest.length : 0
    const afterRate = windowMoves ? windowErrs.length / windowMoves : 0
    const faster = speed.length >= 4 ? median(speed)! : null
    if (windowGames >= 5 && windowMoves >= 30 && baseRate > 0) {
      if (windowErrs.length >= 3 && afterRate >= baseRate * 1.6) {
        traits.push({
          id: 'tilt', kind: 'risk', confidence: conf(windowGames, 10),
          params: { after: pct(windowErrs.length, windowMoves), base: Math.max(1, Math.round(baseRate * 100)), games: windowGames, ...(faster !== null && faster <= 0.7 ? { faster: 100 - Math.round(faster * 100) } : {}) },
          examples: ex(windowErrs), trains: []
        })
      } else if (windowGames >= 6 && afterRate <= baseRate * 0.7) {
        strengths.push({
          id: 'calmAfterError', kind: 'strength', confidence: conf(windowGames, 10),
          params: { after: pct(windowErrs.length, windowMoves), base: Math.max(1, Math.round(baseRate * 100)), games: windowGames }, examples: [], trains: []
        })
      }
    }
  }

  // Tilt across games: games started within an hour of a loss.
  {
    const real = parsed.filter((p) => p.game.source !== 'assessment' && p.game.playedAt)
    const score = (p: GameMoves) => p.moves.reduce((s, m) => s + (m.err ? (m.err.classification === 'blunder' ? 3 : m.err.classification === 'mistake' ? 2 : 1) : 0), 0)
    const afterLoss: GameMoves[] = []
    const others: GameMoves[] = []
    real.forEach((p, i) => {
      const prev = real[i - 1]
      const tilted = !!prev && prev.game.learnerResult === 'loss' && p.game.playedAt! - prev.game.playedAt! <= 3_600_000
      ;(tilted ? afterLoss : others).push(p)
    })
    if (afterLoss.length >= 4 && others.length >= 4) {
      const a = afterLoss.reduce((s, p) => s + score(p), 0) / afterLoss.length
      const o = others.reduce((s, p) => s + score(p), 0) / others.length
      if (a >= o * 1.4 && a - o >= 1) {
        traits.push({
          id: 'tiltAfterLoss', kind: 'risk', confidence: conf(afterLoss.length, 8),
          params: { after: r1(a), other: r1(o), games: afterLoss.length },
          examples: ex(afterLoss.flatMap((p) => p.moves.filter((m) => m.serious))), trains: []
        })
      }
    }
  }

  // Threat blindness: serious mistakes that ignore what the opponent threatens.
  if (serious.length >= 5) {
    const blind = serious.filter((m) => m.err!.missedDefense || ['vision.threats', 'defense.defend'].includes(m.err!.competenceId))
    if (blind.length >= 3 && blind.length / serious.length >= 0.4) {
      traits.push({
        id: 'threatBlind', kind: 'risk', confidence: conf(serious.length, 10),
        params: { count: blind.length, total: serious.length }, examples: ex(blind), trains: ['vision.threats', 'defense.defend']
      })
    }
  }

  // Greed: captures that turn out to be serious mistakes, compared with how often the learner captures.
  if (serious.length >= 5 && all.length > 0) {
    const captureErrs = serious.filter((m) => m.capture)
    const base = all.filter((m) => m.capture).length / all.length
    const share = captureErrs.length / serious.length
    if (captureErrs.length >= 3 && share >= 0.35 && share >= base * 1.5) {
      traits.push({
        id: 'greedy', kind: 'risk', confidence: conf(serious.length, 10),
        params: { count: captureErrs.length, total: serious.length, base: pct(base, 1) }, examples: ex(captureErrs), trains: ['vision.threats', 'calculation.candidates']
      })
    }
  }

  // The score: mistakes per move when clearly ahead or behind, compared with balanced positions.
  {
    const rate = (list: Move[]) => (list.length ? list.filter((m) => m.serious).length / list.length : 0)
    const scored = all.filter((m) => m.before !== null && m.index >= OPENING_MOVES)
    const eq = scored.filter((m) => Math.abs(m.before!) <= EQUAL)
    const win = scored.filter((m) => m.before! >= WINNING && m.before! <= MATE_ZONE)
    const lose = scored.filter((m) => m.before! <= -WINNING && m.before! >= -MATE_ZONE)
    const eqRate = rate(eq)
    const winningGames = parsed.filter((p) => p.game.learnerResult && p.moves.some((m) => m.before !== null && m.before >= 300 && m.index >= OPENING_MOVES))
    const converted = winningGames.filter((p) => p.game.learnerResult === 'win').length
    if (eq.length >= 40 && win.length >= 40 && eqRate > 0) {
      const winErrs = win.filter((m) => m.serious)
      if (winErrs.length >= 3 && rate(win) >= eqRate * 1.5) {
        traits.push({
          id: 'relaxWhenWinning', kind: 'risk', confidence: conf(win.length, 100),
          params: { win: pct(winErrs.length, win.length), eq: Math.max(1, Math.round(eqRate * 100)), converted, total: winningGames.length },
          examples: ex(winErrs), trains: ['endgame.technique']
        })
      } else if (winningGames.length >= 4 && converted / winningGames.length >= 0.75 && rate(win) <= eqRate * 0.8) {
        strengths.push({ id: 'convertsWell', kind: 'strength', confidence: conf(winningGames.length, 8), params: { converted, total: winningGames.length }, examples: [], trains: [] })
      }
    }
    if (eq.length >= 40 && lose.length >= 40 && eqRate > 0) {
      const loseErrs = lose.filter((m) => m.serious)
      if (loseErrs.length >= 3 && rate(lose) >= eqRate * 1.5) {
        traits.push({
          id: 'panicWhenLosing', kind: 'risk', confidence: conf(lose.length, 100),
          params: { lose: pct(loseErrs.length, lose.length), eq: Math.max(1, Math.round(eqRate * 100)) }, examples: ex(loseErrs), trains: ['defense.defend']
        })
      }
    }
    const losingGames = parsed.filter((p) => p.game.learnerResult && p.moves.some((m) => m.before !== null && m.before <= -300 && m.index >= OPENING_MOVES))
    const saved = losingGames.filter((p) => p.game.learnerResult !== 'loss').length
    if (losingGames.length >= 4 && saved / losingGames.length >= 0.35) {
      strengths.push({ id: 'fightsBack', kind: 'strength', confidence: conf(losingGames.length, 8), params: { saved, total: losingGames.length }, examples: [], trains: [] })
    }
  }

  // Resigning positions that were not lost.
  {
    const early = parsed.filter((p) => {
      const g = p.game
      if (g.learnerResult !== 'loss' || g.termination !== 'resign' || !g.evalSeries?.length) return false
      const last = g.evalSeries[g.evalSeries.length - 1]! * (g.learnerSide === 'w' ? 1 : -1)
      return last > -300
    })
    if (early.length >= 2) {
      traits.push({
        id: 'resignsEarly', kind: 'risk', confidence: conf(early.length, 4),
        params: { count: early.length }, examples: early.slice(-3).map((p) => ({ gameId: p.game.id, ply: Math.max(0, p.moves[p.moves.length - 1]!.ply) })), trains: ['defense.defend']
      })
    }
  }

  // Opening habits: king left in the centre, queen out early.
  {
    const long = parsed.filter((p) => p.moves.length >= 15)
    if (long.length >= 6) {
      const late = long.filter((p) => !p.moves.slice(0, 12).some((m) => m.san.startsWith('O-O')))
      const centreErrs = late.flatMap((p) => {
        const castle = p.moves.find((m) => m.san.startsWith('O-O'))
        return p.moves.filter((m) => m.serious && (!castle || m.index < castle.index) && m.index >= 6)
      })
      if (late.length / long.length >= 0.4 && centreErrs.length >= 2) {
        traits.push({
          id: 'lateCastling', kind: 'risk', confidence: conf(long.length, 12),
          params: { count: late.length, total: long.length, errors: centreErrs.length }, examples: ex(centreErrs), trains: ['opening.principles']
        })
      }
      const queen = long.filter((p) => p.moves.slice(0, 4).some((m) => m.piece === 'q'))
      if (queen.length / long.length >= 0.35) {
        traits.push({
          id: 'earlyQueen', kind: 'risk', confidence: conf(long.length, 12),
          params: { count: queen.length, total: long.length },
          examples: queen.slice(-3).map((p) => ({ gameId: p.game.id, ply: p.moves.slice(0, 4).find((m) => m.piece === 'q')!.ply })), trains: ['opening.principles']
        })
      }
    }
  }

  // Irregular: many clean games and many games with two or more blunders.
  {
    const real = parsed.filter((p) => p.moves.length >= 15)
    if (real.length >= 8) {
      const clean = real.filter((p) => !p.moves.some((m) => m.serious)).length
      const bad = real.filter((p) => p.moves.filter((m) => m.err?.classification === 'blunder').length >= 2).length
      if (clean / real.length >= 0.3 && bad / real.length >= 0.3) {
        traits.push({ id: 'irregular', kind: 'risk', confidence: conf(real.length, 15), params: { clean, bad, total: real.length }, examples: [], trains: [] })
      }
    }
  }

  // What the learner said about their own mistakes after assessment games.
  {
    const answers = games.flatMap((g) => (Array.isArray(g.reflections) ? g.reflections.filter((r) => r && GAME_REFLECTIONS.includes(r.reason)).map((r) => ({ ...r, gameId: g.id })) : []))
    const counts = new Map<GameReflection, typeof answers>()
    for (const a of answers) counts.set(a.reason, [...(counts.get(a.reason) ?? []), a])
    const top = [...counts.entries()].sort((a, b) => b[1].length - a[1].length || GAME_REFLECTIONS.indexOf(a[0]) - GAME_REFLECTIONS.indexOf(b[0]))[0]
    if (top && top[1].length >= 2) {
      const trains: Record<GameReflection, string[]> = {
        overlook: ['vision.threats'], rush: ['vision.threats'], miscalc: ['calculation.candidates'], noplan: ['positional.plan'], greed: ['vision.threats']
      }
      traits.push({
        id: 'selfReport', kind: 'risk', confidence: conf(top[1].length, 4),
        params: { reason: top[0], count: top[1].length, total: answers.length },
        examples: top[1].slice(-3).map((a) => ({ gameId: a.gameId, ply: a.ply })), trains: trains[top[0]]
      })
    }
  }

  const order = (t: Trait) => (t.confidence === 'high' ? 0 : 1)
  return {
    gamesUsed: parsed.length,
    timedGames: timed.length,
    traits: traits.sort((a, b) => order(a) - order(b)),
    strengths
  }
}

/** Extra planner weight (0..1) per competency from the learner's risky tendencies. */
export function traitNeeds(style: StyleProfile): Map<string, number> {
  const m = new Map<string, number>()
  for (const t of style.traits) {
    const w = t.confidence === 'high' ? 0.6 : 0.4
    for (const c of t.trains) m.set(c, Math.min(1, (m.get(c) ?? 0) + w))
  }
  return m
}
export interface GameNote {
  key: string
  params: Record<string, number | string>
}

/**
 * Plain observations about one assessment game: thinking time, the mistakes and what changed after
 * the first one. Only sentences backed by the game itself; nothing when the evidence is thin.
 */
export function gameNotes(game: GameRecord): GameNote[] {
  const p = readMoves(game)
  if (!p) return []
  const notes: GameNote[] = []
  const timedMoves = p.moves.filter((m) => m.sec !== undefined)
  const all = median(timedMoves.map((m) => m.sec!))
  if (all !== null && timedMoves.length >= 5) notes.push({ key: 'note.pace', params: { sec: r1(all) } })
  const serious = p.moves.filter((m) => m.serious)
  if (serious.length === 0) {
    notes.push({ key: 'note.clean', params: {} })
  } else if (p.medianSec !== null) {
    const errTimes = serious.flatMap((m) => (m.sec === undefined ? [] : [m.sec]))
    const errMed = median(errTimes)
    if (errMed !== null && errMed <= p.medianSec * 0.6) notes.push({ key: 'note.fastErrors', params: { count: errTimes.length, sec: r1(errMed), usual: r1(p.medianSec) } })
    else if (errMed !== null && errMed >= p.medianSec * 1.5) notes.push({ key: 'note.slowErrors', params: { count: errTimes.length, sec: r1(errMed), usual: r1(p.medianSec) } })
    const first = serious[0]!
    const after = median(p.moves.slice(first.index + 1, first.index + 4).flatMap((m) => (m.sec === undefined ? [] : [m.sec])))
    if (after !== null && p.moves.length - first.index > 3 && after <= p.medianSec * 0.6) {
      notes.push({ key: 'note.fasterAfter', params: { move: first.index + 1, sec: r1(after), usual: r1(p.medianSec) } })
    }
  }
  const peak = p.moves.reduce<Move | null>((best, m) => (m.before !== null && m.before >= 300 && (!best || m.before > best.before!) ? m : best), null)
  if (peak && game.learnerResult !== 'win') notes.push({ key: 'note.missedWin', params: { move: peak.index + 1, eval: r1(Math.min(peak.before!, 2000) / 100) } })
  const answers = (game.reflections ?? []).filter((r) => GAME_REFLECTIONS.includes(r.reason))
  if (answers.length >= 2) {
    const counts = new Map<GameReflection, number>()
    for (const a of answers) counts.set(a.reason, (counts.get(a.reason) ?? 0) + 1)
    const [reason, count] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]!
    if (count >= 2) notes.push({ key: 'note.reflection', params: { reason, count, total: answers.length } })
  }
  return notes
}

/** The learner's key mistakes in a game, for the questions after an assessment game (at most three, in game order). */
export function keyMistakes(game: GameRecord, max = 3, level?: number): AnalyzedError[] {
  const side = game.learnerSide
  // A question already answered stays; then what was within reach before what only an engine sees.
  const answered = new Set((game.reflections ?? []).map((r) => r.ply))
  const rank = (e: AnalyzedError) => (answered.has(e.ply) ? 0 : reachOf(e, level) === 'engine' ? 2 : 1)
  return (game.errors ?? [])
    .filter((e) => e.side === side && e.classification !== 'inaccuracy')
    .sort((a, b) => rank(a) - rank(b) || b.cpLoss - a.cpLoss || a.ply - b.ply)
    .slice(0, max)
    .sort((a, b) => a.ply - b.ply)
}
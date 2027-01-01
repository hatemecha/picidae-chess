import { winProbability } from './analysis'
import { applyUci, attackersOf, PIECE_VALUE } from './chessTools'
import { recencyWeights } from './profile'
import { punishment, reachOf, reachWeight } from './reach'
import type { AnalyzedError, GameRecord } from './types'

/**
 * Concrete things that keep going wrong in the learner's games, each with every position that shows
 * it. Pure and deterministic; thresholds are documented in docs/methodology.md.
 */

export type PatternId = 'mateAllowed' | 'mateMissed' | 'hangingPiece' | 'forkMissed' | 'freeCapture' | 'repeatedMove' | 'notConverted'

export interface PatternCase {
  gameId: string
  ply: number
}

export interface Pattern {
  /** Unique: the repeated move has one pattern per position. */
  key: string
  id: PatternId
  /** All the positions, newest game first. */
  cases: PatternCase[]
  games: number
  /** Win probability lost per game, weighted by recency and reach. Only used to rank. */
  cost: number
}

export const MIN_PATTERN_CASES = 3
export const MIN_PATTERN_GAMES = 3
/** The same bad move in the same position is telling from the second game on. */
export const MIN_REPEATED_GAMES = 2
/** Net points a capture must win to count as free. */
const FREE_CAPTURE = 2

const at = (g: GameRecord) => g.playedAt ?? g.importedAt
const loss = (e: AnalyzedError) => Math.max(0, winProbability(e.evalBefore) - winProbability(e.evalAfter))

/** Net points won by a capture, counting one recapture. */
function captureGain(fen: string, uci: string): number {
  const res = applyUci(fen, uci)
  if (!res?.move.captured) return 0
  const recaptured = attackersOf(res.fen, res.move.to, res.move.color === 'w' ? 'b' : 'w').length > 0
  return PIECE_VALUE[res.move.captured] - (recaptured ? PIECE_VALUE[res.move.piece] : 0)
}

// The facts of a position never change, and the profile is rebuilt often.
const kinds = new Map<string, PatternId | null>()

/** The one concrete thing that went wrong, or null. What ends the game comes first. */
export function errorPattern(e: AnalyzedError): PatternId | null {
  const key = e.fenBefore + '|' + e.playedUci + '|' + e.bestUci
  const known = kinds.get(key)
  if (known !== undefined) return known
  const themes = e.themeHints
  const punished = e.reach?.punished ?? punishment(e.fenBefore, e.playedUci)
  const kind: PatternId | null =
    punished === 'mate' || themes.includes('allowedMate')
      ? 'mateAllowed'
      : themes.some((x) => x === 'mate' || x === 'backRankMate' || x === 'missedMate')
        ? 'mateMissed'
        : punished === 'piece'
          ? 'hangingPiece'
          : themes.includes('fork')
            ? 'forkMissed'
            : captureGain(e.fenBefore, e.bestUci) >= FREE_CAPTURE
              ? 'freeCapture'
              : null
  kinds.set(key, kind)
  return kind
}

/** Same position whatever the move counters say. */
const positionKey = (e: AnalyzedError) => e.fenBefore.split(' ').slice(0, 4).join(' ') + '|' + e.playedUci

/**
 * Patterns in the learner's analysed games, the costliest first. `level` is the placement rating and
 * `stageStart` the start of the current stage (see buildProfile).
 */
export function findPatterns(games: GameRecord[], level?: number, stageStart?: number): Pattern[] {
  const chrono = games.filter((g) => g.analyzedAt && g.learnerSide).sort((a, b) => at(a) - at(b) || a.id.localeCompare(b.id))
  if (!chrono.length) return []
  const weights = recencyWeights(chrono, stageStart)
  const total = [...weights.values()].reduce((s, x) => s + x, 0)
  const found = new Map<string, Pattern & { ids: Set<string> }>()
  const add = (key: string, id: PatternId, g: GameRecord, e: AnalyzedError) => {
    const p = found.get(key) ?? { key, id, cases: [], games: 0, cost: 0, ids: new Set<string>() }
    p.cases.push({ gameId: g.id, ply: e.ply })
    p.ids.add(g.id)
    p.cost += (loss(e) * (weights.get(g.id) ?? 0) * reachWeight(e, level)) / total
    found.set(key, p)
  }
  for (const g of [...chrono].reverse()) {
    const errors = (g.errors ?? []).filter((e) => e.side === g.learnerSide && (e.classification !== 'inaccuracy' || e.missedWin))
    for (const e of errors) {
      const kind = errorPattern(e)
      if (kind) add(kind, kind, g, e)
      add('repeatedMove:' + positionKey(e), 'repeatedMove', g, e)
    }
    // One case per game: the move that threw away most of a winning position that was not won.
    if (g.learnerResult === 'loss' || g.learnerResult === 'draw') {
      const thrown = errors.filter((e) => e.missedWin).sort((a, b) => loss(b) - loss(a))[0]
      if (thrown) add('notConverted', 'notConverted', g, thrown)
    }
  }
  return [...found.values()]
    .map(({ ids, ...p }) => ({ ...p, games: ids.size }))
    .filter((p) => (p.id === 'repeatedMove' ? p.games >= MIN_REPEATED_GAMES : p.cases.length >= MIN_PATTERN_CASES && p.games >= MIN_PATTERN_GAMES))
    .sort((a, b) => b.cost - a.cost || a.key.localeCompare(b.key))
}

/** Which of a pattern's positions to train now: what was within reach first, then the newest. */
export function trainablePositions(pattern: Pattern, games: GameRecord[], level?: number, max = 10): PatternCase[] {
  const byId = new Map(games.map((g) => [g.id, g]))
  const engineOnly = (c: PatternCase) => {
    const e = byId.get(c.gameId)?.errors?.find((x) => x.ply === c.ply)
    return e && reachOf(e, level) === 'engine' ? 1 : 0
  }
  // The same position twice would be the same exercise twice.
  const cases = pattern.id === 'repeatedMove' ? pattern.cases.slice(0, 1) : pattern.cases
  return cases.map((c) => ({ c, last: engineOnly(c) })).sort((a, b) => a.last - b.last).slice(0, max).map((x) => x.c)
}

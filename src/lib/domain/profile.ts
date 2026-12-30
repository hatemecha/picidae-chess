import { COMPETENCIES, prerequisiteClosure } from './competencies'
import { chesscomToLichess } from './games'
import { round } from './mastery'
import type { AnalyzedError, GamePhase, GameRecord, LearnerState, Placement } from './types'

/**
 * Lichess-equivalent rating at which a club player usually handles each competency well enough
 * that Picidae should not introduce it from scratch. Heuristic, documented in docs/methodology.md;
 * game evidence still schedules any competency whose errors appear in the learner's games.
 */
export const TYPICAL_RATING: Record<string, number | null> = {
  'rules.movement': 600,
  'rules.check': 700,
  'vision.squares': 900,
  'tactics.mate-basic': 900,
  'opening.principles': 1200,
  'endgame.basics': 1200,
  'tactics.fork': 1200,
  'vision.threats': 1300,
  'tactics.pin': 1300,
  'tactics.backrank': 1300,
  'tactics.mate-patterns': 1400,
  'tactics.skewer': 1400,
  'tactics.discovered': 1500,
  'positional.activity': 1500,
  'tactics.deflection': 1600,
  'tactics.removing-defender': 1600,
  'calculation.candidates': 1600,
  'defense.prophylaxis': 1700,
  'defense.defend': 1700,
  'positional.pawns': 1700,
  'endgame.technique': 1700,
  'tactics.intermediate': 1800,
  'positional.weaknesses': 1800,
  'endgame.defense': 1800,
  'positional.plan': 1900,
  'clock.management': null
}

/** A competency is assumed when the placement rating is at least TYPICAL_RATING + this margin. */
export const PLACEMENT_MARGIN = 200
export const MIN_GAMES_FOR_PLACEMENT = 3
export const MIN_GAMES_FOR_NEEDS = 3

const SEVERITY_WEIGHT: Record<AnalyzedError['classification'], number> = { blunder: 3, mistake: 2, inaccuracy: 1 }

export interface RatingEstimate {
  /** Lichess-equivalent rating. */
  value: number
  /** Rating as reported by the source. */
  raw: number
  source: 'lichess' | 'chess.com'
  speed: string
  games: number
}

export interface NeedEvidence {
  competencyId: string
  /** 0..1, relative to the strongest need. */
  score: number
  /** Weighted errors per analysed game. */
  perGame: number
  errors: number
  games: number
  confidence: 'low' | 'medium' | 'high'
  /** Up to 3 example errors (game id + ply), most severe first. */
  examples: { gameId: string; ply: number }[]
  /** Additional signal that raised this need (time trouble, failed conversions…). */
  signals: string[]
}

export interface OpeningStat {
  key: string
  name: string
  eco?: string
  side: 'w' | 'b'
  games: number
  /** Points per game (win 1, draw 0.5). */
  score: number
  /** Average learner-POV evaluation after move 12, when evaluations exist. */
  avgEvalAfterOpening: number | null
  openingErrors: number
}

export interface Insight {
  key: string
  params: Record<string, string | number>
  /** Competency the insight points at (for "train this" links). */
  competencyId?: string
}

export interface PlayerProfile {
  gamesImported: number
  gamesAnalyzed: number
  learnerMoves: number
  rating?: RatingEstimate
  results: { win: number; draw: number; loss: number }
  /** Blunders + missed wins per analysed game. */
  severePerGame: number | null
  errorsPerGame: { blunder: number; mistake: number; inaccuracy: number } | null
  /** Weighted errors per analysed game by phase. */
  phase: Record<GamePhase, number>
  time: {
    gamesWithClock: number
    timeTroubleErrors: number
    hastyErrors: number
    timeoutLosses: number
    seriousErrorsWithClock: number
  }
  conversion: { winningGames: number; converted: number }
  defense: { losingGames: number; saved: number }
  openings: OpeningStat[]
  /** Chronological severe errors per game (most recent last). */
  trend: { at: number; severe: number; gameId: string }[]
  needs: NeedEvidence[]
  insights: Insight[]
}

function median(values: number[]): number {
  const v = [...values].sort((a, b) => a - b)
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid]! : Math.round((v[mid - 1]! + v[mid]!) / 2)
}

const SPEED_PREFERENCE = ['rapid', 'classical', 'blitz', 'bullet', 'correspondence']

/**
 * Rating used for placement: median of the learner's last 20 rated games in the most played
 * speed (rapid/classical preferred over blitz, blitz over bullet when counts are similar).
 */
export function estimateRating(games: GameRecord[]): RatingEstimate | undefined {
  const rated = games.filter((g) => g.learnerElo && g.rated !== false && (g.source === 'lichess' || g.source === 'chess.com'))
  if (rated.length < MIN_GAMES_FOR_PLACEMENT) return undefined
  const bySpeed = new Map<string, GameRecord[]>()
  for (const g of rated) {
    const key = (g.source === 'chess.com' ? 'chess.com:' : 'lichess:') + (g.speed ?? 'unknown')
    const arr = bySpeed.get(key) ?? []
    arr.push(g)
    bySpeed.set(key, arr)
  }
  const ranked = [...bySpeed.entries()]
    .filter(([, list]) => list.length >= MIN_GAMES_FOR_PLACEMENT)
    .map(([key, list]) => {
      const speed = key.split(':')[1]!
      const pref = SPEED_PREFERENCE.indexOf(speed)
      // Prefer slower speeds unless a faster one has at least twice as many games.
      return { key, list, speed, weight: list.length * (pref >= 0 ? 1 + (SPEED_PREFERENCE.length - pref) * 0.15 : 1) }
    })
    .sort((a, b) => b.weight - a.weight || a.key.localeCompare(b.key))
  const best = ranked[0]
  if (!best) return undefined
  const recent = [...best.list].sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0)).slice(0, 20)
  const raw = median(recent.map((g) => g.learnerElo!))
  const source = best.key.startsWith('chess.com') ? 'chess.com' : 'lichess'
  return {
    raw,
    value: source === 'chess.com' ? chesscomToLichess(raw) : raw,
    source,
    speed: best.speed,
    games: recent.length
  }
}

export function assumedForRating(rating: number): string[] {
  const set = new Set<string>()
  for (const c of COMPETENCIES) {
    const typical = TYPICAL_RATING[c.id]
    if (typical === null || typical === undefined) continue
    if (rating >= typical + PLACEMENT_MARGIN) {
      set.add(c.id)
      for (const p of prerequisiteClosure(c.id)) set.add(p)
    }
  }
  return [...set].sort()
}

export function placementFromGames(games: GameRecord[], now: number): Placement | undefined {
  const r = estimateRating(games)
  if (!r) return undefined
  return { rating: r.value, source: r.source, speed: r.speed, games: r.games, assumed: assumedForRating(r.value), at: now }
}

function learnerErrors(g: GameRecord): AnalyzedError[] {
  const all = g.errors ?? []
  return g.learnerSide ? all.filter((e) => e.side === g.learnerSide) : []
}

function learnerEval(g: GameRecord, ply: number): number | null {
  const v = g.evalSeries?.[ply]
  if (v === undefined || !g.learnerSide) return null
  return g.learnerSide === 'w' ? v : -v
}

/** Builds the learner profile from imported games. Pure and deterministic. */
export function buildProfile(games: GameRecord[]): PlayerProfile {
  // Training games may end on demand. Keep them out of real-game outcomes and trends.
  games = games.filter((g) => g.source !== 'assessment')
  const analyzed = games.filter((g) => g.analyzedAt && g.learnerSide)
  const results = { win: 0, draw: 0, loss: 0 }
  for (const g of games) if (g.learnerResult) results[g.learnerResult]++
  const profile: PlayerProfile = {
    gamesImported: games.length,
    gamesAnalyzed: analyzed.length,
    learnerMoves: analyzed.reduce((s, g) => s + (g.learnerMoves ?? 0), 0),
    results,
    severePerGame: null,
    errorsPerGame: null,
    phase: { opening: 0, middlegame: 0, endgame: 0 },
    time: { gamesWithClock: 0, timeTroubleErrors: 0, hastyErrors: 0, timeoutLosses: 0, seriousErrorsWithClock: 0 },
    conversion: { winningGames: 0, converted: 0 },
    defense: { losingGames: 0, saved: 0 },
    openings: [],
    trend: [],
    needs: [],
    insights: []
  }
  const rating = estimateRating(games)
  if (rating) profile.rating = rating
  for (const g of games) {
    if (g.learnerSide && g.learnerResult === 'loss' && g.termination === 'timeout') profile.time.timeoutLosses++
  }
  if (analyzed.length === 0) return profile

  const n = analyzed.length
  const counts = { blunder: 0, mistake: 0, inaccuracy: 0 }
  let severe = 0
  const raw = new Map<string, { weight: number; errors: number; games: Set<string>; examples: { gameId: string; ply: number; w: number }[]; signals: Set<string> }>()
  const bump = (comp: string, w: number, gameId: string, ply: number | null, signal?: string) => {
    const r = raw.get(comp) ?? { weight: 0, errors: 0, games: new Set<string>(), examples: [], signals: new Set<string>() }
    r.weight += w
    r.games.add(gameId)
    if (ply !== null) {
      r.errors++
      r.examples.push({ gameId, ply, w })
    }
    if (signal) r.signals.add(signal)
    raw.set(comp, r)
  }

  const openingMap = new Map<string, OpeningStat & { evalSum: number; evalCount: number; points: number }>()
  for (const g of analyzed) {
    const errs = learnerErrors(g)
    let gameSevere = 0
    const initial = g.clockInitialSec
    if (g.clockSeries) profile.time.gamesWithClock++
    for (const e of errs) {
      counts[e.classification]++
      if (e.classification === 'blunder' || e.missedWin) gameSevere++
      const w = SEVERITY_WEIGHT[e.classification] + (e.missedWin ? 1 : 0)
      profile.phase[e.phase] += w
      bump(e.competenceId, e.competenceConfidence === 'low' ? w * 0.5 : w, g.id, e.ply)
      const serious = e.classification !== 'inaccuracy'
      if (serious && e.clockLeftSec !== undefined) {
        profile.time.seriousErrorsWithClock++
        if (e.timeTrouble) {
          profile.time.timeTroubleErrors++
          bump('clock.management', w, g.id, null, 'timeTrouble')
        } else if (
          initial &&
          e.timeSpentSec !== undefined &&
          e.timeSpentSec <= Math.max(2, initial * 0.01) &&
          e.clockLeftSec > initial * 0.3
        ) {
          profile.time.hastyErrors++
          bump('vision.threats', 1, g.id, null, 'hasty')
          bump('clock.management', 0.5, g.id, null, 'hasty')
        }
      }
    }
    severe += gameSevere
    profile.trend.push({ at: g.playedAt ?? g.importedAt, severe: gameSevere, gameId: g.id })

    // Conversion and defence from the evaluation series (learner POV, ±300 cp thresholds).
    if (g.evalSeries && g.learnerResult) {
      const series = g.evalSeries.map((v) => (g.learnerSide === 'w' ? v : -v))
      const lateStart = Math.min(series.length - 1, 10)
      const late = series.slice(lateStart)
      if (late.some((v) => v >= 300)) {
        profile.conversion.winningGames++
        if (g.learnerResult === 'win') profile.conversion.converted++
        else bump('endgame.technique', 2, g.id, null, 'conversion')
      }
      if (late.some((v) => v <= -300)) {
        profile.defense.losingGames++
        if (g.learnerResult !== 'loss') profile.defense.saved++
      }
    }
    if (g.termination === 'timeout' && g.learnerResult === 'loss') bump('clock.management', 3, g.id, null, 'timeout')

    // Openings by name (or ECO) and side.
    const name = g.opening?.name ?? (g.opening?.eco ? 'ECO ' + g.opening.eco : undefined)
    if (name && g.learnerSide) {
      const family = name.split(':')[0]!.trim()
      const key = g.learnerSide + '|' + family
      const st =
        openingMap.get(key) ??
        { key, name: family, ...(g.opening?.eco ? { eco: g.opening.eco } : {}), side: g.learnerSide, games: 0, score: 0, avgEvalAfterOpening: null, openingErrors: 0, evalSum: 0, evalCount: 0, points: 0 }
      st.games++
      st.points += g.learnerResult === 'win' ? 1 : g.learnerResult === 'draw' ? 0.5 : 0
      const ev = learnerEval(g, 24)
      if (ev !== null) {
        st.evalSum += Math.max(-600, Math.min(600, ev))
        st.evalCount++
      }
      st.openingErrors += errs.filter((e) => e.phase === 'opening' && e.classification !== 'inaccuracy').length
      openingMap.set(key, st)
    }
  }
  profile.severePerGame = round(severe / n, 2)
  profile.errorsPerGame = { blunder: round(counts.blunder / n, 2), mistake: round(counts.mistake / n, 2), inaccuracy: round(counts.inaccuracy / n, 2) }
  for (const k of Object.keys(profile.phase) as GamePhase[]) profile.phase[k] = round(profile.phase[k] / n, 2)
  profile.trend.sort((a, b) => a.at - b.at)
  profile.trend = profile.trend.slice(-40)

  profile.openings = [...openingMap.values()]
    .map(({ evalSum, evalCount, points, ...o }) => ({
      ...o,
      score: round(points / o.games, 2),
      avgEvalAfterOpening: evalCount > 0 ? Math.round(evalSum / evalCount) : null
    }))
    .sort((a, b) => b.games - a.games || a.key.localeCompare(b.key))
    .slice(0, 8)
  // Openings that repeatedly leave the learner worse feed the opening need.
  for (const o of profile.openings) {
    if (o.games >= 3 && o.avgEvalAfterOpening !== null && o.avgEvalAfterOpening <= -80) {
      bump('opening.principles', o.games * 0.5, 'opening:' + o.key, null, 'openingEval')
    }
  }

  if (n >= MIN_GAMES_FOR_NEEDS) {
    const rows = [...raw.entries()].map(([competencyId, r]) => ({ competencyId, perGame: r.weight / n, r }))
    const max = Math.max(...rows.map((x) => x.perGame), 0)
    profile.needs = rows
      .filter((x) => x.perGame > 0)
      .map(({ competencyId, perGame, r }) => {
        const games = r.games.size
        const confidence: NeedEvidence['confidence'] = games >= 4 && n >= 10 ? 'high' : games >= 2 ? 'medium' : 'low'
        return {
          competencyId,
          score: round(max > 0 ? perGame / max : 0, 3),
          perGame: round(perGame, 2),
          errors: r.errors,
          games,
          confidence,
          examples: [...r.examples].sort((a, b) => b.w - a.w || a.ply - b.ply).slice(0, 3).map(({ gameId, ply }) => ({ gameId, ply })),
          signals: [...r.signals].sort()
        }
      })
      .sort((a, b) => b.score - a.score || b.games - a.games || a.competencyId.localeCompare(b.competencyId))
  }
  profile.insights = buildInsights(profile)
  return profile
}

/** Deterministic, actionable observations ordered by how much they should change training. */
export function buildInsights(p: PlayerProfile): Insight[] {
  const out: Insight[] = []
  if (p.gamesAnalyzed < MIN_GAMES_FOR_NEEDS) return out
  const top = p.needs[0]
  if (top) out.push({ key: 'insight.topNeed', params: { competency: top.competencyId, games: top.games, total: p.gamesAnalyzed }, competencyId: top.competencyId })
  if (p.time.hastyErrors >= 2 && p.time.seriousErrorsWithClock > 0) {
    out.push({ key: 'insight.hasty', params: { count: p.time.hastyErrors, total: p.time.seriousErrorsWithClock }, competencyId: 'vision.threats' })
  }
  if (p.time.timeTroubleErrors >= 2 && p.time.seriousErrorsWithClock > 0) {
    const pct = Math.round((p.time.timeTroubleErrors / p.time.seriousErrorsWithClock) * 100)
    if (pct >= 25) out.push({ key: 'insight.timeTrouble', params: { pct }, competencyId: 'clock.management' })
  }
  if (p.time.timeoutLosses >= 2) out.push({ key: 'insight.timeouts', params: { count: p.time.timeoutLosses }, competencyId: 'clock.management' })
  if (p.conversion.winningGames >= 3) {
    const missed = p.conversion.winningGames - p.conversion.converted
    if (missed / p.conversion.winningGames >= 0.3) {
      out.push({ key: 'insight.conversion', params: { converted: p.conversion.converted, total: p.conversion.winningGames }, competencyId: 'endgame.technique' })
    }
  }
  const phases = Object.entries(p.phase).sort((a, b) => b[1] - a[1])
  const totalPhase = phases.reduce((s, [, v]) => s + v, 0)
  if (totalPhase > 0 && phases[0]![1] / totalPhase >= 0.5) {
    out.push({ key: 'insight.phase', params: { phase: phases[0]![0], pct: Math.round((phases[0]![1] / totalPhase) * 100), count: phases[0]![1], total: totalPhase } })
  }
  const badOpening = p.openings.find((o) => o.games >= 3 && o.avgEvalAfterOpening !== null && o.avgEvalAfterOpening <= -80)
  if (badOpening) {
    out.push({ key: 'insight.opening', params: { name: badOpening.name, side: badOpening.side, eval: badOpening.avgEvalAfterOpening!, games: badOpening.games }, competencyId: 'opening.principles' })
  }
  return out
}

/** Normalised game needs (0..1) for the planner, ignoring low-confidence single-game signals. */
export function needWeights(p: PlayerProfile): Map<string, number> {
  // Renormalise over competencies that can be trained with exercises, so a dominant
  // game-only need (clock management) does not shrink every trainable need below the focus threshold.
  const trainable = new Set(COMPETENCIES.filter((c) => !c.gameEvidenceOnly).map((c) => c.id))
  const usable = p.needs.filter((n) => n.confidence !== 'low' && trainable.has(n.competencyId))
  const max = Math.max(0, ...usable.map((n) => n.perGame))
  const m = new Map<string, number>()
  if (max <= 0) return m
  for (const need of usable) m.set(need.competencyId, round(need.perGame / max, 3))
  return m
}

export function profileFromState(state: LearnerState): PlayerProfile {
  return buildProfile(state.games)
}

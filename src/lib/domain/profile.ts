import { COMPETENCIES, prerequisiteClosure } from './competencies'
import { chesscomToLichess } from './games'
import { round } from './mastery'
import { reachWeight } from './reach'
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
  /** Before/now comparison when there are enough analysed games. */
  evolution?: Evolution
  /** First game of the current stage when the games show a clear change of level. */
  stageStart?: number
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

/**
 * Recency: newer games count more. Weight halves every RECENCY_HALF_LIFE_GAMES games and every
 * RECENCY_HALF_LIFE_DAYS days before the newest game (not before today, so a break does not erase
 * the history). Games from before a detected change of level count BEFORE_STAGE_WEIGHT as much.
 */
export const RECENCY_HALF_LIFE_GAMES = 10
export const RECENCY_HALF_LIFE_DAYS = 120
export const BEFORE_STAGE_WEIGHT = 0.25
export const MIN_GAMES_PER_STAGE = 5
export const MIN_GAMES_FOR_EVOLUTION = 10
/** Weighted errors per game (blunder 3, mistake 2, inaccuracy 1) that make a competency count as frequent in a stage. */
export const FREQUENT_RATE = 0.4

export interface StageStats {
  from: number
  to: number
  games: number
  /** Blunders + missed wins per game. */
  severePerGame: number
  /** Median reported rating of the stage, when the games carry it. */
  rating: number | null
}

export interface Evolution {
  /** True when the games show a clear change of level; false when the history is only split in halves to compare. */
  detected: boolean
  /** Date of the first game of the current stage. */
  splitAt: number
  before: StageStats
  now: StageStats
  /** Frequent before and almost gone now. */
  fixed: string[]
  /** Frequent in both stages. */
  persistent: string[]
  /** Frequent now and rare before. */
  emerging: string[]
  /** Change in severe errors per game (now − before) with its 95 % interval. */
  change: ChangeInterval
}

export interface ChangeInterval {
  diff: number
  low: number
  high: number
  /** False when the interval includes zero: the change cannot be told apart from chance yet. */
  clear: boolean
}

function gameAt(g: GameRecord): number {
  return g.playedAt ?? g.importedAt
}

function errorScore(g: GameRecord): number {
  return learnerErrors(g).reduce((s, e) => s + SEVERITY_WEIGHT[e.classification] + (e.missedWin ? 1 : 0), 0)
}

function severeCount(g: GameRecord): number {
  return learnerErrors(g).filter((e) => e.classification === 'blunder' || e.missedWin).length
}

function mean(v: number[]): number {
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0
}

/**
 * Change point in the chronological error score: the split (at least MIN_GAMES_PER_STAGE games on
 * each side) with the largest two-sample t statistic. It counts as a change of level when t ≥ 2.5
 * and the means differ by at least 30 %.
 */
export function findStageSplit(chrono: GameRecord[]): { index: number; detected: boolean } | null {
  const n = chrono.length
  if (n < MIN_GAMES_FOR_EVOLUTION) return null
  const v = chrono.map(errorScore)
  let best = { index: Math.floor(n / 2), t: 0, rel: 0 }
  for (let k = MIN_GAMES_PER_STAGE; k <= n - MIN_GAMES_PER_STAGE; k++) {
    const a = v.slice(0, k)
    const b = v.slice(k)
    const ma = mean(a)
    const mb = mean(b)
    const ss = a.reduce((s, x) => s + (x - ma) ** 2, 0) + b.reduce((s, x) => s + (x - mb) ** 2, 0)
    const se = Math.sqrt((ss / (n - 2)) * (1 / a.length + 1 / b.length))
    const diff = Math.abs(ma - mb)
    const t = se > 0 ? diff / se : diff > 0 ? Infinity : 0
    if (t > best.t) best = { index: k, t, rel: diff / Math.max(ma, mb, 0.0001) }
  }
  // Without a clear change, compare the older and the newer half (the best cut would exaggerate noise).
  return best.t >= 2.5 && best.rel >= 0.3 ? { index: best.index, detected: true } : { index: Math.floor(n / 2), detected: false }
}

/** Small seeded generator (mulberry32), so the same games always give the same interval. */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let x = Math.imul(a ^ (a >>> 15), 1 | a)
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296
  }
}

const RESAMPLES = 2000

/** 95 % bootstrap interval of mean(now) − mean(before), resampling whole games. */
export function changeInterval(before: number[], now: number[], seed = 20260101): ChangeInterval {
  const random = seeded(seed)
  const resampled = (v: number[]) => {
    let sum = 0
    for (let i = 0; i < v.length; i++) sum += v[Math.floor(random() * v.length)]!
    return sum / v.length
  }
  const diffs = Array.from({ length: RESAMPLES }, () => resampled(now) - resampled(before)).sort((a, b) => a - b)
  const low = diffs[Math.floor(RESAMPLES * 0.025)]!
  const high = diffs[Math.ceil(RESAMPLES * 0.975) - 1]!
  return { diff: round(mean(now) - mean(before), 2), low: round(low, 2), high: round(high, 2), clear: low > 0 || high < 0 }
}

function stageStats(games: GameRecord[]): StageStats {
  const elos = games.flatMap((g) => (g.learnerElo ? [g.learnerElo] : []))
  return {
    from: gameAt(games[0]!),
    to: gameAt(games[games.length - 1]!),
    games: games.length,
    severePerGame: round(mean(games.map(severeCount)), 2),
    rating: elos.length >= 3 ? median(elos) : null
  }
}

function competencyRates(games: GameRecord[]): Map<string, { rate: number; games: number }> {
  const m = new Map<string, { sum: number; games: Set<string> }>()
  for (const g of games) {
    for (const e of learnerErrors(g)) {
      const r = m.get(e.competenceId) ?? { sum: 0, games: new Set<string>() }
      const w = SEVERITY_WEIGHT[e.classification] + (e.missedWin ? 1 : 0)
      r.sum += e.competenceConfidence === 'low' ? w * 0.5 : w
      r.games.add(g.id)
      m.set(e.competenceId, r)
    }
  }
  return new Map([...m].map(([id, r]) => [id, { rate: r.sum / games.length, games: r.games.size }]))
}

/** Compares the stage before the change (or the older half) with the current one. */
export function buildEvolution(chrono: GameRecord[]): Evolution | undefined {
  const split = findStageSplit(chrono)
  if (!split) return undefined
  const before = chrono.slice(0, split.index)
  const now = chrono.slice(split.index)
  const rb = competencyRates(before)
  const rn = competencyRates(now)
  const fixed: string[] = []
  const persistent: string[] = []
  const emerging: string[] = []
  for (const id of new Set([...rb.keys(), ...rn.keys()])) {
    const b = rb.get(id) ?? { rate: 0, games: 0 }
    const n = rn.get(id) ?? { rate: 0, games: 0 }
    if (b.rate >= FREQUENT_RATE && b.games >= 3 && n.rate <= b.rate * 0.35) fixed.push(id)
    else if (b.rate >= FREQUENT_RATE && n.rate >= FREQUENT_RATE && n.rate >= b.rate * 0.6) persistent.push(id)
    else if (n.rate >= FREQUENT_RATE && n.games >= 2 && b.rate <= n.rate * 0.35) emerging.push(id)
  }
  const byRate = (r: Map<string, { rate: number }>) => (x: string, y: string) => (r.get(y)?.rate ?? 0) - (r.get(x)?.rate ?? 0) || x.localeCompare(y)
  return {
    detected: split.detected,
    splitAt: gameAt(now[0]!),
    before: stageStats(before),
    now: stageStats(now),
    fixed: fixed.sort(byRate(rb)),
    persistent: persistent.sort(byRate(rn)),
    emerging: emerging.sort(byRate(rn)),
    change: changeInterval(before.map(severeCount), now.map(severeCount))
  }
}

/** Recency weight per analysed game id (see RECENCY_HALF_LIFE_*). */
export function recencyWeights(chrono: GameRecord[], stageStart?: number): Map<string, number> {
  const weights = new Map<string, number>()
  const newest = chrono.length ? gameAt(chrono[chrono.length - 1]!) : 0
  chrono.forEach((g, i) => {
    const rank = chrono.length - 1 - i
    const days = Math.max(0, newest - gameAt(g)) / 86_400_000
    const stage = stageStart !== undefined && gameAt(g) < stageStart ? BEFORE_STAGE_WEIGHT : 1
    weights.set(g.id, 0.5 ** (rank / RECENCY_HALF_LIFE_GAMES) * 0.5 ** (days / RECENCY_HALF_LIFE_DAYS) * stage)
  })
  return weights
}

/**
 * Builds the learner profile from imported games. Pure and deterministic. `level` is the placement rating:
 * mistakes that probably only an engine avoids at that level hardly count as needs.
 */
export function buildProfile(games: GameRecord[], level?: number): PlayerProfile {
  // Training games may end on demand. Keep them out of real-game outcomes and trends.
  games = games.filter((g) => g.source !== 'assessment')
  const analyzed = games.filter((g) => g.analyzedAt && g.learnerSide).sort((a, b) => gameAt(a) - gameAt(b) || a.id.localeCompare(b.id))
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
  if (analyzed.length === 0) {
    for (const g of games) if (g.learnerSide && g.learnerResult === 'loss' && g.termination === 'timeout') profile.time.timeoutLosses++
    return profile
  }

  const evolution = buildEvolution(analyzed)
  if (evolution) profile.evolution = evolution
  const stageStart = evolution?.detected ? evolution.splitAt : undefined
  if (stageStart !== undefined) profile.stageStart = stageStart
  /** Counts quoted in sentences (time, conversion) describe the current stage only. */
  const current = (g: GameRecord) => stageStart === undefined || gameAt(g) >= stageStart
  for (const g of games) {
    if (current(g) && g.learnerSide && g.learnerResult === 'loss' && g.termination === 'timeout') profile.time.timeoutLosses++
  }
  const weights = recencyWeights(analyzed, stageStart)
  const W = [...weights.values()].reduce((s, x) => s + x, 0)
  const n = analyzed.length

  const counts = { blunder: 0, mistake: 0, inaccuracy: 0 }
  let severe = 0
  const raw = new Map<string, { weight: number; errors: number; games: Map<string, number>; examples: { gameId: string; ply: number; w: number }[]; signals: Set<string> }>()
  const bump = (comp: string, w: number, gameId: string, gw: number, ply: number | null, signal?: string) => {
    const r = raw.get(comp) ?? { weight: 0, errors: 0, games: new Map<string, number>(), examples: [], signals: new Set<string>() }
    r.weight += w * gw
    r.games.set(gameId, gw)
    if (ply !== null) {
      r.errors++
      r.examples.push({ gameId, ply, w: w * gw })
    }
    if (signal) r.signals.add(signal)
    raw.set(comp, r)
  }

  const openingMap = new Map<string, OpeningStat & { evalSum: number; evalCount: number; points: number }>()
  for (const g of analyzed) {
    const gw = weights.get(g.id) ?? 0
    const isCurrent = current(g)
    const errs = learnerErrors(g)
    let gameSevere = 0
    const initial = g.clockInitialSec
    if (g.clockSeries && isCurrent) profile.time.gamesWithClock++
    for (const e of errs) {
      counts[e.classification] += gw
      if (e.classification === 'blunder' || e.missedWin) gameSevere++
      const w = SEVERITY_WEIGHT[e.classification] + (e.missedWin ? 1 : 0)
      profile.phase[e.phase] += w * gw
      bump(e.competenceId, (e.competenceConfidence === 'low' ? w * 0.5 : w) * reachWeight(e, level), g.id, gw, e.ply)
      const serious = e.classification !== 'inaccuracy'
      if (serious && e.clockLeftSec !== undefined) {
        if (isCurrent) profile.time.seriousErrorsWithClock++
        if (e.timeTrouble) {
          if (isCurrent) profile.time.timeTroubleErrors++
          bump('clock.management', w, g.id, gw, null, 'timeTrouble')
        } else if (
          initial &&
          e.timeSpentSec !== undefined &&
          e.timeSpentSec <= Math.max(2, initial * 0.01) &&
          e.clockLeftSec > initial * 0.3
        ) {
          if (isCurrent) profile.time.hastyErrors++
          bump('vision.threats', 1, g.id, gw, null, 'hasty')
          bump('clock.management', 0.5, g.id, gw, null, 'hasty')
        }
      }
    }
    severe += gameSevere * gw
    profile.trend.push({ at: gameAt(g), severe: gameSevere, gameId: g.id })

    // Conversion and defence from the evaluation series (learner POV, ±300 cp thresholds).
    if (g.evalSeries && g.learnerResult) {
      const series = g.evalSeries.map((v) => (g.learnerSide === 'w' ? v : -v))
      const lateStart = Math.min(series.length - 1, 10)
      const late = series.slice(lateStart)
      if (late.some((v) => v >= 300)) {
        if (isCurrent) profile.conversion.winningGames++
        if (g.learnerResult === 'win') {
          if (isCurrent) profile.conversion.converted++
        } else bump('endgame.technique', 2, g.id, gw, null, 'conversion')
      }
      if (late.some((v) => v <= -300) && isCurrent) {
        profile.defense.losingGames++
        if (g.learnerResult !== 'loss') profile.defense.saved++
      }
    }
    if (g.termination === 'timeout' && g.learnerResult === 'loss') bump('clock.management', 3, g.id, gw, null, 'timeout')

    // Openings by name (or ECO) and side, in the current stage.
    const name = g.opening?.name ?? (g.opening?.eco ? 'ECO ' + g.opening.eco : undefined)
    if (name && g.learnerSide && isCurrent) {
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
  profile.severePerGame = round(severe / W, 2)
  profile.errorsPerGame = { blunder: round(counts.blunder / W, 2), mistake: round(counts.mistake / W, 2), inaccuracy: round(counts.inaccuracy / W, 2) }
  for (const k of Object.keys(profile.phase) as GamePhase[]) profile.phase[k] = round(profile.phase[k] / W, 2)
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
      bump('opening.principles', o.games * 0.5, 'opening:' + o.key, 1, null, 'openingEval')
    }
  }

  if (n >= MIN_GAMES_FOR_NEEDS) {
    // A competency the learner already fixed is history, not a need.
    const fixed = new Set(evolution?.fixed ?? [])
    const rows = [...raw.entries()].filter(([id]) => !fixed.has(id)).map(([competencyId, r]) => ({ competencyId, perGame: r.weight / W, r }))
    const max = Math.max(...rows.map((x) => x.perGame), 0)
    profile.needs = rows
      .filter((x) => x.perGame > 0)
      .map(({ competencyId, perGame, r }) => {
        const games = [...r.games.keys()].filter((id) => !id.startsWith('opening:')).length
        // Effective number of games, so old games alone cannot make a need look certain.
        const effective = [...r.games.values()].reduce((s, x) => s + x, 0)
        const confidence: NeedEvidence['confidence'] = effective >= 3 && W >= 6 ? 'high' : effective >= 1.2 ? 'medium' : 'low'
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
  const evo = p.evolution
  if (evo?.detected) {
    const better = evo.now.severePerGame < evo.before.severePerGame
    out.push({ key: better ? 'insight.stageBetter' : 'insight.stageWorse', params: { date: evo.splitAt, before: evo.before.severePerGame, now: evo.now.severePerGame, games: evo.now.games } })
  }
  if (evo && evo.fixed.length > 0) out.push({ key: 'insight.fixed', params: { competency: evo.fixed[0]!, count: evo.fixed.length }, competencyId: evo.fixed[0]! })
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
    out.push({ key: 'insight.phase', params: { phase: phases[0]![0], pct: Math.round((phases[0]![1] / totalPhase) * 100) } })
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
  return buildProfile(state.games, state.placement?.rating)
}

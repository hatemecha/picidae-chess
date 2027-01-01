import { Chess } from 'chess.js'
import { openingNameFromEcoUrl, parsePgnHeaders } from './games'
import { normalizeCoachPlan } from './coachPlan'
import { COMPETENCIES } from './competencies'

const COMPETENCY_IDS: ReadonlySet<string> = new Set(COMPETENCIES.map((c) => c.id))
import { STATE_VERSION, createCompetencyState, createEmptyState, defaultSettings } from './mastery'
import { SPEEDS } from './types'
import type { ActiveSessionState, CompetencyState, ItemEvidence, LearnerState, Placement, Settings, SyncState } from './types'

export const CURRENT_VERSION = STATE_VERSION

function num(v: unknown, fallback: number, min = -Infinity, max = Infinity): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback
}

function username(v: unknown): string | undefined {
  return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/.test(v.trim()) ? v.trim() : undefined
}

/** Games imported from Chess.com before opening names were read from their ECOUrl header. */
function withOpeningName(g: LearnerState['games'][number]): LearnerState['games'][number] {
  if (!isObject(g) || g.source !== 'chess.com' || g.opening?.name || typeof g.pgn !== 'string') return g
  const name = openingNameFromEcoUrl(parsePgnHeaders(g.pgn).ECOUrl)
  return name ? { ...g, opening: { ...g.opening, name } } : g
}

function normalizeSettings(raw: unknown): Settings {
  const d = defaultSettings()
  const s = isObject(raw) ? raw : {}
  const acc = isObject(s.accounts) ? s.accounts : {}
  const lichess = username(acc.lichess)
  const chesscom = username(acc.chesscom)
  const speeds = SPEEDS.filter((x) => Array.isArray(s.speeds) && s.speeds.includes(x))
  return {
    lang: s.lang === 'en' ? 'en' : 'es',
    theme: s.theme === 'light' || s.theme === 'system' ? s.theme : 'dark',
    defaultMinutes: Math.round(num(s.defaultMinutes, d.defaultMinutes, 1, 120)),
    noPressure: bool(s.noPressure, d.noPressure),
    showCoordinates: bool(s.showCoordinates, d.showCoordinates),
    woodpeckerKnights: bool(s.woodpeckerKnights, d.woodpeckerKnights),
    reducedMotion: bool(s.reducedMotion, d.reducedMotion),
    engineDepth: Math.round(num(s.engineDepth, d.engineDepth, 6, 18)),
    sound: bool(s.sound, d.sound),
    accounts: { ...(lichess ? { lichess } : {}), ...(chesscom ? { chesscom } : {}) },
    autoSync: bool(s.autoSync, d.autoSync),
    speeds: speeds.length ? speeds : d.speeds,
    syncGames: Math.round(num(s.syncGames, d.syncGames, 10, 300)),
    bulkDepth: Math.round(num(s.bulkDepth, d.bulkDepth, 6, 18)),
    ...(normalizeCoach(s.coach) ? { coach: normalizeCoach(s.coach)! } : {})
  }
}

function normalizeCoach(raw: unknown): Settings['coach'] {
  if (!isObject(raw) || !['manual', 'opencodeGo', 'opencode', 'anthropic', 'openai'].includes(raw.provider as string)) return undefined
  const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
  const baseUrl = str(raw.baseUrl, 300)
  return {
    provider: raw.provider as NonNullable<Settings['coach']>['provider'],
    apiKey: str(raw.apiKey, 500),
    model: str(raw.model, 120),
    baseUrl: /^https:\/\//.test(baseUrl) ? baseUrl : '',
    ...(raw.auto === false ? { auto: false } : {})
  }
}

function normalizePlacement(raw: unknown): Placement | undefined {
  if (!isObject(raw)) return undefined
  if (typeof raw.rating !== 'number' || !Array.isArray(raw.assumed)) return undefined
  const source = raw.source === 'chess.com' || raw.source === 'diagnostic' ? raw.source : 'lichess'
  return {
    rating: num(raw.rating, 1500, 0, 3500),
    source,
    ...(typeof raw.speed === 'string' ? { speed: raw.speed } : {}),
    games: Math.round(num(raw.games, 0, 0)),
    assumed: raw.assumed.filter((x): x is string => typeof x === 'string'),
    at: num(raw.at, 0)
  }
}

function normalizeSync(raw: unknown): SyncState {
  if (!isObject(raw)) return {}
  const out: SyncState = {}
  if (typeof raw.lichessLastGameAt === 'number') out.lichessLastGameAt = raw.lichessLastGameAt
  if (typeof raw.chesscomLastGameAt === 'number') out.chesscomLastGameAt = raw.chesscomLastGameAt
  if (typeof raw.lastSyncAt === 'number') out.lastSyncAt = raw.lastSyncAt
  if (typeof raw.lastError === 'string') out.lastError = raw.lastError
  return out
}

function validActiveSession(raw: unknown, now: number): ActiveSessionState | undefined {
  if (!isObject(raw) || !isObject(raw.plan) || !Array.isArray(raw.plan.blocks)) return undefined
  const blocksOk = raw.plan.blocks.every(
    (b) => isObject(b) && Array.isArray(b.items) && b.items.every((i) => isObject(i) && typeof i.exerciseId === 'string')
  )
  if (!blocksOk) return undefined
  return {
    ...(raw as unknown as ActiveSessionState),
    cursor: Math.round(num(raw.cursor, 0, 0)),
    attempts: Array.isArray(raw.attempts) ? (raw.attempts as ActiveSessionState['attempts']) : [],
    startedAt: num(raw.startedAt, now),
    itemStartedAt: num(raw.itemStartedAt, now),
    completed: bool(raw.completed, false)
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function normalizeEvidence(raw: unknown, itemId: string): ItemEvidence {
  const e = isObject(raw) ? raw : {}
  return {
    itemId,
    seen: typeof e.seen === 'number' ? e.seen : 0,
    firstTryNoHelp: typeof e.firstTryNoHelp === 'number' ? e.firstTryNoHelp : 0,
    novelFirstTryNoHelp: typeof e.novelFirstTryNoHelp === 'number' ? e.novelFirstTryNoHelp : 0,
    noHelpBands: Array.isArray(e.noHelpBands) ? e.noHelpBands.filter((x): x is number => typeof x === 'number') : [],
    novelNoHelpBands: Array.isArray(e.novelNoHelpBands)
      ? e.novelNoHelpBands.filter((x): x is number => typeof x === 'number')
      : [],
    bestDelayedSuccessDays: typeof e.bestDelayedSuccessDays === 'number' ? e.bestDelayedSuccessDays : 0,
    lastOutcome: typeof e.lastOutcome === 'number' ? e.lastOutcome : 0,
    lastAt: typeof e.lastAt === 'number' ? e.lastAt : 0,
    lastUsedHint: typeof e.lastUsedHint === 'boolean' ? e.lastUsedHint : false,
    lastMode: typeof e.lastMode === 'string' ? (e.lastMode as ItemEvidence['lastMode']) : 'pattern',
    lastBand: typeof e.lastBand === 'number' ? e.lastBand : 1
  }
}

function normalizeCompetency(id: string, raw: unknown): CompetencyState {
  const base = createCompetencyState(id)
  if (!isObject(raw)) return base
  const itemsRaw = isObject(raw.items) ? raw.items : {}
  const items: Record<string, ItemEvidence> = {}
  for (const [itemId, ev] of Object.entries(itemsRaw)) items[itemId] = normalizeEvidence(ev, itemId)
  return {
    ...base,
    ...raw,
    id,
    ability: num(raw.ability, base.ability, -3, 3),
    uncertainty: num(raw.uncertainty, base.uncertainty, 0.25, 1.4),
    attempts: Math.round(num(raw.attempts, 0, 0)),
    successes: Math.round(num(raw.successes, 0, 0)),
    accuracy: num(raw.accuracy, 0, 0, 1),
    avgTimeSec: num(raw.avgTimeSec, 0, 0),
    retention: isObject(raw.retention) ? { checks: Number(raw.retention.checks) || 0, passed: Number(raw.retention.passed) || 0 } : base.retention,
    gameEvidence: isObject(raw.gameEvidence)
      ? { positive: Number(raw.gameEvidence.positive) || 0, negative: Number(raw.gameEvidence.negative) || 0 }
      : base.gameEvidence,
    items,
    stage: ['unseen', 'practicing', 'learned', 'consolidated'].includes(raw.stage as string)
      ? (raw.stage as CompetencyState['stage'])
      : 'unseen',
    recentOutcomes: Array.isArray(raw.recentOutcomes) ? raw.recentOutcomes.filter((x): x is number => typeof x === 'number') : [],
    stageHistory: Array.isArray(raw.stageHistory) ? raw.stageHistory : []
  }
}

/** Migrates v1 (pre-release) data to v2. v1 lacked retention timestamps, item evidence bands and woodpecker state. */
function migrateV1toV2(raw: Record<string, unknown>): Record<string, unknown> {
  const compsRaw = isObject(raw.competencies) ? raw.competencies : {}
  const competencies: Record<string, CompetencyState> = {}
  for (const [id, c] of Object.entries(compsRaw)) competencies[id] = normalizeCompetency(id, c)
  return {
    ...raw,
    version: 2,
    competencies,
    woodpecker: isObject(raw.woodpecker) ? raw.woodpecker : {},
    personalExercises: Array.isArray(raw.personalExercises) ? raw.personalExercises : [],
    cards: isObject(raw.cards) ? raw.cards : {},
    exerciseStats: isObject(raw.exerciseStats) ? raw.exerciseStats : {},
    history: Array.isArray(raw.history) ? raw.history : [],
    games: Array.isArray(raw.games) ? raw.games : []
  }
}

/**
 * Accepts any stored JSON and returns a valid current-version state.
 * Throws if the data comes from a newer schema version.
 */
export function migrateLearnerState(raw: unknown, now: number): LearnerState {
  if (!isObject(raw)) return createEmptyState(now)
  const version = typeof raw.version === 'number' ? raw.version : 1
  if (version > CURRENT_VERSION) {
    throw new Error('Stored data is from a newer version (' + version + ' > ' + CURRENT_VERSION + ')')
  }
  let data: Record<string, unknown> = raw
  if (version < 2) data = migrateV1toV2(data)
  const empty = createEmptyState(now)
  const settings: Settings = normalizeSettings(data.settings)
  const competencies: Record<string, CompetencyState> = {}
  if (isObject(data.competencies)) {
    for (const [id, c] of Object.entries(data.competencies)) competencies[id] = normalizeCompetency(id, c)
  }
  const state: LearnerState = {
    version: CURRENT_VERSION,
    createdAt: typeof data.createdAt === 'number' ? data.createdAt : now,
    settings,
    sync: normalizeSync(data.sync),
    competencies,
    cards: isObject(data.cards) ? (data.cards as LearnerState['cards']) : {},
    exerciseStats: isObject(data.exerciseStats) ? (data.exerciseStats as LearnerState['exerciseStats']) : {},
    woodpecker: isObject(data.woodpecker) ? (data.woodpecker as LearnerState['woodpecker']) : {},
    history: Array.isArray(data.history) ? (data.history as LearnerState['history']) : [],
    games: Array.isArray(data.games) ? (data.games as LearnerState['games']).map(withOpeningName) : [],
    personalExercises: Array.isArray(data.personalExercises)
      ? (data.personalExercises as LearnerState['personalExercises'])
      : []
  }
  if (isObject(data.diagnostic)) {
    const missed = data.diagnostic.missedIds
    state.diagnostic = {
      ...(data.diagnostic as unknown as NonNullable<LearnerState['diagnostic']>),
      missedIds: Array.isArray(missed) ? missed.filter((id): id is string => typeof id === 'string') : []
    }
  }
  const draft = data.assessment
  if (isObject(draft) && typeof draft.pgn === 'string' && draft.pgn && (draft.side === 'w' || draft.side === 'b') && Array.isArray(draft.seconds)) {
    const game = new Chess()
    game.loadPgn(draft.pgn)
    const count = game.history({ verbose: true }).filter((m) => m.color === draft.side).length
    if (count === draft.seconds.length && draft.seconds.every((n) => Number.isFinite(n) && n >= 0)) {
      state.assessment = { pgn: draft.pgn, side: draft.side, seconds: draft.seconds, pendingMs: num(draft.pendingMs, 0, 0), startedAt: num(draft.startedAt, now) }
    }
  }
  const active = validActiveSession(data.activeSession, now)
  if (active) state.activeSession = active
  const placement = normalizePlacement(data.placement)
  if (placement) state.placement = placement
  const report = data.coachReport
  if (isObject(report) && typeof report.text === 'string' && report.text && typeof report.at === 'number') {
    const plan = normalizeCoachPlan(report.plan, COMPETENCY_IDS)
    state.coachReport = {
      text: report.text.slice(0, 20000),
      at: report.at,
      model: typeof report.model === 'string' ? report.model.slice(0, 120) : '',
      ...(typeof report.cost === 'number' && Number.isFinite(report.cost) ? { cost: report.cost } : {}),
      ...(plan ? { plan } : {})
    }
  }
  const cp = data.coachPlan
  const applied = isObject(cp) ? normalizeCoachPlan(cp, COMPETENCY_IDS) : undefined
  if (isObject(cp) && applied && typeof cp.appliedAt === 'number' && Number.isFinite(cp.appliedAt)) {
    state.coachPlan = {
      ...applied,
      appliedAt: cp.appliedAt,
      sourceAt: num(cp.sourceAt, cp.appliedAt),
      model: typeof cp.model === 'string' ? cp.model.slice(0, 120) : '',
      prevMinutes: Math.round(num(cp.prevMinutes, state.settings.defaultMinutes, 1, 120)),
      done: (Array.isArray(cp.done) ? cp.done : [])
        .filter((d): d is { day: number; at: number } => isObject(d) && typeof d.day === 'number' && typeof d.at === 'number' && Number.isFinite(d.at))
        .filter((d, i, all) => applied.week.some((w) => w.day === d.day) && all.findIndex((x) => x.day === d.day) === i)
        .map((d) => ({ day: d.day, at: d.at })),
      stages: isObject(cp.stages)
        ? Object.fromEntries(Object.entries(cp.stages).filter((e): e is [string, string] => COMPETENCY_IDS.has(e[0]) && typeof e[1] === 'string'))
        : {}
    }
  }
  const auto = data.coachAuto
  if (isObject(auto) && typeof auto.at === 'number' && Number.isFinite(auto.at)) state.coachAuto = { at: auto.at, ok: auto.ok === true }
  if (!state.settings) state.settings = empty.settings
  return state
}

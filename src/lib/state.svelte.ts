import { BASE_EXERCISES, BASE_EXERCISE_BY_ID, loadContent } from './content'
import { loadRawState, saveRawState, clearStoredState } from './db'
import { createPersonalExercises, exerciseRating, type AnalyzedGame } from './domain/analysis'
import { adaptApplication, scheduleRetry } from './domain/coaching'
import { expectedDurationSec, buildSessionPlan, flattenPlan } from './domain/planner'
import {
  applyAttempt,
  applyGameEvidence,
  createCompetencyState,
  createEmptyState,
  revertGameEvidence
} from './domain/mastery'
import { migrateLearnerState, CURRENT_VERSION } from './domain/migrations'
import { buildProfile, needWeights, placementFromGames, type PlayerProfile } from './domain/profile'
import { countedGames } from './domain/games'
import { findPatterns, trainablePositions, type Pattern, type PatternCase, type PatternId } from './domain/patterns'
import { buildStyle, traitNeeds, type StyleProfile } from './domain/style'
import { buildReportPayload, type ReportPayload } from './coachLlm'
import { coachProgress, effectiveFocus, effectiveSkip, markCoachDone, MIX_FACTOR, refreshReason, type CoachActivity, type CoachPlan, type ConceptNow, type RefreshReason } from './domain/coachPlan'
import type { PlanOptions } from './domain/planner'
import { compTitle, traitText } from './profileText'
import { elapsedDaysSince, gradeForAttempt, reviewStoredCard } from './domain/spaced'
import { summarizeSession, type SessionSummary } from './domain/summary'
import { Chess } from 'chess.js'
import type {
  ReachMeasure,
  AttemptRecord,
  CompetencyState,
  DiagnosticRecord,
  ErrorClass,
  Exercise,
  PersonalExercise,
  GameRecord,
  GameReflection,
  ItemProgress,
  Lang,
  LearnerState,
  SessionPlan,
  SessionRecord,
  Settings,
  WoodpeckerState
} from './domain/types'
import { setLang, t } from './i18n/index.svelte'

export type View = 'train' | 'session' | 'assessment' | 'diagnosis' | 'progress' | 'games' | 'review' | 'settings'

/** What the review screen shows, and the place it goes back to. */
export interface ReviewTarget {
  gameId: string
  /** Move to open at; the first mistake when missing. */
  ply?: number
  /** Positions of a pattern, walked one after another across games. */
  queue?: { id: PatternId; cases: PatternCase[]; index: number }
  from: View
  scroll: number
  /** The control that opened it and how far down the window it was, to come back to the same point. */
  opener?: { id: string; top: number }
}

export const app = $state<{
  ready: boolean
  learner: LearnerState
  view: View
  saveError: string | null
  loadError: string | null
  engineStatus: 'idle' | 'loading' | 'ready' | 'error'
  /** Increments whenever games change, so derived views can recompute the profile. */
  gamesVersion: number
  updateAvailable: boolean
  review: ReviewTarget | null
  /** Assessment game shown in its review (questions and summary) inside the assessment screen. */
  assessmentReview: string | null
}>({
  ready: false,
  learner: createEmptyState(Date.now()),
  view: 'train',
  saveError: null,
  loadError: null,
  engineStatus: 'idle',
  gamesVersion: 0,
  updateAvailable: false,
  review: null,
  assessmentReview: null
})

let saveTimer: ReturnType<typeof setTimeout> | null = null

export async function initApp(now = Date.now()): Promise<void> {
  const [rawResult] = await Promise.allSettled([loadRawState(), loadContent()])
  try {
    if (rawResult.status === 'rejected') throw rawResult.reason
    app.learner = migrateLearnerState(rawResult.value, now)
    app.loadError = null
  } catch (e) {
    // Never overwrite data we cannot read (e.g. a newer schema).
    app.learner = createEmptyState(now)
    app.loadError = e instanceof Error ? e.message : String(e)
  }
  setLang(app.learner.settings.lang)
  refreshPlacement(now)
  app.ready = true
}

/** Reduced motion from the in-app setting or the operating system. */
export function reducedMotion(): boolean {
  if (app.learner.settings.reducedMotion) return true
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

// B6: a change made just before closing the tab must not be lost.
if (typeof window !== 'undefined') {
  const flush = () => {
    if (!saveTimer) return
    clearTimeout(saveTimer)
    saveTimer = null
    void persistNow()
  }
  window.addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })
}

export function persistSoon(): void {
  if (app.loadError) return
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    void persistNow()
  }, 300)
}

export async function persistNow(): Promise<void> {
  if (app.loadError) return
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  try {
    await saveRawState($state.snapshot(app.learner))
    app.saveError = null
  } catch {
    app.saveError = t('settings.saveError')
  }
}

/** Opens the review screen and remembers where it was opened from. */
function openReviewAt(target: Omit<ReviewTarget, 'from' | 'scroll' | 'opener'>): void {
  markCoachActivity('review')
  const active = typeof document === 'undefined' ? null : document.activeElement
  app.review = { ...target, from: app.view, scroll: typeof window === 'undefined' ? 0 : window.scrollY, ...(active?.id ? { opener: { id: active.id, top: active.getBoundingClientRect().top } } : {}) }
  setView('review')
}

export function openGame(gameId: string): void {
  openReviewAt({ gameId })
}

export function openGameError(gameId: string, ply: number): void {
  openReviewAt({ gameId, ply })
}

/** Walks every position of a pattern, even when they come from different games. */
export function openPattern(pattern: Pattern): void {
  const first = pattern.cases[0]
  if (first) openReviewAt({ ...first, queue: { id: pattern.id, cases: pattern.cases, index: 0 } })
}

export function stepReviewQueue(dir: 1 | -1): void {
  const r = app.review
  const next = r?.queue?.cases[r.queue.index + dir]
  if (r?.queue && next) app.review = { ...r, ...next, queue: { ...r.queue, index: r.queue.index + dir } }
}

/** Back to the same point of the screen that opened the review. */
export function closeReview(): void {
  const r = app.review
  setView(r?.from ?? 'games')
  if (!r || typeof document === 'undefined') return
  // After the screen is drawn and its heading has taken the focus (see App.svelte).
  setTimeout(() => {
    const el = r.opener ? document.getElementById(r.opener.id) : null
    for (let d = el?.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true
    el?.focus({ preventScroll: true })
    // By the control, not by the page offset: something above it may have changed height.
    if (el && r.opener) window.scrollBy?.(0, el.getBoundingClientRect().top - r.opener.top)
    else window.scrollTo?.(0, r.scroll)
  }, 0)
}

export function setView(view: View): void {
  app.view = view
  if (view !== 'review') app.review = null
  if (typeof window !== 'undefined') window.scrollTo?.(0, 0)
}

export function updateSettings(patch: Partial<Settings>): void {
  Object.assign(app.learner.settings, patch)
  if (patch.lang) setLang(patch.lang as Lang)
  persistSoon()
}

/** Which games are downloaded and counted. What is already saved stays; only what counts changes. */
export function updateGameFilter(patch: Partial<Pick<Settings, 'speeds' | 'syncGames'>>): void {
  const { speeds, syncGames } = app.learner.settings
  // Asking for more than before looks again at the whole history, not only at what is newer than the last game.
  if (patch.speeds?.some((s) => !speeds.includes(s)) || (patch.syncGames ?? 0) > syncGames) {
    delete app.learner.sync.lichessLastGameAt
    delete app.learner.sync.chesscomLastGameAt
  }
  updateSettings(patch)
  gamesChanged()
  refreshPlacement()
}

/** The games that count for the profile, by the speeds chosen in settings. */
const counted = () => countedGames(app.learner.games, app.learner.settings.speeds)

// ---------- Profile (memoised by games version) ----------

let profileCache: { version: number; count: number; profile: PlayerProfile } | null = null

export function getProfile(): PlayerProfile {
  const version = app.gamesVersion
  const count = app.learner.games.length
  if (profileCache && profileCache.version === version && profileCache.count === count) return profileCache.profile
  const profile = buildProfile(counted(), app.learner.placement?.rating)
  profileCache = { version, count, profile }
  return profile
}

let styleCache: { version: number; count: number; style: StyleProfile } | null = null

/** Playing tendencies from the current stage of real games plus every assessment game. */
export function getStyle(): StyleProfile {
  const version = app.gamesVersion
  const count = app.learner.games.length
  if (styleCache && styleCache.version === version && styleCache.count === count) return styleCache.style
  const style = buildStyle(counted(), getProfile().stageStart)
  styleCache = { version, count, style }
  return style
}

let patternCache: { version: number; count: number; patterns: Pattern[] } | null = null

/** Concrete mistakes that repeat across all the analysed games, costliest first. */
export function getPatterns(): Pattern[] {
  const version = app.gamesVersion
  const count = app.learner.games.length
  if (patternCache && patternCache.version === version && patternCache.count === count) return patternCache.patterns
  const patterns = findPatterns(counted(), app.learner.placement?.rating, getProfile().stageStart)
  patternCache = { version, count, patterns }
  return patterns
}

/** Exercises made from a pattern's positions (the learner may have none left after deleting games). */
export function patternExercises(pattern: Pattern): string[] {
  return trainablePositions(pattern, app.learner.games, app.learner.placement?.rating)
    .map((c) => 'personal-' + c.gameId + '-' + c.ply)
    .filter((id) => getExercise(id) !== undefined)
}

/** Game and tendency needs, without the coach plan. */
function baseNeeds(): Map<string, number> {
  const weights = new Map(needWeights(getProfile()))
  for (const [id, w] of traitNeeds(getStyle())) weights.set(id, Math.max(weights.get(id) ?? 0, w))
  return weights
}

/** How a concept stands now, for the deterministic layer that keeps an AI plan current. */
export function conceptNow(id: string, needs = baseNeeds()): ConceptNow {
  return {
    ...(app.learner.competencies[id] ? { stage: app.learner.competencies[id]!.stage } : {}),
    need: needs.get(id) ?? 0,
    fixed: getProfile().evolution?.fixed.includes(id) ?? false
  }
}

/**
 * What the planner receives: game needs plus the extra weight of risky tendencies, and, with a
 * coach plan in force, its focus (minus what the learner has since mastered), the concepts it
 * skips and the session mix.
 */
export function trainingOptions(): Required<Pick<PlanOptions, 'gameNeeds' | 'notes'>> & PlanOptions {
  const needs = baseNeeds()
  const weights = new Map(needs)
  const notes: SessionPlan['rationale'] = getStyle().traits.filter((t) => t.trains.length > 0).slice(0, 2).map((t) => ({ key: 'rationale.trait.' + t.id, params: {} }))
  const coach = app.learner.coachPlan
  if (!coach) return { gameNeeds: weights, notes }
  const now = (id: string) => conceptNow(id, needs)
  const focus = effectiveFocus(coach, now)
  for (const f of focus) weights.set(f.id, Math.max(weights.get(f.id) ?? 0, f.weight))
  const skip = new Set(effectiveSkip(coach, now))
  if (focus.length) notes.unshift({ key: 'rationale.coach', params: { concepts: focus.map((f) => compTitle(f.id)).join(', ') } })
  if (skip.size) notes.push({ key: 'rationale.coachSkip', params: { count: skip.size } })
  return { gameNeeds: weights, notes, skip, mix: { personal: MIX_FACTOR[coach.mix.personal], newConcepts: MIX_FACTOR[coach.mix.newConcepts] } }
}

const stageSnapshot = () =>
  Object.fromEntries(Object.entries(app.learner.competencies).filter(([, c]) => c.stage !== 'unseen').map(([id, c]) => [id, c.stage as string]))

/** Puts a plan in force: planner weights, skipped concepts, session mix, routine, session length and week. */
export function applyCoachPlan(plan: CoachPlan, sourceAt: number, model: string, now = Date.now()): void {
  const prevMinutes = app.learner.coachPlan?.prevMinutes ?? app.learner.settings.defaultMinutes
  app.learner.coachPlan = { ...$state.snapshot(plan), appliedAt: now, sourceAt, model, prevMinutes, done: [], stages: stageSnapshot() }
  updateSettings({ defaultMinutes: plan.minutes })
}

/** Back to the plan without AI, with the session length the learner had before; automatic updates stop. */
export function clearCoachPlan(): void {
  const plan = app.learner.coachPlan
  if (!plan) return
  delete app.learner.coachPlan
  const coach = app.learner.settings.coach
  updateSettings({ defaultMinutes: plan.prevMinutes, ...(coach ? { coach: { ...coach, auto: false } } : {}) })
}

/** Records an activity against the plan's week (a session, an assessment game, a review of a game). */
export function markCoachActivity(kind: CoachActivity, now = Date.now()): void {
  const plan = app.learner.coachPlan
  if (!plan) return
  const done = markCoachDone(plan, kind, now)
  if (done) {
    plan.done = done
    persistSoon()
  }
}

/** Why the AI plan should be rewritten now (new evidence since it was applied), or null. */
export function coachRefreshReason(now = Date.now()): RefreshReason | null {
  const learner = app.learner
  const plan = learner.coachPlan
  const since = plan?.appliedAt ?? 0
  const analysed = learner.games.filter((g) => g.analyzedAt !== undefined && g.analyzedAt > since)
  const stages = plan?.stages ?? {}
  const changed = Object.entries(learner.competencies).filter(([id, c]) => c.stage !== 'unseen' && stages[id] !== c.stage).length
  return refreshReason({
    now,
    ...(plan ? { plan: { appliedAt: plan.appliedAt, over: coachProgress(plan, now).over } } : {}),
    ...(learner.coachAuto ? { last: learner.coachAuto } : {}),
    hasData: learner.games.some((g) => g.analyzedAt !== undefined) || learner.history.length >= 2,
    newGames: analysed.filter((g) => g.source !== 'assessment').length,
    newAssessments: analysed.filter((g) => g.source === 'assessment').length,
    newSessions: learner.history.filter((h) => h.endedAt > since).length,
    stageChanges: changed
  })
}

/** What the optional written report sends: aggregated statistics only (see coachLlm.ts). */
export function reportPayload(): ReportPayload {
  return buildReportPayload(getProfile(), getStyle(), app.learner, { comp: compTitle, trait: traitText }, Date.now())
}

function gamesChanged(): void {
  app.gamesVersion++
  profileCache = null
  styleCache = null
  patternCache = null
}

/** Updates the rating placement from rated games (never overrides a newer diagnostic placement). */
export function refreshPlacement(now = Date.now()): void {
  const placement = placementFromGames(counted(), now)
  if (!placement) return
  const prev = app.learner.placement
  if (prev && prev.source === 'diagnostic' && prev.at > now - 86_400_000 * 30) return
  if (prev && prev.rating === placement.rating && prev.games === placement.games && prev.source === placement.source) return
  app.learner.placement = placement
}

// ---------- Sessions ----------

export function plannedSession(minutes: number, now = Date.now()): SessionPlan {
  return buildSessionPlan(app.learner, BASE_EXERCISES, minutes, now, trainingOptions())
}

export function beginSession(minutes: number, now = Date.now()): SessionPlan | null {
  const plan = plannedSession(minutes, now)
  if (plan.blocks.length === 0) return null
  app.learner.activeSession = {
    plan,
    startedAt: now,
    cursor: 0,
    attempts: [],
    itemStartedAt: now,
    completed: false
  }
  setView('session')
  persistSoon()
  return plan
}

/** A short session with exactly these exercises (the positions missed in the last session). */
export function beginReviewSession(exerciseIds: string[], now = Date.now(), reasonKey = 'reason.reviewMissed'): SessionPlan | null {
  const items = exerciseIds
    .map((id) => getExercise(id))
    .filter((ex): ex is Exercise => !!ex)
    .map((ex) => ({ exerciseId: ex.id, competencyId: ex.competencyId, mode: ex.mode, block: 'review' as const, estimatedSec: expectedDurationSec(ex) }))
  if (items.length === 0) return null
  const estimatedSec = items.reduce((n, i) => n + i.estimatedSec, 0)
  const plan: SessionPlan = {
    id: 'review-' + now,
    createdAt: now,
    minutes: Math.max(1, Math.round(estimatedSec / 60)),
    blocks: [{ type: 'review', competencyId: 'mixed', titleKey: 'block.review', reasonKey, items, estimatedSec }],
    estimatedSec,
    rationale: []
  }
  app.learner.activeSession = { plan, startedAt: now, cursor: 0, attempts: [], itemStartedAt: now, completed: false }
  setView('session')
  persistSoon()
  return plan
}

/** Discards the unfinished session and returns it, so the caller can offer to undo. */
export function discardActiveSession(): LearnerState['activeSession'] {
  const previous = app.learner.activeSession ? $state.snapshot(app.learner.activeSession) : undefined
  app.learner.activeSession = undefined
  persistSoon()
  return previous
}

export function restoreActiveSession(session: NonNullable<LearnerState['activeSession']>): void {
  app.learner.activeSession = session
  persistSoon()
}

export function pauseSession(): void {
  setView('train')
  void persistNow()
}

export function setActiveCursor(cursor: number, at = Date.now()): void {
  const as = app.learner.activeSession
  if (!as) return
  as.cursor = cursor
  as.itemStartedAt = at
  as.itemProgress = undefined
  persistSoon()
}

/** Persists unfinished progress on the current item (failures, hints, revealed solution). */
export function saveItemProgress(progress: ItemProgress): void {
  const as = app.learner.activeSession
  if (!as) return
  as.itemProgress = { ...progress }
  void persistNow()
}

export function getExercise(id: string): Exercise | undefined {
  if (BASE_EXERCISE_BY_ID[id]) return BASE_EXERCISE_BY_ID[id]
  return app.learner.personalExercises.find((e) => e.id === id)
}

export function getAllExercises(): Exercise[] {
  return [...BASE_EXERCISES, ...app.learner.personalExercises]
}

export interface RecordAttemptResult {
  grade: number
  wasNew: boolean
  elapsedDays?: number
}

/**
 * Records an attempt and, when `advanceTo` is given, moves the session cursor in the same
 * persisted write so a reload can never replay (and double count) the item.
 */
export async function recordExerciseAttempt(
  ex: Exercise,
  outcome: number,
  usedHint: boolean,
  timeSec: number,
  at = Date.now(),
  advanceTo?: number,
  decision?: AttemptRecord['decision']
): Promise<RecordAttemptResult> {
  const learner = app.learner
  const retry = !!learner.activeSession && flattenPlan(learner.activeSession.plan)[learner.activeSession.cursor]?.retry
  const prevCard = learner.cards[ex.id]
  const wasNew = !prevCard && !learner.exerciseStats[ex.id]
  const elapsedDays = prevCard && !retry ? elapsedDaysSince(prevCard, at) : undefined
  const expected = expectedDurationSec(ex)
  const grade = gradeForAttempt(outcome, usedHint, timeSec, expected, learner.settings.noPressure)
  if (!retry) learner.cards[ex.id] = await reviewStoredCard(prevCard, grade, at, ex.id)
  applyAttempt(learner, {
    exercise: ex,
    outcome,
    usedHint,
    timeSec,
    wasNew,
    at,
    ...(elapsedDays !== undefined ? { elapsedDays } : {})
  })
  const attempt: AttemptRecord = {
    decision,
    exerciseId: ex.id,
    competencyId: ex.competencyId,
    mode: ex.mode,
    outcome,
    usedHint,
    timeSec,
    ...(elapsedDays !== undefined ? { elapsedDays } : {}),
    wasNew,
    at
  }
  const as = learner.activeSession
  if (as) {
    as.attempts.push(attempt)
    if (advanceTo !== undefined) {
      as.cursor = advanceTo
      if (outcome < 1 && !retry) {
        adaptApplication(learner, ex, BASE_EXERCISES)
        scheduleRetry(learner, ex)
      }
      as.itemStartedAt = at
      as.itemProgress = undefined
    }
  }
  await persistNow()
  return { grade, wasNew, ...(elapsedDays !== undefined ? { elapsedDays } : {}) }
}

function woodpeckerFor(state: LearnerState, setId: string): WoodpeckerState {
  let wp = state.woodpecker[setId]
  if (!wp) {
    wp = { setId, cycle: 0, cycleTargetSec: 55, items: {}, completedCycles: 0 }
    state.woodpecker[setId] = wp
  }
  return wp
}

/**
 * Woodpecker bookkeeping: an item counts for the current cycle when solved first try without
 * help. When every position of the set has been solved in the cycle, the cycle completes, the
 * per-item flags reset and the soft time target shrinks by 15 % (minimum 15 s).
 */
function updateWoodpeckerAfterSession(learner: LearnerState, plan: SessionPlan, attempts: AttemptRecord[], now: number): void {
  for (const block of plan.blocks) {
    if (block.type !== 'woodpecker') continue
    for (const item of block.items) {
      const ex = getExercise(item.exerciseId)
      const a = attempts.find((x) => x.exerciseId === item.exerciseId)
      if (!ex || !ex.patternSet || !a) continue
      const wp = woodpeckerFor(learner, ex.patternSet)
      const rec = wp.items[a.exerciseId] ?? { attempts: 0, failures: 0, lastRoundOk: false }
      rec.attempts += 1
      if (a.outcome < 0.75) rec.failures += 1
      rec.lastRoundOk = a.outcome >= 0.75 && !a.usedHint
      wp.items[a.exerciseId] = rec
    }
  }
  for (const wp of Object.values(learner.woodpecker)) {
    const setItems = BASE_EXERCISES.filter((e) => e.patternSet === wp.setId)
    if (setItems.length === 0) continue
    if (setItems.every((e) => wp.items[e.id]?.lastRoundOk)) {
      wp.completedCycles += 1
      wp.cycle += 1
      wp.lastCycleAt = now
      wp.cycleTargetSec = Math.max(15, Math.round(wp.cycleTargetSec * 0.85))
      for (const e of setItems) {
        const rec = wp.items[e.id]
        if (rec) rec.lastRoundOk = false
      }
    }
  }
}

export async function finishActiveSession(now = Date.now()): Promise<{ record: SessionRecord; summary: SessionSummary } | null> {
  const learner = app.learner
  const as = learner.activeSession
  if (!as) return null
  updateWoodpeckerAfterSession(learner, as.plan, as.attempts, now)
  const record: SessionRecord = {
    id: as.plan.id + '-' + now,
    startedAt: as.startedAt,
    endedAt: now,
    plannedMinutes: as.plan.minutes,
    blocks: as.plan.blocks.map((b) => ({
      type: b.type,
      competencyId: b.competencyId,
      itemIds: b.items.map((i) => i.exerciseId)
    })),
    attempts: as.attempts.map((a) => ({ ...a }))
  }
  learner.history.push(record)
  if (learner.history.length > 300) learner.history = learner.history.slice(-300)
  markCoachActivity(as.plan.id.startsWith('review-') ? 'review' : 'train', now)
  learner.activeSession = undefined
  const summary = summarizeSession(record, learner, BASE_EXERCISES)
  // «Próximo objetivo» is what the next plan will actually train, never a guess that disagrees with it.
  const next = plannedSession(learner.settings.defaultMinutes, record.endedAt)
  const main = next.blocks.find((b) => (b.type === 'learn' || b.type === 'practice') && !['personal', 'general', 'mixed'].includes(b.competencyId))
  summary.nextGoalId = main?.competencyId ?? null
  await persistNow()
  return { record, summary }
}

export function pendingCountFor(minutes: number, now = Date.now()): number {
  return flattenPlan(plannedSession(minutes, now)).length
}

export function applyDiagnostic(record: DiagnosticRecord): void {
  const learner = app.learner
  learner.diagnostic = record
  for (const est of record.estimates) {
    const existing = learner.competencies[est.competencyId]
    if (existing && existing.attempts > 0) continue
    const c: CompetencyState =
      existing ?? createCompetencyState(est.competencyId, { ability: est.ability, uncertainty: est.uncertainty })
    c.ability = Math.round(Math.max(-3, Math.min(3, est.ability)) * 10000) / 10000
    c.uncertainty = Math.max(0.35, Math.min(1.4, est.uncertainty))
    c.attempts = Math.max(0, Math.round(est.evidenceCount))
    if (est.evidenceCount > 0) {
      c.stage = 'practicing'
      c.stageHistory.push({ stage: 'practicing', at: record.completedAt, reason: 'diagnostic' })
    }
    learner.competencies[est.competencyId] = c
  }
  persistSoon()
}

// ---------- Games ----------

function sameGame(a: GameRecord, b: GameRecord): boolean {
  if (a.id === b.id) return true
  if (a.sourceId && b.sourceId && a.source === b.source) return a.sourceId === b.sourceId
  return a.pgn === b.pgn
}

function removePersonalFor(learner: LearnerState, gameId: string): void {
  const oldIds = learner.personalExercises.filter((e) => e.origin?.gameId === gameId).map((e) => e.id)
  learner.personalExercises = learner.personalExercises.filter((e) => e.origin?.gameId !== gameId)
  for (const id of oldIds) {
    delete learner.cards[id]
    delete learner.exerciseStats[id]
  }
}

function revertEvidence(learner: LearnerState, game: GameRecord, at: number): void {
  for (const ev of game.evidenceApplied ?? []) revertGameEvidence(learner, { ...ev, at })
}

export interface StoreAnalyzedResult {
  personalExercisesAdded: number
  replaced: boolean
}

export function storeAnalyzedGame(analyzed: AnalyzedGame, learnerSide?: 'w' | 'b'): StoreAnalyzedResult {
  const learner = app.learner
  const g = analyzed.game
  const existingIdx = learner.games.findIndex((x) => sameGame(x, g))
  const existing = existingIdx >= 0 ? learner.games[existingIdx] : undefined
  const at = g.analyzedAt ?? Date.now()
  const side = learnerSide ?? g.learnerSide ?? existing?.learnerSide
  const game: GameRecord = {
    ...(existing ?? {}),
    ...g,
    id: existing ? existing.id : g.id,
    importedAt: existing ? existing.importedAt : g.importedAt,
    ...(side ? { learnerSide: side } : {})
  }
  delete game.precomputed
  if (game.moveSeconds) {
    for (const err of analyzed.errors) err.timeSpentSec = game.moveSeconds[err.moveNumber - 1]
  }
  if (existing) {
    removePersonalFor(learner, existing.id)
    revertEvidence(learner, existing, at)
  }

  // Only errors for the learner's side become personal exercises (unless the side is unknown).
  const relevant = side ? analyzed.errors.filter((e) => e.side === side) : analyzed.errors
  const exercises = createPersonalExercises(relevant, game.id)
  for (const ex of exercises) {
    if (!learner.personalExercises.some((e) => e.id === ex.id)) learner.personalExercises.push(ex)
  }

  // Transfer evidence: one negative mark per learned/consolidated competency with errors, one
  // positive mark per learned/consolidated competency without errors in a game of ≥ 10 moves.
  const applied: { competencyId: string; positive: boolean }[] = []
  if (side && game.source !== 'assessment') {
    const errorComps = new Set(relevant.map((e) => e.competenceId))
    const learnerMoves = Math.floor((analyzed.movesSan.length + (side === 'w' ? 1 : 0)) / 2)
    for (const comp of errorComps) {
      const st = learner.competencies[comp]
      if (st && (st.stage === 'learned' || st.stage === 'consolidated')) {
        applyGameEvidence(learner, { competencyId: comp, positive: false, at })
        applied.push({ competencyId: comp, positive: false })
      }
    }
    if (learnerMoves >= 10) {
      for (const c of Object.values(learner.competencies)) {
        if ((c.stage === 'learned' || c.stage === 'consolidated') && !errorComps.has(c.id)) {
          applyGameEvidence(learner, { competencyId: c.id, positive: true, at })
          applied.push({ competencyId: c.id, positive: true })
        }
      }
    }
  }
  game.evidenceApplied = applied
  if (game.source === 'assessment' && !existing) markCoachActivity('assessment', at)
  if (existingIdx >= 0) learner.games[existingIdx] = game
  else learner.games.push(game)
  gamesChanged()
  refreshPlacement(at)
  persistSoon()
  return { personalExercisesAdded: exercises.length, replaced: !!existing }
}

/** Stores how hard each mistake was to avoid (measured in the background) and updates its exercise. */
export function storeReach(gameId: string, measures: Map<number, ReachMeasure>): void {
  const game = app.learner.games.find((g) => g.id === gameId)
  for (const err of game?.errors ?? []) {
    const reach = measures.get(err.ply)
    if (!reach) continue
    err.reach = reach
    const ex = app.learner.personalExercises.find((p) => p.id === 'personal-' + gameId + '-' + err.ply)
    if (!ex) continue
    ex.origin.reach = reach
    ex.rating = exerciseRating(err)
  }
  gamesChanged()
  persistSoon()
}

/** Adds games without analysing them. Returns how many were new. */
export function addGames(games: GameRecord[]): number {
  let added = 0
  for (const g of games) {
    if (app.learner.games.some((x) => sameGame(x, g))) continue
    app.learner.games.push(g)
    added++
  }
  if (added > 0) {
    gamesChanged()
    refreshPlacement()
    persistSoon()
  }
  return added
}

/** Stores (or replaces) the learner's explanation of one key move of a game. */
export function saveReflection(gameId: string, ply: number, reason: GameReflection): void {
  const g = app.learner.games.find((x) => x.id === gameId)
  if (!g) return
  g.reflections = [...(g.reflections ?? []).filter((r) => r.ply !== ply), { ply, reason }].sort((a, b) => a.ply - b.ply)
  gamesChanged()
  persistSoon()
}

export function setGameSide(gameId: string, side: 'w' | 'b'): void {
  const g = app.learner.games.find((x) => x.id === gameId)
  if (!g || g.learnerSide === side) return
  g.learnerSide = side
  gamesChanged()
  persistSoon()
}

export function deleteGame(gameId: string): void {
  const learner = app.learner
  const game = learner.games.find((g) => g.id === gameId)
  if (game) revertEvidence(learner, game, Date.now())
  learner.games = learner.games.filter((g) => g.id !== gameId)
  removePersonalFor(learner, gameId)
  gamesChanged()
  persistSoon()
}

// ---------- Data ----------

export function exportDataJson(): string {
  const state = $state.snapshot(app.learner)
  // The API key of the optional report stays on this device.
  if (state.settings.coach) state.settings.coach = { ...state.settings.coach, apiKey: '' }
  return JSON.stringify({ app: 'picidae', exportedAt: new Date().toISOString(), state }, null, 1)
}

export async function importDataJson(json: string): Promise<void> {
  const parsed: unknown = JSON.parse(json)
  const inner = typeof parsed === 'object' && parsed !== null && 'state' in parsed ? (parsed as { state: unknown }).state : parsed
  const migrated = migrateLearnerState(inner, Date.now())
  app.learner = migrated
  app.loadError = null
  setLang(migrated.settings.lang)
  gamesChanged()
  await persistNow()
}

export async function deleteAllData(): Promise<void> {
  await clearStoredState()
  app.learner = createEmptyState(Date.now())
  app.loadError = null
  setLang('es')
  gamesChanged()
  setView('train')
  await persistNow()
}

export function exportCurrentVersion(): number {
  return CURRENT_VERSION
}

export { flattenPlan }

// ---------- Context of a position from the learner's own game ----------

export interface PersonalContext {
  opponent: string | null
  moveNumber: number
  playedSan: string
  playedUci: string | null
  classification: ErrorClass
  /** Opponent move that led to the position, when the game is still stored. */
  lastMove: string | null
}

const personalContextCache = new Map<string, PersonalContext>()

export function personalContext(ex: Exercise): PersonalContext | null {
  const origin = (ex as PersonalExercise).origin
  if (ex.source.name !== 'personal' || !origin) return null
  const cached = personalContextCache.get(ex.id)
  if (cached) return cached
  let playedUci: string | null = null
  try {
    const m = new Chess(ex.fen).move(origin.playedSan)
    playedUci = m.from + m.to + (m.promotion ?? '')
  } catch {
    playedUci = null
  }
  const game = app.learner.games.find((g) => g.id === origin.gameId)
  let lastMove: string | null = null
  if (game && origin.ply > 0) {
    try {
      const c = new Chess()
      c.loadPgn(game.pgn)
      const history = c.history({ verbose: true })
      const prev = history[origin.ply - 1]
      // Only trust it when it really leads to this exercise's position.
      if (prev && prev.after.split(' ').slice(0, 4).join(' ') === ex.fen.split(' ').slice(0, 4).join(' ')) lastMove = prev.from + prev.to
    } catch {
      lastMove = null
    }
  }
  const ctx: PersonalContext = {
    opponent: game ? (ex.side === 'w' ? game.black : game.white) || null : null,
    moveNumber: Math.floor(origin.ply / 2) + 1,
    playedSan: origin.playedSan,
    playedUci,
    classification: origin.classification,
    lastMove
  }
  personalContextCache.set(ex.id, ctx)
  return ctx
}

export function exerciseLastMove(ex: Exercise): { from: string; to: string } | null {
  const uci = ex.lastMove ?? personalContext(ex)?.lastMove ?? null
  return uci ? { from: uci.slice(0, 2), to: uci.slice(2, 4) } : null
}

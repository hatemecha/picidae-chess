import { COMPETENCIES, centrality, getCompetency } from './competencies'
import { SPEEDS } from './types'
import type {
  AttemptInput,
  CompetencyState,
  Exercise,
  ItemEvidence,
  LearnerState,
  MasteryStage,
  Settings,
  TrainingMode
} from './types'

export const ABILITY_MIN = -3
export const ABILITY_MAX = 3
export const ABILITY_SD_START = 1.4
export const ABILITY_SD_MIN = 0.25

/** Thresholds used by the mastery stage rules. They are named and documented in docs/methodology.md. */
export const STAGE_RULES = {
  learnedNovelItems: 3,
  learnedBands: 2,
  learnedDelayedDays: 7,
  consolidatedNovelItems: 5,
  consolidatedBands: 3,
  consolidatedDelayedDays: 21,
  consolidatedGamePositives: 1,
  delayedReviewDays: 7,
  recentWindow: 3
} as const

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function round(value: number, decimals = 4): number {
  const f = 10 ** decimals
  return Math.round(value * f) / f
}

export function difficultyBand(rating: number): 1 | 2 | 3 | 4 | 5 {
  if (rating < 900) return 1
  if (rating < 1200) return 2
  if (rating < 1600) return 3
  if (rating < 2000) return 4
  return 5
}

export function itemDifficulty(ex: Pick<Exercise, 'rating'>): number {
  return clamp((ex.rating - 1400) / 400, -2.5, 2.6)
}

export function predictSuccess(ability: number, difficultyLogit: number): number {
  return 1 / (1 + Math.exp(-(ability - difficultyLogit)))
}

export function createCompetencyState(id: string, initial?: { ability?: number; uncertainty?: number }): CompetencyState {
  return {
    id,
    ability: round(initial?.ability ?? 0),
    uncertainty: round(initial?.uncertainty ?? ABILITY_SD_START),
    attempts: 0,
    successes: 0,
    accuracy: 0,
    avgTimeSec: 0,
    recentOutcomes: [],
    retention: { checks: 0, passed: 0 },
    gameEvidence: { positive: 0, negative: 0 },
    items: {},
    stage: 'unseen',
    stageHistory: []
  }
}

export const STATE_VERSION = 3

export function defaultSettings(): Settings {
  return {
    lang: 'es',
    theme: 'dark',
    defaultMinutes: 15,
    noPressure: true,
    showCoordinates: true,
    woodpeckerKnights: false,
    reducedMotion: false,
    engineDepth: 12,
    sound: false,
    accounts: {},
    autoSync: true,
    speeds: [...SPEEDS],
    syncGames: 60,
    bulkDepth: 10
  }
}

export function createEmptyState(now: number): LearnerState {
  return {
    version: STATE_VERSION,
    createdAt: now,
    settings: defaultSettings(),
    sync: {},
    competencies: {},
    cards: {},
    exerciseStats: {},
    woodpecker: {},
    history: [],
    games: [],
    personalExercises: []
  }
}

export function ensureCompetency(state: LearnerState, id: string): CompetencyState {
  let c = state.competencies[id]
  if (!c) {
    c = createCompetencyState(id)
    state.competencies[id] = c
  }
  return c
}

export function masteryLevel(stage: MasteryStage): number {
  switch (stage) {
    case 'unseen':
      return 0
    case 'practicing':
      return 0.35
    case 'learned':
      return 0.75
    case 'consolidated':
      return 1
  }
}

export interface StageEvaluation {
  stage: MasteryStage
  reason: string
  novelItems: number
  novelBands: number
  learnedItems: number
  learnedBands: number
  bestDelayedDays: number
  gamePositives: number
}

/** Pure evaluation of a competency's stage from its accumulated evidence. */
export function evaluateStage(c: CompetencyState): StageEvaluation {
  const items = Object.values(c.items)
  const novelItems = items.filter((i) => i.novelFirstTryNoHelp > 0)
  const learnedItems = items.filter((i) => i.firstTryNoHelp > 0)
  const novelBands = new Set<number>()
  const learnedBands = new Set<number>()
  for (const i of items) {
    if (i.novelFirstTryNoHelp > 0) for (const b of i.novelNoHelpBands) novelBands.add(b)
    if (i.firstTryNoHelp > 0) for (const b of i.noHelpBands) learnedBands.add(b)
  }
  const bestDelayedDays = items.reduce((m, i) => Math.max(m, i.bestDelayedSuccessDays), 0)
  const gamePositives = c.gameEvidence.positive
  const base = {
    novelItems: novelItems.length,
    novelBands: novelBands.size,
    learnedItems: learnedItems.length,
    learnedBands: learnedBands.size,
    bestDelayedDays,
    gamePositives
  }

  const learnedEarned =
    base.novelItems >= STAGE_RULES.learnedNovelItems &&
    base.novelBands >= STAGE_RULES.learnedBands &&
    bestDelayedDays >= STAGE_RULES.learnedDelayedDays
  const consolidatedEarned =
    learnedEarned &&
    base.novelItems >= STAGE_RULES.consolidatedNovelItems &&
    base.novelBands >= STAGE_RULES.consolidatedBands &&
    bestDelayedDays >= STAGE_RULES.consolidatedDelayedDays &&
    gamePositives >= STAGE_RULES.consolidatedGamePositives

  // Deterioration signals always take precedence over earned stages.
  const recent = c.recentOutcomes.slice(-STAGE_RULES.recentWindow)
  if (recent.length >= 2 && recent.slice(-2).reduce((a, b) => a + b, 0) < 0.75) {
    return { ...base, stage: 'practicing', reason: 'deterioration:recent-failures' }
  }
  if (c.lastRetentionFailureAt && (!c.lastRetentionPassAt || c.lastRetentionFailureAt > c.lastRetentionPassAt)) {
    return {
      ...base,
      stage: 'practicing',
      reason: 'deterioration:failed-retention'
    }
  }
  if (consolidatedEarned) return { ...base, stage: 'consolidated', reason: 'earned:consolidated' }
  if (learnedEarned) return { ...base, stage: 'learned', reason: 'earned:learned' }
  if (c.attempts > 0) return { ...base, stage: 'practicing', reason: 'ongoing' }
  return { ...base, stage: 'unseen', reason: 'no-evidence' }
}

export function stageLabelKey(stage: MasteryStage): string {
  return 'stage.' + stage
}

function cloneCompetency(c: CompetencyState): CompetencyState {
  return {
    ...c,
    recentOutcomes: [...c.recentOutcomes],
    retention: { ...c.retention },
    gameEvidence: { ...c.gameEvidence },
    items: Object.fromEntries(
      Object.entries(c.items).map(([id, ev]) => [
        id,
        { ...ev, noHelpBands: [...ev.noHelpBands], novelNoHelpBands: [...ev.novelNoHelpBands] }
      ])
    ),
    stageHistory: c.stageHistory.map((h) => ({ ...h }))
  }
}

/**
 * Update the competency model from one attempt. Pure: returns a new competency state.
 * The ability update is a deterministic Bayesian-style logistic update with uncertainty decay.
 */
export function updateCompetency(prev: CompetencyState, input: AttemptInput, bandOverride?: number): CompetencyState {
  const c = cloneCompetency(prev)
  const ex = input.exercise
  const difficulty = itemDifficulty(ex) + (input.usedHint ? -0.15 : 0)
  const band = bandOverride ?? difficultyBand(ex.rating)
  const p = predictSuccess(c.ability, difficulty)
  const credit = input.outcome >= 0.75 ? 1 : input.outcome >= 0.5 ? 0.35 : 0
  const daysSince = c.lastPracticedAt ? Math.max(0, (input.at - c.lastPracticedAt) / 86_400_000) : 0
  // Uncertainty grows slowly while a competency is not practised.
  const priorVar = c.uncertainty ** 2 + Math.min(0.25, 0.0005 * daysSince)
  const gain = clamp((priorVar / (priorVar + 0.4)) * 0.9, 0.12, 0.55)
  c.ability = round(clamp(c.ability + gain * (credit - p) * 1.8, ABILITY_MIN, ABILITY_MAX))
  const posteriorVar = (1 - gain) * priorVar
  c.uncertainty = round(clamp(Math.sqrt(posteriorVar), ABILITY_SD_MIN, ABILITY_SD_START))
  c.attempts += 1
  if (credit >= 0.35) c.successes += 1
  const alpha = 0.25
  c.accuracy = round(c.attempts === 1 ? credit : c.accuracy * (1 - alpha) + credit * alpha)
  c.avgTimeSec = round(c.attempts === 1 ? input.timeSec : c.avgTimeSec * 0.7 + input.timeSec * 0.3)
  c.recentOutcomes.push(input.outcome)
  if (c.recentOutcomes.length > 8) c.recentOutcomes = c.recentOutcomes.slice(-8)
  c.lastPracticedAt = input.at

  const prevEv: ItemEvidence = c.items[ex.id] ?? {
    itemId: ex.id,
    seen: 0,
    firstTryNoHelp: 0,
    novelFirstTryNoHelp: 0,
    noHelpBands: [],
    novelNoHelpBands: [],
    bestDelayedSuccessDays: 0,
    lastOutcome: 0,
    lastAt: 0,
    lastUsedHint: false,
    lastMode: ex.mode,
    lastBand: band
  }
  const ev: ItemEvidence = {
    ...prevEv,
    noHelpBands: [...prevEv.noHelpBands],
    novelNoHelpBands: [...prevEv.novelNoHelpBands]
  }
  ev.seen += 1
  ev.lastOutcome = input.outcome
  ev.lastAt = input.at
  ev.lastUsedHint = input.usedHint
  ev.lastMode = ex.mode
  ev.lastBand = band
  const firstTryNoHelp = input.outcome >= 0.75 && !input.usedHint
  if (firstTryNoHelp) {
    ev.firstTryNoHelp += 1
    if (!ev.noHelpBands.includes(band)) ev.noHelpBands.push(band)
    if (input.wasNew && !ex.openingLine && !ex.themes.includes('firstCapture')) {
      ev.novelFirstTryNoHelp += 1
      if (!ev.novelNoHelpBands.includes(band)) ev.novelNoHelpBands.push(band)
    }
  }
  const elapsed = input.elapsedDays
  if (elapsed !== undefined && elapsed >= STAGE_RULES.delayedReviewDays) {
    c.retention.checks += 1
    if (input.outcome >= 0.75) {
      c.retention.passed += 1
      c.lastRetentionPassAt = input.at
      ev.bestDelayedSuccessDays = Math.max(ev.bestDelayedSuccessDays, elapsed)
    } else {
      c.lastRetentionFailureAt = input.at
    }
  }
  c.items[ex.id] = ev

  const evaluation = evaluateStage(c)
  if (evaluation.stage !== c.stage) {
    c.stage = evaluation.stage
    c.stageHistory.push({ stage: c.stage, at: input.at, reason: evaluation.reason })
    if (c.stageHistory.length > 30) c.stageHistory = c.stageHistory.slice(-30)
  }
  return c
}

/** Applies an attempt to the whole learner state (mutates the passed object) and returns the updated competency. */
export function applyAttempt(state: LearnerState, input: AttemptInput): CompetencyState {
  const prev = state.competencies[input.exercise.competencyId] ?? createCompetencyState(input.exercise.competencyId)
  const next = updateCompetency(prev, input)
  state.competencies[input.exercise.competencyId] = next
  const stat = state.exerciseStats[input.exercise.id] ?? {
    exerciseId: input.exercise.id,
    seen: 0,
    firstTryNoHelp: 0,
    firstSeenAt: input.at,
    lastSeenAt: input.at,
    lastOutcome: 0,
    timesCorrect: 0
  }
  stat.seen += 1
  stat.lastSeenAt = input.at
  stat.lastOutcome = input.outcome
  if (input.outcome >= 0.75 && !input.usedHint) {
    stat.firstTryNoHelp += 1
    stat.timesCorrect += 1
  } else if (input.outcome >= 0.5) {
    stat.timesCorrect += 1
  }
  if (input.outcome >= 0.75 && input.timeSec > 0) {
    stat.bestTimeSec = stat.bestTimeSec === undefined ? input.timeSec : Math.min(stat.bestTimeSec, input.timeSec)
  }
  state.exerciseStats[input.exercise.id] = stat
  return next
}

/** Adds evidence of applying a competency in a real or training game. */
export function applyGameEvidence(
  state: LearnerState,
  evidence: { competencyId: string; positive: boolean; at: number }
): void {
  const prev = state.competencies[evidence.competencyId] ?? createCompetencyState(evidence.competencyId)
  const c = cloneCompetency(prev)
  if (evidence.positive) c.gameEvidence.positive += 1
  else c.gameEvidence.negative += 1
  const evaluation = evaluateStage(c)
  if (evaluation.stage !== c.stage) {
    c.stage = evaluation.stage
    c.stageHistory.push({ stage: c.stage, at: evidence.at, reason: evaluation.reason })
    if (c.stageHistory.length > 30) c.stageHistory = c.stageHistory.slice(-30)
  }
  state.competencies[evidence.competencyId] = c
}

/** Reverts a previously applied game evidence mark (used when a game is re-analysed or deleted). */
export function revertGameEvidence(state: LearnerState, evidence: { competencyId: string; positive: boolean; at: number }): void {
  const prev = state.competencies[evidence.competencyId]
  if (!prev) return
  const c = cloneCompetency(prev)
  if (evidence.positive) c.gameEvidence.positive = Math.max(0, c.gameEvidence.positive - 1)
  else c.gameEvidence.negative = Math.max(0, c.gameEvidence.negative - 1)
  const evaluation = evaluateStage(c)
  if (evaluation.stage !== c.stage) {
    c.stage = evaluation.stage
    c.stageHistory.push({ stage: c.stage, at: evidence.at, reason: 'game-evidence-reverted' })
    if (c.stageHistory.length > 30) c.stageHistory = c.stageHistory.slice(-30)
  }
  state.competencies[evidence.competencyId] = c
}

export function isAssumed(state: LearnerState, id: string): boolean {
  if (id === 'rules.movement' || id === 'rules.check') {
    if (state.diagnostic?.ruleKnowledge === 'solid') return true
    if (id === 'rules.movement' && state.diagnostic?.ruleKnowledge === 'basic') return true
    if (state.games.some((g) => g.learnerSide && (g.learnerMoves ?? 0) > 0)) return true
  }
  return !!state.placement?.assumed.includes(id)
}

export function prerequisiteReady(state: LearnerState, id: string): boolean {
  const comp = getCompetency(id)
  if (comp.prerequisites.length === 0) return true
  return comp.prerequisites.every((p) => {
    if (isAssumed(state, p)) return true
    const st = state.competencies[p]
    return !!st && st.stage !== 'unseen'
  })
}

/** Weight of the game-need term in the priority score (see docs/methodology.md). */
export const GAME_NEED_WEIGHT = 1.2
/** Mastery level credited to a competency assumed from rating placement but not yet practised. */
export const ASSUMED_LEVEL = 0.6

export interface PriorityBreakdown {
  competencyId: string
  weakness: number
  impact: number
  stage: MasteryStage
  assumed: boolean
  prerequisiteReady: boolean
  hasPool: boolean
  dueCount: number
  /** Normalised need detected in the learner's games (0..1). */
  gameNeed: number
  score: number
}

/**
 * Deterministic priority list. Documented formula:
 * score = weakness * (1 + 0.12 * centrality) + 0.08 * min(dueCount, 5) + GAME_NEED_WEIGHT * gameNeed,
 * rounded to 4 decimals. Weakness is 1 − mastery level; an unpractised competency assumed from
 * rating placement counts as level ASSUMED_LEVEL.
 */
export function competencyPriorities(
  state: LearnerState,
  exercises: Exercise[],
  now: number,
  cardDue?: (exerciseId: string) => boolean,
  gameNeeds?: ReadonlyMap<string, number>
): PriorityBreakdown[] {
  const pools = new Map<string, Exercise[]>()
  for (const ex of exercises) {
    const arr = pools.get(ex.competencyId) ?? []
    arr.push(ex)
    pools.set(ex.competencyId, arr)
  }
  const rows = COMPETENCIES.filter((c) => !c.gameEvidenceOnly).map((comp) => {
    const st = state.competencies[comp.id]
    const stage: MasteryStage = st?.stage ?? 'unseen'
    const pool = pools.get(comp.id) ?? []
    const dueCount = pool.filter((ex) => cardDue?.(ex.id) ?? false).length
    const assumed = isAssumed(state, comp.id)
    const level = stage === 'unseen' && assumed ? ASSUMED_LEVEL : masteryLevel(stage)
    const weakness = 1 - level
    const impact = 1 + 0.12 * centrality(comp.id)
    const ready = prerequisiteReady(state, comp.id)
    const gameNeed = round(gameNeeds?.get(comp.id) ?? 0)
    const score = round(weakness * impact + Math.min(dueCount, 5) * 0.08 + GAME_NEED_WEIGHT * gameNeed)
    return {
      competencyId: comp.id,
      weakness: round(weakness),
      impact: round(impact),
      stage,
      assumed,
      prerequisiteReady: ready,
      hasPool: pool.length > 0,
      dueCount,
      gameNeed,
      score
    }
  })
  return rows.sort((a, b) => b.score - a.score || a.competencyId.localeCompare(b.competencyId))
}

export function modeLabelKey(mode: TrainingMode): string {
  return 'mode.' + mode
}

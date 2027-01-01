import { repertoire } from '../content/openings'
import { COMPETENCIES, centrality, getCompetency, topoOrder } from './competencies'
import {
  clamp,
  competencyPriorities,
  difficultyBand,
  isAssumed,
  masteryLevel,
  type PriorityBreakdown
} from './mastery'
import { buildProfile, needWeights } from './profile'
import { reachOf } from './reach'
import { dueTime, isDue } from './spaced'
import type {
  BlockType,
  Exercise,
  LearnerState,
  PlannedItem,
  SessionBlock,
  SessionPlan,
  TrainingMode
} from './types'

export const MIN_PLAN_MINUTES = 3
export const MAX_PLAN_MINUTES = 120
/** Items are chosen around this many rating points below the estimated ability (≈ 65–70 % success). */
export const TARGET_RATING_OFFSET = 100
/** A game need must reach this normalised score to steer the focus. */
export const FOCUS_NEED_THRESHOLD = 0.35
export const WOODPECKER_MAX_ITEMS = 5
/** A new concept starts this many points below the target rating when a level estimate exists. */
export const LEARN_RATING_DROP = 250
/** Interleaved items more than this many points below the target are skipped (no game need). */
export const MIXED_MAX_BELOW = 450

export function expectedDurationSec(ex: Exercise): number {
  if (ex.kind === 'choice') return 22
  if (ex.kind === 'play' || ex.mode === 'conversion') return 180
  switch (ex.mode) {
    case 'rules':
    case 'vision':
      return 26
    case 'strategy':
      return 80
    case 'defense':
      return 70
    case 'calculation':
      return 110
    case 'pattern':
      return 32 + difficultyBand(ex.rating) * 7
    default:
      return 60
  }
}

export function allExercises(state: LearnerState, base: Exercise[]): Exercise[] {
  const ids = new Set(base.map((e) => e.id))
  return [...base, ...state.personalExercises.filter((e) => !ids.has(e.id))]
}

/**
 * Ability prior for item selection: practised/diagnosed competencies use their own estimate;
 * otherwise the rating placement (rating − 1400) / 400; otherwise −1 (beginner).
 */
export function abilityFor(state: LearnerState, competencyId: string): number {
  const st = state.competencies[competencyId]
  if (st && (st.attempts > 0 || state.diagnostic)) return st.ability
  if (state.placement) return clamp((state.placement.rating - 1400) / 400, -3, 3)
  return st?.ability ?? -1
}

export function targetRatingFor(state: LearnerState, competencyId: string): number {
  return Math.round(abilityFor(state, competencyId) * 400 + 1400 - TARGET_RATING_OFFSET)
}

export interface FocusDecision {
  competencyId: string | null
  reason: 'practicing' | 'games' | 'new' | 'maintenance' | 'none'
  priorities: PriorityBreakdown[]
}

export function chooseFocus(
  state: LearnerState,
  baseExercises: Exercise[],
  now: number,
  cardDue: (id: string) => boolean,
  gameNeeds?: ReadonlyMap<string, number>,
  opts: { skip?: ReadonlySet<string>; allowNew?: boolean } = {}
): FocusDecision {
  const priorities = competencyPriorities(state, baseExercises, now, cardDue, gameNeeds)
  const pools = new Map<string, Exercise[]>()
  for (const ex of baseExercises) {
    const arr = pools.get(ex.competencyId) ?? []
    arr.push(ex)
    pools.set(ex.competencyId, arr)
  }
  const eligible = priorities.filter((p) => p.prerequisiteReady && p.hasPool &&
    !(p.assumed && p.competencyId.startsWith('rules.')) && !opts.skip?.has(p.competencyId))
  const byScore = (a: PriorityBreakdown, b: PriorityBreakdown) => b.score - a.score || a.competencyId.localeCompare(b.competencyId)

  const needsWork = (p: PriorityBreakdown): boolean => {
    const st = state.competencies[p.competencyId]
    if (!st) return true
    const pool = pools.get(p.competencyId) ?? []
    const unseenLeft = pool.some((ex) => !st.items[ex.id])
    const solid = st.attempts >= 4 && st.accuracy >= 0.7 && Object.keys(st.items).length >= 3
    return unseenLeft || !solid || st.recentOutcomes.slice(-2).some((o) => o < 0.75)
  }
  // 1. Work in progress and needs detected in games compete on the same documented score.
  const active = eligible
    .filter(
      (p) =>
        (p.stage === 'practicing' && needsWork(p)) ||
        (p.gameNeed >= FOCUS_NEED_THRESHOLD && p.stage !== 'consolidated')
    )
    .sort(byScore)
  if (active.length > 0) {
    const top = active[0]!
    return {
      competencyId: top.competencyId,
      reason: top.gameNeed >= FOCUS_NEED_THRESHOLD ? 'games' : 'practicing',
      priorities
    }
  }

  // 2. Next new concept in curriculum order (skipping concepts assumed from placement).
  const order = new Map(topoOrder().map((c, i) => [c.id, i]))
  const unseen = eligible
    .filter((p) => p.stage === 'unseen' && !p.assumed)
    .sort((a, b) => (order.get(a.competencyId) ?? 999) - (order.get(b.competencyId) ?? 999))
  const allowNew = opts.allowNew !== false
  if (unseen.length > 0 && allowNew) return { competencyId: unseen[0]!.competencyId, reason: 'new', priorities }

  // 3. Maintenance on the highest score (or, when a plan holds new concepts back, on what has been seen).
  const rest = [...eligible].filter((p) => allowNew || p.stage !== 'unseen' || p.assumed).sort(byScore)
  if (rest.length > 0) {
    const chosen = rest[0]!
    return { competencyId: chosen.competencyId, reason: chosen.stage === 'practicing' ? 'practicing' : 'maintenance', priorities }
  }
  if (unseen.length > 0) return { competencyId: unseen[0]!.competencyId, reason: 'new', priorities }
  return { competencyId: null, reason: 'none', priorities }
}

interface Candidate {
  item: PlannedItem
  weight: number
  order: number
}

function blockMeta(type: BlockType, competencyId: string): { titleKey: string; reasonKey: string; reasonParams: Record<string, string> } {
  return { titleKey: 'block.' + type, reasonKey: 'reason.' + type, reasonParams: { competency: competencyId } }
}

function byDistance(list: Exercise[], target: number): Exercise[] {
  return [...list].sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target) || a.id.localeCompare(b.id))
}

export interface PlanOptions {
  /** Normalised game needs. Computed from state.games when omitted. */
  gameNeeds?: ReadonlyMap<string, number>
  /** Extra lines for «¿Por qué esta sesión?» (playing tendencies that shaped the weights). */
  notes?: SessionPlan['rationale']
  /** Concepts the learner already handles (from a coach plan): not chosen as focus, mixed in or previewed. */
  skip?: ReadonlySet<string>
  /** Multipliers for the learner's own mistakes and for new concepts (1 = default; 0 = no new concepts). */
  mix?: { personal: number; newConcepts: number }
}

export function buildSessionPlan(
  state: LearnerState,
  baseExercises: Exercise[],
  minutes: number,
  now: number,
  options: PlanOptions = {}
): SessionPlan {
  const clampedMinutes = Math.min(MAX_PLAN_MINUTES, Math.max(1, Math.round(minutes)))
  const budgetSec = clampedMinutes * 60
  const pool = allExercises(state, baseExercises)
  const byId = new Map(pool.map((ex) => [ex.id, ex]))
  const lines = baseExercises.filter((e) => e.openingLine)
  baseExercises = baseExercises.filter((e) => !e.openingLine && !(e.competencyId.startsWith('rules.') && isAssumed(state, e.competencyId)))
  const gameNeeds = options.gameNeeds ?? needWeights(buildProfile(state.games, state.placement?.rating))
  const cardDue = (id: string) => {
    const card = state.cards[id]
    return !!card && isDue(card, now)
  }
  const candidates: Candidate[] = []
  const rationale: SessionPlan['rationale'] = []
  let orderCounter = 0
  const usedIds = new Set<string>()
  const add = (ex: Exercise, block: BlockType, weight: number, competencyId = ex.competencyId): boolean => {
    if (usedIds.has(ex.id)) return false
    usedIds.add(ex.id)
    candidates.push({
      item: { exerciseId: ex.id, competencyId, mode: ex.mode, block, estimatedSec: expectedDurationSec(ex) },
      weight,
      order: orderCounter++
    })
    return true
  }

  const skip = options.skip ?? new Set<string>()
  const personalFactor = options.mix?.personal ?? 1
  const newFactor = options.mix?.newConcepts ?? 1
  const focus = chooseFocus(state, baseExercises, now, cardDue, gameNeeds, { skip, allowNew: newFactor > 0 })
  const focusComp = focus.competencyId ? getCompetency(focus.competencyId) : null
  const focusState = focus.competencyId ? state.competencies[focus.competencyId] : undefined
  rationale.push({
    key: focus.competencyId ? 'rationale.focus.' + focus.reason : 'rationale.noFocus',
    params: focus.competencyId ? { competency: focus.competencyId } : {}
  })
  if (focus.competencyId) {
    const top = focus.priorities.find((p) => p.competencyId === focus.competencyId)
    if (top) rationale.push({ key: 'rationale.why', params: { weakness: top.weakness, impact: top.impact, need: top.gameNeed, score: top.score } })
  }
  if (state.placement) {
    rationale.push({ key: 'rationale.placement', params: { rating: state.placement.rating, count: state.placement.assumed.length } })
  }
  for (const note of options.notes ?? []) rationale.push(note)

  // 1. Personal errors from the learner's own games (highest priority; more with longer sessions).
  const repetitions = new Map<string, Set<string>>()
  for (const ex of state.personalExercises) {
    const key = ex.fen.split(' ', 4).join(' ')
    const games = repetitions.get(key) ?? new Set<string>()
    games.add(ex.origin.gameId)
    repetitions.set(key, games)
  }
  const repeated = (ex: Exercise) => repetitions.get(ex.fen.split(' ', 4).join(' '))?.size ?? 0
  const reachOfExercise = (p: LearnerState['personalExercises'][number]) => reachOf(p.origin, state.placement?.rating)
  const seenPositions = new Set<string>()
  const personalMax = clamp(Math.round(clamp(Math.floor(clampedMinutes / 6), 2, 6) * personalFactor), 1, 9)
  const personal = state.personalExercises
    .filter((p) => {
      const card = state.cards[p.id]
      // What probably only an engine sees is not worth starting; reviews already under way go on.
      if (!card) return reachOfExercise(p) !== 'engine'
      return isDue(card, now)
    })
    .sort((a, b) => {
      const na = gameNeeds.get(a.competencyId) ?? 0
      const nb = gameNeeds.get(b.competencyId) ?? 0
      const likely = Number(reachOfExercise(b) === 'likely') - Number(reachOfExercise(a) === 'likely')
      return repeated(b) - repeated(a) || likely || nb - na || (b.origin?.centipawnLoss ?? 0) - (a.origin?.centipawnLoss ?? 0) || a.id.localeCompare(b.id)
    })
    // The same mistake repeated in several games is one exercise per session, not several identical ones in a row.
    .filter((ex) => {
      const key = ex.fen.split(' ', 4).join(' ')
      if (seenPositions.has(key)) return false
      seenPositions.add(key)
      return true
    })
    .slice(0, personalMax)
  personal.forEach((ex, i) => add(ex, 'personal', 100 - i * 4, 'personal'))
  if (personal.length > 0) rationale.push({ key: 'rationale.personal', params: { count: personal.length } })

  const missed = new Set(state.diagnostic?.missedIds ?? [])
  for (const id of missed) {
    const ex = byId.get(id)
    if (ex && !state.cards[id]) add(ex, 'review', 94)
  }

  const knowsMoves = isAssumed(state, 'rules.movement')
  const openings = repertoire(state.games, lines)
  if (!openings.length && knowsMoves) {
    const side = state.games.find((g) => g.learnerSide)?.learnerSide ?? 'w'
    openings.push(...lines.filter((e) => e.side === side))
  }
  const opening = lines.filter((e) => cardDue(e.id)).sort((a, b) => dueTime(state.cards[a.id]!) - dueTime(state.cards[b.id]!))[0]
    ?? openings.find((e) => !state.cards[e.id])
  if (opening) {
    add(opening, 'strategy', 97)
    // The Italian strategy example is already played inside the guided Italian line.
    const choices = baseExercises.filter((e) => e.competencyId === 'opening.principles' && e.alternatives?.length &&
      !(opening.id === 'line-italian' && e.id === 'strategy-opening-1') && !state.cards[e.id] && !missed.has(e.id))
    const transfer = byDistance(choices, targetRatingFor(state, 'opening.principles'))[0]
    if (transfer) add(transfer, 'application', 92)
  }

  // A new position on the same skill tests more than recall of the original move.
  const source = personal[0] ?? (state.diagnostic?.missedIds ?? []).map((id) => byId.get(id)).find((e) => e && !state.cards[e.id])
  if (source && source.competencyId !== focus.competencyId) {
    const examples = baseExercises.filter((e) => e.competencyId === source.competencyId && e.kind === source.kind &&
      e.fen !== source.fen && !state.cards[e.id] && !state.exerciseStats[e.id] && !missed.has(e.id))
    const example = byDistance(examples, targetRatingFor(state, source.competencyId))[0]
    if (example) add(example, 'application', 93)
  }

  // 2. Due reviews and retention checks.
  const dueItems = Object.entries(state.cards)
    .map(([id, card]) => ({ ex: byId.get(id), card }))
    .filter((x): x is { ex: Exercise; card: NonNullable<typeof x.card> } => !!x.ex && isDue(x.card, now))
    .filter((x) => x.ex.source.name !== 'personal' && !x.ex.openingLine &&
      (!x.ex.competencyId.startsWith('rules.') || !isAssumed(state, x.ex.competencyId) || missed.has(x.ex.id)))
    .sort((a, b) => dueTime(a.card) - dueTime(b.card) || a.ex.id.localeCompare(b.ex.id))
  const dueRetention = dueItems.filter((x) => {
    const st = state.competencies[x.ex.competencyId]
    return st && (st.stage === 'learned' || st.stage === 'consolidated')
  })
  const dueReview = dueItems.filter((x) => !dueRetention.includes(x) && !skip.has(x.ex.competencyId))
  const dueScale = clamp(Math.floor(clampedMinutes / 10), 1, 4)
  const addDue = (list: typeof dueItems, block: 'review' | 'retention', max: number, baseWeight: number) => {
    const seenComps = new Map<string, number>()
    let chosen = 0
    for (const { ex } of list) {
      const count = seenComps.get(ex.competencyId) ?? 0
      if (count >= 2 * dueScale) continue
      if (!add(ex, block, baseWeight - chosen * 2)) continue
      seenComps.set(ex.competencyId, count + 1)
      chosen++
      if (chosen >= max) break
    }
    if (chosen > 0) rationale.push({ key: 'rationale.' + block, params: { count: chosen } })
  }
  addDue(dueRetention, 'retention', 2 * dueScale, 86)
  addDue(dueReview, 'review', 3 * dueScale, 82)

  const introduction = !state.placement && !state.diagnostic && focus.competencyId === 'rules.movement'
    && !focusState?.attempts && clampedMinutes <= 5

  // 3. Focus blocks.
  if (focusComp && focus.competencyId) {
    const compEx = baseExercises.filter((ex) => ex.competencyId === focus.competencyId)
    const st = focusState
    const seenCount = st ? Object.keys(st.items).length : 0
    const assumed = isAssumed(state, focus.competencyId)
    const hasPrior = !!state.placement || !!state.diagnostic
    const isNew = focus.reason === 'new' || ((!st || st.stage === 'unseen' || seenCount < 2) && !assumed && !hasPrior)
    const primaryMode: TrainingMode = focusComp.modes[0] ?? 'pattern'
    const pickMode = (list: Exercise[]) => {
      const exact = list.filter((e) => e.mode === primaryMode)
      return exact.length > 0 ? exact : list
    }
    const targetRating = targetRatingFor(state, focus.competencyId)

    if (isNew) {
      // Without any level estimate start from the easiest positions; with a placement or
      // diagnostic start a little below the learner's level instead of at the bottom.
      const modePool = hasPrior
        ? byDistance(pickMode(compEx), targetRating - LEARN_RATING_DROP)
        : pickMode(compEx).sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id))
      // Guided items fill roughly 40 % of the session (beginner drills are short).
      const avgSec = modePool.length > 0 ? modePool.slice(0, 6).reduce((s, e) => s + expectedDurationSec(e), 0) / Math.min(6, modePool.length) : 60
      const learnCount = clamp(Math.round((budgetSec * 0.4) / Math.max(15, avgSec)), 2, knowsMoves ? 3 : 10)
      const guided = modePool.filter((e) => e.themes.includes('firstCapture'))
      const learn = introduction && guided.length ? guided : modePool.filter((e) => !usedIds.has(e.id)).slice(0, learnCount)
      learn.forEach((ex, i) => add(ex, 'learn', 96 - i * 2))
      rationale.push({ key: 'rationale.learn', params: { count: learn.length } })
      const next = introduction && guided.length
        ? modePool.find((e) => e.themes.includes('captureTest'))
        : byDistance(modePool.filter((e) => !usedIds.has(e.id)), targetRating)[0]
      if (next) add(next, 'application', 58)
    } else {
      const failedItems = compEx.filter((ex) => st?.items[ex.id] && st.items[ex.id]!.lastOutcome < 0.75)
      const unseenItems = compEx.filter((ex) => !st?.items[ex.id])
      const weakPool = [...byDistance(failedItems, targetRating), ...byDistance(unseenItems, targetRating)].filter((e) => !usedIds.has(e.id))

      let usedWoodpecker = false
      if (focusComp.modes.includes('pattern')) usedWoodpecker = addWoodpecker(state, compEx, targetRating, add, rationale)

      if (!usedWoodpecker) {
        if (primaryMode === 'strategy') {
          const list = weakPool.length > 0 ? weakPool : byDistance(pickMode(compEx).filter((e) => !usedIds.has(e.id)), targetRating)
          const chosen = list.slice(0, 2 + Math.floor(clampedMinutes / 15))
          chosen.forEach((ex, i) => add(ex, 'strategy', 90 - i * 4))
          if (chosen.length > 0) rationale.push({ key: 'rationale.strategy', params: { count: chosen.length } })
        } else if (focusComp.modes.includes('play')) {
          const playable = compEx.filter((e) => e.kind === 'play')
          const chosen = [...playable].sort(
            (a, b) =>
              Number(!!st?.items[a.id]) - Number(!!st?.items[b.id]) ||
              Math.abs(a.rating - targetRating) - Math.abs(b.rating - targetRating) ||
              a.id.localeCompare(b.id)
          )[0]
          if (chosen) {
            add(chosen, 'play', 94)
            rationale.push({ key: 'rationale.play', params: {} })
          }
          weakPool.filter((e) => e.kind !== 'play').slice(0, 2).forEach((ex, i) => add(ex, 'practice', 89 - i * 5))
        } else {
          const practice = weakPool.slice(0, 2 + Math.floor(clampedMinutes / 10))
          practice.forEach((ex, i) => add(ex, 'practice', 91 - i * 3))
          rationale.push({ key: 'rationale.practice', params: { count: practice.length } })
        }
      }

      // Application on an unseen position, ideally in a difficulty band not yet passed.
      const passedBands = new Set(Object.values(st?.items ?? {}).filter((i) => i.lastOutcome >= 0.75).map((i) => i.lastBand))
      const app = compEx
        .filter((e) => !usedIds.has(e.id) && e.kind !== 'play' && !st?.items[e.id])
        .map((e) => ({ e, bandBonus: passedBands.has(difficultyBand(e.rating)) ? 0 : 1, d: Math.abs(e.rating - (targetRating + 150)) }))
        .sort((a, b) => b.bandBonus - a.bandBonus || a.d - b.d || a.e.id.localeCompare(b.e.id))[0]?.e
      if (app) {
        add(app, 'application', 70)
        rationale.push({ key: 'rationale.application', params: {} })
      }
    }
  }

  // 4. Interleaved practice on other priorities (fills the remaining time; spacing + interleaving).
  const focusId = focus.competencyId
  const perComp = focus.priorities
    .filter((p) => p.competencyId !== focusId && p.hasPool && p.prerequisiteReady && !skip.has(p.competencyId))
    .filter((p) => p.stage !== 'unseen' || p.assumed || p.gameNeed > 0)
    .map((p) => {
      const st = state.competencies[p.competencyId]
      const target = targetRatingFor(state, p.competencyId)
      // Positions far below the learner's level teach nothing (unless the games show a need).
      const floor = p.gameNeed > 0 ? -Infinity : target - MIXED_MAX_BELOW
      const list = baseExercises.filter(
        (e) => e.competencyId === p.competencyId && e.kind !== 'play' && !usedIds.has(e.id) && e.rating >= floor
      )
      const failed = list.filter((e) => st?.items[e.id] && st.items[e.id]!.lastOutcome < 0.75)
      const unseen = list.filter((e) => !st?.items[e.id])
      return { id: p.competencyId, items: [...byDistance(failed, target), ...byDistance(unseen, target)].slice(0, 6) }
    })
    .filter((c) => c.items.length > 0)
    .slice(0, 5)
  const secondary = perComp
  let mixedCount = 0
  for (let round = 0; round < 6; round++) {
    perComp.forEach((c, ci) => {
      const ex = c.items[round]
      if (ex && add(ex, 'mixed', 68 - round * 6 - ci, ex.competencyId)) mixedCount++
    })
  }
  if (mixedCount > 0) rationale.push({ key: 'rationale.mixed', params: { count: secondary.length } })

  // 5. Next concept previews for learners still building the basics.
  if (focusId && focus.reason === 'new' && !introduction && newFactor > 0) {
    const satisfied = (id: string) =>
      id === focusId || isAssumed(state, id) || (!!state.competencies[id] && state.competencies[id]!.stage !== 'unseen')
    const order = topoOrder()
    const nextConcepts = order
      .filter(
        (c) =>
          c.id !== focusId &&
          !c.gameEvidenceOnly &&
          !satisfied(c.id) &&
          !skip.has(c.id) &&
          c.prerequisites.every(satisfied) &&
          baseExercises.some((e) => e.competencyId === c.id)
      )
      .slice(0, Math.max(1, Math.round((clampedMinutes >= 10 ? 3 : 2) * Math.min(newFactor, 1.4))))
    const perConcept = knowsMoves ? 2 : clamp(Math.floor(clampedMinutes / 3), 3, 8)
    nextConcepts.forEach((next, ni) => {
      const target = targetRatingFor(state, next.id)
      const pool = baseExercises.filter((e) => e.competencyId === next.id && e.kind !== 'play')
      const list = (state.placement || state.diagnostic
        ? byDistance(pool, target - LEARN_RATING_DROP)
        : [...pool].sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id))
      ).slice(0, perConcept)
      list.forEach((ex, i) => add(ex, 'learn', 50 - ni * 10 - i * 1))
      if (list.length > 0) rationale.push({ key: 'rationale.next', params: { competency: next.id } })
    })
  }

  // 6. Fit candidates into the time budget deterministically (highest weight first).
  const sorted = [...candidates].sort((a, b) => b.weight - a.weight || a.item.exerciseId.localeCompare(b.item.exerciseId))
  const chosenIds = new Set<string>()
  let usedSec = 0
  for (const cand of sorted) {
    if (chosenIds.size > 0 && usedSec + cand.item.estimatedSec > budgetSec) continue
    if (chosenIds.size === 0 && cand.item.estimatedSec > budgetSec) cand.item.estimatedSec = budgetSec
    chosenIds.add(cand.item.exerciseId)
    usedSec += cand.item.estimatedSec
  }

  if (opening && chosenIds.has(opening.id)) rationale.push({ key: 'rationale.opening' })
  const blockOrder: BlockType[] = ['review', 'retention', 'personal', 'learn', 'woodpecker', 'practice', 'strategy', 'play', 'application', 'mixed']
  const blockMap = new Map<string, SessionBlock>()
  for (const cand of [...candidates].sort((a, b) => a.order - b.order)) {
    if (!chosenIds.has(cand.item.exerciseId)) continue
    const type = cand.item.block
    const compId =
      type === 'personal' ? 'personal' : type === 'mixed' ? 'mixed' : type === 'review' || type === 'retention' ? 'general' : cand.item.competencyId ?? focusId ?? 'general'
    const key = type + '|' + compId + (byId.get(cand.item.exerciseId)?.openingLine ? '|line' : '')
    let block = blockMap.get(key)
    if (!block) {
      block = { type, competencyId: compId, ...blockMeta(type, compId), items: [], estimatedSec: 0 }
      if (type === 'strategy' && byId.get(cand.item.exerciseId)?.openingLine) {
        block.titleKey = 'block.opening'
        block.reasonKey = 'reason.opening'
      }
      // «Lo que más fallas» is only true when there is evidence.
      if (type === 'practice' && compId === focusId && (focus.reason === 'new' || focus.reason === 'maintenance')) block.reasonKey = 'reason.practice.' + focus.reason
      blockMap.set(key, block)
    }
    block.items.push(cand.item)
    block.estimatedSec += cand.item.estimatedSec
  }
  const rank = (b: SessionBlock) => {
    if (b.type === 'personal') return -2
    if (b.titleKey === 'block.opening') return -1
    if (opening && b.type === 'application' && b.competencyId === 'opening.principles') return 1.5
    // The next-concept preview goes after the focus work.
    const base = blockOrder.indexOf(b.type)
    return b.type === 'learn' && b.competencyId !== focusId ? blockOrder.length : base
  }
  const blocks = [...blockMap.values()].sort((a, b) => rank(a) - rank(b) || a.competencyId.localeCompare(b.competencyId))

  return {
    id: 'session-' + now + '-' + clampedMinutes,
    createdAt: now,
    minutes: clampedMinutes,
    blocks,
    estimatedSec: blocks.reduce((s, b) => s + b.estimatedSec, 0),
    rationale
  }
}

/**
 * Woodpecker: fixed sets of positions repeated until every position is solved without help in
 * the same cycle. Active set first; otherwise the set whose mean rating is closest to the target.
 */
function addWoodpecker(
  state: LearnerState,
  compEx: Exercise[],
  targetRating: number,
  add: (ex: Exercise, block: BlockType, weight: number) => boolean,
  rationale: SessionPlan['rationale']
): boolean {
  const groups = new Map<string, Exercise[]>()
  for (const ex of compEx) {
    if (!ex.patternSet || ex.mode !== 'pattern' || ex.kind !== 'move') continue
    const arr = groups.get(ex.patternSet) ?? []
    arr.push(ex)
    groups.set(ex.patternSet, arr)
  }
  const sets = [...groups.entries()]
    .filter(([, items]) => items.length >= 4)
    .map(([setId, items]) => {
      const wp = state.woodpecker[setId]
      const mean = items.reduce((s, e) => s + e.rating, 0) / items.length
      const done = wp ? wp.completedCycles >= 3 : false
      return { setId, items, wp, active: !!wp && !done && Object.keys(wp.items).length > 0, done, d: Math.abs(mean - targetRating) }
    })
    .filter((s) => !s.done)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.d - b.d || a.setId.localeCompare(b.setId))
  const set = sets[0]
  if (!set) return false
  const pending = [...set.items]
    .sort((a, b) => {
      const ao = set.wp?.items[a.id]?.lastRoundOk ? 1 : 0
      const bo = set.wp?.items[b.id]?.lastRoundOk ? 1 : 0
      return ao - bo || a.rating - b.rating || a.id.localeCompare(b.id)
    })
    .slice(0, WOODPECKER_MAX_ITEMS)
  let added = 0
  pending.forEach((ex, i) => {
    if (add(ex, 'woodpecker', 88 - i * 3)) added++
  })
  if (added === 0) return false
  rationale.push({ key: 'rationale.woodpecker', params: { set: set.setId, count: added, cycle: (set.wp?.completedCycles ?? 0) + 1 } })
  return true
}

export function flattenPlan(plan: SessionPlan): PlannedItem[] {
  return plan.blocks.flatMap((b) => b.items)
}

export interface MasteryInfo {
  stage: import('./types').MasteryStage
  level: number
}

export function planBlocksForCompetency(state: LearnerState, competencyId: string): MasteryInfo {
  const st = state.competencies[competencyId]
  return { stage: st?.stage ?? 'unseen', level: masteryLevel(st?.stage ?? 'unseen') }
}

export function competencyWeightForInterleaving(competencyId: string): number {
  return 1 + centrality(competencyId)
}

/** Ordered list of competencies for progress UI. */
export function orderedCompetencies() {
  return topoOrder(COMPETENCIES)
}

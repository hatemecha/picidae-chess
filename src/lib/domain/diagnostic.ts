import type { DiagnosticRecord, Exercise, LearnerState } from './types'
import { clamp, createCompetencyState, itemDifficulty, predictSuccess, round } from './mastery'
import { acceptedFirstMoves, legalMoves } from './chessTools'

export interface DiagnosticArea {
  id: string
  competencies: string[]
  maxItems: number
  bank: (ex: Exercise) => boolean
}

export const DIAGNOSTIC_AREAS: DiagnosticArea[] = [
  {
    id: 'rules',
    competencies: ['rules.movement', 'rules.check'],
    maxItems: 2,
    bank: (ex) => ex.competencyId === 'rules.movement' || ex.competencyId === 'rules.check'
  },
  {
    id: 'vision',
    competencies: ['vision.squares', 'vision.threats'],
    maxItems: 2,
    bank: (ex) => ex.competencyId === 'vision.squares' || ex.competencyId === 'vision.threats'
  },
  {
    id: 'tactics',
    competencies: [
      'tactics.mate-basic',
      'tactics.mate-patterns',
      'tactics.backrank',
      'tactics.fork',
      'tactics.pin',
      'tactics.skewer',
      'tactics.discovered',
      'tactics.deflection',
      'tactics.removing-defender'
    ],
    maxItems: 2,
    bank: (ex) =>
      ex.kind === 'move' &&
      [
        'tactics.mate-basic',
        'tactics.mate-patterns',
        'tactics.backrank',
        'tactics.fork',
        'tactics.pin',
        'tactics.skewer',
        'tactics.discovered',
        'tactics.deflection',
        'tactics.removing-defender'
      ].includes(ex.competencyId)
  },
  {
    id: 'calculation',
    competencies: ['calculation.candidates', 'tactics.intermediate'],
    maxItems: 2,
    bank: (ex) =>
      ex.kind === 'move' &&
      (ex.competencyId === 'calculation.candidates' || ex.competencyId === 'tactics.intermediate')
  },
  {
    id: 'defense',
    competencies: ['defense.prophylaxis', 'defense.defend'],
    maxItems: 2,
    bank: (ex) =>
      ex.kind === 'move' && (ex.competencyId === 'defense.prophylaxis' || ex.competencyId === 'defense.defend')
  },
  {
    id: 'strategy',
    competencies: ['opening.principles', 'positional.activity', 'positional.pawns', 'positional.weaknesses', 'positional.plan'],
    maxItems: 2,
    bank: (ex) => ex.mode === 'strategy' && ex.kind === 'move'
  },
  {
    id: 'endgame',
    competencies: ['endgame.basics', 'endgame.technique', 'endgame.defense'],
    maxItems: 2,
    bank: (ex) =>
      ex.kind === 'move' &&
      ['endgame.basics', 'endgame.technique', 'endgame.defense'].includes(ex.competencyId)
  }
]

export interface DiagnosticAnswer {
  exerciseId: string
  competencyId: string
  areaId: string
  correct: boolean
  rating: number
  at: number
}

export interface AreaProgress {
  ability: number
  asked: number
  correct: number
  itemIds: string[]
  done: boolean
  competenceCounts: Record<string, number>
}

export interface DiagnosticState {
  areas: Record<string, AreaProgress>
  order: string[]
  areaIndex: number
  answers: DiagnosticAnswer[]
  currentItemId: string | null
  finished: boolean
  stoppedEarly: boolean
  skippedAreas: string[]
  ruleFails: number
}

function initAreas(): Record<string, AreaProgress> {
  return Object.fromEntries(
    DIAGNOSTIC_AREAS.map((a) => [
      a.id,
      { ability: 0, asked: 0, correct: 0, itemIds: [], done: false, competenceCounts: {} }
    ])
  )
}

/** Upper bound on the number of questions (areas stop earlier when evidence is sufficient). */
export function diagnosticMaxItems(): number {
  return DIAGNOSTIC_AREAS.reduce((s, a) => s + a.maxItems, 0)
}

export function createDiagnostic(): DiagnosticState {
  const state: DiagnosticState = {
    areas: initAreas(),
    order: DIAGNOSTIC_AREAS.map((a) => a.id),
    areaIndex: 0,
    answers: [],
    currentItemId: null,
    finished: false,
    stoppedEarly: false,
    skippedAreas: [],
    ruleFails: 0
  }
  return advanceToOpenArea(state)
}

function advanceToOpenArea(state: DiagnosticState): DiagnosticState {
  const s = { ...state, areas: { ...state.areas } }
  while (s.areaIndex < s.order.length) {
    const area = DIAGNOSTIC_AREAS.find((a) => a.id === s.order[s.areaIndex])!
    const prog = s.areas[area.id]!
    if (prog.done || prog.asked >= area.maxItems) {
      if (!prog.done) s.areas[area.id] = { ...prog, done: true }
      s.areaIndex += 1
      continue
    }
    break
  }
  if (s.areaIndex >= s.order.length) {
    s.finished = true
    s.currentItemId = null
  }
  return s
}

function allDiagnosticItems(bank: Exercise[]): Exercise[] {
  const areaMatch = (ex: Exercise): DiagnosticArea | undefined => DIAGNOSTIC_AREAS.find((a) => a.bank(ex))
  const out: Exercise[] = []
  for (const ex of bank) {
    if (ex.kind === 'play') continue
    if (ex.source.name === 'personal') continue
    if (areaMatch(ex)) out.push(ex)
  }
  return out
}

/** Chooses the next item for the current area if none is pending. Pure and deterministic. */
export function nextDiagnosticItem(state: DiagnosticState, bank: Exercise[]): { state: DiagnosticState; exercise: Exercise | null } {
  if (state.finished) return { state, exercise: null }
  const items = allDiagnosticItems(bank)
  if (state.currentItemId) {
    const ex = items.find((e) => e.id === state.currentItemId) ?? bank.find((e) => e.id === state.currentItemId)
    if (ex) return { state, exercise: ex }
  }
  let s = advanceToOpenArea(state)
  if (s.finished) return { state: s, exercise: null }
  const areaId = s.order[s.areaIndex]!
  const area = DIAGNOSTIC_AREAS.find((a) => a.id === areaId)!
  const prog = s.areas[areaId]!
  const used = new Set(s.answers.map((a) => a.exerciseId))
  const candidates = items.filter(
    (ex) => area.bank(ex) && !used.has(ex.id) && !prog.itemIds.includes(ex.id)
  )
  if (candidates.length === 0) {
    s = { ...s, areas: { ...s.areas, [areaId]: { ...prog, done: true } }, areaIndex: s.areaIndex + 1 }
    s = advanceToOpenArea(s)
    return nextDiagnosticItem(s, bank)
  }
  const target = prog.ability
  const scored = candidates
    .map((ex) => {
      const compPenalty = (prog.competenceCounts[ex.competencyId] ?? 0) * 0.35
      const diff = itemDifficulty(ex)
      const dist = Math.abs(diff - target)
      // Prefer unseen competencies and items close to the current estimated ability.
      return { ex, score: dist + compPenalty + (ex.kind === 'choice' ? -0.05 : 0) }
    })
    .sort((a, b) => a.score - b.score || a.ex.rating - b.ex.rating || a.ex.id.localeCompare(b.ex.id))
  const chosen = scored[0]!.ex
  s = { ...s, currentItemId: chosen.id }
  return { state: s, exercise: chosen }
}

/** True when the answer is accepted as first move / correct option. */
export function isDiagnosticCorrect(ex: Exercise, answer: { uci?: string; options?: number[] }): boolean {
  if (ex.kind === 'choice') {
    if (!ex.choice || !answer.options) return false
    const a = [...answer.options].sort((x, y) => x - y)
    const c = [...ex.choice.correct].sort((x, y) => x - y)
    return a.length === c.length && a.every((v, i) => v === c[i])
  }
  if (!answer.uci) return false
  if (ex.mode === 'strategy' || ex.kind === 'move') return acceptedFirstMoves(ex).includes(answer.uci)
  return false
}

/** Records the answer to the current item and decides whether the area or the assessment ends. */
export function answerDiagnosticItem(
  state: DiagnosticState,
  correct: boolean,
  at: number,
  bank: Exercise[]
): DiagnosticState {
  if (!state.currentItemId || state.finished) return state
  const items = allDiagnosticItems(bank)
  const ex = items.find((e) => e.id === state.currentItemId) ?? bank.find((e) => e.id === state.currentItemId)
  if (!ex) return state
  const areaId = state.order[state.areaIndex]!
  const area = DIAGNOSTIC_AREAS.find((a) => a.id === areaId)!
  const prog = state.areas[areaId]!
  const diff = itemDifficulty(ex)
  const p = predictSuccess(prog.ability, diff)
  const outcome = correct ? 1 : 0
  const gain = 0.55
  const ability = round(clamp(prog.ability + gain * (outcome - p) * 1.8, -3, 3))
  const competenceCounts = { ...prog.competenceCounts }
  competenceCounts[ex.competencyId] = (competenceCounts[ex.competencyId] ?? 0) + 1
  const nextProg: AreaProgress = {
    ability,
    asked: prog.asked + 1,
    correct: prog.correct + (correct ? 1 : 0),
    itemIds: [...prog.itemIds, ex.id],
    done: prog.asked + 1 >= area.maxItems,
    competenceCounts
  }
  const answers = [
    ...state.answers,
    { exerciseId: ex.id, competencyId: ex.competencyId, areaId, correct, rating: ex.rating, at }
  ]
  let s: DiagnosticState = {
    ...state,
    areas: { ...state.areas, [areaId]: nextProg },
    answers,
    currentItemId: null,
    ruleFails: state.ruleFails + (areaId === 'rules' && !correct ? 1 : 0)
  }
  // Progressive safeguard: a complete beginner who misses both rules questions should not be
  // pushed through tactics or endgames. Stop early and estimate the rest conservatively.
  if (areaId === 'rules' && nextProg.asked >= 2 && s.answers.filter((a) => a.areaId === 'rules' && !a.correct).length === 2) {
    const skipped = state.order.slice(state.areaIndex + 1)
    s = {
      ...s,
      finished: true,
      stoppedEarly: true,
      skippedAreas: skipped,
      areas: {
        ...s.areas,
        rules: { ...nextProg, done: true }
      }
    }
    return s
  }
  if (nextProg.done) {
    s = { ...s, areaIndex: s.areaIndex + 1 }
  }
  s = advanceToOpenArea(s)
  return s
}

/** Ends the assessment voluntarily; unanswered areas are estimated conservatively and marked skipped. */
export function finishDiagnosticEarly(state: DiagnosticState): DiagnosticState {
  if (state.finished) return state
  const skipped = state.order.slice(state.areaIndex)
  return { ...state, finished: true, stoppedEarly: true, skippedAreas: skipped, currentItemId: null }
}

export function buildDiagnosticRecord(state: DiagnosticState, now: number): DiagnosticRecord {
  const estimates: DiagnosticRecord['estimates'] = []
  for (const area of DIAGNOSTIC_AREAS) {
    const prog = state.areas[area.id]!
    const skipped = state.skippedAreas.includes(area.id) || prog.asked === 0
    const baseAbility = skipped
      ? area.id === 'rules'
        ? -1.9
        : -1.2
      : prog.ability
    for (const comp of area.competencies) {
      const asked = prog.competenceCounts[comp] ?? 0
      const ability = round(clamp(baseAbility + (asked > 0 ? 0 : 0), -3, 3))
      const uncertainty = skipped
        ? 1.4
        : round(clamp(1.4 - 0.22 * prog.asked - 0.05 * asked, 0.45, 1.4))
      estimates.push({ competencyId: comp, ability, uncertainty, evidenceCount: asked })
    }
  }
  const rulesProg = state.areas.rules!
  const ruleKnowledge: DiagnosticRecord['ruleKnowledge'] =
    rulesProg.asked === 0 || rulesProg.correct === 0
      ? 'unknown'
      : rulesProg.correct === rulesProg.asked && rulesProg.asked >= 2
        ? 'solid'
        : 'basic'
  // Ensure competencies without an explicit area (e.g. tactics.intermediate) still get an estimate.
  for (const c of [
    'calculation.candidates',
    'tactics.intermediate',
    'defense.prophylaxis',
    'defense.defend',
    'vision.threats',
    'clock.management'
  ]) {
    if (!estimates.some((e) => e.competencyId === c)) {
      estimates.push({ competencyId: c, ability: -1, uncertainty: 1.4, evidenceCount: 0 })
    }
  }
  return {
    completedAt: now,
    missedIds: state.answers.filter((a) => !a.correct).map((a) => a.exerciseId),
    estimates,
    ruleKnowledge,
    skipped: state.skippedAreas
  }
}

export function applyDiagnosticToState(learner: LearnerState, record: DiagnosticRecord): LearnerState {
  const next: LearnerState = { ...learner, diagnostic: record, competencies: { ...learner.competencies } }
  for (const est of record.estimates) {
    if (next.competencies[est.competencyId]?.attempts) continue
    const c = createCompetencyState(est.competencyId, { ability: est.ability, uncertainty: est.uncertainty })
    if (est.evidenceCount > 0) {
      c.stage = 'practicing'
      c.attempts = est.evidenceCount
      c.stageHistory.push({ stage: 'practicing', at: record.completedAt, reason: 'diagnostic' })
    }
    next.competencies[est.competencyId] = c
  }
  return next
}

/** All legal moves in the current position, used by diagnostic views for quick validation. */
export function diagnosticLegalMoves(fen: string): string[] {
  return legalMoves(fen).map((m) => m.from + m.to + (m.promotion ?? ''))
}

/**
 * Training plan proposed by the optional language model and applied only when the learner accepts it.
 * Everything is validated here: unknown concepts, actions or durations are dropped, texts are
 * bounded, and a plan without a valid focus or routine is discarded.
 */

export type CoachAction = 'train' | 'assessment' | 'review' | 'rest'

export interface CoachDay {
  day: number
  action: CoachAction
  minutes?: number
  note: string
}

export type MixLevel = 'none' | 'less' | 'normal' | 'more'

export interface CoachPlan {
  /** What the plan changes and why, in two or three sentences (not a restatement of the profile). */
  why: string
  /** Concepts to prioritise, most important first (1 to 3). */
  focus: { id: string; why: string }[]
  /** Concepts the learner already handles: no longer introduced or prioritised (game needs still win). */
  skip: { id: string; why: string }[]
  /** How much of each session goes to the learner's own mistakes and to new concepts. */
  mix: { personal: Exclude<MixLevel, 'none'>; newConcepts: MixLevel }
  /** Checklist shown before the learner's moves during sessions. */
  routine: string
  /** Shown after a failed attempt. */
  afterMistake?: string
  /** Session length the plan asks for. */
  minutes: number
  week: CoachDay[]
}

export type CoachActivity = Exclude<CoachAction, 'rest'>

export interface AppliedCoachPlan extends CoachPlan {
  appliedAt: number
  /** `at` of the report that proposed it. */
  sourceAt: number
  model: string
  /** Default session length before applying, restored when the plan is removed. */
  prevMinutes: number
  /** Week entries already done (rest entries are marked when a later step is done). */
  done: { day: number; at: number }[]
  /** Concept stages when the plan was applied, to notice progress worth a new plan. */
  stages: Record<string, string>
}

export const SESSION_MINUTES = [5, 15, 30, 60] as const
export const COACH_ACTIONS: CoachAction[] = ['train', 'assessment', 'review', 'rest']
/** Planner weight of each focus concept, by position (game needs are normalised to 0..1). */
export const COACH_FOCUS_WEIGHTS = [0.9, 0.75, 0.6]
export const MIX_LEVELS: MixLevel[] = ['none', 'less', 'normal', 'more']
/** Multipliers applied by the planner to the number of personal mistakes and new-concept items. */
export const MIX_FACTOR: Record<MixLevel, number> = { none: 0, less: 0.5, normal: 1, more: 1.6 }
/** A concept with a game need at or above this cannot be skipped, whatever the model says. */
export const SKIP_MAX_NEED = 0.2

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '')

function nearestMinutes(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v)
  if (!Number.isFinite(n)) return 15
  return SESSION_MINUTES.reduce((best, m) => (Math.abs(m - n) < Math.abs(best - n) ? m : best), 15 as number)
}

/** Accepts the model's shape (focus[].concept, sessionMinutes) and the stored one (focus[].id, minutes). */
export function normalizeCoachPlan(raw: unknown, validIds: ReadonlySet<string>): CoachPlan | undefined {
  if (!isObj(raw)) return undefined
  const focus: CoachPlan['focus'] = []
  for (const f of Array.isArray(raw.focus) ? raw.focus : []) {
    if (!isObj(f)) continue
    const id = typeof f.id === 'string' ? f.id : typeof f.concept === 'string' ? f.concept : ''
    if (!validIds.has(id) || focus.some((x) => x.id === id)) continue
    focus.push({ id, why: text(f.why, 200) })
    if (focus.length === 3) break
  }
  const routine = text(raw.routine, 160)
  if (!focus.length || !routine) return undefined
  const skip: CoachPlan['skip'] = []
  for (const f of Array.isArray(raw.skip) ? raw.skip : []) {
    if (!isObj(f)) continue
    const id = typeof f.id === 'string' ? f.id : typeof f.concept === 'string' ? f.concept : ''
    if (!validIds.has(id) || focus.some((x) => x.id === id) || skip.some((x) => x.id === id)) continue
    skip.push({ id, why: text(f.why, 160) })
    if (skip.length === 8) break
  }
  const mixRaw = isObj(raw.mix) ? raw.mix : {}
  const level = (v: unknown): MixLevel => (MIX_LEVELS.includes(v as MixLevel) ? (v as MixLevel) : 'normal')
  const personal = level(mixRaw.personal)
  const mix: CoachPlan['mix'] = { personal: personal === 'none' ? 'less' : personal, newConcepts: level(mixRaw.newConcepts) }
  const week: CoachDay[] = []
  for (const d of Array.isArray(raw.week) ? raw.week : []) {
    if (!isObj(d)) continue
    const day = typeof d.day === 'number' ? Math.round(d.day) : NaN
    const action = d.action as CoachAction
    if (!(day >= 1 && day <= 7) || !COACH_ACTIONS.includes(action) || week.some((x) => x.day === day)) continue
    const minutes = typeof d.minutes === 'number' && Number.isFinite(d.minutes) ? Math.min(60, Math.max(5, Math.round(d.minutes))) : undefined
    week.push({ day, action, ...(minutes !== undefined && action === 'train' ? { minutes } : {}), note: text(d.note, 140) })
  }
  week.sort((a, b) => a.day - b.day)
  const afterMistake = text(raw.afterMistake, 160)
  const why = text(raw.why, 400)
  return { why, focus, skip, mix, routine, ...(afterMistake ? { afterMistake } : {}), minutes: nearestMinutes(raw.sessionMinutes ?? raw.minutes), week }
}

/**
 * Reads the model's answer: a JSON object with the plan at the top level (or, from older prompts,
 * `{ report, plan }`), possibly inside a code fence. Anything else is kept as plain text without a plan.
 */
export function parseCoachAnswer(answer: string, validIds: ReadonlySet<string>): { report: string; plan?: CoachPlan; planMissing: boolean } {
  const s = answer.replace(/```(?:json)?/gi, '')
  const a = s.indexOf('{')
  const b = s.lastIndexOf('}')
  if (a >= 0 && b > a) {
    try {
      const j = JSON.parse(s.slice(a, b + 1)) as unknown
      if (isObj(j)) {
        // Older prompts asked for a long report next to the plan: kept as it was, with no «why».
        const legacy = isObj(j.plan)
        const plan = normalizeCoachPlan(legacy ? j.plan : j, validIds)
        const report = legacy && typeof j.report === 'string' ? j.report.trim() : plan?.why || text(j.report, 20000) || text(j.why, 400)
        if (plan) return { report, plan, planMissing: false }
        if (report) return { report, planMissing: true }
      }
    } catch {
      // Not JSON: treated as plain text below.
    }
  }
  return { report: answer.trim(), planMissing: true }
}

/** Snapshot of a concept for the deterministic layer that keeps an applied plan current. */
export interface ConceptNow {
  stage?: string
  /** Normalised game need (0..1). */
  need: number
  /** Listed as fixed in the current stage of real games. */
  fixed: boolean
}

/** The learner has moved past a focus concept since the plan was written. */
export function focusSettled(c: ConceptNow): boolean {
  return (c.stage === 'consolidated' || c.fixed) && c.need < SKIP_MAX_NEED
}

/**
 * Focus weights of an applied plan as they stand today: a concept the learner has consolidated or
 * fixed in games drops out, a learned one weighs half. Between two AI updates the plan keeps up.
 */
export function effectiveFocus(plan: Pick<CoachPlan, 'focus'>, now: (id: string) => ConceptNow): { id: string; weight: number }[] {
  return plan.focus.flatMap((f, i) => {
    const c = now(f.id)
    if (focusSettled(c)) return []
    const base = COACH_FOCUS_WEIGHTS[i] ?? 0.5
    return [{ id: f.id, weight: c.stage === 'learned' && c.need < SKIP_MAX_NEED ? base / 2 : base }]
  })
}

/** Skipped concepts still in force: never one that the games currently show as a need. */
export function effectiveSkip(plan: Pick<CoachPlan, 'skip'>, now: (id: string) => ConceptNow): string[] {
  return plan.skip.filter((s) => now(s.id).need < SKIP_MAX_NEED).map((s) => s.id)
}

const dayStart = (ts: number) => {
  const d = new Date(ts)
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
}
const daysBetween = (a: number, b: number) => Math.round((dayStart(b) - dayStart(a)) / 86_400_000)

export function sameDay(a: number, b: number): boolean {
  return dayStart(a) === dayStart(b)
}

export interface CoachProgress {
  /** Next entry to do: the week is a sequence, followed whenever the learner comes back. */
  current?: CoachDay
  /** Something from the plan was done today. */
  doneToday: boolean
  /** Work entries (not rest) done and in total. */
  done: number
  total: number
  over: boolean
}

/**
 * Where the learner is in the plan's week. Entries go in order, not by calendar: someone who trains
 * on random days picks up the next step. A rest entry counts as taken once a whole day has passed
 * without training after the previous step; doing the next step also takes it.
 */
export function coachProgress(plan: Pick<AppliedCoachPlan, 'week' | 'done'>, now: number): CoachProgress {
  const doneDays = new Set(plan.done.map((d) => d.day))
  const last = plan.done.length ? Math.max(...plan.done.map((d) => d.at)) : undefined
  const gap = last === undefined ? Infinity : daysBetween(last, now)
  const work = plan.week.filter((d) => d.action !== 'rest')
  const done = work.filter((d) => doneDays.has(d.day)).length
  const current = plan.week.find((d) => !doneDays.has(d.day) && !(d.action === 'rest' && gap >= 2))
  return {
    ...(current ? { current } : {}),
    doneToday: last !== undefined && gap === 0,
    done,
    total: work.length,
    over: work.length > 0 && done === work.length
  }
}

/**
 * Marks the step that an activity completes: the next pending one of that kind among the next two
 * work entries (some freedom of order), plus any rest entries before it. Null when none matches.
 */
export function markCoachDone(plan: Pick<AppliedCoachPlan, 'week' | 'done'>, kind: CoachActivity, now: number): AppliedCoachPlan['done'] | null {
  const doneDays = new Set(plan.done.map((d) => d.day))
  const pending = plan.week.filter((d) => !doneDays.has(d.day) && d.action !== 'rest')
  const target = pending.slice(0, 2).find((d) => d.action === kind)
  if (!target) return null
  const rests = plan.week.filter((d) => d.action === 'rest' && d.day < target.day && !doneDays.has(d.day))
  return [...plan.done, ...rests.map((d) => ({ day: d.day, at: now })), { day: target.day, at: now }]
}

export interface RefreshInput {
  now: number
  plan?: { appliedAt: number; over: boolean }
  /** Last automatic attempt and whether it worked. */
  last?: { at: number; ok: boolean }
  /** Enough evidence for a first plan (analysed games, an assessment game or a few sessions). */
  hasData: boolean
  /** Evidence since the plan was applied. */
  newGames: number
  newAssessments: number
  newSessions: number
  stageChanges: number
}

export type RefreshReason = 'none' | 'assessment' | 'weekOver' | 'stale' | 'games' | 'progress'

/** Minimum time between two automatic updates, unless an assessment game or the end of the week asks for one. */
export const AUTO_MIN_HOURS = 20
/** Even then, never two attempts this close (minutes). */
export const AUTO_RETRY_MINUTES = 10
/** A plan older than this is rewritten with whatever evidence exists. */
export const PLAN_MAX_DAYS = 10

/** Why the applied plan should be rewritten now, or null. Pure. */
export function refreshReason(i: RefreshInput): RefreshReason | null {
  const since = i.last ? i.now - i.last.at : Infinity
  if (since < AUTO_RETRY_MINUTES * 60_000) return null
  // After a failed call (key, balance, network) wait a full period: the learner can still ask by hand.
  if (i.last && !i.last.ok && since < AUTO_MIN_HOURS * 3_600_000) return null
  if (!i.plan) return i.hasData ? 'none' : null
  if (i.newAssessments > 0) return 'assessment'
  if (i.plan.over) return 'weekOver'
  if (since < AUTO_MIN_HOURS * 3_600_000) return null
  if (i.now - i.plan.appliedAt > PLAN_MAX_DAYS * 86_400_000) return 'stale'
  if (i.newGames >= 5) return 'games'
  if (i.newSessions >= 4 || i.stageChanges >= 3) return 'progress'
  return null
}

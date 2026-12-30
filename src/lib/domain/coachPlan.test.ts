import { describe, expect, it } from 'vitest'
import {
  coachProgress,
  effectiveFocus,
  effectiveSkip,
  markCoachDone,
  normalizeCoachPlan,
  parseCoachAnswer,
  refreshReason,
  type AppliedCoachPlan,
  type ConceptNow
} from './coachPlan'
import { recommendNext } from './home'
import { migrateLearnerState } from './migrations'
import { createEmptyState } from './mastery'
import type { StyleProfile } from './style'

const IDS = new Set(['vision.threats', 'tactics.fork', 'opening.principles'])
const answer = {
  report: 'Juegas rápido.\n\nTus amenazas.',
  plan: {
    focus: [
      { concept: 'vision.threats', why: 'La mitad de tus errores serios ignoraron una amenaza.' },
      { concept: 'made.up', why: 'x' },
      { concept: 'vision.threats', why: 'duplicado' },
      { concept: 'opening.principles', why: 'Rey sin enrocar.' }
    ],
    routine: 'Antes de mover: ¿qué amenaza el rival?',
    afterMistake: 'Para y mira el tablero entero.',
    sessionMinutes: 20,
    week: [
      { day: 2, action: 'assessment', note: 'Sin reloj' },
      { day: 1, action: 'train', minutes: 15, note: 'Amenazas' },
      { day: 9, action: 'train', note: 'fuera de rango' },
      { day: 3, action: 'party', note: 'acción inválida' },
      { day: 4, action: 'rest', minutes: 30, note: '' }
    ]
  }
}

describe('coach plan from the language model', () => {
  it('keeps only known concepts, valid days and actions, and the nearest session length', () => {
    const plan = normalizeCoachPlan(answer.plan, IDS)!
    expect(plan.focus.map((f) => f.id)).toEqual(['vision.threats', 'opening.principles'])
    expect(plan.minutes).toBe(15)
    expect(plan.week.map((d) => [d.day, d.action])).toEqual([[1, 'train'], [2, 'assessment'], [4, 'rest']])
    expect(plan.week[2]).not.toHaveProperty('minutes')
    expect(plan.afterMistake).toBe('Para y mira el tablero entero.')
  })

  it('discards a plan without a valid focus or routine', () => {
    expect(normalizeCoachPlan({ ...answer.plan, focus: [{ concept: 'nope' }] }, IDS)).toBeUndefined()
    expect(normalizeCoachPlan({ ...answer.plan, routine: '  ' }, IDS)).toBeUndefined()
  })

  it('reads JSON inside a code fence and falls back to plain text', () => {
    const fenced = 'Claro:\n```json\n' + JSON.stringify(answer) + '\n```'
    const parsed = parseCoachAnswer(fenced, IDS)
    expect(parsed.report).toBe('Juegas rápido.\n\nTus amenazas.')
    expect(parsed.plan?.focus).toHaveLength(2)
    expect(parsed.planMissing).toBe(false)
    expect(parseCoachAnswer('Solo texto, sin JSON.', IDS)).toEqual({ report: 'Solo texto, sin JSON.', planMissing: true })
    expect(parseCoachAnswer(JSON.stringify({ report: 'Hola', plan: { focus: [] } }), IDS)).toEqual({ report: 'Hola', planMissing: true })
  })

  it('reads the plan at the top level with what to skip and the session mix', () => {
    const top = { why: 'Dejo de lado las reglas.', ...answer.plan, skip: [{ concept: 'tactics.fork', why: 'Lo resuelves bien.' }, { concept: 'vision.threats', why: 'también en focus' }, { concept: 'nope' }], mix: { personal: 'none', newConcepts: 'lots' } }
    const parsed = parseCoachAnswer(JSON.stringify(top), IDS)
    expect(parsed.report).toBe('Dejo de lado las reglas.')
    expect(parsed.plan?.skip).toEqual([{ id: 'tactics.fork', why: 'Lo resuelves bien.' }])
    // Own mistakes never drop to zero; an unknown level is the default.
    expect(parsed.plan?.mix).toEqual({ personal: 'less', newConcepts: 'normal' })
  })

  it('keeps an applied plan current between two AI updates', () => {
    const plan = { focus: [{ id: 'vision.threats', why: '' }, { id: 'tactics.fork', why: '' }, { id: 'opening.principles', why: '' }], skip: [{ id: 'tactics.fork', why: '' }, { id: 'rules.check', why: '' }] }
    const now: Record<string, ConceptNow> = {
      'vision.threats': { stage: 'consolidated', need: 0, fixed: false },
      'tactics.fork': { stage: 'learned', need: 0, fixed: false },
      'opening.principles': { stage: 'practicing', need: 0.1, fixed: false },
      'rules.check': { stage: 'learned', need: 0.5, fixed: false }
    }
    const get = (id: string) => now[id] ?? { need: 0, fixed: false }
    expect(effectiveFocus(plan, get)).toEqual([{ id: 'tactics.fork', weight: 0.375 }, { id: 'opening.principles', weight: 0.6 }])
    // A skipped concept that the games show again is back in training.
    expect(effectiveSkip(plan, get)).toEqual(['tactics.fork'])
  })

  it('follows the week in order whenever the learner comes back, not by calendar', () => {
    const week = normalizeCoachPlan({ ...answer.plan, week: [
      { day: 1, action: 'train', minutes: 15, note: 'a' },
      { day: 2, action: 'rest', note: 'b' },
      { day: 3, action: 'assessment', note: 'c' },
      { day: 4, action: 'train', note: 'd' }
    ] }, IDS)!.week
    const mon = new Date(2026, 11, 28, 10).getTime()
    const day = (n: number) => mon + n * 86_400_000
    let plan: Pick<AppliedCoachPlan, 'week' | 'done'> = { week, done: [] }
    expect(coachProgress(plan, mon)).toMatchObject({ current: { day: 1 }, doneToday: false, done: 0, total: 3, over: false })
    plan = { week, done: markCoachDone(plan, 'train', mon)! }
    expect(coachProgress(plan, mon)).toMatchObject({ current: { day: 2 }, doneToday: true, done: 1 })
    // Back the next day: rest is suggested. A day later it counts as taken.
    expect(coachProgress(plan, day(1)).current?.day).toBe(2)
    expect(coachProgress(plan, day(4)).current?.day).toBe(3)
    // Training on the rest day still counts: it takes the rest and the next training step.
    expect(markCoachDone(plan, 'review', day(1))).toBeNull()
    const trained = markCoachDone(plan, 'train', day(1))!
    expect(trained.map((d) => d.day)).toEqual([1, 2, 4])
    plan = { week, done: trained }
    expect(coachProgress(plan, day(2)).current?.day).toBe(3)
    plan = { week, done: markCoachDone(plan, 'assessment', day(2))! }
    expect(coachProgress(plan, day(2))).toMatchObject({ done: 3, total: 3, over: true })
    expect(coachProgress(plan, day(2)).current).toBeUndefined()
  })

  it('asks for a new plan only with new evidence, and never too often', () => {
    const now = Date.UTC(2026, 11, 30, 12)
    const h = 3_600_000
    const base = { now, hasData: true, newGames: 0, newAssessments: 0, newSessions: 0, stageChanges: 0 }
    const plan = { appliedAt: now - 30 * h, over: false }
    expect(refreshReason({ ...base, hasData: false })).toBeNull()
    expect(refreshReason(base)).toBe('none')
    expect(refreshReason({ ...base, plan })).toBeNull()
    expect(refreshReason({ ...base, plan, newAssessments: 1, last: { at: now - 30 * 60_000, ok: true } })).toBe('assessment')
    expect(refreshReason({ ...base, plan, newAssessments: 1, last: { at: now - 5 * 60_000, ok: true } })).toBeNull()
    expect(refreshReason({ ...base, plan: { ...plan, over: true } })).toBe('weekOver')
    expect(refreshReason({ ...base, plan, newGames: 5, last: { at: now - 2 * h, ok: true } })).toBeNull()
    expect(refreshReason({ ...base, plan, newGames: 5, last: { at: now - 21 * h, ok: true } })).toBe('games')
    expect(refreshReason({ ...base, plan, newSessions: 4 })).toBe('progress')
    expect(refreshReason({ ...base, plan: { ...plan, appliedAt: now - 11 * 24 * h } })).toBe('stale')
    // After a failed call it waits a full period, even after an assessment game.
    expect(refreshReason({ ...base, plan, newAssessments: 1, last: { at: now - 2 * h, ok: false } })).toBeNull()
  })

  it('makes the home screen follow today’s entry until it is done', () => {
    const style: StyleProfile = { traits: [], strengths: [], gamesUsed: 0, timedGames: 0 } as unknown as StyleProfile
    const base = { now: 0, activeSession: false, assessmentDraft: false, assessmentsPlayed: 3, gamesAnalyzed: 10, personalInPlan: 4, planItems: 10, style }
    const day = { day: 2, action: 'assessment' as const, note: 'Sin reloj' }
    expect(recommendNext({ ...base, coachToday: { day, done: false } })).toEqual({ door: 'assessment', key: 'next.coach', params: { day: 2, note: 'Sin reloj' } })
    expect(recommendNext({ ...base, coachToday: { day, done: true } }).key).toBe('next.personal')
    expect(recommendNext({ ...base, coachToday: { day: { ...day, action: 'rest' }, done: false } }).key).toBe('next.coachRest')
    expect(recommendNext({ ...base, activeSession: true, coachToday: { day, done: false } }).key).toBe('next.resumeSession')
  })

  it('survives a reload and drops an applied plan that no longer validates', () => {
    const now = Date.UTC(2026, 11, 30)
    const plan = normalizeCoachPlan({ ...answer.plan, focus: [{ concept: 'vision.threats', why: 'x' }] }, new Set(['vision.threats']))!
    const raw = { ...createEmptyState(now), coachPlan: { ...plan, appliedAt: now, sourceAt: now, model: 'claude-haiku-5-5', prevMinutes: 10, done: [{ day: 1, at: now }, { day: 1, at: now }, { day: 9, at: now }], stages: { 'vision.threats': 'learned', bogus: 'x' } } }
    const s = migrateLearnerState(JSON.parse(JSON.stringify(raw)), now)
    expect(s.coachPlan?.focus[0]?.id).toBe('vision.threats')
    expect(s.coachPlan?.prevMinutes).toBe(10)
    expect(s.coachPlan?.done).toEqual([{ day: 1, at: now }])
    expect(s.coachPlan?.stages).toEqual({ 'vision.threats': 'learned' })
    const broken = { ...raw, coachPlan: { ...raw.coachPlan, focus: [{ id: 'gone' }] } }
    expect(migrateLearnerState(JSON.parse(JSON.stringify(broken)), now).coachPlan).toBeUndefined()
  })
})
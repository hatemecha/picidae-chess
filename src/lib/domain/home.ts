import type { StyleProfile } from './style'
import type { CoachDay } from './coachPlan'

export type Door = 'assessment' | 'training' | 'profile'

export interface NextStepInput {
  now: number
  activeSession: boolean
  assessmentDraft: boolean
  assessmentsPlayed: number
  lastAssessmentAt?: number
  /** Real (online or PGN) games analysed. */
  gamesAnalyzed: number
  /** Errors from the learner's own games in today's plan. */
  personalInPlan: number
  planItems: number
  style: StyleProfile
  /** Newest real game, to notice a fresh loss. */
  lastGame?: { at: number; result?: 'win' | 'draw' | 'loss' }
  /** Today's entry of an applied coach plan, and whether it is already done. */
  coachToday?: { day: CoachDay; done: boolean }
}

export interface NextStep {
  door: Door
  key: string
  params: Record<string, string | number>
}

/** Days after which a new assessment game is worth more than another training session. */
export const ASSESSMENT_REFRESH_DAYS = 14

/** One recommended next step for the home screen, with the reason shown to the learner. Pure. */
export function recommendNext(i: NextStepInput): NextStep {
  if (i.activeSession) return { door: 'training', key: 'next.resumeSession', params: {} }
  if (i.assessmentDraft) return { door: 'assessment', key: 'next.resumeGame', params: {} }
  const tilt = i.style.traits.some((t) => t.id === 'tiltAfterLoss' || t.id === 'tilt')
  if (tilt && i.lastGame?.result === 'loss' && i.now - i.lastGame.at <= 2 * 3_600_000) {
    return { door: 'training', key: 'next.afterLoss', params: {} }
  }
  const c = i.coachToday
  if (c && !c.done) {
    const params = { day: c.day.day, note: c.day.note }
    if (c.day.action === 'assessment') return { door: 'assessment', key: 'next.coach', params }
    if (c.day.action === 'train') return { door: 'training', key: 'next.coach', params }
    if (c.day.action === 'review') return { door: 'profile', key: 'next.coach', params }
    return { door: 'training', key: 'next.coachRest', params }
  }
  if (i.assessmentsPlayed === 0) return { door: 'assessment', key: i.gamesAnalyzed > 0 ? 'next.firstGameWithGames' : 'next.firstGame', params: {} }
  if (i.personalInPlan > 0) return { door: 'training', key: 'next.personal', params: { count: i.personalInPlan } }
  if (i.lastAssessmentAt !== undefined && i.now - i.lastAssessmentAt > ASSESSMENT_REFRESH_DAYS * 86_400_000) {
    return { door: 'assessment', key: 'next.gameAgain', params: { days: Math.floor((i.now - i.lastAssessmentAt) / 86_400_000) } }
  }
  if (i.planItems > 0) return { door: 'training', key: 'next.train', params: {} }
  return { door: 'assessment', key: 'next.gameAgain', params: { days: Math.floor((i.now - (i.lastAssessmentAt ?? i.now)) / 86_400_000) } }
}
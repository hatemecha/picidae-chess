import { app, applyCoachPlan, coachRefreshReason, persistNow, persistSoon, reportPayload } from './state.svelte'
import { t } from './i18n/index.svelte'
import { CoachError, EXPECTED_ANSWER_CHARS, requestReport } from './coachLlm'
import { parseCoachAnswer, type RefreshReason } from './domain/coachPlan'
import { COMPETENCIES } from './domain/competencies'

/**
 * Generation of the optional AI plan, shared by the profile, the home screen and the end of an
 * assessment game. With automatic updates on (the default), a valid plan goes into force at once and
 * is rewritten by itself when there is new evidence (see refreshReason in domain/coachPlan.ts).
 */

const MAX_REPORT = 20000
const VALID_IDS: ReadonlySet<string> = new Set(COMPETENCIES.map((c) => c.id))

export type CoachPhase = 'sending' | 'thinking' | 'writing'

export const coachRun = $state({
  busy: false,
  phase: 'sending' as CoachPhase,
  /** 0..1 while writing (estimated from the characters received). */
  progress: 0,
  error: null as string | null,
  planMissing: false,
  /** Why the running or last generation started by itself. */
  auto: null as RefreshReason | null
})
let controller: AbortController | null = null

/** A provider that can be called directly (not copy and paste) and has what it needs. */
export function coachCallable(): boolean {
  const c = app.learner.settings.coach
  return !!c && c.provider !== 'manual' && !!c.apiKey && !!c.model && (c.provider !== 'openai' || !!c.baseUrl)
}

/** Automatic updates are on unless the learner turned them off (or removed the AI plan). */
export function coachAutoOn(): boolean {
  return app.learner.settings.coach?.auto !== false
}

export function storeCoachAnswer(answer: string, model: string, cost?: number): void {
  const parsed = parseCoachAnswer(answer, VALID_IDS)
  coachRun.planMissing = parsed.planMissing
  const at = Date.now()
  app.learner.coachReport = {
    text: parsed.report.slice(0, MAX_REPORT),
    at,
    model,
    ...(cost !== undefined ? { cost } : {}),
    ...(parsed.plan ? { plan: parsed.plan } : {})
  }
  if (parsed.plan && coachAutoOn()) applyCoachPlan(parsed.plan, at, model, at)
  // A paid answer is saved at once, not after the usual short delay.
  void persistNow()
}

export async function generateCoachReport(auto: RefreshReason | null = null): Promise<boolean> {
  const coach = app.learner.settings.coach
  if (!coach || coachRun.busy || !coachCallable()) return false
  Object.assign(coachRun, { busy: true, phase: 'sending', progress: 0, error: null, auto })
  controller = new AbortController()
  let ok = false
  // Recorded before the call too: closing the page halfway must not make it ask again at once.
  if (auto) {
    app.learner.coachAuto = { at: Date.now(), ok: true }
    void persistNow()
  }
  try {
    const request = requestReport($state.snapshot(coach), reportPayload(), controller.signal, (chars) => {
      coachRun.phase = 'writing'
      coachRun.progress = Math.min(0.96, chars / EXPECTED_ANSWER_CHARS)
    })
    // Once the request is out, the model reads and thinks before the first characters arrive.
    setTimeout(() => { if (coachRun.busy && coachRun.phase === 'sending') coachRun.phase = 'thinking' }, 900)
    const { text, cost } = await request
    coachRun.progress = 1
    storeCoachAnswer(text, coach.model, cost)
    ok = true
  } catch (e) {
    if ((e as Error).name === 'AbortError') coachRun.error = null
    else if (e instanceof CoachError) coachRun.error = t('coach.report.error.' + e.kind, { status: e.status ?? '' })
    else coachRun.error = t('coach.report.error.http', { status: '' })
  } finally {
    if (auto) {
      app.learner.coachAuto = { at: Date.now(), ok }
      persistSoon()
    }
    coachRun.busy = false
    controller = null
  }
  return ok
}

export function cancelCoachReport(): void {
  controller?.abort()
}

/** Rewrites the plan by itself when there is new evidence. Cheap to call often: it decides from local data. */
export function maybeRefreshCoach(now = Date.now()): void {
  if (coachRun.busy || !coachCallable() || !coachAutoOn()) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  const reason = coachRefreshReason(now)
  if (reason) void generateCoachReport(reason)
}
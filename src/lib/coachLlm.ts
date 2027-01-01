import type { PlayerProfile } from './domain/profile'
import type { StyleProfile, Trait } from './domain/style'
import type { CoachSettings, LearnerState } from './domain/types'
import { COMPETENCIES } from './domain/competencies'
import { coachProgress } from './domain/coachPlan'

/**
 * Optional written report by a language model the learner configures with their own API key.
 * Only aggregated statistics leave the device: no usernames, opponents, game links or PGN.
 * The deterministic profile stays the source of truth and the learner already sees it: the model only
 * configures training (domain/coachPlan.ts): priorities, what to stop spending time on, the session
 * mix, a routine and a week of steps, plus two or three sentences on what changes and why.
 */

export interface ReportText {
  /** Localised title of a competency. */
  comp: (id: string) => string
  /** Localised title and evidence sentence of a trait. */
  trait: (t: Trait) => { title: string; evidence: string }
}

const month = (ts: number) => new Date(ts).toISOString().slice(0, 7)

function ratingSite(learner: LearnerState): string {
  const n = { lichess: 0, 'chess.com': 0 }
  for (const g of learner.games) if (g.source === 'lichess' || g.source === 'chess.com') n[g.source]++
  return n['chess.com'] > n.lichess ? 'Chess.com' : 'Lichess'
}

function currentPlan(learner: LearnerState, now: number) {
  const plan = learner.coachPlan!
  const progress = coachProgress(plan, now)
  const after = (ts: number | undefined) => ts !== undefined && ts > plan.appliedAt
  return {
    daysAgo: Math.floor((now - plan.appliedAt) / 86_400_000),
    focus: plan.focus.map((f) => f.id),
    skip: plan.skip.map((f) => f.id),
    mix: plan.mix,
    sessionMinutes: plan.minutes,
    weekStepsDone: progress.done + ' of ' + progress.total,
    since: {
      sessions: learner.history.filter((h) => h.endedAt > plan.appliedAt).length,
      assessmentGames: learner.games.filter((g) => g.source === 'assessment' && after(g.analyzedAt)).length,
      onlineGames: learner.games.filter((g) => g.source !== 'assessment' && after(g.analyzedAt)).length,
      conceptsChangedStage: Object.entries(learner.competencies).filter(([id, c]) => c.stage !== 'unseen' && plan.stages[id] !== c.stage).map(([id, c]) => ({ id, from: plan.stages[id] ?? 'unseen', to: c.stage }))
    }
  }
}

export function buildReportPayload(profile: PlayerProfile, style: StyleProfile, learner: LearnerState, text: ReportText, now = Date.now()) {
  const evo = profile.evolution
  const assessments = learner.games.filter((g) => g.source === 'assessment' && g.analyzedAt)
  const reflections: Record<string, number> = {}
  for (const g of assessments) for (const r of g.reflections ?? []) reflections[r.reason] = (reflections[r.reason] ?? 0) + 1
  const stages = { practicing: 0, learned: 0, consolidated: 0 }
  for (const c of Object.values(learner.competencies)) if (c.stage in stages) stages[c.stage as keyof typeof stages]++
  const phaseTotal = profile.phase.opening + profile.phase.middlegame + profile.phase.endgame
  return {
    language: learner.settings.lang,
    legend: {
      seriousMistake: 'mistake or blunder according to the engine',
      severityWeights: 'blunder 3, mistake 2, inaccuracy 1, +1 if a win was missed',
      weightedSeverityPerGame: 'sum of severity weights per analysed game, recent games weigh more',
      evalAfterMove12: 'engine evaluation in pawns from the player\'s side after move 12 (+ is better for the player)',
      blundersPerGame: 'blunders, counting missed wins, per analysed game',
      rating: 'median online rating on ' + ratingSite(learner) + ', not an official Elo',
      conceptProgress: 'concepts trained in the app: stage practicing < learned < consolidated, accuracy over the attempts',
      currentPlan: 'the plan now in force and what the student did with it'
    },
    games: { analysed: profile.gamesAnalyzed, assessmentGames: assessments.length, results: profile.results },
    ...(profile.rating ? { rating: { value: profile.rating.raw, site: profile.rating.source, speed: profile.rating.speed } } : {}),
    blundersPerGame: profile.severePerGame,
    mistakesPerGameByKind: profile.errorsPerGame,
    mistakesByPhasePct: phaseTotal > 0
      ? Object.fromEntries(Object.entries(profile.phase).map(([k, v]) => [k, Math.round((v / phaseTotal) * 100)]))
      : null,
    clock: {
      gamesWithClock: profile.time.gamesWithClock,
      seriousMistakesWithClock: profile.time.seriousErrorsWithClock,
      seriousMistakesInTimeTrouble: profile.time.timeTroubleErrors,
      seriousMistakesPlayedInstantlyWithTimeLeft: profile.time.hastyErrors,
      gamesLostOnTime: profile.time.timeoutLosses
    },
    clearlyWinningGames: { total: profile.conversion.winningGames, won: profile.conversion.converted },
    clearlyLosingGames: { total: profile.defense.losingGames, savedDrawOrWin: profile.defense.saved },
    weakestConcepts: profile.needs.slice(0, 6).map((n) => ({ concept: text.comp(n.competencyId), weightedSeverityPerGame: n.perGame, gamesWhereItAppears: n.games, confidence: n.confidence })),
    ...(evo
      ? {
          evolution: {
            clearChange: evo.detected,
            currentStageSince: month(evo.splitAt),
            olderGames: { games: evo.before.games, blundersPerGame: evo.before.severePerGame, rating: evo.before.rating },
            recentGames: { games: evo.now.games, blundersPerGame: evo.now.severePerGame, rating: evo.now.rating },
            conceptsFixed: evo.fixed.map(text.comp),
            conceptsStillFrequent: evo.persistent.map(text.comp),
            conceptsNew: evo.emerging.map(text.comp)
          }
        }
      : {}),
    tendencies: style.traits.map((t) => ({ ...text.trait(t), confidence: t.confidence })),
    strengths: style.strengths.map((t) => text.trait(t).title),
    selfReportedCauses: reflections,
    openings: profile.openings.slice(0, 5).map((o) => ({ name: o.name, side: o.side === 'w' ? 'white' : 'black', games: o.games, scorePct: Math.round(o.score * 100), evalAfterMove12: o.avgEvalAfterOpening === null ? null : Math.round(o.avgEvalAfterOpening / 10) / 10 })),
    training: { sessions: learner.history.length, concepts: stages, ownMistakeExercises: learner.personalExercises.length },
    conceptProgress: Object.entries(learner.competencies)
      .filter(([, c]) => c.stage !== 'unseen')
      .map(([id, c]) => ({ id, stage: c.stage, attempts: c.attempts, accuracyPct: Math.round(c.accuracy * 100) })),
    ...(learner.coachPlan ? { currentPlan: currentPlan(learner, now) } : {}),
    availableConcepts: COMPETENCIES.filter((c) => !c.id.startsWith('rules.') || profile.gamesAnalyzed === 0).map((c) => ({ id: c.id, title: text.comp(c.id) }))
  }
}

export type ReportPayload = ReturnType<typeof buildReportPayload>

const SHAPE = '{"why": "...", "focus": [{"concept": "<id>", "why": "..."}], "skip": [{"concept": "<id>", "why": "..."}], "mix": {"personal": "normal", "newConcepts": "normal"}, "routine": "...", "afterMistake": "...", "sessionMinutes": 15, "week": [{"day": 1, "action": "train", "minutes": 15, "note": "..."}]}'

const SYSTEM: Record<'es' | 'en', string> = {
  es: [
    'Eres un entrenador de ajedrez. Recibes en JSON los datos de un alumno aficionado, calculados por la app Picidae, y tu trabajo es CONFIGURAR su entrenamiento dentro de la app. El alumno ya ve su perfil y sus estadísticas en la app: no se los repitas, no los resumas y no describas cómo juega.',
    'Responde SOLO con un objeto JSON válido, sin texto antes ni después, con esta forma: ' + SHAPE,
    'why: en español, tuteando, 2 o 3 frases (máximo 400 caracteres). Si hay currentPlan: qué cambias respecto a él y por qué (qué das por superado, qué sigue igual, qué ajustas). Si no hay: qué va a trabajar primero y por qué. Sin elogios ni frases de relleno.',
    'focus: 1 a 3 conceptos, del más al menos importante, con un "concept" que sea exactamente un id de availableConcepts y un "why" de una frase (máximo 140 caracteres) con el dato que lo justifica. Prioriza lo que le cuesta partidas (weakestConcepts, conceptsStillFrequent, conceptsNew). No elijas un concepto ya consolidado en conceptProgress salvo que sus partidas lo sigan mostrando.',
    'skip: 0 a 8 conceptos que ya domina y que no deben ocupar más tiempo: consolidados o aprendidos con buena precisión en conceptProgress, los de conceptsFixed, o fundamentos claramente por debajo de su nivel. Nunca uno de weakestConcepts. why: máximo 100 caracteres. La app vuelve a incluirlo sola si sus partidas lo muestran otra vez.',
    'mix.personal ("less", "normal" o "more"): cuánto de cada sesión va a posiciones de sus propios errores (training.ownMistakeExercises); "more" si repite errores, "less" si tiene pocos. mix.newConcepts ("none", "less", "normal" o "more"): "none" si primero debe afianzar lo que practica, "more" si domina la base y avanza rápido.',
    'routine: una rutina concreta para antes de cada jugada, dirigida a su mayor riesgo, en una frase (máximo 140 caracteres). afterMistake: qué hacer justo después de un error (máximo 140 caracteres). La app ya los titula «Antes de cada jugada» y «Después de un error»: no empieces con esas palabras. Los ejercicios y las partidas de evaluación no tienen reloj.',
    'sessionMinutes: 5, 15, 30 o 60, según cuánto entrena (training.sessions; en currentPlan, since.sessions y weekStepsDone) y lo que necesita. Si cumplió pocos pasos, baja la carga.',
    'week: 7 pasos en orden (day de 1 a 7). El alumno no siempre entrena a diario: la app recorre los pasos en orden cada vez que vuelve, así que cada paso debe tener sentido por sí solo. action: "train" (entrenamiento de la app; añade minutes), "assessment" (partida de evaluación contra Stockfish, sin reloj), "review" (repasar los errores de sus partidas en la app) o "rest". note: qué hacer y en qué fijarse (máximo 120 caracteres). Incluye 1 o 2 partidas de evaluación y al menos un descanso.',
    'No inventes cifras ni hechos que no estén en el JSON. Con pocos datos, plan prudente. No prometas mejoras de Elo. No hagas diagnósticos psicológicos. En los textos no cites nombres de campos ni ids: usa los nombres de los conceptos (title en availableConcepts). "Error serio" (error o error grave) no es lo mismo que "error grave" (blunder).'
  ].join('\n'),
  en: [
    'You are a chess coach. You receive, as JSON, the data of an amateur student computed by the Picidae app, and your job is to SET UP their training inside the app. The student already sees their profile and statistics in the app: do not repeat or summarise them, and do not describe how they play.',
    'Reply ONLY with a valid JSON object, with no text before or after it, shaped like this: ' + SHAPE,
    'why: in English, addressing the student directly, 2 or 3 sentences (at most 400 characters). With a currentPlan: what you change from it and why (what is now settled, what stays, what you adjust). Without one: what they will work on first and why. No praise or filler.',
    'focus: 1 to 3 concepts, most important first, each with a "concept" that is exactly an id from availableConcepts and a one-sentence "why" (at most 140 characters) with the data behind it. Put first what costs them games (weakestConcepts, conceptsStillFrequent, conceptsNew). Do not choose a concept already consolidated in conceptProgress unless their games still show it.',
    'skip: 0 to 8 concepts they already handle and that should take no more time: consolidated, or learned with good accuracy, in conceptProgress, those in conceptsFixed, or basics clearly below their level. Never one from weakestConcepts. why: at most 100 characters. The app brings it back by itself if their games show it again.',
    'mix.personal ("less", "normal" or "more"): how much of each session goes to positions from their own mistakes (training.ownMistakeExercises); "more" if they repeat mistakes, "less" if they have few. mix.newConcepts ("none", "less", "normal" or "more"): "none" if they must first settle what they practise, "more" if they handle the basics and progress fast.',
    'routine: one concrete routine before every move, aimed at their biggest risk, in one sentence (at most 140 characters). afterMistake: what to do right after a mistake (at most 140 characters). The app already titles them «Before every move» and «After a mistake»: do not start with those words. Exercises and assessment games have no clock.',
    'sessionMinutes: 5, 15, 30 or 60, depending on how much they train (training.sessions; in currentPlan, since.sessions and weekStepsDone) and what they need. If they completed few steps, lower the load.',
    'week: 7 steps in order (day 1 to 7). The student does not always train daily: the app goes through the steps in order each time they come back, so each step must make sense on its own. action: "train" (the app\'s training; add minutes), "assessment" (assessment game against Stockfish, no clock), "review" (go over the mistakes of their games in the app) or "rest". note: what to do and what to watch for (at most 120 characters). Include 1 or 2 assessment games and at least one rest.',
    'Do not invent numbers or facts that are not in the JSON. With little data, keep the plan cautious. Do not promise rating gains. No psychological diagnoses. In the texts, do not quote field names or ids: use the concept names (title in availableConcepts). A "serious mistake" (mistake or blunder) is not the same as a "blunder".'
  ].join('\n')
}

export const DEFAULT_MODELS: Record<CoachSettings['provider'], string> = {
  manual: '',
  opencodeGo: 'claude-haiku-5-5',
  opencode: 'claude-haiku-5-5',
  anthropic: 'claude-opus-5-5',
  openai: ''
}

/**
 * OpenCode Console does not answer CORS preflights, so its calls go through the local Vite server
 * (see vite.config.ts), which only exists under npm run dev and npm run preview.
 */
/** Suggested models per provider, shown as options in Settings (any model id can be typed). */
export const SUGGESTED_MODELS: Record<CoachSettings['provider'], string[]> = {
  manual: [],
  opencodeGo: ['claude-haiku-5-5', 'deepseek-v4.1-flash'],
  opencode: ['claude-haiku-5-5', 'deepseek-v4.1-flash'],
  anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  openai: []
}

export const OPENCODE_PROXY = '/opencode-api/openai/v1/chat/completions'
/** Same for the OpenCode Go subscription, which also asks clients for a session id per conversation. */
export const OPENCODE_GO_PROXY = '/opencode-go-api/openai/v1/chat/completions'
/** Built for a static host (GitHub Pages), where there is no local server to pass those calls on. */
const STATIC_HOST = import.meta.env.VITE_STATIC_HOST === '1'
const viaProxy = (p: CoachSettings['provider']) => p === 'opencode' || p === 'opencodeGo'

/** Providers that can work where the app is running; one already chosen stays visible so it can be changed. */
export const coachProviders = (current?: CoachSettings['provider']) =>
  (['manual', 'opencodeGo', 'opencode', 'anthropic', 'openai'] as const).filter((p) => !STATIC_HOST || !viaProxy(p) || p === current)

export class CoachError extends Error {
  constructor(public kind: 'auth' | 'network' | 'http' | 'empty' | 'balance' | 'balanceConsole' | 'rate' | 'proxy', public status?: number) {
    super(kind)
  }
}

export interface ReportResult {
  text: string
  /** Cost in US dollars when the provider reports it (OpenCode Console does). */
  cost?: number
}

/** Instructions plus data in one text, for pasting into any assistant (OpenCode, a chat app…). */
export function manualPrompt(payload: ReportPayload): string {
  const lang = payload.language === 'en' ? 'en' : 'es'
  return SYSTEM[lang] + '\n\n' + (lang === 'es' ? 'Datos (JSON):' : 'Data (JSON):') + '\n' + JSON.stringify(payload, null, 1)
}

/** Reads a server-sent event stream (OpenAI-compatible or Anthropic), reporting the characters received. */
async function readStream(res: Response, anthropic: boolean, onText?: (chars: number) => void): Promise<ReportResult> {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let text = ''
  let cost: number | undefined
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let nl: number
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim()
      buffer = buffer.slice(nl + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (!data || data === '[DONE]') continue
      let event: Record<string, any>
      try {
        event = JSON.parse(data) as Record<string, any>
      } catch {
        continue
      }
      const piece = anthropic ? (event.type === 'content_block_delta' ? event.delta?.text : undefined) : event.choices?.[0]?.delta?.content
      if (typeof piece === 'string' && piece) {
        text += piece
        onText?.(text.length)
      }
      if (typeof event.usage?.cost === 'number' && Number.isFinite(event.usage.cost)) cost = event.usage.cost
    }
  }
  if (!text.trim()) throw new CoachError('empty')
  return cost === undefined ? { text: text.trim() } : { text: text.trim(), cost }
}

/** Typical length of a complete answer, for the progress bar. */
export const EXPECTED_ANSWER_CHARS = 2200

export async function requestReport(
  coach: CoachSettings,
  payload: ReportPayload,
  signal?: AbortSignal,
  onText?: (chars: number) => void
): Promise<ReportResult> {
  if (coach.provider === 'manual') throw new Error('manual provider has no endpoint')
  const lang = payload.language === 'en' ? 'en' : 'es'
  const user = JSON.stringify(payload)
  // Streamed, so the learner sees the answer progress; OpenCode also reports the cost in the last event.
  const chat = JSON.stringify({
    model: coach.model,
    stream: true,
    ...(viaProxy(coach.provider) ? { stream_options: { include_usage: true } } : {}),
    messages: [{ role: 'system', content: SYSTEM[lang] }, { role: 'user', content: user }]
  })
  let res: Response
  try {
    if (coach.provider === 'anthropic') {
      res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        signal,
        headers: {
          'content-type': 'application/json',
          'x-api-key': coach.apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: JSON.stringify({ model: coach.model, max_tokens: 4000, stream: true, system: SYSTEM[lang], messages: [{ role: 'user', content: user }] })
      })
    } else {
      // Never send the key to a host that cannot pass it on.
      if (STATIC_HOST && viaProxy(coach.provider)) throw new CoachError('proxy')
      const url = coach.provider === 'opencode' ? OPENCODE_PROXY : coach.provider === 'opencodeGo' ? OPENCODE_GO_PROXY : coach.baseUrl.replace(/\/+$/, '') + '/chat/completions'
      const headers: Record<string, string> = { 'content-type': 'application/json', authorization: 'Bearer ' + coach.apiKey }
      // Each report is one conversation for Go's routing and caching.
      if (coach.provider === 'opencodeGo') headers['x-opencode-session'] = 'picidae-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
      res = await fetch(url, { method: 'POST', signal, headers, body: chat })
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError' || e instanceof CoachError) throw e
    throw new CoachError('network')
  }
  const type = res.headers.get('content-type') ?? ''
  const stream = type.includes('event-stream')
  // Without the local proxy (a static host) the path falls through to the app or a plain 404.
  if (viaProxy(coach.provider) && !type.includes('json') && !stream) throw new CoachError('proxy', res.status)
  if (res.status === 401 || res.status === 403) throw new CoachError('auth', res.status)
  if (res.status === 402) throw new CoachError(coach.provider === 'opencode' ? 'balanceConsole' : 'balance', res.status)
  if (res.status === 429) throw new CoachError('rate', res.status)
  if (!res.ok) throw new CoachError('http', res.status)
  if (stream && res.body) return readStream(res, coach.provider === 'anthropic', onText)
  const data = (await res.json()) as {
    content?: { type: string; text?: string }[]
    choices?: { message?: { content?: string } }[]
    usage?: { cost?: unknown }
  }
  const text = coach.provider === 'anthropic'
    ? (data.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n')
    : data.choices?.[0]?.message?.content ?? ''
  if (!text.trim()) throw new CoachError('empty')
  const cost = typeof data.usage?.cost === 'number' && Number.isFinite(data.usage.cost) ? data.usage.cost : undefined
  return cost === undefined ? { text: text.trim() } : { text: text.trim(), cost }
}

export interface ModelOption {
  id: string
  name: string
  /** US dollars per million tokens, when the provider publishes it. */
  input?: number
  output?: number
}

const price = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** Chat models the learner's account can use, suggested ones first. */
export async function listModels(coach: CoachSettings, signal?: AbortSignal): Promise<ModelOption[]> {
  let res: Response
  try {
    if (viaProxy(coach.provider)) {
      // The model lists, unlike chat, accept browser calls. Go's list holds only the models in the plan.
      const list = coach.provider === 'opencodeGo' ? 'https://opencode.ai/inference/go/v1/models' : 'https://opencode.ai/inference/openai/v1/models'
      res = await fetch(list, { signal, headers: coach.apiKey ? { authorization: 'Bearer ' + coach.apiKey } : {} })
    } else if (coach.provider === 'anthropic') {
      res = await fetch('https://api.anthropic.com/v1/models?limit=100', {
        signal,
        headers: { 'x-api-key': coach.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
      })
    } else if (coach.provider === 'openai' && coach.baseUrl) {
      res = await fetch(coach.baseUrl.replace(/\/+$/, '') + '/models', { signal, headers: coach.apiKey ? { authorization: 'Bearer ' + coach.apiKey } : {} })
    } else return []
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new CoachError('network')
  }
  if (res.status === 401 || res.status === 403) throw new CoachError('auth', res.status)
  if (!res.ok) throw new CoachError('http', res.status)
  const data = ((await res.json()) as { data?: unknown }).data
  const out: ModelOption[] = []
  for (const m of Array.isArray(data) ? (data as Record<string, any>[]) : []) {
    if (typeof m?.id !== 'string') continue
    if (viaProxy(coach.provider)) {
      // Free models are restricted to OpenCode's own clients.
      if (m.type !== 'chat' || /-free$/.test(m.id)) continue
      const p = { input: price(m.cost?.text?.input?.price), output: price(m.cost?.text?.output?.price) }
      out.push({ id: m.id, name: typeof m.name === 'string' ? m.name : m.id, ...(p.input !== undefined ? { input: p.input } : {}), ...(p.output !== undefined ? { output: p.output } : {}) })
    } else if (coach.provider === 'anthropic') {
      out.push({ id: m.id, name: typeof m.display_name === 'string' ? m.display_name : m.id })
    } else {
      const input = m.pricing?.prompt !== undefined ? Number(m.pricing.prompt) * 1e6 : undefined
      const output = m.pricing?.completion !== undefined ? Number(m.pricing.completion) * 1e6 : undefined
      out.push({ id: m.id, name: typeof m.name === 'string' ? m.name : m.id, ...(price(input) !== undefined ? { input } : {}), ...(price(output) !== undefined ? { output } : {}) })
    }
  }
  const suggested = SUGGESTED_MODELS[coach.provider]
  const rank = (id: string) => (suggested.includes(id) ? suggested.indexOf(id) : suggested.length)
  return out.sort((x, y) => rank(x.id) - rank(y.id) || x.name.localeCompare(y.name))
}

/** Paragraphs and dash lists of a plain-text report, rendered as text (never as HTML). */
export function reportBlocks(text: string): ({ kind: 'p'; text: string } | { kind: 'ul'; items: string[] })[] {
  const out: ({ kind: 'p'; text: string } | { kind: 'ul'; items: string[] })[] = []
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean)
    if (!lines.length) continue
    if (lines.every((l) => /^[-•*]\s+/.test(l))) out.push({ kind: 'ul', items: lines.map((l) => l.replace(/^[-•*]\s+/, '').replace(/\*\*/g, '')) })
    else out.push({ kind: 'p', text: lines.join(' ').replace(/\*\*/g, '') })
  }
  return out
}
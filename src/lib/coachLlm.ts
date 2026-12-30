import type { PlayerProfile } from './domain/profile'
import type { StyleProfile, Trait } from './domain/style'
import type { CoachSettings, LearnerState } from './domain/types'

/**
 * Optional written report by a language model the learner configures with their own API key.
 * Only aggregated statistics leave the device: no usernames, opponents, game links or PGN.
 * The deterministic profile stays the source of truth; the model only puts it into words.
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

export function buildReportPayload(profile: PlayerProfile, style: StyleProfile, learner: LearnerState, text: ReportText) {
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
      rating: 'median online rating on ' + ratingSite(learner) + ', not an official Elo'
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
    training: { sessions: learner.history.length, concepts: stages }
  }
}

export type ReportPayload = ReturnType<typeof buildReportPayload>

const SYSTEM: Record<'es' | 'en', string> = {
  es: [
    'Eres un entrenador de ajedrez que escribe para un alumno aficionado. Recibes en JSON un resumen estadístico de sus partidas, calculado por la app Picidae.',
    'Escribe en español, tuteando, entre 300 y 450 palabras, en párrafos cortos. Puedes usar listas con guiones. Sin títulos, sin emojis y sin negritas.',
    'Orden: 1) cómo juega: su forma de pensar y de reaccionar (tiempo, errores en cadena, marcador), apoyándote solo en los datos; 2) qué mejoró, si hay datos de evolución; 3) dos o tres prioridades con una rutina concreta para cada una; 4) un plan de siete días con las opciones de la app: partida de evaluación (contra Stockfish, sin reloj) y entrenamiento diario.',
    'No inventes cifras ni hechos que no estén en el JSON. Si algo tiene confianza baja o hay pocos datos, dilo. No prometas mejoras de Elo. No hagas diagnósticos psicológicos: habla de tendencias al jugar.',
    'La clave "legend" explica las unidades. Traduce los campos técnicos a lenguaje llano y no cites nombres de campos ni la gravedad ponderada. "Error serio" (error o error grave) no es lo mismo que "error grave" (blunder): no los mezcles.'
  ].join('\n'),
  en: [
    'You are a chess coach writing for an amateur student. You receive, as JSON, a statistical summary of their games computed by the Picidae app.',
    'Write in English, addressing the student directly, 300 to 450 words, in short paragraphs. You may use dash lists. No headings, no emojis, no bold.',
    'Order: 1) how they play: how they think and react (time, chains of mistakes, the score), based only on the data; 2) what improved, if there is evolution data; 3) two or three priorities with a concrete routine for each; 4) a seven-day plan using the app: assessment game (against Stockfish, no clock) and daily training.',
    'Do not invent numbers or facts that are not in the JSON. Say so when something has low confidence or there is little data. Do not promise rating gains. No psychological diagnoses: talk about playing tendencies.',
    'The "legend" key explains the units. Put technical fields into plain words and do not quote field names or the weighted severity. A "serious mistake" (mistake or blunder) is not the same as a "blunder": do not mix them up.'
  ].join('\n')
}

export const DEFAULT_MODELS: Record<CoachSettings['provider'], string> = {
  manual: '',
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
  opencode: ['claude-haiku-5-5', 'deepseek-v4.1-flash'],
  anthropic: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  openai: []
}

export const OPENCODE_PROXY = '/opencode-api/openai/v1/chat/completions'

export class CoachError extends Error {
  constructor(public kind: 'auth' | 'network' | 'http' | 'empty' | 'balance' | 'rate' | 'proxy', public status?: number) {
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

export async function requestReport(coach: CoachSettings, payload: ReportPayload, signal?: AbortSignal): Promise<ReportResult> {
  if (coach.provider === 'manual') throw new Error('manual provider has no endpoint')
  const lang = payload.language === 'en' ? 'en' : 'es'
  const user = JSON.stringify(payload)
  const chat = JSON.stringify({ model: coach.model, messages: [{ role: 'system', content: SYSTEM[lang] }, { role: 'user', content: user }] })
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
        body: JSON.stringify({ model: coach.model, max_tokens: 2000, system: SYSTEM[lang], messages: [{ role: 'user', content: user }] })
      })
    } else {
      const url = coach.provider === 'opencode' ? OPENCODE_PROXY : coach.baseUrl.replace(/\/+$/, '') + '/chat/completions'
      res = await fetch(url, { method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + coach.apiKey }, body: chat })
    }
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new CoachError('network')
  }
  const json = (res.headers.get('content-type') ?? '').includes('json')
  // Without the local proxy (a static host) the path falls through to the app or a plain 404.
  if (coach.provider === 'opencode' && !json) throw new CoachError('proxy', res.status)
  if (res.status === 401 || res.status === 403) throw new CoachError('auth', res.status)
  if (res.status === 402) throw new CoachError('balance', res.status)
  if (res.status === 429) throw new CoachError('rate', res.status)
  if (!res.ok) throw new CoachError('http', res.status)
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
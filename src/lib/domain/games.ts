import { Chess } from 'chess.js'
import { SPEEDS } from './types'
import type { GameRecord, PrecomputedEval, Speed } from './types'

/** Parses PGN tag pairs. */
export function parsePgnHeaders(pgn: string): Record<string, string> {
  const headers: Record<string, string> = {}
  const re = /^\[([A-Za-z0-9_]+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/gm
  let m: RegExpExecArray | null
  while ((m = re.exec(pgn))) headers[m[1]!] = m[2]!.replace(/\\"/g, '"').replace(/\\\\/g, '\\')
  return headers
}

function movetext(pgn: string): string {
  return pgn.replace(/^\[[^\]]*\]\s*$/gm, '')
}

function parseClock(value: string): number | null {
  const m = /^(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(value.trim())
  if (!m) return null
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])
}

/**
 * Remaining clock (seconds) after each ply, from [%clk h:mm:ss] comments (Lichess and Chess.com
 * both emit one per move). Returns undefined when the game has no complete clock data.
 */
export function extractClocks(pgn: string, plies: number): number[] | undefined {
  const out: number[] = []
  const re = /\{[^}]*?\[%clk\s+([0-9:.]+)\][^}]*\}/g
  let m: RegExpExecArray | null
  const text = movetext(pgn)
  while ((m = re.exec(text))) {
    const v = parseClock(m[1]!)
    if (v === null) return undefined
    out.push(Math.round(v * 10) / 10)
  }
  if (out.length === 0 || out.length !== plies) return undefined
  return out
}

/** White-POV evaluations after each ply from [%eval x] comments, or undefined if incomplete. */
export function extractPgnEvals(pgn: string, plies: number): PrecomputedEval[] | undefined {
  const out: PrecomputedEval[] = []
  const re = /\{([^}]*)\}/g
  let m: RegExpExecArray | null
  const text = movetext(pgn)
  while ((m = re.exec(text))) {
    const ev = /\[%eval\s+(#?-?[0-9.]+)/.exec(m[1]!)
    if (!ev) continue
    const raw = ev[1]!
    if (raw.startsWith('#')) out.push({ mate: Number(raw.slice(1)) })
    else out.push({ cp: Math.round(Number(raw) * 100) })
  }
  // The final position of a mate or stalemate often carries no eval comment.
  if (out.length === plies || out.length === plies - 1) return out.length === plies ? out : [...out, {}]
  return undefined
}

/** PGN without comments, NAGs or variations: compact storage and stable deduplication. */
export function cleanPgn(pgn: string): string {
  const headerLines = pgn.match(/^\[[^\]]*\]\s*$/gm) ?? []
  let body = movetext(pgn)
  body = body.replace(/\{[^}]*\}/g, ' ')
  // Remove nested variations repeatedly.
  let prev = ''
  while (prev !== body) {
    prev = body
    body = body.replace(/\([^()]*\)/g, ' ')
  }
  body = body.replace(/\$\d+/g, ' ').replace(/\d+\.\.\./g, ' ').replace(/\s+/g, ' ').trim()
  return headerLines.map((l) => l.trim()).join('\n') + '\n\n' + body + '\n'
}

export function parseTimeControl(tc: string | undefined): { initial?: number; increment?: number } {
  if (!tc) return {}
  const m = /^(\d+)(?:\+(\d+))?$/.exec(tc.trim())
  if (!m) return {}
  return { initial: Number(m[1]), increment: Number(m[2] ?? 0) }
}

/** Lichess speed buckets from estimated duration = initial + 40 × increment. */
export function speedFromTimeControl(tc: string | undefined): string | undefined {
  if (!tc) return undefined
  if (tc === '-' || tc.includes('/')) return 'correspondence'
  const { initial, increment } = parseTimeControl(tc)
  if (initial === undefined) return undefined
  const est = initial + 40 * (increment ?? 0)
  if (est < 180) return 'bullet'
  if (est < 480) return 'blitz'
  if (est < 1500) return 'rapid'
  return 'classical'
}

function parseDate(value: string | undefined, time?: string): number | undefined {
  if (!value) return undefined
  const m = /^(\d{4})[.-](\d{2})[.-](\d{2})/.exec(value)
  if (!m) return undefined
  const t = time && /^\d{2}:\d{2}:\d{2}$/.test(time) ? time : '00:00:00'
  const ts = Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + t + 'Z')
  return Number.isFinite(ts) ? ts : undefined
}

function normaliseTermination(h: Record<string, string>): string | undefined {
  const t = (h.Termination ?? '').toLowerCase()
  if (!t) return undefined
  if (t.includes('time')) return 'timeout'
  if (t.includes('abandon')) return 'other'
  if (t.includes('checkmate')) return 'mate'
  if (t.includes('resign')) return 'resign'
  if (t.includes('normal')) return 'normal'
  if (t.includes('drawn') || t.includes('stalemate') || t.includes('repetition') || t.includes('agreement')) return 'draw'
  return 'other'
}

export function learnerResultFor(result: string, side: 'w' | 'b' | undefined): GameRecord['learnerResult'] {
  if (!side) return undefined
  if (result === '1/2-1/2') return 'draw'
  if (result === '1-0') return side === 'w' ? 'win' : 'loss'
  if (result === '0-1') return side === 'b' ? 'win' : 'loss'
  return undefined
}

export function detectSide(h: Record<string, string>, username: string | undefined): 'w' | 'b' | undefined {
  if (!username) return undefined
  const u = username.trim().toLowerCase()
  if ((h.White ?? '').toLowerCase() === u) return 'w'
  if ((h.Black ?? '').toLowerCase() === u) return 'b'
  return undefined
}

function hashString(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(36)
}

export interface GameFromPgnOptions {
  source: GameRecord['source']
  learnerSide?: 'w' | 'b'
  username?: string
  sourceId?: string
  url?: string
  now: number
  precomputed?: PrecomputedEval[]
  speed?: string
  rated?: boolean
}

/**
 * Builds a GameRecord (not yet analysed) with every metadata field the profile needs.
 * Returns null when the PGN cannot be parsed, has no moves or is not standard chess.
 */
const OPENING_FAMILY_END = /^(Opening|Defense|Defence|Game|Gambit|Attack|System|Countergambit)$/
const NOT_POSSESSIVE = new Set(['Kruijs', 'Paulsens'])

/**
 * Chess.com sends no Opening header, only a link such as
 * https://www.chess.com/openings/Queens-Pawn-Opening-Horwitz-Defense-2.c4. The slug becomes
 * "Queen's Pawn Opening: Horwitz Defense" (family before the colon, as in Lichess names).
 */
export function openingNameFromEcoUrl(url: string | undefined): string | undefined {
  const m = url?.match(/^https:\/\/www\.chess\.com\/openings\/([^/?#]+)/)
  if (!m) return undefined
  let slug: string
  try {
    slug = decodeURIComponent(m[1]!)
  } catch {
    return undefined
  }
  const words: string[] = []
  for (const w of slug.split('-')) {
    if (!w || /^\d/.test(w) || /\.\.\./.test(w) || w === 'with') break
    words.push(w === 't' ? "'t" : w)
  }
  if (!words.length) return undefined
  // The slug drops apostrophes: "Kings Pawn", "Alekhines Defense", "Birds Opening".
  for (let i = 0; i < words.length - 1; i++) {
    const w = words[i]!
    const possessive = w === 'Kings' || w === 'Queens' || (w.length > 3 && w.endsWith('s') && OPENING_FAMILY_END.test(words[i + 1]!) && !NOT_POSSESSIVE.has(w))
    if (possessive) words[i] = w.slice(0, -1) + "'s"
  }
  const end = words.findIndex((w) => OPENING_FAMILY_END.test(w))
  return end >= 0 && end < words.length - 1 ? words.slice(0, end + 1).join(' ') + ': ' + words.slice(end + 1).join(' ') : words.join(' ')
}

export function gameFromPgn(pgn: string, opts: GameFromPgnOptions): GameRecord | null {
  const h = parsePgnHeaders(pgn)
  if (h.Variant && !/^(standard|chess)$/i.test(h.Variant)) return null
  const chess = new Chess()
  try {
    chess.loadPgn(pgn)
  } catch {
    return null
  }
  const plies = chess.history().length
  if (plies === 0) return null
  if (h.SetUp === '1' && h.FEN) return null
  const side = opts.learnerSide ?? detectSide(h, opts.username)
  const clockSeries = extractClocks(pgn, plies)
  const precomputed = opts.precomputed ?? extractPgnEvals(pgn, plies)
  const clean = cleanPgn(pgn)
  const tc = parseTimeControl(h.TimeControl)
  const whiteElo = Number(h.WhiteElo)
  const blackElo = Number(h.BlackElo)
  const result = h.Result ?? '*'
  const site = opts.url ?? (h.Site && /^https?:/.test(h.Site) ? h.Site : h.Link)
  const rec: GameRecord = {
    id: 'game-' + (opts.sourceId ? hashString(opts.source + ':' + opts.sourceId) : hashString(clean)),
    source: opts.source,
    white: h.White ?? '?',
    black: h.Black ?? '?',
    result,
    pgn: clean,
    importedAt: opts.now
  }
  const sourceId = opts.sourceId ?? (site && opts.source !== 'pgn' ? site : undefined)
  if (sourceId) rec.sourceId = sourceId
  if (site) rec.url = site
  if (h.TimeControl) rec.timeControl = h.TimeControl
  const playedAt = parseDate(h.UTCDate ?? h.Date, h.UTCTime)
  if (playedAt) rec.playedAt = playedAt
  if (side) {
    rec.learnerSide = side
    const le = side === 'w' ? whiteElo : blackElo
    const oe = side === 'w' ? blackElo : whiteElo
    if (Number.isFinite(le) && le > 0) rec.learnerElo = le
    if (Number.isFinite(oe) && oe > 0) rec.opponentElo = oe
    const lr = learnerResultFor(result, side)
    if (lr) rec.learnerResult = lr
    rec.learnerMoves = Math.floor((plies + (side === 'w' ? 1 : 0)) / 2)
  }
  const openingName = h.Opening || openingNameFromEcoUrl(h.ECOUrl)
  if (h.ECO || openingName) rec.opening = { ...(h.ECO ? { eco: h.ECO } : {}), ...(openingName ? { name: openingName } : {}) }
  const speed = opts.speed ?? speedFromTimeControl(h.TimeControl)
  if (speed) rec.speed = speed
  if (tc.initial !== undefined) rec.clockInitialSec = tc.initial
  if (tc.increment !== undefined) rec.clockIncrementSec = tc.increment
  const termination = normaliseTermination(h)
  if (termination) rec.termination = termination
  const rated = opts.rated ?? (h.Event ? /\brated\b/i.test(h.Event) && !/\bcasual\b/i.test(h.Event) : undefined)
  if (rated !== undefined) rec.rated = rated
  if (clockSeries) rec.clockSeries = clockSeries
  // Lichess omits the entry for a final mate/stalemate position; analysis treats {} as "evaluate locally or terminal".
  if (precomputed && precomputed.length === plies - 1) rec.precomputed = [...precomputed, {}]
  else if (precomputed && precomputed.length === plies) rec.precomputed = precomputed
  return rec
}

/** Splits a multi-game PGN file into single games (only chunks that parse and contain moves). */
export function splitPgnGames(text: string): string[] {
  const trimmed = text.replace(/\r\n?/g, '\n').trim()
  if (!trimmed) return []
  const chunks = trimmed
    .split(/\n(?=\[Event\s)/g)
    .map((s) => s.trim())
    .filter(Boolean)
  const valid: string[] = []
  for (const chunk of chunks) {
    try {
      const c = new Chess()
      c.loadPgn(chunk)
      if (c.history().length > 0) valid.push(chunk)
    } catch {
      // Invalid chunks are reported by the caller as "not imported".
    }
  }
  return valid
}

interface LichessAnalysisEntry {
  eval?: number
  mate?: number
  best?: string
  variation?: string
}

interface LichessApiGame {
  id?: string
  rated?: boolean
  variant?: string
  speed?: string
  createdAt?: number
  lastMoveAt?: number
  pgn?: string
  analysis?: LichessAnalysisEntry[]
}

/** Converts one NDJSON line from /api/games/user (pgnInJson=true&evals=true) into a GameRecord. */
export function lichessJsonToGame(line: string, username: string, now: number): GameRecord | null {
  let data: LichessApiGame
  try {
    data = JSON.parse(line) as LichessApiGame
  } catch {
    return null
  }
  if (!data || typeof data.pgn !== 'string') return null
  if (data.variant && data.variant !== 'standard') return null
  let precomputed: PrecomputedEval[] | undefined
  if (Array.isArray(data.analysis) && data.analysis.length > 0) {
    precomputed = data.analysis.map((a) => {
      const p: PrecomputedEval = {}
      if (typeof a.eval === 'number') p.cp = a.eval
      if (typeof a.mate === 'number') p.mate = a.mate
      if (typeof a.best === 'string') p.best = a.best
      if (typeof a.variation === 'string') p.variation = a.variation
      return p
    })
  }
  const rec = gameFromPgn(data.pgn, {
    source: 'lichess',
    username,
    now,
    ...(data.id ? { sourceId: 'https://lichess.org/' + data.id, url: 'https://lichess.org/' + data.id } : {}),
    ...(precomputed ? { precomputed } : {}),
    ...(data.speed ? { speed: data.speed } : {}),
    ...(typeof data.rated === 'boolean' ? { rated: data.rated } : {})
  })
  if (!rec) return null
  if (!rec.playedAt && typeof data.createdAt === 'number') rec.playedAt = data.createdAt
  return rec
}

export function parseLichessNdjson(text: string, username: string, now: number): GameRecord[] {
  return text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => lichessJsonToGame(l, username, now))
    .filter((g): g is GameRecord => !!g)
}

interface ChesscomApiGame {
  pgn?: string
  url?: string
  rules?: string
  rated?: boolean
  time_class?: string
  end_time?: number
}

export function chesscomGamesToRecords(games: unknown, username: string, now: number): GameRecord[] {
  if (!Array.isArray(games)) return []
  const out: GameRecord[] = []
  for (const raw of games as ChesscomApiGame[]) {
    if (!raw || typeof raw.pgn !== 'string') continue
    if (raw.rules && raw.rules !== 'chess') continue
    const speed = raw.time_class === 'daily' ? 'correspondence' : raw.time_class
    const rec = gameFromPgn(raw.pgn, {
      source: 'chess.com',
      username,
      now,
      ...(raw.url ? { sourceId: raw.url, url: raw.url } : {}),
      ...(speed ? { speed } : {}),
      ...(typeof raw.rated === 'boolean' ? { rated: raw.rated } : {})
    })
    if (!rec) continue
    if (typeof raw.end_time === 'number') rec.playedAt = raw.end_time * 1000
    out.push(rec)
  }
  return out
}

/**
 * Rough Chess.com → Lichess rating conversion. Public crowd-sourced comparisons show Lichess
 * ratings running a few hundred points higher at club level, with the gap shrinking at higher
 * levels. This is an approximation for placement only and is documented as such.
 */
export function chesscomToLichess(rating: number): number {
  const offset = Math.max(100, Math.min(300, 300 - 0.2 * (rating - 1200)))
  return Math.round(rating + offset)
}

export const USERNAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/

export function isValidUsername(u: string): boolean {
  return USERNAME_RE.test(u.trim())
}

/** Games of the speeds the learner chose. Games without a known speed and assessment games always count. */
export function countedGames(games: GameRecord[], speeds: readonly Speed[]): GameRecord[] {
  return games.filter((g) => g.source === 'assessment' || !SPEEDS.includes(g.speed as Speed) || speeds.includes(g.speed as Speed))
}

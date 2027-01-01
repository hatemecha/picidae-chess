import { analyzePgn } from './domain/analysis'
import { chesscomGamesToRecords, countedGames, isValidUsername, parseLichessNdjson } from './domain/games'
import type { AnalyzedError, GameRecord, ReachMeasure, Speed } from './domain/types'
import { analysisEngines, lazyProvider, releaseEngines } from './engine/client'
import { remainingSeconds, runPool } from './engine/pool'
import { searchReach } from './engine/reachSearch'
import { app, addGames, persistNow, persistSoon, storeAnalyzedGame, storeReach } from './state.svelte'

export type AccountKind = 'lichess' | 'chesscom'

export const sync = $state<{
  phase: 'idle' | 'checking' | 'fetching' | 'analyzing'
  fetchedNew: number
  analyzedDone: number
  analyzedTotal: number
  currentLabel: string
  /** Estimated seconds left, once there is a pace to go by. */
  secondsLeft: number | null
  error: string | null
  /** Short message after a successful run (key + params). */
  lastResult: { key: string; params: Record<string, string | number> } | null
}>({
  phase: 'idle',
  fetchedNew: 0,
  analyzedDone: 0,
  analyzedTotal: 0,
  currentLabel: '',
  secondsLeft: null,
  error: null,
  lastResult: null
})

export const AUTO_SYNC_INTERVAL_MS = 3 * 3600_000

let controller: AbortController | null = null

export class SyncError extends Error {
  constructor(public readonly key: string, public readonly detail?: string) {
    super(key + (detail ? ' (' + detail + ')' : ''))
    this.name = 'SyncError'
  }
}

async function fetchChecked(url: string, init: RequestInit = {}): Promise<Response> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch (e) {
    throw new SyncError('sync.error.network', String((e as Error).message ?? e))
  }
  if (res.status === 404) throw new SyncError('sync.error.notFound')
  if (res.status === 429) throw new SyncError('sync.error.rateLimited')
  if (!res.ok) throw new SyncError('sync.error.http', String(res.status))
  return res
}

/** Checks that the public account exists before linking it. */
export async function verifyAccount(kind: AccountKind, username: string): Promise<string> {
  const u = username.trim()
  if (!isValidUsername(u)) throw new SyncError('sync.error.invalidUser')
  if (kind === 'lichess') {
    const res = await fetchChecked('https://lichess.org/api/user/' + encodeURIComponent(u), { headers: { Accept: 'application/json' } })
    const data = (await res.json()) as { username?: string; disabled?: boolean }
    if (data.disabled) throw new SyncError('sync.error.notFound')
    return data.username ?? u
  }
  const res = await fetchChecked('https://api.chess.com/pub/player/' + encodeURIComponent(u.toLowerCase()))
  const data = (await res.json()) as { username?: string }
  return data.username ?? u
}

export async function fetchLichessGames(username: string, since: number | undefined, max: number, now: number, speeds: readonly Speed[]): Promise<GameRecord[]> {
  const params = new URLSearchParams({
    max: String(max),
    perfType: speeds.join(','),
    pgnInJson: 'true',
    evals: 'true',
    clocks: 'true',
    opening: 'true',
    sort: 'dateDesc'
  })
  if (since) params.set('since', String(since + 1))
  const res = await fetchChecked('https://lichess.org/api/games/user/' + encodeURIComponent(username) + '?' + params.toString(), {
    headers: { Accept: 'application/x-ndjson' }
  })
  return parseLichessNdjson(await res.text(), username, now)
}

export async function fetchChesscomGames(username: string, since: number | undefined, max: number, now: number, speeds: readonly Speed[]): Promise<GameRecord[]> {
  const u = encodeURIComponent(username.toLowerCase())
  const res = await fetchChecked('https://api.chess.com/pub/player/' + u + '/games/archives')
  const data = (await res.json()) as { archives?: string[] }
  const archives = Array.isArray(data.archives) ? [...data.archives].reverse() : []
  const out: GameRecord[] = []
  for (const url of archives.slice(0, 4)) {
    if (!/^https:\/\/api\.chess\.com\/pub\/player\/[^/]+\/games\/\d{4}\/\d{2}$/.test(url)) continue
    const monthRes = await fetchChecked(url)
    const month = (await monthRes.json()) as { games?: unknown }
    const records = chesscomGamesToRecords(month.games, username, now).filter((g) => !since || (g.playedAt ?? 0) > since)
    out.push(...countedGames(records, speeds))
    if (out.length >= max) break
    // Older archives cannot contain newer games.
    if (since && records.length === 0) break
  }
  return out.sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0)).slice(0, max)
}

export async function linkAccount(kind: AccountKind, username: string): Promise<void> {
  sync.error = null
  sync.phase = 'checking'
  try {
    const canonical = await verifyAccount(kind, username)
    app.learner.settings.accounts = { ...app.learner.settings.accounts, [kind]: canonical }
    if (kind === 'lichess') delete app.learner.sync.lichessLastGameAt
    else delete app.learner.sync.chesscomLastGameAt
    await persistNow()
  } catch (e) {
    sync.error = e instanceof SyncError ? e.key : 'sync.error.network'
    sync.phase = 'idle'
    throw e
  }
  sync.phase = 'idle'
  await syncNow()
}

export function unlinkAccount(kind: AccountKind): void {
  const acc = { ...app.learner.settings.accounts }
  delete acc[kind]
  app.learner.settings.accounts = acc
  persistSoon()
}

/** Downloads new games from linked accounts and analyses everything pending. */
export async function syncNow(now = Date.now()): Promise<void> {
  if (sync.phase !== 'idle') return
  const { lichess, chesscom } = app.learner.settings.accounts
  const { speeds, syncGames } = app.learner.settings
  sync.error = null
  sync.lastResult = null
  sync.fetchedNew = 0
  let added = 0
  try {
    if (lichess || chesscom) {
      sync.phase = 'fetching'
      if (lichess) {
        const since = app.learner.sync.lichessLastGameAt
        const games = await fetchLichessGames(lichess, since, syncGames, now, speeds)
        added += addGames(games)
        const newest = Math.max(since ?? 0, ...games.map((g) => g.playedAt ?? 0))
        if (newest > 0) app.learner.sync.lichessLastGameAt = newest
      }
      if (chesscom) {
        const since = app.learner.sync.chesscomLastGameAt
        const games = await fetchChesscomGames(chesscom, since, syncGames, now, speeds)
        added += addGames(games)
        const newest = Math.max(since ?? 0, ...games.map((g) => g.playedAt ?? 0))
        if (newest > 0) app.learner.sync.chesscomLastGameAt = newest
      }
      sync.fetchedNew = added
      app.learner.sync.lastSyncAt = now
      delete app.learner.sync.lastError
      await persistNow()
    }
  } catch (e) {
    sync.error = e instanceof SyncError ? e.key : 'sync.error.network'
    app.learner.sync.lastError = sync.error
    persistSoon()
  } finally {
    sync.phase = 'idle'
  }
  await analyzePending()
  if (!sync.error) sync.lastResult = { key: 'sync.result', params: { added, analyzed: sync.analyzedDone } }
}

/** Games waiting for analysis, newest first. */
export function pendingGames(): GameRecord[] {
  return countedGames(app.learner.games, app.learner.settings.speeds)
    .filter((g) => !g.analyzedAt && g.learnerSide)
    .sort((a, b) => (b.playedAt ?? b.importedAt) - (a.playedAt ?? a.importedAt))
}

/** Rough work in a game: its moves, or next to nothing when Lichess already analysed it. */
const workIn = (g: GameRecord) => (g.precomputed ? 2 : Math.max(10, (g.learnerMoves ?? 30) * 2))

/**
 * Analyses every imported game that has a known learner side and no analysis yet, several at once when the
 * device allows it. Games share no engine memory nor cache, so the order never changes the result.
 */
export async function analyzePending(): Promise<void> {
  if (sync.phase !== 'idle') return
  const pending = pendingGames()
  sync.analyzedDone = 0
  sync.analyzedTotal = pending.length
  if (pending.length === 0) return
  sync.phase = 'analyzing'
  sync.secondsLeft = null
  controller = new AbortController()
  const { signal } = controller
  const engines = analysisEngines(pending.length)
  const startedAt = Date.now()
  const totalWork = pending.reduce((n, g) => n + workIn(g), 0)
  let doneWork = 0
  try {
    const result = await runPool({
      items: pending,
      engines,
      signal,
      onItemError: () => (sync.error = 'sync.error.analysis'),
      job: async (g, provider) => {
        sync.currentLabel = g.white + ' – ' + g.black
        const analyzed = await analyzePgn(g.pgn, {
          provider,
          depth: app.learner.settings.bulkDepth,
          ...(g.learnerSide ? { learnerSide: g.learnerSide } : {}),
          source: g.source,
          ...(g.sourceId ? { sourceId: g.sourceId } : {}),
          ...(g.url ? { url: g.url } : {}),
          ...(g.precomputed ? { precomputed: g.precomputed } : {}),
          ...(g.clockSeries ? { clockSeries: g.clockSeries } : {}),
          ...(g.clockInitialSec !== undefined ? { clockInitialSec: g.clockInitialSec } : {}),
          ...(g.clockIncrementSec !== undefined ? { clockIncrementSec: g.clockIncrementSec } : {}),
          signal
        })
        // Deleted while it was being analysed: it must not come back.
        if (!app.learner.games.some((x) => x.id === g.id)) return
        storeAnalyzedGame(analyzed, g.learnerSide)
        sync.analyzedDone++
        doneWork += workIn(g)
        sync.secondsLeft = remainingSeconds(Date.now() - startedAt, doneWork, totalWork)
      }
    })
    if (result === 'engine') sync.error = 'sync.error.engine'
  } finally {
    releaseEngines(engines)
    controller = null
    sync.phase = 'idle'
    sync.currentLabel = ''
    sync.secondsLeft = null
    await persistNow()
  }
}

/** The learner's mistakes of a game whose difficulty is still unknown. */
function unmeasured(g: GameRecord): AnalyzedError[] {
  return (g.analyzedAt && g.learnerSide ? g.errors ?? [] : []).filter((e) => e.side === g.learnerSide && !e.reach)
}

let measuring = false

/**
 * Quiet pass after the analysis, newest games first: measures how hard each mistake was to avoid.
 * It waits whenever `mayRun` says so (a game against the engine, another analysis) and is called again later.
 */
export async function measurePending(mayRun: () => boolean): Promise<void> {
  if (measuring) return
  measuring = true
  const provider = lazyProvider()
  const skip = new Set<string>()
  try {
    while (mayRun()) {
      const game = app.learner.games
        .filter((g) => !skip.has(g.id) && unmeasured(g).length > 0)
        .sort((a, b) => (b.playedAt ?? b.importedAt) - (a.playedAt ?? a.importedAt))[0]
      if (!game) break
      skip.add(game.id)
      const analyzedAt = game.analyzedAt
      const measures = new Map<number, ReachMeasure>()
      for (const err of unmeasured(game)) {
        if (!mayRun()) break
        measures.set(err.ply, await searchReach(err, provider))
      }
      // Analysed again or deleted meanwhile: these measures belong to other mistakes.
      if (measures.size && app.learner.games.some((g) => g.id === game.id && g.analyzedAt === analyzedAt)) storeReach(game.id, measures)
    }
  } catch {
    // Without an engine the mistakes simply stay without a label.
  } finally {
    measuring = false
  }
}

export function stopAnalysis(): void {
  controller?.abort()
}

/** Called once after start-up: proactive sync when accounts are linked and data is stale. */
export async function maybeAutoSync(now = Date.now()): Promise<void> {
  const s = app.learner.settings
  if (!s.autoSync || app.loadError) return
  const hasAccount = !!(s.accounts.lichess || s.accounts.chesscom)
  const last = app.learner.sync.lastSyncAt ?? 0
  if (hasAccount && now - last > AUTO_SYNC_INTERVAL_MS) await syncNow(now)
  else await analyzePending()
}

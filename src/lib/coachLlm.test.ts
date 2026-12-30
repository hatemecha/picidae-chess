import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildReportPayload, CoachError, manualPrompt, reportBlocks, requestReport } from './coachLlm'
import { buildProfile } from './domain/profile'
import { buildStyle } from './domain/style'
import { createEmptyState } from './domain/mastery'
import { migrateLearnerState } from './domain/migrations'
import type { AnalyzedError, GameRecord } from './domain/types'

const NOW = Date.UTC(2026, 5, 1)

function game(i: number): GameRecord {
  const e: AnalyzedError = {
    ply: 20, moveNumber: 11, side: 'w', fenBefore: '8/8/8/8/8/8/8/8 w - - 0 1', playedUci: 'e2e4', playedSan: 'e4', bestUci: 'd2d4', bestSan: 'd4',
    evalBefore: 0, evalAfter: -300, cpLoss: 300, classification: 'blunder', missedWin: false, missedDefense: false, phase: 'middlegame',
    competenceId: 'tactics.fork', competenceConfidence: 'high', explanation: { es: '', en: '' }, pv: [], themeHints: []
  }
  return {
    id: 'g' + i, source: 'lichess', sourceId: 'SECRETID' + i, url: 'https://lichess.org/SECRETID' + i, white: 'MyUserName', black: 'RivalName' + i,
    result: '0-1', pgn: '[White "MyUserName"]', importedAt: NOW, playedAt: NOW - i * 3_600_000, learnerSide: 'w', learnerResult: 'loss',
    analyzedAt: NOW, errors: [e], learnerMoves: 30
  }
}

describe('optional written report', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('sends aggregated statistics only, never names, links or games', () => {
    const state = createEmptyState(NOW)
    state.settings.accounts = { lichess: 'MyUserName' }
    state.games = [0, 1, 2, 3].map(game)
    const payload = buildReportPayload(buildProfile(state.games), buildStyle(state.games), state, { comp: (id) => 'T:' + id, trait: (t) => ({ title: t.id, evidence: '' }) })
    const json = JSON.stringify(payload)
    for (const secret of ['MyUserName', 'RivalName', 'SECRETID', 'lichess.org', 'e2e4', '[White']) expect(json).not.toContain(secret)
    expect(payload.weakestConcepts[0]?.concept).toBe('T:tactics.fork')
    expect(payload.games.analysed).toBe(4)
  })

  it('calls Anthropic from the browser with the learner key and reads the text', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ content: [{ type: 'text', text: 'Informe' }] }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const payload = buildReportPayload(buildProfile([]), buildStyle([]), createEmptyState(NOW), { comp: (x) => x, trait: (t) => ({ title: t.id, evidence: '' }) })
    const text = await requestReport({ provider: 'anthropic', apiKey: 'k', model: 'claude-opus-5-5', baseUrl: '' }, payload)
    expect(text).toEqual({ text: 'Informe' })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.anthropic.com/v1/messages')
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('k')
    expect((init.headers as Record<string, string>)['anthropic-dangerous-direct-browser-access']).toBe('true')
    expect(JSON.parse(init.body as string).model).toBe('claude-opus-5-5')
  })

  it('reaches OpenCode Console through the local proxy, reads the cost and explains a missing proxy', async () => {
    const payload = buildReportPayload(buildProfile([]), buildStyle([]), createEmptyState(NOW), { comp: (x) => x, trait: (t) => ({ title: t.id, evidence: '' }) })
    const coach = { provider: 'opencode' as const, apiKey: 'k', model: 'claude-haiku-5-5', baseUrl: '' }
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'Hola' } }], usage: { cost: 0.004 } }), { status: 200, headers: { 'content-type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)
    expect(await requestReport(coach, payload)).toEqual({ text: 'Hola', cost: 0.004 })
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('/opencode-api/openai/v1/chat/completions')
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer k')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<!doctype html>', { status: 200, headers: { 'content-type': 'text/html' } })))
    await expect(requestReport(coach, payload)).rejects.toMatchObject({ kind: 'proxy' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 402, headers: { 'content-type': 'application/json' } })))
    await expect(requestReport(coach, payload)).rejects.toMatchObject({ kind: 'balance' })
  })

  it('maps a rejected key and network failures to clear errors', async () => {
    const payload = buildReportPayload(buildProfile([]), buildStyle([]), createEmptyState(NOW), { comp: (x) => x, trait: (t) => ({ title: t.id, evidence: '' }) })
    const coach = { provider: 'openai' as const, apiKey: 'k', model: 'm', baseUrl: 'https://example.test/v1/' }
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })))
    await expect(requestReport(coach, payload)).rejects.toMatchObject({ kind: 'auth' })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    await expect(requestReport(coach, payload)).rejects.toBeInstanceOf(CoachError)
  })

  it('builds a copy-and-paste prompt with the instructions and the same data, and keeps the manual mode on load', () => {
    const state = createEmptyState(NOW)
    const payload = buildReportPayload(buildProfile([]), buildStyle([]), state, { comp: (x) => x, trait: (t) => ({ title: t.id, evidence: '' }) })
    const text = manualPrompt(payload)
    expect(text).toContain('entrenador de ajedrez')
    expect(text).toContain(JSON.stringify(payload, null, 1))
    const raw = { ...state, settings: { ...state.settings, coach: { provider: 'manual', apiKey: '', model: '', baseUrl: '' } } }
    expect(migrateLearnerState(raw, NOW).settings.coach?.provider).toBe('manual')
  })

  it('renders paragraphs and dash lists as plain blocks', () => {
    expect(reportBlocks('Uno\ndos.\n\n- a\n- **b**\n\n<b>x</b>')).toEqual([
      { kind: 'p', text: 'Uno dos.' },
      { kind: 'ul', items: ['a', 'b'] },
      { kind: 'p', text: '<b>x</b>' }
    ])
  })

  it('keeps a valid configuration and drops an unsafe URL when loading stored data', () => {
    const raw = { ...createEmptyState(NOW), settings: { ...createEmptyState(NOW).settings, coach: { provider: 'openai', apiKey: ' k ', model: 'm', baseUrl: 'http://x' } } }
    const s = migrateLearnerState(raw, NOW)
    expect(s.settings.coach).toEqual({ provider: 'openai', apiKey: 'k', model: 'm', baseUrl: '' })
    expect(migrateLearnerState({ ...raw, settings: { coach: { provider: 'evil' } } }, NOW).settings.coach).toBeUndefined()
  })
})
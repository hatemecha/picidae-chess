import { describe, expect, it } from 'vitest'
import { Chess } from 'chess.js'
import { buildStyle, gameNotes, keyMistakes, traitNeeds } from './style'
import { recommendNext } from './home'
import type { AnalyzedError, GameRecord } from './types'

const NOW = Date.UTC(2026, 5, 1)

/** A deterministic legal game of `plies` half-moves (no early mate), with its PGN and the FEN before each ply. */
function line(seed: number, plies = 50): { pgn: string; fens: string[]; ucis: string[]; sans: string[] } {
  for (let s = seed; ; s++) {
    const c = new Chess()
    let x = s * 9301 + 49297
    const fens: string[] = []
    const ucis: string[] = []
    const sans: string[] = []
    while (fens.length < plies && !c.isGameOver()) {
      const moves = c.moves({ verbose: true })
      x = (x * 1103515245 + 12345) % 2147483648
      const m = moves[x % moves.length]!
      fens.push(c.fen())
      ucis.push(m.from + m.to + (m.promotion ?? ''))
      sans.push(m.san)
      c.move(m.san)
    }
    if (fens.length === plies) return { pgn: c.pgn(), fens, ucis, sans }
  }
}

function err(ply: number, l: ReturnType<typeof line>, extra: Partial<AnalyzedError> = {}): AnalyzedError {
  return {
    ply, moveNumber: Math.floor(ply / 2) + 1, side: 'w', fenBefore: l.fens[ply]!, playedUci: l.ucis[ply]!, playedSan: l.sans[ply]!,
    bestUci: l.ucis[ply]!, bestSan: l.sans[ply]!, evalBefore: 0, evalAfter: -300, cpLoss: 300, classification: 'blunder',
    missedWin: false, missedDefense: false, phase: 'middlegame', competenceId: 'tactics.fork', competenceConfidence: 'high',
    explanation: { es: '', en: '' }, pv: [], themeHints: [], ...extra
  }
}

/** White-learner game with clocks: 10 s per move, `fast` seconds on the plies that are mistakes. */
function timedGame(i: number, errorPlies: number[], fast: number, extra: Partial<GameRecord> = {}): GameRecord {
  const l = line(i)
  const clock: number[] = []
  let w = 600
  let b = 600
  l.fens.forEach((_, ply) => {
    if (ply % 2 === 0) w -= errorPlies.includes(ply) ? fast : 10
    else b -= 5
    clock.push(ply % 2 === 0 ? w : b)
  })
  return {
    id: 'g' + i, source: 'lichess', white: 'me', black: 'foe', result: '0-1', pgn: l.pgn, importedAt: NOW, playedAt: NOW - (20 - i) * 86_400_000,
    learnerSide: 'w', learnerResult: 'loss', analyzedAt: NOW, learnerMoves: 25, clockInitialSec: 600, clockIncrementSec: 0, clockSeries: clock,
    evalSeries: l.fens.map(() => 0).concat([0]),
    errors: errorPlies.map((p) => err(p, l, { timeSpentSec: fast, clockLeftSec: 300, timeTrouble: false })),
    ...extra
  }
}

describe('playing tendencies', () => {
  it('flags impulsive play when serious mistakes are much faster than the usual pace', () => {
    const games = [1, 2, 3, 4, 5, 6].map((i) => timedGame(i, [16, 24], 1))
    const style = buildStyle(games)
    const impulsive = style.traits.find((t) => t.id === 'impulsive')
    expect(impulsive).toBeDefined()
    expect(impulsive!.params.fast).toBe(12)
    expect(impulsive!.examples.length).toBeGreaterThan(0)
    expect(traitNeeds(style).get('vision.threats')).toBeGreaterThan(0)
  })

  it('does not call mistakes impulsive when they come at the usual pace', () => {
    const games = [1, 2, 3, 4, 5, 6].map((i) => timedGame(i, [16, 24], 10))
    expect(buildStyle(games).traits.some((t) => t.id === 'impulsive')).toBe(false)
  })

  it('needs evidence: two games are not enough for any trait', () => {
    expect(buildStyle([timedGame(1, [16, 24], 1), timedGame(2, [16], 1)]).traits).toEqual([])
  })

  it('limits real games to the current stage but always counts assessment games', () => {
    const old = [1, 2, 3, 4, 5, 6].map((i) => timedGame(i, [16, 24], 1))
    expect(buildStyle(old, NOW).gamesUsed).toBe(0)
  })

  it('turns repeated answers after assessment games into a trait', () => {
    const a = (i: number, reason: 'overlook' | 'rush'): GameRecord => ({ ...timedGame(i, [16], 10), source: 'assessment', reflections: [{ ply: 16, reason }] })
    const style = buildStyle([a(1, 'overlook'), a(2, 'overlook'), a(3, 'rush')])
    const self = style.traits.find((t) => t.id === 'selfReport')
    expect(self?.params).toMatchObject({ reason: 'overlook', count: 2, total: 3 })
    expect(self?.trains).toEqual(['vision.threats'])
  })
})

describe('assessment game notes', () => {
  it('notices fast mistakes and the key moves, in game order', () => {
    const l = line(3)
    const game: GameRecord = {
      ...timedGame(3, [], 10), source: 'assessment', clockSeries: undefined,
      moveSeconds: Array.from({ length: 25 }, (_, i) => (i === 8 || i === 12 ? 1 : 12)),
      errors: [
        err(16, l, { cpLoss: 400 }), err(24, l, { cpLoss: 250, classification: 'mistake' }),
        err(30, l, { cpLoss: 900, classification: 'inaccuracy' }), err(31, l, { side: 'b', cpLoss: 800 })
      ]
    }
    const keys = gameNotes(game).map((n) => n.key)
    expect(keys).toContain('note.pace')
    expect(keys).toContain('note.fastErrors')
    expect(keyMistakes(game).map((e) => e.ply)).toEqual([16, 24])
  })
})

describe('next step on the home screen', () => {
  const style = { gamesUsed: 0, timedGames: 0, traits: [], strengths: [] }
  const base = { now: NOW, activeSession: false, assessmentDraft: false, assessmentsPlayed: 1, lastAssessmentAt: NOW, gamesAnalyzed: 10, personalInPlan: 0, planItems: 8, style }

  it('resumes what is unfinished first', () => {
    expect(recommendNext({ ...base, activeSession: true, assessmentDraft: true }).key).toBe('next.resumeSession')
    expect(recommendNext({ ...base, assessmentDraft: true }).door).toBe('assessment')
  })
  it('asks for a first assessment game, then trains own mistakes', () => {
    expect(recommendNext({ ...base, assessmentsPlayed: 0 }).key).toBe('next.firstGameWithGames')
    expect(recommendNext({ ...base, personalInPlan: 3 })).toMatchObject({ door: 'training', params: { count: 3 } })
  })
  it('suggests a short session right after a loss when losses tilt the learner', () => {
    const tilted = { ...style, traits: [{ id: 'tiltAfterLoss' as const, kind: 'risk' as const, confidence: 'medium' as const, params: {}, examples: [], trains: [] }] }
    expect(recommendNext({ ...base, style: tilted, lastGame: { at: NOW - 600_000, result: 'loss' } }).key).toBe('next.afterLoss')
    expect(recommendNext({ ...base, style: tilted, lastGame: { at: NOW - 5 * 3_600_000, result: 'loss' } }).key).toBe('next.train')
  })
  it('asks for a new assessment game after two weeks', () => {
    expect(recommendNext({ ...base, lastAssessmentAt: NOW - 20 * 86_400_000 })).toMatchObject({ door: 'assessment', params: { days: 20 } })
  })
})
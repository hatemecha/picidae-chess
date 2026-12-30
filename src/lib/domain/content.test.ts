import { describe, expect, it } from 'vitest'
import { BASE_EXERCISES, BASE_EXERCISE_BY_ID, DRILL_EXERCISES, LICHESS_EXERCISES } from '../content'
import { AUTHORED_EXERCISES } from '../content/authored'
import { COMPETENCIES } from './competencies'
import {
  applyUci,
  gameStatus,
  isDefended,
  isLegalUci,
  legalMovesFrom,
  legalMoves,
  moveToUci,
  validateExercise
} from './chessTools'

describe('generated beginner drills', () => {
  it('exist for the basic competencies and their answer keys match chess.js facts', () => {
    expect(DRILL_EXERCISES.length).toBeGreaterThanOrEqual(80)
    const comps = new Set(DRILL_EXERCISES.map((d) => d.competencyId))
    for (const c of ['rules.movement', 'rules.check', 'vision.threats']) expect(comps.has(c), c).toBe(true)
    for (const d of DRILL_EXERCISES) {
      const answer = d.choice!.options[d.choice!.correct[0]!]!.en
      if (d.id.startsWith('drill-moves-')) {
        const square = /on ([a-h][1-8])/.exec(d.prompt.en)![1]!
        expect(String(legalMovesFrom(d.fen, square).length), d.id).toBe(answer)
      } else if (d.id.startsWith('drill-status-')) {
        const st = gameStatus(d.fen)
        const expected = { checkmate: 'Checkmate', check: 'Check, but not mate', stalemate: 'Stalemate (draw)', playing: 'Neither check nor mate' }[st as 'check']
        expect(answer, d.id).toBe(expected)
      } else if (d.id.startsWith('drill-danger-')) {
        expect(answer, d.id).toMatch(/ on [a-h][1-8]$/)
      }
    }
  })
})

describe('seed content', () => {
  it('has no duplicate ids and every exercise is valid', () => {
    expect(new Set(BASE_EXERCISES.map((e) => e.id)).size).toBe(BASE_EXERCISES.length)
    expect(Object.keys(BASE_EXERCISE_BY_ID).length).toBe(BASE_EXERCISES.length)
    const problems = BASE_EXERCISES.flatMap((e) => validateExercise(e).map((err) => e.id + ': ' + err))
    expect(problems).toEqual([])
  })

  it('every competency that can be trained has a pool; every pool maps to a known competency', () => {
    const ids = new Set(COMPETENCIES.map((c) => c.id))
    const counts = new Map<string, number>()
    for (const ex of BASE_EXERCISES) {
      expect(ids.has(ex.competencyId)).toBe(true)
      counts.set(ex.competencyId, (counts.get(ex.competencyId) ?? 0) + 1)
    }
    for (const c of COMPETENCIES) {
      if (c.gameEvidenceOnly) {
        expect(counts.get(c.id) ?? 0).toBe(0)
      } else {
        expect(counts.get(c.id) ?? 0).toBeGreaterThan(0)
      }
    }
  })

  it('pattern sets have at least four positions for Woodpecker cycles', () => {
    const sets = new Map<string, number>()
    for (const ex of BASE_EXERCISES) {
      if (ex.patternSet) sets.set(ex.patternSet, (sets.get(ex.patternSet) ?? 0) + 1)
    }
    expect(sets.size).toBeGreaterThanOrEqual(9)
    for (const [setId, count] of sets) {
      expect(count, setId).toBeGreaterThanOrEqual(4)
    }
  })

  it('Lichess exercises carry attribution and CC0 license', () => {
    expect(LICHESS_EXERCISES.length).toBeGreaterThan(200)
    for (const ex of LICHESS_EXERCISES) {
      expect(ex.source.name).toBe('lichess')
      expect(ex.source.license).toBe('CC0-1.0')
      expect(ex.source.url).toMatch(/^https:\/\/lichess\.org\//)
      expect(ex.solution.length).toBeGreaterThan(0)
      expect(ex.kind).toBe('move')
    }
  })

  it('strategy exercises have multiple accepted moves and all are legal', () => {
    const strategies = BASE_EXERCISES.filter((e) => e.mode === 'strategy')
    expect(strategies.length).toBeGreaterThanOrEqual(10)
    for (const ex of strategies) {
      expect(ex.alternatives?.length ?? 0).toBeGreaterThanOrEqual(1)
      for (const uci of [ex.solution[0]!, ...(ex.alternatives ?? [])]) {
        expect(isLegalUci(ex.fen, uci), ex.id + ' ' + uci).toBe(true)
      }
    }
  })

  it('authored rules and vision answer keys match chess facts', () => {
    const byId = BASE_EXERCISE_BY_ID
    expect(gameStatus('r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4')).toBe('checkmate')
    expect(gameStatus('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')).toBe('stalemate')
    // Knight d4 has 8 legal moves in the authored position.
    expect(legalMovesFrom('4k3/8/8/8/3N4/8/8/4K3 w - - 0 1', 'd4').length).toBe(8)
    // Bishop c1 reaches 7 squares, rook d1 reaches 4.
    expect(legalMovesFrom('4k3/8/8/8/8/8/8/2B1K3 w - - 0 1', 'c1').length).toBe(7)
    expect(legalMovesFrom('4k3/8/8/8/8/8/3P4/3R1K2 w - - 0 1', 'd1').length).toBe(4)
    // En passant is available exactly in the authored en-passant position.
    expect(isLegalUci('rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3', 'e5d6')).toBe(true)
    // Castling is illegal when f1 is attacked.
    expect(isLegalUci('k4r2/8/8/8/8/8/8/4K2R w K - 0 1', 'e1g1')).toBe(false)
    // Vision items.
    expect(isLegalUci('4k3/8/8/8/8/2N5/8/4K3 w - - 0 1', 'c3d5')).toBe(true)
    expect(isLegalUci('4k3/8/8/8/3N4/8/8/4K3 w - - 0 1', 'd4c6')).toBe(true)
    expect(isDefended('4k3/1r6/8/8/8/8/6B1/4K3 w - - 0 1', 'b7', 'b')).toBe(false)
    expect(isLegalUci('4k3/1r6/8/8/8/8/6B1/4K3 w - - 0 1', 'g2b7')).toBe(true)
    // The knight fork example: c2 attacks both the king and the rook.
    expect(isLegalUci('4k3/8/8/8/8/8/2n5/R3K3 w - - 0 1', 'e1d1')).toBe(true)
    expect(byId['vision-threats-4']!.choice!.correct).toEqual([0])
  })

  it('play exercises are well formed and start from non-terminal positions', () => {
    const plays = AUTHORED_EXERCISES.filter((e) => e.kind === 'play')
    expect(plays.length).toBeGreaterThanOrEqual(5)
    for (const ex of plays) {
      expect(['playing', 'check']).toContain(gameStatus(ex.fen))
      expect(ex.play!.engineSide).not.toBe(ex.side)
      expect(ex.play!.maxMoves).toBeGreaterThan(0)
      expect(ex.play!.goal === 'win' || ex.play!.goal === 'draw').toBe(true)
    }
  })
})

describe('authored text', () => {
  const texts = (ex: (typeof AUTHORED_EXERCISES)[number]) => [
    ex.prompt,
    ex.explanation,
    ...(ex.choice?.options ?? [])
  ]
  it('never shows a raw translation key', () => {
    for (const ex of AUTHORED_EXERCISES) {
      for (const t of texts(ex)) {
        for (const lang of ['es', 'en'] as const) {
          expect(t[lang], ex.id + ' ' + lang).not.toMatch(/^[a-z]+(\.[A-Za-z0-9]+)+$/)
          expect(t[lang].trim().length, ex.id + ' ' + lang).toBeGreaterThan(0)
        }
      }
    }
  })
  it('spells moves out in words instead of algebraic notation', () => {
    const san = /\bO-O\b|\b[KQRBN][a-h]?x?[a-h][1-8]\b|\b[a-h]x[a-h][1-8]\b|\b[a-h][1-8]-[a-h][1-8]\b/
    for (const ex of AUTHORED_EXERCISES) {
      for (const t of texts(ex)) {
        for (const lang of ['es', 'en'] as const) expect(t[lang], ex.id + ' ' + lang).not.toMatch(san)
      }
    }
  })
})

describe('first captures', () => {
  it('teaches all six pieces and tests each on a different board with just one legal capture', () => {
    const guided = AUTHORED_EXERCISES.filter((e) => e.themes.includes('firstCapture'))
    expect(guided).toHaveLength(6)
    const pieces = new Set<string>()
    for (const ex of guided) {
      const test = AUTHORED_EXERCISES.find((e) => e.themes.includes('captureTest') && e.themes[1] === ex.themes[1])!
      expect(test.fen).not.toBe(ex.fen)
      const first = applyUci(ex.fen, ex.solution[0]!)!.move.piece
      pieces.add(first)
      for (const board of [ex, test]) {
        const captures = legalMoves(board.fen).filter((m) => m.captured)
        expect(captures.map(moveToUci), board.id).toEqual(board.solution)
        expect(captures[0]).toMatchObject({ piece: first, captured: 'p' })
      }
    }
    expect(pieces.size).toBe(6)
  })
})

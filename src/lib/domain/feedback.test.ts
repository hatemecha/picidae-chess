import { describe, expect, it } from 'vitest'
import { buildHints, describeCorrect, describeWrongMove, explanationIsLesson, themeCue, withExplanation } from './feedback'
import { moveWords, moveRef } from './moves'
import { KEY_IDEAS, keyIdeaFor } from '../content/keyIdeas'
import { COMPETENCIES } from './competencies'
import { findSimpleRefutation, findMateInOne } from './chessTools'
import { BASE_EXERCISE_BY_ID } from '../content'
import { makeExercise } from './testHelpers'

describe('feedback generation', () => {
  it('builds graduated hints ending with the reference move', () => {
    const ex = BASE_EXERCISE_BY_ID['strategy-opening-1']!
    const hints = buildHints(ex, ex.fen, ex.solution[0])
    expect(hints.length).toBe(3)
    expect(hints[0]!.text.es.length).toBeGreaterThan(5)
    // The second hint points at the piece on the board, the third names the move as a chip.
    expect(hints[1]!.text.es).toContain('e1')
    expect(hints[1]!.mark).toBe('e1')
    expect(hints[2]!.text.es).toBe('La jugada es {m0}.')
    expect(hints[2]!.moves[0]!.san).toBe('O-O')
  })

  it('does not reveal the reference move on the first wrong attempt, but does on the second', () => {
    const ex = BASE_EXERCISE_BY_ID['strategy-opening-1']!
    const first = describeWrongMove(ex, ex.fen, 'a2a3', ex.solution[0]!, 1)
    expect(first.kind).toBe('incorrect')
    expect(first.moves.some((m) => m.san === 'O-O')).toBe(false)
    expect(first.arrows.some((a) => a.color === 'red')).toBe(true)
    expect(first.arrows.some((a) => a.color === 'green')).toBe(false)

    const second = describeWrongMove(ex, ex.fen, 'a2a3', ex.solution[0]!, 2)
    expect(second.kind).toBe('solution')
    expect(second.lines.map((l) => l.es)).toContain('La mejor jugada era {m1}.')
    expect(second.moves[1]!.san).toBe('O-O')
    expect(second.arrows.some((a) => a.color === 'green')).toBe(true)
  })

  it('detects an immediate mate allowed by a wrong move', () => {
    const ex = makeExercise({
      id: 'tmp',
      competencyId: 'tactics.mate-patterns',
      fen: '4r1k1/8/8/8/8/8/5PPP/6K1 w - - 0 1',
      solution: ['g1f1'],
      themes: ['backRankMate']
    })
    const fb = describeWrongMove(ex, ex.fen, 'g1h1', 'g1f1', 1)
    expect(fb.lines[0]!.es).toBe('Con {m0}, tu rival da jaque mate con {m1}.')
    expect(fb.moves.map((m) => m.san)).toEqual(['Kh1', 'Re1#'])
    // The reply is shown from the position after the learner's move.
    expect(fb.moves[1]!.fenBefore).toBe(fb.moves[0]!.fenAfter)
    // The text names the reply and the board shows it: red = the attempt, blue = the punishing reply.
    expect(fb.arrows).toEqual([
      { from: 'g1', to: 'h1', color: 'red' },
      { from: 'e8', to: 'e1', color: 'blue' }
    ])
  })

  it('rejects illegal moves gracefully', () => {
    const ex = BASE_EXERCISE_BY_ID['strategy-opening-1']!
    const fb = describeWrongMove(ex, ex.fen, 'e1e8', ex.solution[0]!, 1)
    expect(fb.lines[0]!.es).toContain('no es legal')
    expect(fb.lines[0]!.en).toContain('not legal')
  })

  it('confirms correct moves with the concept explanation', () => {
    const ex = BASE_EXERCISE_BY_ID['strategy-opening-1']!
    const fb = describeCorrect(ex, ex.fen, ex.solution[0]!)
    expect(fb.kind).toBe('correct')
    // Several moves are accepted in strategy exercises: the played one is a good move, not «the» move.
    expect(fb.lines[0]!.es).toBe('Buena jugada: {m0}.')
    expect(fb.moves[0]!.san).toBe('O-O')
    // A hand-written explanation is the lesson and stays.
    expect(fb.lines[1]!.es).toContain('Apertura italiana')
    expect(fb.arrows[0]!.color).toBe('green')
  })

  it('names the move as the answer when only one move is accepted', () => {
    const ex = Object.values(BASE_EXERCISE_BY_ID).find((e) => e.kind !== 'choice' && e.kind !== 'play' && e.solution.length > 0 && !(e.alternatives && e.alternatives.length > 0))!
    const fb = describeCorrect(ex, ex.fen, ex.solution[0]!)
    expect(fb.lines[0]!.es).toBe('{m0} es la jugada.')
  })

  it('shows written lessons but replaces engine text with the move line', () => {
    const src = (name: 'authored' | 'lichess' | 'personal') => ({ name })
    expect(explanationIsLesson({ id: 'strategy-1', source: src('authored') })).toBe(true)
    expect(explanationIsLesson({ id: 'drill-moves-x', source: src('lichess') })).toBe(true)
    expect(explanationIsLesson({ id: 'lichess-abc', source: src('lichess') })).toBe(false)
    expect(explanationIsLesson({ id: 'personal-g-3', source: src('personal') })).toBe(false)
    const fb = withExplanation('correct', null, { id: 'lichess-abc', source: src('lichess'), explanation: { es: 'Motor.', en: 'Engine.' } })
    expect(fb.lines).toEqual([])
  })

  it('describes moves in plain words for people who do not read notation', () => {
    const fen = '4r1k1/8/8/8/8/8/5PPP/6K1 b - - 0 1'
    const mate = moveRef(fen, 'e8e1', 'reply')!
    expect(moveWords(mate, 'es')).toBe('Torre de e8 a e1, jaque mate')
    expect(moveWords(mate, 'en')).toBe('Rook from e8 to e1, checkmate')
    const capture = moveRef('4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'e4d5', 'best')!
    expect(moveWords(capture, 'es')).toBe('Peón de e4 a d5, captura peón')
  })

  it('has one key idea per trainable competency and prefers the error theme from the game', () => {
    for (const c of COMPETENCIES) {
      expect(KEY_IDEAS[c.id], c.id).toBeDefined()
      expect(KEY_IDEAS[c.id]!.es.length).toBeLessThan(130)
      expect(KEY_IDEAS[c.id]!.en.length).toBeLessThan(130)
    }
    expect(keyIdeaFor({ competencyId: 'tactics.fork', themes: [] })).toBe(KEY_IDEAS['tactics.fork'])
    expect(keyIdeaFor({ competencyId: 'tactics.fork', themes: ['missedMate', 'allowedMate'] })!.es).toContain('jaque')
  })

  it('refutation helpers find mates and provide theme cues in both languages', () => {
    expect(findMateInOne('4r1k1/8/8/8/8/8/5PPP/6K1 b - - 0 1').length).toBe(1)
    const r = findSimpleRefutation('4r1k1/8/8/8/8/8/5PPP/6K1 b - - 0 1')
    expect(r.kind).toBe('mate')
    expect(themeCue('fork').es).toContain('ataque')
    expect(themeCue('fork').en.length).toBeGreaterThan(10)
    expect(themeCue('whatever').es.length).toBeGreaterThan(10)
  })
})

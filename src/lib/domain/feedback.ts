import { moveRef, pushRef, TONE_ARROW, type ArrowColor, type MoveRef, type MoveTone } from './moves'
import {
  acceptedFirstMoves,
  endangeredPieces,
  findSimpleRefutation,
  piecesOf,
  PIECE_VALUE
} from './chessTools'
import type { Exercise, LText } from './types'

const PIECE_ES: Record<string, string> = { p: 'peón', n: 'caballo', b: 'alfil', r: 'torre', q: 'dama', k: 'rey' }
const PIECE_EN: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' }

export function themeCue(theme: string): LText {
  switch (theme) {
    case 'fork':
      return {
        es: 'Busca una jugada que ataque dos objetivos valiosos al mismo tiempo.',
        en: 'Look for a move that attacks two valuable targets at once.'
      }
    case 'pin':
      return {
        es: 'Fíjate en piezas alineadas con una pieza más valiosa o con el rey.',
        en: 'Look at pieces lined up with a more valuable piece or the king.'
      }
    case 'skewer':
      return {
        es: 'Ataca a una pieza valiosa que tenga otra detrás en la misma línea.',
        en: 'Attack a valuable piece with another one behind it on the same line.'
      }
    case 'discoveredAttack':
      return {
        es: 'Mover una pieza puede descubrir el ataque de otra que estaba tapada.',
        en: 'Moving one piece can uncover the attack of another piece behind it.'
      }
    case 'deflection':
    case 'attraction':
      return {
        es: 'Intenta apartar al defensor de su casilla clave, aunque sea con una entrega.',
        en: 'Try to drag the defender away from its key square, even with a sacrifice.'
      }
    case 'capturingDefender':
    case 'hangingPiece':
      return {
        es: 'Pregúntate qué pieza protege el objetivo y si puedes eliminarla.',
        en: 'Ask which piece defends the target and whether you can remove it.'
      }
    case 'quietMove':
      return {
        es: 'A veces la mejor jugada no da jaque ni captura: busca una amenaza tranquila.',
        en: 'Sometimes the best move is neither a check nor a capture: look for a quiet threat.'
      }
    case 'defensiveMove':
      return {
        es: 'Antes de atacar, comprueba qué quiere jugar el rival y cómo impedirlo.',
        en: 'Before attacking, check what the opponent wants to play and how to prevent it.'
      }
    case 'intermezzo':
      return {
        es: '¿Hay una jugada intermedia con jaque o captura más fuerte que la jugada obvia?',
        en: 'Is there a stronger in-between move with check or capture than the obvious one?'
      }
    case 'backRankMate':
      return {
        es: 'Mira si el rey rival está encerrado por sus propios peones en la última fila.',
        en: 'Check whether the enemy king is trapped by its own pawns on the back rank.'
      }
    default:
      return {
        es: 'Identifica primero todas las amenazas y jugadas forzadas antes de decidir.',
        en: 'First identify all threats and forcing moves before deciding.'
      }
  }
}

export function pieceLabel(type: string, lang: 'es' | 'en'): string {
  return (lang === 'es' ? PIECE_ES : PIECE_EN)[type] ?? type
}

export interface Hint {
  /** May contain {m0} placeholders that refer to `moves`. */
  text: LText
  moves: MoveRef[]
  /** Square highlighted on the board while this hint is shown. */
  mark?: string
}

/** What kind of move the answer is, said without giving it away: the first hint for exercises without a written one. */
export function moveKindCue(fen: string, uci: string): LText | null {
  const ref = moveRef(fen, uci, 'best')
  if (!ref) return null
  if (ref.san.endsWith('#')) return { es: 'Hay jaque mate en esta jugada: busca entre tus jaques.', en: 'There is checkmate this move: look through your checks.' }
  if (ref.san.startsWith('O-O')) return { es: 'Piensa en poner a salvo a tu rey.', en: 'Think about getting your king to safety.' }
  if (uci.length > 4) return { es: 'Uno de tus peones puede coronar.', en: 'One of your pawns can promote.' }
  if (ref.san.endsWith('+')) return { es: 'La buena jugada da jaque.', en: 'The good move gives check.' }
  if (ref.captured) return { es: 'La buena jugada captura algo: busca una pieza rival mal defendida.', en: 'The good move captures something: look for a poorly defended enemy piece.' }
  return { es: 'La buena jugada no da jaque ni captura: mira primero qué amenaza tu rival o qué pieza puedes mejorar.', en: 'The good move is neither a check nor a capture: first look at what your opponent threatens or which piece you can improve.' }
}

export function buildHints(ex: Exercise, currentFen: string, expectedUci: string | undefined): Hint[] {
  const hints: Hint[] = []
  const theme = ex.themes.find((t) => t !== 'short' && t !== 'long' && t !== 'oneMove')
  const cue = theme ? themeCue(theme) : null
  const generic = !cue || cue.es === themeCue('').es
  const concrete = expectedUci ? moveKindCue(currentFen, expectedUci) : null
  if (ex.openingLine) {
    const step = Number(currentFen.split(' ')[5]) - Number(ex.fen.split(' ')[5])
    hints.push({ text: ex.openingLine.goals[step] ?? ex.explanation, moves: [] })
  } else if (ex.hint) hints.push({ text: ex.hint, moves: [] })
  else if (!generic && cue) hints.push({ text: cue, moves: [] })
  else if (concrete) hints.push({ text: concrete, moves: [] })
  else hints.push({ text: { es: 'Revisa las jugadas forzadas: jaques, capturas y amenazas.', en: 'Review forcing moves: checks, captures and threats.' }, moves: [] })
  if (expectedUci) {
    const from = expectedUci.slice(0, 2)
    const piece = piecesOf(currentFen).find((p) => p.square === from)
    if (piece) {
      hints.push({
        text: {
          es: 'La jugada es con tu ' + pieceLabel(piece.type, 'es') + ' de ' + from + ' (marcada en el tablero).',
          en: 'The move is with your ' + pieceLabel(piece.type, 'en') + ' on ' + from + ' (marked on the board).'
        },
        moves: [],
        mark: from
      })
    }
    const ref = moveRef(currentFen, expectedUci, 'best')
    if (ref) {
      const moves: MoveRef[] = []
      const m = pushRef(moves, ref)
      hints.push({ text: { es: 'La jugada es ' + m + '.', en: 'The move is ' + m + '.' }, moves })
    }
  }
  return hints
}

export interface FeedbackArrow {
  from: string
  to: string
  color: ArrowColor
}

export interface FeedbackResult {
  kind: 'correct' | 'incorrect' | 'solution'
  /** One or two short sentences. {mN} placeholders refer to `moves`, shown as move chips. */
  lines: LText[]
  moves: MoveRef[]
  arrows: FeedbackArrow[]
}

function arrowOfRef(ref: MoveRef): FeedbackArrow {
  return { from: ref.uci.slice(0, 2), to: ref.uci.slice(2, 4), color: TONE_ARROW[ref.tone] }
}

/** Whether the stored explanation is worth showing as text. Engine-generated ones are replaced by the step-by-step line. */
export function explanationIsLesson(ex: Pick<Exercise, 'id' | 'source'>): boolean {
  return ex.source.name !== 'personal' && !ex.id.startsWith('lichess-')
}

/** A feedback block: a short head sentence plus the exercise explanation when it is a written lesson. */
export function withExplanation(
  kind: FeedbackResult['kind'],
  head: LText | null,
  ex: Pick<Exercise, 'explanation' | 'id' | 'source'>,
  moves: MoveRef[] = [],
  arrows: FeedbackArrow[] = moves.map(arrowOfRef)
): FeedbackResult {
  const lines: LText[] = head ? [head] : []
  if (explanationIsLesson(ex) && ex.explanation.es) lines.push(ex.explanation)
  return { kind, lines, moves, arrows }
}

/**
 * What a move allows, in one sentence, pushing the move and the opponent's punishing reply
 * into `moves` (the reply is shown from the position after the move).
 */
export function describeConsequence(fenBefore: string, uci: string, themes: string[], moves: MoveRef[], tone: MoveTone = 'mine'): LText | null {
  const mine = moveRef(fenBefore, uci, tone)
  if (!mine) return null
  const refutation = findSimpleRefutation(mine.fenAfter)
  const reply = refutation.uci ? moveRef(mine.fenAfter, refutation.uci, 'reply') : null
  if (refutation.kind === 'mate' && reply) {
    const a = pushRef(moves, mine)
    const b = pushRef(moves, reply)
    return { es: 'Con ' + a + ', tu rival da jaque mate con ' + b + '.', en: 'After ' + a + ', your opponent mates with ' + b + '.' }
  }
  if (refutation.kind === 'capture' && reply) {
    const target = refutation.target ?? ''
    const piece = piecesOf(mine.fenAfter, mine.color).find((p) => p.square === target)
    const es = piece ? 'tu ' + pieceLabel(piece.type, 'es') + ' de ' + target : 'material en ' + target
    const en = piece ? 'your ' + pieceLabel(piece.type, 'en') + ' on ' + target : 'material on ' + target
    const a = pushRef(moves, mine)
    const b = pushRef(moves, reply)
    return { es: 'Con ' + a + ', tu rival gana ' + es + ' con ' + b + '.', en: 'After ' + a + ', your opponent wins ' + en + ' with ' + b + '.' }
  }
  const endangered = endangeredPieces(mine.fenAfter, mine.color).filter(
    () => themes.length === 0 || themes.some((t) => t === 'hangingPiece' || t === 'defensiveMove' || t === 'fork' || t === 'hanging')
  )
  if (endangered.length > 0) {
    const p = endangered.sort((x, y) => PIECE_VALUE[y.type] - PIECE_VALUE[x.type])[0]!
    const a = pushRef(moves, mine)
    return {
      es: 'Con ' + a + ', tu ' + pieceLabel(p.type, 'es') + ' de ' + p.square + ' queda atacada y sin defensa suficiente.',
      en: 'After ' + a + ', your ' + pieceLabel(p.type, 'en') + ' on ' + p.square + ' is attacked and not defended enough.'
    }
  }
  return null
}

export function choiceFeedback(ex: Exercise, selected: number): LText[] {
  if (ex.themes.includes('mobility') && ex.choice) {
    const chosen = Number(ex.choice.options[selected]?.en)
    const correct = Number(ex.choice.options[ex.choice.correct[0]!]?.en)
    return [chosen < correct
      ? { es: 'Hay más destinos. Busca también las capturas.', en: 'There are more destinations. Check for captures too.' }
      : { es: 'Hay menos destinos. Descarta las casillas ocupadas por tus piezas y las jugadas que dejan al rey en jaque.', en: 'There are fewer destinations. Rule out friendly pieces and moves that leave your king in check.' }]
  }
  if (ex.themes.includes('kingStatus')) return [{ es: '¿Alguien ataca al rey? Después, busca si queda alguna jugada legal.', en: 'Is the king under attack? Then check if any legal move is left.' }]
  if (ex.themes.includes('hangingPiece')) return [{ es: 'Mira qué puede capturar el rival y quién defiende cada pieza.', en: 'Look at what your opponent can take and who guards each piece.' }]
  return []
}

export function describeWrongMove(ex: Exercise, currentFen: string, wrongUci: string, expectedUci: string, attemptNumber: number): FeedbackResult {
  const mine = moveRef(currentFen, wrongUci, 'mine')
  if (!mine) {
    return {
      kind: 'incorrect',
      lines: [{ es: 'Ese movimiento no es legal en esta posición.', en: 'That move is not legal in this position.' }],
      moves: [],
      arrows: []
    }
  }
  if (ex.openingLine) {
    const best = moveRef(currentFen, expectedUci, 'best')
    const step = Number(currentFen.split(' ')[5]) - Number(ex.fen.split(' ')[5])
    const goal = ex.openingLine.goals[step] ?? ex.explanation
    if (attemptNumber >= 2 && best) return { kind: 'solution', lines: [{ es: 'En esta variante se juega {m0}.', en: 'This line uses {m0}.' }, goal], moves: [best], arrows: [arrowOfRef(best)] }
    return { kind: 'incorrect', lines: [goal], moves: [mine], arrows: [arrowOfRef(mine)] }
  }
  if (ex.themes.includes('firstCapture') || ex.themes.includes('captureTest')) {
    const best = moveRef(currentFen, expectedUci, 'best')
    if (attemptNumber >= 2 && best) return withExplanation('solution', { es: 'Para capturar, juega {m0}.', en: 'To take the pawn, play {m0}.' }, ex, [best])
    const line = { es: 'El peón sigue ahí. Para capturarlo, termina en su casilla.', en: 'The pawn is still there. Land on its square to take it.' }
    return { kind: 'incorrect', lines: [line], moves: [mine], arrows: [arrowOfRef(mine)] }
  }
  const moves: MoveRef[] = []
  let head = describeConsequence(currentFen, wrongUci, ex.themes, moves)
  if (!head) {
    const a = pushRef(moves, mine)
    head =
      attemptNumber >= 2
        ? { es: a + ' no coincide con la línea del ejercicio.', en: a + ' is outside the exercise line.' }
        : { es: a + ' no coincide con la línea del ejercicio. Busca qué puedes ganar o qué amenaza tienes que evitar.', en: a + ' is outside the exercise line. Look for what you can win or which threat you must stop.' }
  }
  const lines: LText[] = [head]
  if (attemptNumber >= 2) {
    const best = moveRef(currentFen, expectedUci, 'best')
    if (best) {
      const b = pushRef(moves, best)
      lines.push({ es: 'La mejor jugada era ' + b + '.', en: 'The best move was ' + b + '.' })
    }
    const fb = withExplanation('solution', null, ex, moves)
    fb.lines = [...lines, ...fb.lines]
    return fb
  }
  return { kind: 'incorrect', lines, moves, arrows: moves.map(arrowOfRef) }
}

export function describeCorrect(ex: Exercise, currentFen: string, playedUci: string): FeedbackResult {
  const moves: MoveRef[] = []
  const ref = moveRef(currentFen, playedUci, 'best')
  if (!ref) return withExplanation('correct', null, ex)
  const m = pushRef(moves, ref)
  // When several moves are accepted, the played one is a good move, not «the» move.
  const several = acceptedFirstMoves(ex).length > 1
  return withExplanation('correct', several ? { es: 'Buena jugada: ' + m + '.', en: 'Good move: ' + m + '.' } : { es: m + ' es la jugada.', en: m + ' is the move.' }, ex, moves)
}
export function isAcceptedFirstMove(ex: Exercise, uci: string): boolean {
  return acceptedFirstMoves(ex).includes(uci)
}

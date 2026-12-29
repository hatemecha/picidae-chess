import { applyUci } from './chessTools'
import type { LText } from './types'

/** Who a move belongs to in an explanation. It fixes the arrow colour everywhere. */
export type MoveTone = 'best' | 'mine' | 'reply'
export type ArrowColor = 'green' | 'red' | 'amber' | 'blue'
export const TONE_ARROW: Record<MoveTone, ArrowColor> = { best: 'green', mine: 'red', reply: 'blue' }

/** A move mentioned in text, with the position it is played from, so the UI can show it on the board. */
export interface MoveRef {
  san: string
  uci: string
  fenBefore: string
  fenAfter: string
  tone: MoveTone
  piece: 'p' | 'n' | 'b' | 'r' | 'q' | 'k'
  color: 'w' | 'b'
  captured?: string
}

export function moveRef(fenBefore: string, uci: string, tone: MoveTone): MoveRef | null {
  const res = applyUci(fenBefore, uci)
  if (!res) return null
  const ref: MoveRef = {
    san: res.san,
    uci,
    fenBefore,
    fenAfter: res.fen,
    tone,
    piece: res.move.piece as MoveRef['piece'],
    color: res.move.color as 'w' | 'b'
  }
  if (res.move.captured) ref.captured = res.move.captured
  return ref
}

/** Builds refs for a line of UCI moves; the learner's moves are 'best', the opponent's 'reply'. Stops at the first illegal move. */
export function lineRefs(fen: string, ucis: string[], learner: 'w' | 'b'): MoveRef[] {
  const out: MoveRef[] = []
  let cur = fen
  for (const uci of ucis) {
    const side = cur.split(' ')[1] === 'b' ? 'b' : 'w'
    const ref = moveRef(cur, uci, side === learner ? 'best' : 'reply')
    if (!ref) break
    out.push(ref)
    cur = ref.fenAfter
  }
  return out
}

/** Move number label as in a score sheet: "25." for White, "25…" for Black. */
export function moveNumberLabel(ref: MoveRef): string {
  const n = Number(ref.fenBefore.split(' ')[5] ?? '1') || 1
  return ref.color === 'w' ? n + '.' : n + '…'
}

const PIECE_WORD: Record<MoveRef['piece'], LText> = {
  p: { es: 'Peón', en: 'Pawn' },
  n: { es: 'Caballo', en: 'Knight' },
  b: { es: 'Alfil', en: 'Bishop' },
  r: { es: 'Torre', en: 'Rook' },
  q: { es: 'Dama', en: 'Queen' },
  k: { es: 'Rey', en: 'King' }
}
const PIECE_LOWER: Record<string, LText> = {
  p: { es: 'peón', en: 'pawn' },
  n: { es: 'caballo', en: 'knight' },
  b: { es: 'alfil', en: 'bishop' },
  r: { es: 'torre', en: 'rook' },
  q: { es: 'dama', en: 'queen' },
  k: { es: 'rey', en: 'king' }
}

/** The move in plain words, for people who do not read notation: "Torre de f1 a f6, jaque mate". */
export function moveWords(ref: MoveRef, lang: 'es' | 'en'): string {
  let text: string
  if (ref.san.startsWith('O-O-O')) text = lang === 'es' ? 'Enroque largo' : 'Long castling'
  else if (ref.san.startsWith('O-O')) text = lang === 'es' ? 'Enroque corto' : 'Short castling'
  else {
    const from = ref.uci.slice(0, 2)
    const to = ref.uci.slice(2, 4)
    text = PIECE_WORD[ref.piece][lang] + (lang === 'es' ? ' de ' + from + ' a ' + to : ' from ' + from + ' to ' + to)
    if (ref.captured) text += lang === 'es' ? ', captura ' + PIECE_LOWER[ref.captured]!.es : ', takes ' + PIECE_LOWER[ref.captured]!.en
    if (ref.uci.length > 4) text += lang === 'es' ? ', corona ' + PIECE_LOWER[ref.uci[4]!]!.es : ', promotes to ' + PIECE_LOWER[ref.uci[4]!]!.en
  }
  if (ref.san.endsWith('#')) text += lang === 'es' ? ', jaque mate' : ', checkmate'
  else if (ref.san.endsWith('+')) text += lang === 'es' ? ', jaque' : ', check'
  return text
}

/** SAN without the piece letter, to be shown after a piece icon (figurine notation). */
export function figurineRest(ref: MoveRef): string {
  if (ref.san.startsWith('O-O')) return ref.san
  return ref.piece === 'p' ? ref.san : ref.san.slice(1)
}

/** Short readable label for a chip, after the piece icon: "captura f7, mate" instead of "xf7#". */
export function chipLabel(ref: MoveRef, lang: 'es' | 'en'): string {
  const es = lang === 'es'
  if (ref.san.startsWith('O-O-O')) return es ? 'enroque largo' : 'long castling'
  if (ref.san.startsWith('O-O')) return es ? 'enroque corto' : 'short castling'
  const to = ref.uci.slice(2, 4)
  let text = ref.captured ? (es ? 'captura ' : 'takes ') + to : to
  if (ref.uci.length > 4) text += es ? ' = ' + PIECE_LOWER[ref.uci[4]!]!.es : ' = ' + PIECE_LOWER[ref.uci[4]!]!.en
  if (ref.san.endsWith('#')) text += ', mate'
  else if (ref.san.endsWith('+')) text += es ? ', jaque' : ', check'
  return text
}

/** Adds a ref to the list and returns its placeholder ("{m0}") for use inside LText. */
export function pushRef(list: MoveRef[], ref: MoveRef): string {
  list.push(ref)
  return '{m' + (list.length - 1) + '}'
}
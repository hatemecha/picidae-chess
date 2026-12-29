import { Chess, type PieceSymbol, type Square } from 'chess.js'
import { endangeredPieces, gameStatus, piecesOf } from '../domain/chessTools'
import type { Exercise, LText } from '../domain/types'

/**
 * Deterministic beginner drills derived from CC0 Lichess puzzle positions. Every answer is a fact
 * computed with chess.js (legal move counts, check/mate status, attacked and insufficiently
 * defended pieces) and re-verified in content.test.ts.
 */

const NAME: Record<PieceSymbol, LText> = {
  p: { es: 'peón', en: 'pawn' },
  n: { es: 'caballo', en: 'knight' },
  b: { es: 'alfil', en: 'bishop' },
  r: { es: 'torre', en: 'rook' },
  q: { es: 'dama', en: 'queen' },
  k: { es: 'rey', en: 'king' }
}
const SIDE: Record<'w' | 'b', LText> = { w: { es: 'blancas', en: 'White' }, b: { es: 'negras', en: 'Black' } }

function fnv(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function pieceLabel(type: PieceSymbol, square: string): LText {
  const n = NAME[type]
  return { es: n.es.charAt(0).toUpperCase() + n.es.slice(1) + ' en ' + square, en: n.en.charAt(0).toUpperCase() + n.en.slice(1) + ' on ' + square }
}

interface SourcePosition {
  puzzleId: string
  fen: string
  solution: string[]
  url?: string
}

function base(id: string, competencyId: string, mode: Exercise['mode'], src: SourcePosition, fen: string, rating: number) {
  const side = new Chess(fen).turn()
  return {
    id,
    competencyId,
    mode,
    kind: 'choice' as const,
    fen,
    side,
    rating,
    solution: [] as string[],
    source: { name: 'lichess' as const, id: src.puzzleId, ...(src.url ? { url: src.url } : {}), license: 'CC0-1.0' }
  }
}

/** "How many legal moves does the knight on f3 have?" */
function mobilityDrill(src: SourcePosition): Exercise | null {
  const c = new Chess(src.fen)
  if (c.inCheck()) return null
  const side = c.turn()
  const candidates = piecesOf(src.fen, side)
    .filter((p) => p.type !== 'p')
    .map((p) => ({ ...p, moves: c.moves({ square: p.square as Square, verbose: true }).length }))
    .filter((p) => p.moves >= 1 && p.moves <= 14)
    .sort((a, b) => a.square.localeCompare(b.square))
  if (candidates.length === 0) return null
  const pick = candidates[fnv(src.puzzleId + 'm') % candidates.length]!
  const correct = pick.moves
  const offsets = [-2, -1, 1, 2, 3].filter((d) => correct + d >= 0)
  const start = fnv(src.puzzleId + 'o') % Math.max(1, offsets.length - 2)
  const values = [correct, ...offsets.slice(start, start + 3).map((d) => correct + d)].sort((a, b) => a - b)
  const easy = pick.type === 'n' || pick.type === 'b' || pick.type === 'r'
  const competencyId = easy ? 'rules.movement' : 'vision.squares'
  const label = pieceLabel(pick.type as PieceSymbol, pick.square)
  return {
    ...base('drill-moves-' + src.puzzleId, competencyId, easy ? 'rules' : 'vision', src, src.fen, easy ? 560 + values.indexOf(correct) * 30 : 760 + Math.min(6, correct) * 15),
    themes: ['mobility'],
    prompt: {
      es: 'Juegan ' + SIDE[side].es + '. ¿Cuántas jugadas legales tiene ' + (pick.type === 'r' || pick.type === 'q' ? 'la ' : 'el ') + label.es.charAt(0).toLowerCase() + label.es.slice(1) + '?',
      en: SIDE[side].en + ' to move. How many legal moves does the ' + label.en.charAt(0).toLowerCase() + label.en.slice(1) + ' have?'
    },
    choice: { options: values.map((v) => ({ es: String(v), en: String(v) })), correct: [values.indexOf(correct)] },
    explanation: {
      es: 'Cuenta casilla a casilla: ' + (pick.type === 'r' || pick.type === 'q' ? 'la ' : 'el ') + label.es.toLowerCase().replace(' en ', ' de ') + ' tiene ' + correct + ' jugadas legales. Recuerda que no puede ocupar casillas de piezas propias ni dejar a su rey en jaque.',
      en: 'Count square by square: the ' + label.en.toLowerCase() + ' has ' + correct + ' legal moves. It cannot land on its own pieces or leave its king in check.'
    }
  }
}

const STATUS_OPTIONS: LText[] = [
  { es: 'Jaque mate', en: 'Checkmate' },
  { es: 'Jaque, pero no es mate', en: 'Check, but not mate' },
  { es: 'Ahogado (tablas)', en: 'Stalemate (draw)' },
  { es: 'Ni jaque ni mate', en: 'Neither check nor mate' }
]

/** "What is the situation of the side to move's king?" built from positions inside the puzzle line. */
function statusDrill(src: SourcePosition, which: 'end' | 'check' | 'quiet'): Exercise | null {
  let fen = src.fen
  const c = new Chess(fen)
  if (which === 'quiet') {
    if (c.inCheck()) return null
  } else {
    let found: string | null = null
    for (const uci of src.solution) {
      try {
        c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined })
      } catch {
        return null
      }
      const st = gameStatus(c.fen())
      if (which === 'end' && st === 'checkmate') found = c.fen()
      if (which === 'check' && st === 'check' && !found) found = c.fen()
    }
    if (!found) return null
    fen = found
  }
  const st = gameStatus(fen)
  const idx = st === 'checkmate' ? 0 : st === 'check' ? 1 : st === 'stalemate' ? 2 : st === 'playing' ? 3 : -1
  if (idx < 0) return null
  const side = new Chess(fen).turn()
  const why: LText[] = [
    { es: 'El rey está atacado y no hay ninguna jugada legal que lo salve: es jaque mate.', en: 'The king is attacked and no legal move saves it: checkmate.' },
    { es: 'El rey está atacado, pero existe al menos una jugada legal (mover el rey, tapar o capturar): es jaque, no mate.', en: 'The king is attacked but at least one legal move exists (move, block or capture): check, not mate.' },
    { es: 'El rey no está atacado y no hay jugadas legales: ahogado.', en: 'The king is not attacked and there are no legal moves: stalemate.' },
    { es: 'Ninguna pieza rival ataca al rey y hay jugadas legales: la partida sigue.', en: 'No enemy piece attacks the king and legal moves exist: the game goes on.' }
  ]
  return {
    ...base('drill-status-' + which + '-' + src.puzzleId, 'rules.check', 'rules', src, fen, idx === 0 ? 620 : idx === 1 ? 680 : 600),
    themes: ['kingStatus'],
    prompt: {
      es: 'Mueven ' + SIDE[side].es + '. ¿En qué situación está su rey?',
      en: SIDE[side].en + ' to move. What is the situation of their king?'
    },
    choice: { options: STATUS_OPTIONS, correct: [idx] },
    explanation: why[idx]!
  }
}

/** "Which of your pieces is attacked and insufficiently defended?" (exactly one such piece). */
function dangerDrill(src: SourcePosition): Exercise | null {
  const c = new Chess(src.fen)
  if (c.inCheck()) return null
  const side = c.turn()
  const danger = endangeredPieces(src.fen, side).filter((p) => p.type !== 'k')
  if (danger.length !== 1) return null
  const target = danger[0]!
  // Confirm with real legality that the opponent could capture it (pins and checks included).
  const parts = src.fen.split(' ')
  parts[1] = side === 'w' ? 'b' : 'w'
  parts[3] = '-'
  let canCapture = false
  try {
    canCapture = new Chess(parts.join(' ')).moves({ verbose: true }).some((m) => m.to === target.square)
  } catch {
    return null
  }
  if (!canCapture) return null
  const others = piecesOf(src.fen, side)
    .filter((p) => p.type !== 'k' && p.square !== target.square && !danger.some((d) => d.square === p.square))
    .sort((a, b) => fnv(src.puzzleId + a.square) - fnv(src.puzzleId + b.square))
    .slice(0, 3)
  if (others.length < 2) return null
  const options = [target, ...others].sort((a, b) => a.square.localeCompare(b.square))
  const correct = options.findIndex((p) => p.square === target.square)
  const label = pieceLabel(target.type as PieceSymbol, target.square)
  return {
    ...base('drill-danger-' + src.puzzleId, 'vision.threats', 'vision', src, src.fen, 720 + options.length * 20),
    themes: ['hangingPiece'],
    prompt: {
      es: 'Juegan ' + SIDE[side].es + '. Antes de mover: ¿qué pieza tuya está atacada y sin defensa suficiente?',
      en: SIDE[side].en + ' to move. Before moving: which of your pieces is attacked and not defended enough?'
    },
    choice: { options: options.map((p) => pieceLabel(p.type as PieceSymbol, p.square)), correct: [correct] },
    explanation: {
      es: label.es + ' está atacado y el rival gana material si lo captura. Haz esta revisión (¿qué atacan sus piezas?, ¿qué está sin defender?) antes de cada jugada.',
      en: label.en + ' is attacked and the opponent wins material by taking it. Do this check (what do their pieces attack? what is undefended?) before every move.'
    }
  }
}

export const DRILL_LIMITS = { mobility: 50, mate: 20, check: 20, quiet: 10, danger: 50 } as const

export function buildDrills(sources: SourcePosition[]): Exercise[] {
  const ordered = [...sources].sort((a, b) => fnv(a.puzzleId) - fnv(b.puzzleId) || a.puzzleId.localeCompare(b.puzzleId))
  const out: Exercise[] = []
  const take = (limit: number, make: (s: SourcePosition) => Exercise | null) => {
    let n = 0
    for (const s of ordered) {
      if (n >= limit) break
      const ex = make(s)
      if (ex) {
        out.push(ex)
        n++
      }
    }
  }
  take(DRILL_LIMITS.mobility, mobilityDrill)
  take(DRILL_LIMITS.mate, (s) => statusDrill(s, 'end'))
  take(DRILL_LIMITS.check, (s) => statusDrill(s, 'check'))
  take(DRILL_LIMITS.quiet, (s) => statusDrill(s, 'quiet'))
  take(DRILL_LIMITS.danger, dangerDrill)
  return out
}

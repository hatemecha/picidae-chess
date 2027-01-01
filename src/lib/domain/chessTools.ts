import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'
import type { Exercise } from './types'

export const PIECE_VALUE: Record<PieceSymbol, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0
}

export function loadChess(fen: string): Chess {
  return new Chess(fen)
}

export function sideToMove(fen: string): 'w' | 'b' {
  const parts = fen.split(' ')
  return parts[1] === 'b' ? 'b' : 'w'
}

export function validateFen(fen: string): boolean {
  try {
    new Chess(fen)
    return true
  } catch {
    return false
  }
}

export function uciToSan(fen: string, uci: string): string | null {
  try {
    const c = new Chess(fen)
    const m = c.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined
    })
    return m ? m.san : null
  } catch {
    return null
  }
}

export function moveToUci(m: { from: string; to: string; promotion?: string }): string {
  return m.from + m.to + (m.promotion ?? '')
}

export function sanToUci(fen: string, san: string): string | null {
  try {
    const c = new Chess(fen)
    const m = c.move(san)
    return m ? moveToUci(m) : null
  } catch {
    return null
  }
}

export function applyUci(fen: string, uci: string): { fen: string; san: string; move: Move } | null {
  try {
    const c = new Chess(fen)
    const m = c.move({
      from: uci.slice(0, 2),
      to: uci.slice(2, 4),
      promotion: uci.length > 4 ? uci[4] : undefined
    })
    if (!m) return null
    return { fen: c.fen(), san: m.san, move: m }
  } catch {
    return null
  }
}

export function legalMovesFrom(fen: string, square: string): Move[] {
  try {
    const c = new Chess(fen)
    return c.moves({ square: square as Square, verbose: true })
  } catch {
    return []
  }
}

export function legalMoves(fen: string): Move[] {
  try {
    return new Chess(fen).moves({ verbose: true })
  } catch {
    return []
  }
}

export type GameStatus = 'playing' | 'check' | 'checkmate' | 'stalemate' | 'draw'

export function gameStatus(fen: string): GameStatus {
  const c = new Chess(fen)
  if (c.isCheckmate()) return 'checkmate'
  if (c.isStalemate()) return 'stalemate'
  if (c.isDraw()) return 'draw'
  if (c.inCheck()) return 'check'
  return 'playing'
}

export function validateExercise(ex: Exercise): string[] {
  const errors: string[] = []
  if (!ex.id) errors.push('missing id')
  if (!validateFen(ex.fen)) return [...errors, 'invalid fen']
  const c = new Chess(ex.fen)
  if (c.turn() !== ex.side) errors.push('side does not match FEN turn')
  if (!ex.prompt.es || !ex.prompt.en) errors.push('missing bilingual prompt')
  if (!ex.explanation.es || !ex.explanation.en) errors.push('missing bilingual explanation')
  if (!Number.isFinite(ex.rating) || ex.rating < 100 || ex.rating > 3500) errors.push('implausible rating')
  if (ex.kind === 'choice') {
    if (!ex.choice || ex.choice.options.length < 2) errors.push('choice exercise needs at least two options')
    else {
      if (!ex.choice.options.every((o) => o.es && o.en)) {
        errors.push('choice options must be bilingual')
      }
      for (const idx of ex.choice.correct) {
        if (!Number.isInteger(idx) || idx < 0 || idx >= ex.choice.options.length) errors.push('choice answer out of range')
      }
      if (ex.choice.correct.length === 0) errors.push('choice exercise has no correct answer')
    }
    return errors
  }
  if (ex.kind === 'play') {
    if (!ex.play) errors.push('play exercise missing play config')
    else {
      if (ex.play.engineSide === ex.side) errors.push('engine side cannot equal learner side')
      if (ex.play.maxMoves < 1) errors.push('play exercise maxMoves must be positive')
    }
    if (validateFen(ex.fen)) {
      const status = gameStatus(ex.fen)
      if (status === 'checkmate' || status === 'stalemate') errors.push('play exercise starts in a finished position')
    }
    return errors
  }
  if (ex.solution.length === 0) errors.push('missing solution')
  let fen = ex.fen
  for (let i = 0; i < ex.solution.length; i++) {
    const uci = ex.solution[i]!
    const res = applyUci(fen, uci)
    if (!res) {
      errors.push('illegal solution move ' + uci + ' at ply ' + i)
      break
    }
    fen = res.fen
  }
  for (const alt of ex.alternatives ?? []) {
    if (alt === ex.solution[0]) {
      errors.push('alternative duplicates main solution')
      continue
    }
    if (!applyUci(ex.fen, alt)) errors.push('illegal alternative ' + alt)
  }
  const firstSan = uciToSan(ex.fen, ex.solution[0] ?? '')
  if (!firstSan) errors.push('first solution move cannot be converted to SAN')
  return errors
}

export function isLegalUci(fen: string, uci: string): boolean {
  return applyUci(fen, uci) !== null
}

export function acceptedFirstMoves(ex: Exercise): string[] {
  return [ex.solution[0], ...(ex.alternatives ?? [])].filter((x): x is string => !!x)
}

export function attackersOf(fen: string, square: string, color: 'w' | 'b'): string[] {
  try {
    return new Chess(fen).attackers(square as Square, color as Color)
  } catch {
    return []
  }
}

export function isDefended(fen: string, square: string, color: 'w' | 'b'): boolean {
  return attackersOf(fen, square, color).length > 0
}

export interface PieceOnBoard {
  square: string
  color: 'w' | 'b'
  type: PieceSymbol
}

export function piecesOf(fen: string, color?: 'w' | 'b'): PieceOnBoard[] {
  const board = new Chess(fen).board()
  const out: PieceOnBoard[] = []
  for (const row of board) {
    for (const cell of row) {
      if (cell && (!color || cell.color === color)) out.push({ square: cell.square, color: cell.color, type: cell.type })
    }
  }
  return out
}

/** Own pieces of color attacked by the opponent and either undefended or attacked by a cheaper piece. */
export function endangeredPieces(fen: string, color: 'w' | 'b'): PieceOnBoard[] {
  const opp = color === 'w' ? 'b' : 'w'
  const out: PieceOnBoard[] = []
  for (const p of piecesOf(fen, color)) {
    if (p.type === 'k') continue
    const attackers = attackersOf(fen, p.square, opp)
    if (attackers.length === 0) continue
    const defended = isDefended(fen, p.square, color)
    const minAttacker = Math.min(
      ...attackers.map((sq) => {
        const piece = new Chess(fen).get(sq as Square)
        return piece ? PIECE_VALUE[piece.type] : 99
      })
    )
    if (!defended || minAttacker < PIECE_VALUE[p.type]) out.push(p)
  }
  return out
}

export function undefendedPieces(fen: string, color: 'w' | 'b'): PieceOnBoard[] {
  return piecesOf(fen, color).filter((p) => p.type !== 'k' && !isDefended(fen, p.square, color))
}

export function materialFor(fen: string, color: 'w' | 'b'): number {
  return piecesOf(fen, color).reduce((s, p) => s + PIECE_VALUE[p.type], 0)
}

export function totalMaterial(fen: string): number {
  return materialFor(fen, 'w') + materialFor(fen, 'b')
}

export function findMateInOne(fen: string): { uci: string; san: string }[] {
  const out: { uci: string; san: string }[] = []
  for (const m of legalMoves(fen)) {
    const c = new Chess(fen)
    const played = c.move({ from: m.from, to: m.to, promotion: m.promotion })
    if (played && c.isCheckmate()) out.push({ uci: moveToUci(m), san: played.san })
  }
  return out
}

export interface SimpleRefutation {
  kind: 'mate' | 'capture' | 'none'
  uci?: string
  san?: string
  target?: string
  attacker?: string
  /** Net points won by the capture, counting one recapture. */
  gain?: number
}

/**
 * Cheap deterministic refutation finder used for feedback: mate in one first, then a winning capture
 * (captures a strictly more valuable piece or an undefended piece).
 */
export function findSimpleRefutation(fen: string): SimpleRefutation {
  const mates = findMateInOne(fen)
  if (mates.length > 0) return { kind: 'mate', uci: mates[0]!.uci, san: mates[0]!.san }
  const c = new Chess(fen)
  let best: { uci: string; san: string; gain: number; target: string; attacker: string } | null = null
  for (const m of c.moves({ verbose: true })) {
    if (!m.captured) continue
    const gain = PIECE_VALUE[m.captured]
    const after = new Chess(fen)
    after.move({ from: m.from, to: m.to, promotion: m.promotion })
    const recaptured = attackersOf(after.fen(), m.to, m.color === 'w' ? 'b' : 'w').length > 0
    const net = gain - (recaptured && m.piece !== 'p' ? PIECE_VALUE[m.piece] : 0)
    if (net > 0 && (!best || net > best.gain)) {
      best = { uci: moveToUci(m), san: m.san, gain: net, target: m.to, attacker: m.from }
    }
  }
  if (best) return { kind: 'capture', uci: best.uci, san: best.san, target: best.target, attacker: best.attacker, gain: best.gain }
  return { kind: 'none' }
}

/** Detects whether a move creates a fork: the moved piece attacks two or more valuable targets. */
export function isForkMove(fen: string, uci: string): boolean {
  const res = applyUci(fen, uci)
  if (!res) return false
  const after = res.fen
  const to = uci.slice(2, 4)
  const mover = res.move.color
  const opp = mover === 'w' ? 'b' : 'w'
  let targets = 0
  for (const p of piecesOf(after, opp)) {
    if (p.type === 'k' || PIECE_VALUE[p.type] < 3) continue
    if (attackersOf(after, p.square, mover).includes(to)) targets++
  }
  const c = new Chess(after)
  if (c.inCheck()) targets++
  return targets >= 2
}

const PINNABLE: Record<string, PieceSymbol[]> = {
  diagonal: ['b', 'q'],
  straight: ['r', 'q']
}

function ray(from: string, df: number, dr: number): string[] {
  const files = 'abcdefgh'
  let f = files.indexOf(from[0]!)
  let r = Number(from[1]) - 1
  const out: string[] = []
  for (let i = 0; i < 7; i++) {
    f += df
    r += dr
    if (f < 0 || f > 7 || r < 0 || r > 7) break
    out.push(files[f]! + (r + 1))
  }
  return out
}

/** Detects whether a move pins an opponent piece against its king (simple ray check). */
export function isPinMove(fen: string, uci: string): boolean {
  const res = applyUci(fen, uci)
  if (!res) return false
  const after = res.fen
  const c = new Chess(after)
  const mover = res.move.color
  const opp = mover === 'w' ? 'b' : 'w'
  const kingSq = findKing(after, opp)
  if (!kingSq) return false
  const to = uci.slice(2, 4)
  const dirs: Record<string, [number, number][]> = {
    diagonal: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
    straight: [[1, 0], [-1, 0], [0, 1], [0, -1]]
  }
  const piece = c.get(to as Square)
  if (!piece) return false
  for (const kind of ['diagonal', 'straight'] as const) {
    for (const [df, dr] of dirs[kind]!) {
      const path = ray(to, df, dr)
      const kingIdx = path.indexOf(kingSq)
      if (kingIdx <= 0) continue
      let blockers = 0
      let pinnedSq = ''
      for (let i = 0; i < kingIdx; i++) {
        const sq = path[i]!
        const pc = c.get(sq as Square)
        if (pc) {
          blockers++
          pinnedSq = sq
        }
      }
      if (blockers === 1) {
        const pinned = c.get(pinnedSq as Square)
        if (pinned && pinned.color === opp && pinned.type !== 'p' && PINNABLE[kind]!.includes(piece.type)) return true
      }
    }
  }
  return false
}

export function findKing(fen: string, color: 'w' | 'b'): string | null {
  const c = new Chess(fen)
  for (const row of c.board()) {
    for (const cell of row) {
      if (cell && cell.type === 'k' && cell.color === color) return cell.square
    }
  }
  return null
}

export function isBackRankMate(fen: string, uci: string): boolean {
  const res = applyUci(fen, uci)
  if (!res) return false
  const c = new Chess(res.fen)
  if (!c.isCheckmate()) return false
  const loser = res.move.color === 'w' ? 'b' : 'w'
  const king = findKing(fen, loser)
  if (!king) return false
  const rank = Number(king[1])
  return (loser === 'w' && rank === 1) || (loser === 'b' && rank === 8)
}

export function pieceNameKey(type: PieceSymbol): string {
  return 'piece.' + type
}

export type { Move }

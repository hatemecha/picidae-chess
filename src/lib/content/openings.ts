import { Chess } from 'chess.js'
import { moveToUci } from '../domain/chessTools'
import type { Exercise, GameRecord, LText } from '../domain/types'

function line(id: string, start: string, continuation: string, title: LText, steps: [string, string][]): Exercise {
  const c = new Chess()
  const prefix = start.split(' ')
  for (const san of prefix) c.move(san)
  const fen = c.fen()
  const side = c.turn()
  const solution = continuation.split(' ').map((san) => moveToUci(c.move(san)))
  const goals = steps.map(([es, en]) => ({ es, en }))
  return {
    id: 'line-' + id, competencyId: 'opening.principles', mode: 'calculation', kind: 'move',
    side, fen, solution, rating: 1100, themes: ['opening', 'development'], prompt: title,
    openingLine: { prefix, goals }, explanation: goals.at(-1)!, source: { name: 'authored' }
  }
}

export const OPENING_LINES = [
  line('italian', 'e4 e5', 'Nf3 Nc6 Bc4 Bc5 O-O', { es: 'Italiana', en: 'Italian Game' }, [
    ['Desarrolla un caballo atacando el peón central.', 'Develop a knight and attack the central pawn.'],
    ['Saca el alfil para apuntar a f7.', 'Develop the bishop towards f7.'],
    ['Pon al rey a salvo con el enroque corto.', 'Castle kingside to protect your king.']
  ]),
  line('open-sicilian', 'e4 c5', 'Nf3 d6 d4 cxd4 Nxd4', { es: 'Siciliana abierta', en: 'Open Sicilian' }, [
    ['Saca el caballo del rey para apoyar el avance central.', 'Develop the kingside knight to support a central push.'],
    ['Abre el centro con el peón de dama.', 'Open the centre with the queen’s pawn.'],
    ['Recupera el peón con el caballo y ocupa el centro.', 'Recapture with the knight and take the centre.']
  ]),
  line('french', 'e4 e6', 'd4 d5 e5 c5 c3', { es: 'Francesa del avance', en: 'Advance French' }, [
    ['Ocupa el centro con tus dos peones.', 'Occupy the centre with both pawns.'],
    ['Gana espacio avanzando el peón atacado.', 'Gain space by advancing the attacked pawn.'],
    ['Refuerza la base de tus peones con otro peón.', 'Defend the base of your pawn chain with a pawn.']
  ]),
  line('caro', 'e4 c6', 'd4 d5 e5 Bf5 Nf3', { es: 'Caro-Kann del avance', en: 'Advance Caro-Kann' }, [
    ['Ocupa el centro con el peón de dama.', 'Take the centre with the queen’s pawn.'],
    ['Gana espacio avanzando el peón de rey.', 'Gain space by advancing the king’s pawn.'],
    ['Desarrolla el caballo que defiende los dos peones centrales.', 'Develop the knight that protects both central pawns.']
  ]),
  line('queens-gambit', 'd4 d5', 'c4 e6 Nc3 Nf6 Nf3', { es: 'Gambito de dama', en: 'Queen’s Gambit' }, [
    ['Ataca el centro negro con el peón de la columna c.', 'Attack the black centre with the c-pawn.'],
    ['Desarrolla un caballo y aumenta la presión sobre d5.', 'Develop a knight to add pressure on d5.'],
    ['Saca el otro caballo para apoyar el centro.', 'Bring out your other knight to support the centre.']
  ]),
  line('indian', 'd4 Nf6', 'c4 g6 Nc3 Bg7 e4', { es: 'Contra la India de rey', en: 'Against the King’s Indian' }, [
    ['Controla d5 con un peón lateral.', 'Control d5 with a flank pawn.'],
    ['Prepara el avance del peón de rey con el caballo de dama.', 'Prepare the king’s pawn advance with the queenside knight.'],
    ['Ocupa el centro con el peón de rey.', 'Take the centre with the king’s pawn.']
  ]),
  line('open-black', 'e4', 'e5 Nf3 Nc6 Bc4 Bc5', { es: 'Italiana con negras', en: 'Italian as Black' }, [
    ['Responde en el centro con tu peón de rey.', 'Meet White in the centre with your king’s pawn.'],
    ['Defiende tu peón central desarrollando un caballo.', 'Defend your central pawn by developing a knight.'],
    ['Saca el alfil para presionar f2 y preparar el enroque.', 'Develop your bishop towards f2 to prepare castling.']
  ]),
  line('qgd', 'd4', 'd5 c4 e6 Nc3 Nf6', { es: 'Gambito de dama rechazado', en: 'Queen’s Gambit Declined' }, [
    ['Disputa el centro con tu peón de dama.', 'Contest the centre with your queen’s pawn.'],
    ['Sostén el peón central con el peón de rey.', 'Support your central pawn with the king’s pawn.'],
    ['Saca el caballo del rey para reforzar d5.', 'Develop the kingside knight to reinforce d5.']
  ]),
  line('sicilian-black', 'e4 c5 Nf3', 'd6 d4 cxd4 Nxd4 Nf6', { es: 'Siciliana con negras', en: 'Sicilian as Black' }, [
    ['Avanza un paso el peón de dama para controlar e5.', 'Move the queen’s pawn one square to control e5.'],
    ['Cambia tu peón lateral por el peón central.', 'Exchange your flank pawn for a central pawn.'],
    ['Desarrolla el caballo que ataca e4.', 'Develop the knight that attacks e4.']
  ])
]

/** Each game votes for the most specific starting position reached with the same colour. */
export function repertoire(games: GameRecord[], lines: Exercise[]): Exercise[] {
  const votes = new Map<Exercise, number>()
  for (const game of games) {
    if (!game.learnerSide || !game.analyzedAt) continue
    const moves = game.pgn.replace(/^\[.*\]$/gm, '').replace(/\d+\.+/g, ' ').trim().split(/\s+/, 3)
    const match = lines.filter((e) => e.side === game.learnerSide && e.openingLine?.prefix.every((m, i) => moves[i] === m))
      .sort((a, b) => b.openingLine!.prefix.length - a.openingLine!.prefix.length)[0]
    if (!match) continue
    const earlyError = game.errors?.some((e) => e.side === game.learnerSide && e.phase === 'opening' && e.classification !== 'inaccuracy')
    votes.set(match, (votes.get(match) ?? 0) + (earlyError ? 2 : 1))
  }
  return [...votes.keys()].sort((a, b) => votes.get(b)! - votes.get(a)! || a.id.localeCompare(b.id))
}

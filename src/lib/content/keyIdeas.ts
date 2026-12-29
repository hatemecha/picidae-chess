import type { Exercise, LText } from '../domain/types'

/**
 * One short rule of thumb per competency. The same sentence closes every exercise of that
 * concept, so the learner meets the rule again and again in different positions (spaced,
 * varied retrieval of the heuristic itself) instead of reading a new paragraph each time.
 */
export const KEY_IDEAS: Record<string, LText> = {
  'rules.movement': {
    es: 'Antes de mover, mira a qué casillas llega cada pieza: el caballo salta en L, el alfil siempre va en diagonal.',
    en: 'Before moving, see which squares each piece reaches: the knight jumps in an L, the bishop always moves diagonally.'
  },
  'rules.check': {
    es: 'Un jaque se resuelve de tres formas: mover el rey, tapar la línea o capturar la pieza que da jaque.',
    en: 'A check is answered in three ways: move the king, block the line or capture the checking piece.'
  },
  'vision.squares': {
    es: 'Recorre todo el tablero antes de decidir: las diagonales largas y las columnas abiertas esconden las jugadas.',
    en: 'Scan the whole board before deciding: long diagonals and open files hide the moves.'
  },
  'vision.threats': {
    es: 'Antes de cada jugada: ¿qué jaques, capturas y amenazas tendrá mi rival después?',
    en: 'Before every move: what checks, captures and threats will my opponent have afterwards?'
  },
  'tactics.mate-basic': {
    es: 'Para dar mate, primero quita al rey sus casillas de escape y luego da el jaque.',
    en: 'To mate, first take away the king escape squares, then give the check.'
  },
  'tactics.mate-patterns': {
    es: 'Reconoce el dibujo: rey encerrado por sus propias piezas más una pieza que llega con jaque es mate.',
    en: 'Recognise the picture: a king boxed in by its own pieces plus a piece arriving with check is mate.'
  },
  'tactics.fork': {
    es: 'Busca la casilla desde la que una pieza ataca dos objetivos a la vez, sobre todo el rey y la dama.',
    en: 'Look for the square where one piece attacks two targets at once, above all the king and queen.'
  },
  'tactics.pin': {
    es: 'Una pieza clavada no defiende de verdad: atácala otra vez.',
    en: 'A pinned piece does not really defend: attack it again.'
  },
  'tactics.skewer': {
    es: 'Ataca a la pieza valiosa de delante; cuando se aparte, cae la de detrás.',
    en: 'Attack the valuable piece in front; when it steps aside, the one behind falls.'
  },
  'tactics.discovered': {
    es: 'Mueve la pieza de delante con una amenaza propia y la de detrás ataca sola: dos amenazas a la vez.',
    en: 'Move the front piece with a threat of its own and the one behind attacks too: two threats at once.'
  },
  'tactics.deflection': {
    es: 'Si un solo defensor lo sostiene todo, desvíalo o atráelo: sin él, la posición cae.',
    en: 'If one defender holds everything, deflect or decoy it: without it, the position falls.'
  },
  'tactics.removing-defender': {
    es: 'Pregunta qué pieza defiende el objetivo; captúrala, cámbiala o dale demasiado trabajo.',
    en: 'Ask which piece defends the target; capture it, trade it or overload it.'
  },
  'tactics.backrank': {
    es: 'Rey en la última fila sin casilla de escape: peligro de mate del pasillo. Dale aire a tiempo.',
    en: 'King on the back rank with no escape square: back-rank mate danger. Give it air in time.'
  },
  'tactics.intermediate': {
    es: 'Antes de recapturar por reflejo, busca un jaque o una amenaza mayor intermedia.',
    en: 'Before recapturing on autopilot, look for an in-between check or bigger threat.'
  },
  'calculation.candidates': {
    es: 'Jaques, capturas y amenazas: lista tus candidatas y calcula la mejor respuesta del rival a cada una.',
    en: 'Checks, captures and threats: list your candidates and calculate the best reply to each.'
  },
  'defense.prophylaxis': {
    es: 'Pregúntate qué quiere hacer tu rival y quítaselo antes de seguir con tu plan.',
    en: 'Ask what your opponent wants to do and take it away before continuing your plan.'
  },
  'defense.defend': {
    es: 'Estando peor, busca la defensa más tenaz: jugadas forzadas, contraataque o cambios que simplifiquen.',
    en: 'When worse, find the toughest defence: forcing moves, counterattack or simplifying trades.'
  },
  'opening.principles': {
    es: 'En la apertura: centro, desarrollo y enroque. No muevas dos veces la misma pieza sin motivo.',
    en: 'In the opening: centre, development and castling. Do not move the same piece twice without a reason.'
  },
  'positional.activity': {
    es: 'Mejora tu peor pieza: una pieza activa rinde más que otra de más valor que no hace nada.',
    en: 'Improve your worst piece: an active piece does more than a stronger one doing nothing.'
  },
  'positional.pawns': {
    es: 'Los peones no vuelven atrás: cada avance deja casillas débiles detrás.',
    en: 'Pawns never move back: every advance leaves weak squares behind.'
  },
  'positional.weaknesses': {
    es: 'Instala tus piezas en casillas que los peones rivales ya no pueden atacar.',
    en: 'Plant your pieces on squares the enemy pawns can no longer attack.'
  },
  'positional.plan': {
    es: 'Sin táctica a la vista, elige un plan según los peones y lleva tus piezas hacia él.',
    en: 'With no tactic in sight, choose a plan from the pawn structure and bring your pieces towards it.'
  },
  'endgame.basics': {
    es: 'En el final, el rey es una pieza de ataque: llévalo al centro.',
    en: 'In the endgame the king is an attacking piece: bring it to the centre.'
  },
  'endgame.technique': {
    es: 'Con ventaja, simplifica: cambia piezas, no peones, y no le des contrajuego al rival.',
    en: 'When ahead, simplify: trade pieces, not pawns, and allow no counterplay.'
  },
  'endgame.defense': {
    es: 'Defendiendo un final, activa el rey y cambia peones: menos peones, más tablas.',
    en: 'Defending an endgame, activate the king and trade pawns: fewer pawns, more draws.'
  },
  'clock.management': {
    es: 'Gasta el tiempo en las posiciones críticas y juega rápido lo evidente.',
    en: 'Spend time on critical positions and play the obvious moves quickly.'
  }
}

/** Ideas for specific error themes detected in the learner's own games (more precise than the concept rule). */
const THEME_IDEAS: Record<string, LText> = {
  allowedMate: {
    es: 'Antes de soltar la pieza, mira cada jaque que tendría tu rival después de tu jugada.',
    en: 'Before letting go of the piece, look at every check your opponent would have after your move.'
  },
  missedMate: {
    es: 'Cuando el rey rival tiene pocas casillas, busca primero los jaques: puede haber mate.',
    en: 'When the enemy king has few squares, look at checks first: there may be mate.'
  },
  hanging: {
    es: 'Después de tu jugada, ¿queda alguna pieza tuya atacada y sin defensa?',
    en: 'After your move, is any of your pieces attacked and undefended?'
  }
}

export function keyIdeaFor(ex: Pick<Exercise, 'competencyId' | 'themes'>): LText | null {
  // Most severe first: allowing mate beats hanging a piece beats missing a mate.
  for (const theme of ['allowedMate', 'hanging', 'missedMate']) if (ex.themes.includes(theme)) return THEME_IDEAS[theme]!
  if (ex.competencyId.startsWith('rules.')) return null
  return KEY_IDEAS[ex.competencyId] ?? null
}
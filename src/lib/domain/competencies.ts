import type { LText, TrainingMode } from './types'

export interface Competency {
  id: string
  domain: 'rules' | 'vision' | 'tactics' | 'calculation' | 'defense' | 'opening' | 'positional' | 'endgame' | 'clock'
  title: LText
  description: LText
  prerequisites: string[]
  modes: TrainingMode[]
  /** True when the competency can only gather evidence from played games (no drill pool). */
  gameEvidenceOnly?: boolean
}

export const COMPETENCIES: Competency[] = [
  {
    id: 'rules.movement',
    domain: 'rules',
    title: { es: 'Movimiento de las piezas', en: 'Piece movement' },
    description: {
      es: 'Cómo se mueve, captura y promociona cada pieza, incluidos el enroque y la captura al paso.',
      en: 'How each piece moves, captures and promotes, including castling and en passant.'
    },
    prerequisites: [],
    modes: ['rules']
  },
  {
    id: 'rules.check',
    domain: 'rules',
    title: { es: 'Jaque, legalidad y fin de partida', en: 'Check, legality and game end' },
    description: {
      es: 'Reconocer jaque, mate y ahogado, y distinguir jugadas legales de ilegales.',
      en: 'Recognise check, checkmate and stalemate, and tell legal moves from illegal ones.'
    },
    prerequisites: ['rules.movement'],
    modes: ['rules']
  },
  {
    id: 'vision.squares',
    domain: 'vision',
    title: { es: 'Visión del tablero', en: 'Board vision' },
    description: {
      es: 'Localizar casillas, recorridos de piezas y relaciones entre piezas sin esfuerzo.',
      en: 'Locate squares, piece routes and relationships between pieces fluently.'
    },
    prerequisites: ['rules.movement'],
    modes: ['vision']
  },
  {
    id: 'vision.threats',
    domain: 'vision',
    title: { es: 'Piezas indefensas y amenazas', en: 'Undefended pieces and threats' },
    description: {
      es: 'Detectar piezas propias sin defender y amenazas inmediatas del rival antes de mover.',
      en: 'Spot undefended own pieces and immediate opponent threats before moving.'
    },
    prerequisites: ['rules.movement', 'vision.squares'],
    modes: ['vision', 'defense']
  },
  {
    id: 'tactics.mate-basic',
    domain: 'tactics',
    title: { es: 'Mates elementales', en: 'Basic checkmates' },
    description: {
      es: 'Dar mate con rey y dama o rey y torre, y reconocer mates en una jugada.',
      en: 'Deliver mate with king and queen or king and rook, and spot mate in one.'
    },
    prerequisites: ['rules.check', 'rules.movement'],
    modes: ['pattern', 'play']
  },
  {
    id: 'tactics.mate-patterns',
    domain: 'tactics',
    title: { es: 'Patrones de mate', en: 'Checkmate patterns' },
    description: {
      es: 'Reconocer mates en dos o más jugadas y redes de mate clásicas.',
      en: 'Recognise mates in two or more moves and classic mating nets.'
    },
    prerequisites: ['tactics.mate-basic', 'vision.threats'],
    modes: ['pattern']
  },
  {
    id: 'tactics.fork',
    domain: 'tactics',
    title: { es: 'Ataque doble', en: 'Fork' },
    description: {
      es: 'Atacar dos objetivos a la vez con una pieza para ganar material.',
      en: 'Attack two targets at once with one piece to win material.'
    },
    prerequisites: ['vision.threats'],
    modes: ['pattern', 'calculation']
  },
  {
    id: 'tactics.pin',
    domain: 'tactics',
    title: { es: 'Clavadas', en: 'Pins' },
    description: {
      es: 'Inmovilizar una pieza contra una pieza o casilla más valiosa.',
      en: 'Freeze a piece against a more valuable piece or square.'
    },
    prerequisites: ['vision.threats'],
    modes: ['pattern', 'calculation']
  },
  {
    id: 'tactics.skewer',
    domain: 'tactics',
    title: { es: 'Enfiladas', en: 'Skewers' },
    description: {
      es: 'Atacar una pieza valiosa para ganar la que está detrás al moverse.',
      en: 'Attack a valuable piece so the piece behind it is lost when it moves.'
    },
    prerequisites: ['vision.threats'],
    modes: ['pattern']
  },
  {
    id: 'tactics.discovered',
    domain: 'tactics',
    title: { es: 'Ataque descubierto', en: 'Discovered attack' },
    description: {
      es: 'Liberar la línea de una pieza propia moviendo otra que también crea una amenaza.',
      en: 'Unleash a piece by moving another one that creates a threat as well.'
    },
    prerequisites: ['tactics.pin'],
    modes: ['pattern', 'calculation']
  },
  {
    id: 'tactics.deflection',
    domain: 'tactics',
    title: { es: 'Desviación y atracción', en: 'Deflection and attraction' },
    description: {
      es: 'Forzar a un defensor a abandonar su puesto o atraerlo a una casilla peor.',
      en: 'Force a defender off its post or lure it to a worse square.'
    },
    prerequisites: ['tactics.fork'],
    modes: ['pattern']
  },
  {
    id: 'tactics.removing-defender',
    domain: 'tactics',
    title: { es: 'Eliminar al defensor y sobrecarga', en: 'Removing the defender and overload' },
    description: {
      es: 'Capturar, distraer o sobrecargar a la pieza que protege un objetivo clave.',
      en: 'Capture, distract or overload the piece protecting a key target.'
    },
    prerequisites: ['tactics.fork', 'tactics.deflection'],
    modes: ['pattern', 'calculation']
  },
  {
    id: 'tactics.backrank',
    domain: 'tactics',
    title: { es: 'Mate del pasillo', en: 'Back-rank mate' },
    description: {
      es: 'Explotar un rey encerrado por sus propios peones.',
      en: 'Exploit a king boxed in by its own pawns.'
    },
    prerequisites: ['tactics.mate-patterns'],
    modes: ['pattern']
  },
  {
    id: 'tactics.intermediate',
    domain: 'tactics',
    title: { es: 'Jugadas intermedias', en: 'Intermediate moves' },
    description: {
      es: 'Intercalar una jugada más fuerte (jaque, captura, amenaza) antes de ejecutar la idea principal.',
      en: 'Insert a stronger in-between move (check, capture, threat) before the main idea.'
    },
    prerequisites: ['tactics.discovered', 'calculation.candidates'],
    modes: ['calculation', 'pattern']
  },
  {
    id: 'calculation.candidates',
    domain: 'calculation',
    title: { es: 'Cálculo de variantes', en: 'Variation calculation' },
    description: {
      es: 'Generar jugadas candidatas, anticipar la mejor respuesta rival y evaluar la posición resultante.',
      en: 'Generate candidate moves, anticipate the opponent best reply and evaluate the result.'
    },
    prerequisites: ['vision.threats'],
    modes: ['calculation']
  },
  {
    id: 'defense.prophylaxis',
    domain: 'defense',
    title: { es: 'Defensa y profilaxis', en: 'Defence and prophylaxis' },
    description: {
      es: 'Leer las intenciones del rival, prevenir amenazas y encontrar recursos defensivos.',
      en: 'Read the opponent intentions, prevent threats and find defensive resources.'
    },
    prerequisites: ['vision.threats'],
    modes: ['defense']
  },
  {
    id: 'defense.defend',
    domain: 'defense',
    title: { es: 'Defensa de posiciones difíciles', en: 'Defending difficult positions' },
    description: {
      es: 'Encontrar la única defensa o el recurso que mantiene tablas o salva la posición.',
      en: 'Find the only defence or the resource that draws or saves the position.'
    },
    prerequisites: ['defense.prophylaxis', 'calculation.candidates'],
    modes: ['defense', 'play']
  },
  {
    id: 'opening.principles',
    domain: 'opening',
    title: { es: 'Principios de apertura', en: 'Opening principles' },
    description: {
      es: 'Desarrollar piezas, luchar por el centro, enrocar y conectar las torres sin memorizar líneas.',
      en: 'Develop pieces, fight for the centre, castle and connect rooks without memorising lines.'
    },
    prerequisites: ['rules.check', 'vision.threats'],
    modes: ['strategy']
  },
  {
    id: 'positional.activity',
    domain: 'positional',
    title: { es: 'Actividad y coordinación', en: 'Activity and coordination' },
    description: {
      es: 'Mejorar la posición de las piezas y hacer que colaboren entre sí.',
      en: 'Improve piece placement and make the pieces work together.'
    },
    prerequisites: ['opening.principles', 'rules.check'],
    modes: ['strategy']
  },
  {
    id: 'positional.pawns',
    domain: 'positional',
    title: { es: 'Estructuras de peones', en: 'Pawn structures' },
    description: {
      es: 'Entender peones doblados, aislados, cadenas y debilidades estructurales.',
      en: 'Understand doubled, isolated pawns, chains and structural weaknesses.'
    },
    prerequisites: ['positional.activity'],
    modes: ['strategy']
  },
  {
    id: 'positional.weaknesses',
    domain: 'positional',
    title: { es: 'Debilidades y casillas fuertes', en: 'Weaknesses and strong squares' },
    description: {
      es: 'Identificar casillas débiles, agujeros y puestos avanzados para las piezas.',
      en: 'Identify weak squares, holes and outposts for the pieces.'
    },
    prerequisites: ['positional.pawns'],
    modes: ['strategy']
  },
  {
    id: 'positional.plan',
    domain: 'positional',
    title: { es: 'Evaluación y planes', en: 'Evaluation and plans' },
    description: {
      es: 'Formar un juicio posicional y elegir un plan coherente con él.',
      en: 'Form a positional judgement and choose a plan consistent with it.'
    },
    prerequisites: ['positional.weaknesses', 'positional.activity'],
    modes: ['strategy']
  },
  {
    id: 'endgame.basics',
    domain: 'endgame',
    title: { es: 'Finales fundamentales', en: 'Fundamental endgames' },
    description: {
      es: 'Rey y dama, rey y torre, rey y peón: ganar o hacer tablas cuando corresponde.',
      en: 'King and queen, king and rook, king and pawn: win or draw when it is due.'
    },
    prerequisites: ['rules.check', 'tactics.mate-basic'],
    modes: ['play', 'pattern']
  },
  {
    id: 'endgame.technique',
    domain: 'endgame',
    title: { es: 'Técnica y conversión', en: 'Technique and conversion' },
    description: {
      es: 'Transformar ventajas materiales o posicionales en victorias y coronar peones con precisión.',
      en: 'Convert material or positional advantages into wins and promote pawns precisely.'
    },
    prerequisites: ['endgame.basics', 'positional.activity'],
    modes: ['play', 'conversion']
  },
  {
    id: 'endgame.defense',
    domain: 'endgame',
    title: { es: 'Defensa en finales', en: 'Endgame defence' },
    description: {
      es: 'Reconocer posiciones de tablas, usar la oposición y activar el rey para salvar el final.',
      en: 'Recognise drawn endings, use opposition and activate the king to save the game.'
    },
    prerequisites: ['endgame.basics', 'defense.defend'],
    modes: ['defense', 'play']
  },
  {
    id: 'clock.management',
    domain: 'clock',
    title: { es: 'Gestión del tiempo', en: 'Time management' },
    description: {
      es: 'Repartir el tiempo entre apertura, medio juego y finales, y reconocer cuándo pensar más.',
      en: 'Budget time across opening, middlegame and endgame, and know when to think longer.'
    },
    prerequisites: ['calculation.candidates', 'defense.prophylaxis'],
    modes: [],
    gameEvidenceOnly: true
  }
]

export const COMPETENCY_BY_ID: Record<string, Competency> = Object.fromEntries(
  COMPETENCIES.map((c) => [c.id, c])
)

export function getCompetency(id: string): Competency {
  const c = COMPETENCY_BY_ID[id]
  if (!c) throw new Error('Unknown competency: ' + id)
  return c
}

export function validateCompetencyGraph(list: Competency[] = COMPETENCIES): string[] {
  const problems: string[] = []
  const ids = new Set(list.map((c) => c.id))
  if (ids.size !== list.length) problems.push('Duplicate competency id')
  for (const c of list) {
    for (const p of c.prerequisites) {
      if (!ids.has(p)) problems.push(c.id + ' has unknown prerequisite ' + p)
    }
  }
  const visiting = new Set<string>()
  const done = new Set<string>()
  const visit = (id: string, path: string[]) => {
    if (done.has(id)) return
    if (visiting.has(id)) {
      problems.push('Cycle: ' + [...path, id].join(' -> '))
      return
    }
    visiting.add(id)
    for (const p of COMPETENCY_BY_ID[id]?.prerequisites ?? []) visit(p, [...path, id])
    visiting.delete(id)
    done.add(id)
  }
  for (const c of list) visit(c.id, [])
  return problems
}

/** All transitive prerequisites of a competency (not including itself). */
export function prerequisiteClosure(id: string): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const stack = [...getCompetency(id).prerequisites]
  while (stack.length) {
    const next = stack.pop()!
    if (seen.has(next)) continue
    seen.add(next)
    out.push(next)
    stack.push(...getCompetency(next).prerequisites)
  }
  return out.sort()
}

/** Number of competencies that directly or transitively depend on this one. */
export function centrality(id: string): number {
  let count = 0
  for (const c of COMPETENCIES) {
    if (c.id !== id && prerequisiteClosure(c.id).includes(id)) count++
  }
  return count
}

/** Competencies sorted so prerequisites come before dependents. */
export function topoOrder(list: Competency[] = COMPETENCIES): Competency[] {
  const visited = new Set<string>()
  const out: Competency[] = []
  const visit = (id: string) => {
    if (visited.has(id)) return
    visited.add(id)
    const c = COMPETENCY_BY_ID[id]
    if (!c) return
    for (const p of c.prerequisites) visit(p)
    out.push(c)
  }
  for (const c of list) visit(c.id)
  return out
}

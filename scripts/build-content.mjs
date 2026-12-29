#!/usr/bin/env node
// Builds src/lib/content/lichess.generated.json from data/cache/selected-puzzles.json.
// Every solution line is replayed with chess.js; illegal lines are dropped and reported.
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { Chess } from 'chess.js'

const inPath = resolve('data/cache/selected-puzzles.json')
const outPath = resolve('src/lib/content/lichess.generated.json')
if (!existsSync(inPath)) {
  console.error('Missing ' + inPath + '. Run scripts/select-puzzles.mjs first.')
  process.exit(1)
}
const data = JSON.parse(readFileSync(inPath, 'utf8'))

const CONCEPTS = {
  'tactics.mate-basic': {
    name: { es: 'Mate en una jugada', en: 'Mate in one' },
    idea: {
      es: 'Busca primero todos los jaques y comprueba si el rey rival tiene alguna casilla libre o alguna pieza que pueda bloquear o capturar.',
      en: 'List every check first and verify whether the enemy king has any flight square or a piece that can block or capture.'
    }
  },
  'tactics.mate-patterns': {
    name: { es: 'Red de mate', en: 'Mating net' },
    idea: {
      es: 'Combina jaques sucesivos para quitarle al rey sus casillas de escape; calcula la respuesta forzada del rival en cada paso.',
      en: 'Combine consecutive checks to remove the king flight squares; calculate the forced reply at every step.'
    }
  },
  'tactics.backrank': {
    name: { es: 'Mate del pasillo', en: 'Back-rank mate' },
    idea: {
      es: 'Un rey encerrado por sus propios peones es vulnerable a una torre o dama que entre por la última fila. Comprueba si hay una jugada que abra esa fila con jaque.',
      en: 'A king boxed in by its own pawns is vulnerable to a rook or queen entering the back rank. Check whether a move opens that rank with check.'
    }
  },
  'tactics.fork': {
    name: { es: 'Ataque doble', en: 'Fork' },
    idea: {
      es: 'Una sola pieza ataca dos objetivos valiosos a la vez. Fíjate en los reyes, damas y torres mal defendidos y busca una casilla desde la que se ataquen ambos.',
      en: 'One piece attacks two valuable targets at once. Look at loose kings, queens and rooks and find a square that hits both.'
    }
  },
  'tactics.pin': {
    name: { es: 'Clavada', en: 'Pin' },
    idea: {
      es: 'Una pieza no puede moverse porque dejaría expuesta a otra más valiosa o al rey. Busca alineaciones con dama o rey y ataca a la pieza clavada.',
      en: 'A piece cannot move because it would expose a more valuable piece or the king. Look for alignments with queen or king and attack the pinned piece.'
    }
  },
  'tactics.skewer': {
    name: { es: 'Enfilada', en: 'Skewer' },
    idea: {
      es: 'Ataca a la pieza más valiosa que está delante: cuando se aparte, ganarás la que está detrás en la misma línea.',
      en: 'Attack the more valuable piece in front: when it moves away you win the one behind it on the same line.'
    }
  },
  'tactics.discovered': {
    name: { es: 'Ataque descubierto', en: 'Discovered attack' },
    idea: {
      es: 'Al mover una pieza se abre la línea de otra que estaba tapada. Busca piezas propias alineadas con el rey o una pieza valiosa rival.',
      en: 'Moving one piece opens the line of another piece behind it. Look for own pieces aligned with the enemy king or a valuable piece.'
    }
  },
  'tactics.deflection': {
    name: { es: 'Desviación o atracción', en: 'Deflection or attraction' },
    idea: {
      es: 'El defensor rival está cumpliendo una tarea clave. Una entrega, cambio o amenaza puede obligarlo a abandonar su casilla o atraerlo a una peor.',
      en: 'An enemy defender is doing a key job. A sacrifice, exchange or threat can force it off its square or drag it to a worse one.'
    }
  },
  'tactics.removing-defender': {
    name: { es: 'Eliminar al defensor', en: 'Removing the defender' },
    idea: {
      es: 'Localiza qué pieza protege el objetivo y pregúntate si puedes capturarla, cambiarla o distraerla para dejar el objetivo sin defensa.',
      en: 'Identify which piece defends the target and ask whether you can capture, exchange or distract it so the target is left undefended.'
    }
  },
  'tactics.intermediate': {
    name: { es: 'Jugada intermedia', en: 'Intermediate move' },
    idea: {
      es: 'Antes de ejecutar la idea obvia, comprueba si hay un jaque, captura o amenaza más fuerte que obligue al rival a responder primero.',
      en: 'Before executing the obvious idea, check whether a stronger check, capture or threat forces the opponent to respond first.'
    }
  },
  'vision.threats': {
    name: { es: 'Piezas indefensas', en: 'Undefended pieces' },
    idea: {
      es: 'Antes de cada jugada, repasa qué piezas rivales están sin defender o atrapadas y qué piezas propias están amenazadas.',
      en: 'Before every move, scan which enemy pieces are undefended or trapped and which of your own pieces are under attack.'
    }
  },
  'calculation.candidates': {
    name: { es: 'Cálculo de variantes', en: 'Variation calculation' },
    idea: {
      es: 'Genera varias jugadas candidatas, calcula la mejor respuesta del rival en cada una y compara las posiciones resultantes.',
      en: 'Generate several candidate moves, calculate the opponent best reply to each and compare the resulting positions.'
    }
  },
  'defense.prophylaxis': {
    name: { es: 'Defensa y profilaxis', en: 'Defence and prophylaxis' },
    idea: {
      es: 'Pregúntate qué quiere jugar el rival y si puedes impedirlo antes de lanzar tu propio plan.',
      en: 'Ask what the opponent wants to play and whether you can prevent it before committing to your own plan.'
    }
  },
  'defense.defend': {
    name: { es: 'Encontrar la defensa', en: 'Finding the defence' },
    idea: {
      es: 'En una posición inferior o igualada, busca el recurso concreto que mantiene las tablas: cambio de piezas, bloqueo, jaque perpetuo o activación.',
      en: 'In a worse or equal position, look for the concrete resource that holds the draw: exchanges, blockade, perpetual check or activity.'
    }
  },
  'endgame.basics': {
    name: { es: 'Finales fundamentales', en: 'Fundamental endgames' },
    idea: {
      es: 'En el final, el rey es una pieza activa. Activa tu rey, mejora el peón y calcula la carrera de peones con precisión.',
      en: 'In the endgame the king is an active piece. Activate your king, improve the pawn and calculate pawn races precisely.'
    }
  },
  'endgame.technique': {
    name: { es: 'Técnica de finales', en: 'Endgame technique' },
    idea: {
      es: 'Con ventaja en el final, elige el plan más simple: activa el rey, fija debilidades y evita contrajuego innecesario.',
      en: 'With an endgame advantage choose the simplest plan: activate the king, fix weaknesses and avoid unnecessary counterplay.'
    }
  },
  'endgame.defense': {
    name: { es: 'Defensa en el final', en: 'Endgame defence' },
    idea: {
      es: 'Cuando vas por detrás, activa el rey, busca contrajuego o construye una fortaleza antes de que el rival consolide.',
      en: 'When behind, activate the king, seek counterplay or build a fortress before the opponent consolidates.'
    }
  }
}

function promptFor(comp, side) {
  const sEs = side === 'w' ? 'Blancas' : 'Negras'
  const sEn = side === 'w' ? 'White' : 'Black'
  if (comp === 'defense.prophylaxis' || comp === 'defense.defend' || comp === 'endgame.defense') {
    return {
      es: 'Juegan ' + sEs + '. Encuentra el recurso que defiende o mejora la posición.',
      en: sEn + ' to move. Find the move that defends or improves the position.'
    }
  }
  if (comp.startsWith('endgame')) {
    return { es: 'Juegan ' + sEs + '. Encuentra la mejor jugada en el final.', en: sEn + ' to move. Find the best endgame move.' }
  }
  if (comp === 'calculation.candidates') {
    return { es: 'Juegan ' + sEs + '. Calcula la mejor secuencia.', en: sEn + ' to move. Calculate the best sequence.' }
  }
  return { es: 'Juegan ' + sEs + '. Encuentra la mejor jugada.', en: sEn + ' to move. Find the best move.' }
}

function lineToSan(fen, ucis) {
  const c = new Chess(fen)
  const out = []
  for (const uci of ucis) {
    const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci.length > 4 ? uci[4] : undefined })
    if (!m) throw new Error('illegal ' + uci)
    out.push(m.san)
  }
  return out
}

function numberedLine(fen, sans) {
  const parts = fen.split(' ')
  let moveNo = Number(parts[5] || 1)
  const side = fen.split(' ')[1]
  let i = 0
  let out = ''
  if (side === 'b' && sans.length > 0) {
    out += moveNo + '... ' + sans[0] + ' '
    i = 1
    moveNo++
  }
  while (i < sans.length) {
    out += moveNo + '. ' + sans[i] + ' '
    i++
    if (i < sans.length) {
      out += sans[i] + ' '
      i++
    }
    moveNo++
  }
  return out.trim()
}

// Puzzles whose stored solution did not match native Stockfish in scripts/verify-exercises.ts.
const EXCLUDED = new Set(['jMy9t', 'pxvQ6', 'XbCNm'])

const exercises = []
const dropped = []
const seenIds = new Set()
for (const raw of data.selected) {
  if (EXCLUDED.has(raw.puzzleId)) {
    dropped.push({ id: raw.puzzleId, error: 'excluded after engine verification' })
    continue
  }
  try {
    // Lichess puzzle DB format: FEN is the position BEFORE the opponent's setup move,
    // and Moves[0] is that opponent move. The player's puzzle starts after Moves[0],
    // and the solution is Moves.slice(1).
    if (!raw.moves || raw.moves.length < 2) throw new Error('puzzle has no solution after setup move')
    const setup = new Chess(raw.fen)
    const setupMove = raw.moves[0]
    const playedSetup = setup.move({
      from: setupMove.slice(0, 2),
      to: setupMove.slice(2, 4),
      promotion: setupMove.length > 4 ? setupMove[4] : undefined
    })
    if (!playedSetup) throw new Error('illegal setup move ' + setupMove)
    const fen = setup.fen()
    const solution = raw.moves.slice(1)
    const sans = lineToSan(fen, solution)
    const concept = CONCEPTS[raw.competencyId]
    if (!concept) throw new Error('unknown competency ' + raw.competencyId)
    const side = fen.split(' ')[1] === 'b' ? 'b' : 'w'
    const line = numberedLine(fen, sans.slice(0, 8))
    const p = { ...raw, fen, moves: solution }
    const prompt = promptFor(p.competencyId, side)
    const id = 'lichess-' + p.puzzleId
    if (seenIds.has(id)) continue
    seenIds.add(id)
    const explanation = {
      es: concept.name.es + ': ' + concept.idea.es + ' Línea de referencia: ' + line + '.',
      en: concept.name.en + ': ' + concept.idea.en + ' Reference line: ' + line + '.'
    }
    const commonThemes = p.themes.filter((t) => t !== 'short' && t !== 'long' && t !== 'veryLong' && t !== 'oneMove' && t !== 'master' && t !== 'masterVsMaster' && t !== 'superGM')
    exercises.push({
      id,
      competencyId: p.competencyId,
      mode: p.mode,
      kind: 'move',
      fen: p.fen,
      side,
      rating: p.rating,
      themes: commonThemes,
      prompt,
      solution: p.moves,
      // The opponent move that produced the puzzle position, shown as "last move" on the board.
      lastMove: setupMove,
      explanation,
      source: { name: 'lichess', id: p.puzzleId, url: p.gameUrl, license: 'CC0-1.0' },
    })
  } catch (e) {
    dropped.push({ id: raw.puzzleId, error: String(e) })
  }
}

// Woodpecker sets: pattern positions of each competency, ordered by rating and chunked into
// fixed sets of 5 (a trailing chunk smaller than 4 is merged into the previous set).
const SET_SIZE = 5
const byComp = new Map()
for (const ex of exercises) {
  if (ex.mode !== 'pattern') continue
  const arr = byComp.get(ex.competencyId) ?? []
  arr.push(ex)
  byComp.set(ex.competencyId, arr)
}
for (const [comp, list] of byComp) {
  list.sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id))
  const chunks = []
  for (let i = 0; i < list.length; i += SET_SIZE) chunks.push(list.slice(i, i + SET_SIZE))
  if (chunks.length > 1 && chunks[chunks.length - 1].length < 4) chunks[chunks.length - 2].push(...chunks.pop())
  chunks.forEach((chunk, i) => {
    for (const ex of chunk) ex.patternSet = comp + '#' + String(i + 1).padStart(2, '0')
  })
}

exercises.sort((a, b) => a.competencyId.localeCompare(b.competencyId) || a.rating - b.rating || a.id.localeCompare(b.id))
writeFileSync(outPath, JSON.stringify(exercises))
console.log('Built', exercises.length, 'Lichess exercises ->', outPath, '| dropped:', dropped.length)
if (dropped.length) console.log(dropped.slice(0, 10))

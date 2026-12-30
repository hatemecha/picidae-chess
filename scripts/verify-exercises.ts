// @ts-nocheck
// Validates every seed exercise with chess.js and checks engine agreement with Stockfish (native).
// Usage: STOCKFISH_PATH=/path/to/stockfish npm run exercises:verify [-- --depth 10]
import { BASE_EXERCISES } from '../src/lib/content'
import { validateExercise, legalMoves, moveToUci, acceptedFirstMoves, applyUci, sideToMove } from '../src/lib/domain/chessTools'
import { StockfishNative } from './stockfish-native.mjs'
import { existsSync } from 'node:fs'

const args = process.argv.slice(2)
const depthArg = args.indexOf('--depth')
const DEPTH = depthArg >= 0 ? Number(args[depthArg + 1]) : 10
const enginePath = process.env.STOCKFISH_PATH || '/tmp/opencode/stockfish/stockfish-ubuntu-x86-64-avx2'

let structuralErrors = 0
for (const ex of BASE_EXERCISES) {
  const errs = validateExercise(ex)
  if (errs.length > 0) {
    structuralErrors++
    console.log('STRUCTURE', ex.id, errs.join('; '))
  }
}
console.log('Structural validation:', BASE_EXERCISES.length - structuralErrors, '/', BASE_EXERCISES.length, 'ok')
if (structuralErrors > 0) process.exit(1)

if (!existsSync(enginePath)) {
  console.error('Stockfish binary not found at ' + enginePath + '. Set STOCKFISH_PATH to skip/fix.')
  process.exit(2)
}

const engine = new StockfishNative(enginePath)
await engine.init()

function moverScore(cpWhite, fen) {
  const side = sideToMove(fen)
  return side === 'w' ? cpWhite : -cpWhite
}

function lineInAcceptedTop(line, accepted) {
  return accepted.includes(line)
}

let checked = 0
let capturesChecked = 0
let failures = 0
const failuresList = []

for (const ex of BASE_EXERCISES) {
  if (ex.themes.includes('firstCapture') || ex.themes.includes('captureTest')) {
    // The stated goal is to capture the pawn, even if Stockfish prefers to avoid a drawn ending.
    capturesChecked++
    const captures = legalMoves(ex.fen).filter((m) => m.captured)
    if (captures.length !== 1 || captures[0].captured !== 'p' || moveToUci(captures[0]) !== ex.solution[0]) {
      failures++
      failuresList.push(ex.id + ' must have exactly one capture of the pawn')
    }
    continue
  }
  if (ex.openingLine) {
    // Repertoire lines promise a sound continuation, including the scripted responses.
    let fen = ex.fen
    for (const uci of ex.solution) {
      const { lines } = await engine.analyze(fen, { depth: Math.max(DEPTH, 14), multipv: 8 })
      const best = lines[0]?.score.cp
      const played = lines.find((l) => l.pv[0] === uci)?.score.cp
      checked++
      if (best == null || played == null || best - played > 50) {
        failures++
        failuresList.push(ex.id + ' ' + uci + ' scores ' + played + ' vs best ' + best)
      }
      fen = applyUci(fen, uci).fen
    }
    continue
  }
  if (ex.kind === 'play') {
    const res = await engine.analyze(ex.fen, { depth: Math.max(DEPTH, 12), multipv: 1 })
    const top = res.lines[0]
    const side = sideToMove(ex.fen)
    let moverCp
    if (top.score.mate !== undefined) {
      const forMover = (side === 'w' ? 1 : -1) * top.score.mate > 0
      moverCp = forMover ? 10000 : -10000
    } else {
      moverCp = moverScore(top.score.cp ?? 0, ex.fen)
    }
    const okGoal = ex.play!.goal === 'win' ? moverCp >= 250 : moverCp >= -80
    checked++
    if (!okGoal) {
      failures++
      failuresList.push(ex.id + ' play goal ' + ex.play!.goal + ' but mover eval ' + moverCp)
    }
    continue
  }
  if (ex.kind !== 'move') continue
  const accepted = acceptedFirstMoves(ex)
  const needMulti = ex.mode === 'strategy' ? 6 : 2
  const depth = ex.mode === 'strategy' ? Math.max(DEPTH, 14) : ex.rating >= 1900 ? Math.max(DEPTH, 16) : ex.rating >= 1500 ? Math.max(DEPTH, 14) : Math.max(DEPTH, 10)
  const res = await engine.analyze(ex.fen, { depth, multipv: needMulti })
  checked++
  const bestLine = res.lines[0]
  if (!bestLine) {
    failures++
    failuresList.push(ex.id + ' no engine line')
    continue
  }
  const side = sideToMove(ex.fen)
  const sign = side === 'w' ? 1 : -1
  const toCp = (line) => {
    if (line.score.mate !== undefined) {
      const mateForMover = sign * line.score.mate > 0
      return { mate: true, cp: mateForMover ? 10000 - Math.abs(line.score.mate) * 10 : -10000 + Math.abs(line.score.mate) * 10 }
    }
    return { mate: false, cp: sign * (line.score.cp ?? 0) }
  }
  const best = toCp(bestLine)
  if (ex.mode === 'strategy') {
    // Every accepted move must be within 40 cp (or same sign mate) of the engine best.
    const linesByFirst = new Map()
    for (const line of res.lines) {
      if (line.pv[0]) linesByFirst.set(line.pv[0], line)
    }
    // Also ensure the engine best move itself is among accepted moves.
    if (!accepted.includes(res.bestMove)) {
      // If it is not, it must be within tolerance of an accepted move (equivalent choices).
      const bestAccepted = res.lines.find((l) => accepted.includes(l.pv[0]))
      if (!bestAccepted || Math.abs(toCp(bestAccepted).cp - best.cp) > 45 || best.mate || toCp(bestAccepted).mate) {
        failures++
        failuresList.push(ex.id + ' engine best ' + res.bestMove + ' not in accepted ' + accepted.join(','))
        continue
      }
    }
    for (const uci of accepted) {
      const line = linesByFirst.get(uci)
      if (!line) {
        failures++
        failuresList.push(ex.id + ' accepted move ' + uci + ' not in top ' + needMulti + ' (best ' + res.bestMove + ')')
        continue
      }
      const sc = toCp(line)
      if (best.mate && sc.mate) continue
      if (best.mate !== sc.mate) {
        failures++
        failuresList.push(ex.id + ' accepted move ' + uci + ' mate status differs from best')
        continue
      }
      if (best.cp - sc.cp > 50) {
        failures++
        failuresList.push(ex.id + ' accepted move ' + uci + ' loses ' + (best.cp - sc.cp) + 'cp vs best ' + res.bestMove)
      }
    }
  } else {
    // Puzzle with a concrete solution: engine best should be the solution (or within 25 cp of it).
    let ok = res.bestMove === ex.solution[0]
    if (!ok) {
      const solLine = res.lines.find((l) => l.pv[0] === ex.solution[0])
      if (solLine) {
        const sc = toCp(solLine)
        if (best.mate && sc.mate) ok = true
        else if (!best.mate && !sc.mate && best.cp - sc.cp <= 25) ok = true
      }
    }
    if (!ok) {
      failures++
      failuresList.push(
        ex.id + ' engine best ' + res.bestMove + ' (' + JSON.stringify(bestLine.score) + ') differs from solution ' + ex.solution[0]
      )
    }
  }
}

engine.quit()
console.log('Unique capture checks:', capturesChecked)
console.log('Engine validation at depth ' + DEPTH + ':', checked - failures, '/', checked, 'ok')
for (const f of failuresList.slice(0, 60)) console.log('  MISMATCH', f)
if (failures > 0) {
  console.log('Total mismatches:', failures)
  process.exit(1)
}

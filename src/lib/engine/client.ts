import { StockfishEngine, EngineError, type AnalyzeRequest, type EngineAnalysis, type EvalProvider } from './stockfish'
import { app } from '../state.svelte'

let engine: StockfishEngine | null = null

function create(): StockfishEngine {
  const e = new StockfishEngine('/engine/stockfish-19-lite-single.js')
  e.onCrash = () => {
    if (engine === e) engine = null
    app.engineStatus = 'error'
  }
  return e
}

/** Returns a ready engine, recreating the worker if a previous one crashed. Null when unavailable. */
export async function ensureEngine(): Promise<StockfishEngine | null> {
  if (typeof Worker === 'undefined') {
    app.engineStatus = 'error'
    return null
  }
  if (engine && engine.alive && app.engineStatus === 'ready') return engine
  if (!engine || !engine.alive) engine = create()
  const e = engine
  app.engineStatus = 'loading'
  try {
    await e.init()
    app.engineStatus = 'ready'
    return e
  } catch (err) {
    console.error('Stockfish failed to load', err)
    app.engineStatus = 'error'
    e.terminate()
    if (engine === e) engine = null
    return null
  }
}

/** Skill Level 0..20 from an Elo-like target (800..2400+). */
export function eloToSkill(elo: number): number {
  return Math.max(0, Math.min(20, Math.round((elo - 800) / 80)))
}

/** Provider that loads the engine only when a position actually needs local evaluation. */
export function lazyProvider(): EvalProvider {
  return {
    async analyze(fen: string, req: AnalyzeRequest): Promise<EngineAnalysis> {
      const e = await ensureEngine()
      if (!e) throw new EngineError('Stockfish no está disponible en este navegador')
      return e.analyze(fen, req)
    }
  }
}

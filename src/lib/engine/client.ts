import { StockfishEngine, EngineError, type AnalyzeRequest, type EngineAnalysis, type EvalProvider } from './stockfish'
import { poolSize, type PoolEngine } from './pool'
import { asset } from '../asset'
import { app } from '../state.svelte'

type Status = 'loading' | 'ready' | 'error'

/** One engine that starts on first use and is created again if it breaks. */
class Slot implements PoolEngine {
  private engine: StockfishEngine | null = null
  constructor(private readonly onStatus: (s: Status) => void = () => {}) {}

  async ensure(): Promise<StockfishEngine | null> {
    if (typeof Worker === 'undefined') {
      this.onStatus('error')
      return null
    }
    if (!this.engine?.alive) {
      const created = new StockfishEngine(asset('engine/stockfish-19-lite-single.js'))
      created.onCrash = () => {
        if (this.engine === created) this.engine = null
        this.onStatus('error')
      }
      this.engine = created
      this.onStatus('loading')
    }
    const e = this.engine
    try {
      await e.init()
      this.onStatus('ready')
      return e
    } catch (err) {
      console.error('Stockfish failed to load', err)
      this.onStatus('error')
      e.terminate()
      if (this.engine === e) this.engine = null
      return null
    }
  }

  async analyze(fen: string, req: AnalyzeRequest): Promise<EngineAnalysis> {
    const e = await this.ensure()
    if (!e) throw new EngineError('Stockfish no está disponible en este navegador')
    return e.analyze(fen, req)
  }

  terminate(): void {
    this.engine?.terminate()
    this.engine = null
  }
}

/** The engine the learner plays against has its own worker: a move never waits for the analysis of other games. */
const play = new Slot((s) => (app.engineStatus = s))
/** The analysis of one game at a time (a deeper review, how hard a mistake was). */
const analysis = new Slot()

/** Returns a ready engine to play against, recreating the worker if a previous one crashed. Null when unavailable. */
export function ensureEngine(): Promise<StockfishEngine | null> {
  return play.ensure()
}

/** Skill Level 0..20 from an Elo-like target (800..2400+). */
export function eloToSkill(elo: number): number {
  return Math.max(0, Math.min(20, Math.round((elo - 800) / 80)))
}

/** Analysis that loads the engine only when a position needs it. 'play' uses the engine of the game just finished. */
export function lazyProvider(slot: 'analysis' | 'play' = 'analysis'): EvalProvider {
  return slot === 'play' ? play : analysis
}

/** Engines for analysing many games at once, as many as the device can carry. */
export function analysisEngines(items: number): PoolEngine[] {
  const nav = navigator as Navigator & { deviceMemory?: number; userAgentData?: { mobile?: boolean } }
  const phone = nav.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobile/i.test(nav.userAgent)
  const size = Math.min(items, poolSize({ cores: nav.hardwareConcurrency, memory: nav.deviceMemory, phone }))
  return Array.from({ length: size }, (_, i) => (i === 0 ? analysis : new Slot()))
}

/** Frees the engines that were only needed for the batch. */
export function releaseEngines(engines: PoolEngine[]): void {
  for (const e of engines) if (e !== analysis) e.terminate()
}

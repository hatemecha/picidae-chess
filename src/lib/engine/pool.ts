import type { AnalyzeRequest, EngineAnalysis, EvalProvider } from './stockfish'

/** An engine of the pool: started on first use, and closed when the work is over. */
export interface PoolEngine extends EvalProvider {
  terminate(): void
}

export interface Device {
  cores?: number | undefined
  /** Gigabytes, as rounded by the browser (Chromium only). */
  memory?: number | undefined
  phone?: boolean
}

export const MAX_ENGINES = 3

/** Engines to run at once: one on phones or with little memory, and always some cores left for the person. */
export function poolSize({ cores = 2, memory, phone = false }: Device): number {
  if (phone || (memory !== undefined && memory < 4)) return 1
  return Math.max(1, Math.min(MAX_ENGINES, Math.floor(cores / 2) - 1))
}

/** The same engine with its memory wiped before the first search, so a game does not depend on the one before. */
export function freshStart(engine: EvalProvider): EvalProvider {
  let first = true
  return {
    analyze(fen: string, req: AnalyzeRequest): Promise<EngineAnalysis> {
      const fresh = first || req.fresh
      first = false
      return engine.analyze(fen, fresh ? { ...req, fresh } : req)
    }
  }
}

export interface PoolOptions<T> {
  items: T[]
  engines: PoolEngine[]
  signal: AbortSignal
  job: (item: T, engine: EvalProvider) => Promise<void>
  /** A single item failed; the others go on. */
  onItemError: (item: T, error: Error) => void
}

/**
 * Shares the items among the engines, in order: each one takes the next when it is free. An engine that
 * breaks leaves the pool and its item goes back to the queue. Resolves with what stopped the work, if anything.
 */
export async function runPool<T>({ items, engines, signal, job, onItemError }: PoolOptions<T>): Promise<'done' | 'aborted' | 'engine'> {
  const queue = [...items]
  const pending = new Set(items)
  let alive = engines.length
  let wake: (() => void)[] = []
  const settle = () => {
    for (const w of wake) w()
    wake = []
  }
  const work = async (engine: PoolEngine) => {
    while (pending.size && !signal.aborted) {
      const item = queue.shift()
      if (item === undefined) {
        // The last items are running elsewhere: one may come back if its engine breaks.
        await new Promise<void>((resolve) => wake.push(resolve))
        continue
      }
      try {
        await job(item, freshStart(engine))
      } catch (e) {
        const error = e as Error
        if (signal.aborted) break
        if (error.name === 'EngineError') {
          alive--
          engine.terminate()
          queue.unshift(item)
          break
        }
        onItemError(item, error)
      }
      pending.delete(item)
      settle()
    }
    settle()
  }
  await Promise.all(engines.map(work))
  return signal.aborted ? 'aborted' : pending.size && alive <= 0 ? 'engine' : 'done'
}

/** Seconds left at the pace so far, or null while there is too little to go by. */
export function remainingSeconds(elapsedMs: number, doneUnits: number, totalUnits: number): number | null {
  if (elapsedMs < 3000 || doneUnits <= 0 || totalUnits <= doneUnits) return null
  return Math.round(((elapsedMs / 1000) * (totalUnits - doneUnits)) / doneUnits)
}

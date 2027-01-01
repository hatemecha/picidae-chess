export interface EngineScore {
  /** Centipawns from the point of view of the side to move, as reported by UCI. */
  cp?: number
  /** Mate distance from the point of view of the side to move (positive = side to move mates). */
  mate?: number
}

export interface EngineAnalysis {
  fen: string
  depth: number
  score: EngineScore
  bestMove: string | null
  pv: string[]
}

export interface AnalyzeRequest {
  depth?: number
  movetimeMs?: number
  /** Forget earlier searches first, so the result depends only on this position. */
  fresh?: boolean
  signal?: AbortSignal
  onInfo?: (partial: EngineAnalysis) => void
}

export interface MoveRequest {
  skillLevel: number
  movetimeMs: number
  signal?: AbortSignal
}

export interface EvalProvider {
  analyze(fen: string, req: AnalyzeRequest): Promise<EngineAnalysis>
  move?(fen: string, req: MoveRequest): Promise<EngineAnalysis>
}

export class EngineError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EngineError'
  }
}

export function abortError(): Error {
  if (typeof DOMException !== 'undefined') return new DOMException('Aborted', 'AbortError')
  const e = new Error('Aborted')
  e.name = 'AbortError'
  return e
}

export class StockfishEngine implements EvalProvider {
  private worker: Worker | null = null
  private initPromise: Promise<void> | null = null
  private lineHandler: ((line: string) => void) | null = null
  /** Rejects the task currently waiting on the worker (used when the worker crashes). */
  private failCurrent: ((err: Error) => void) | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private lastSkill: number | null = null
  private dead = false
  /** Called when the worker crashes or stops responding after initialisation. */
  onCrash: ((err: Error) => void) | null = null

  constructor(private readonly scriptUrl = '/engine/stockfish-19-lite-single.js') {}

  get alive(): boolean {
    return !this.dead && !!this.worker
  }

  init(): Promise<void> {
    if (this.initPromise) return this.initPromise
    this.dead = false
    this.initPromise = new Promise<void>((resolve, reject) => {
      try {
        this.worker = new Worker(this.scriptUrl)
      } catch (e) {
        reject(new EngineError('No se pudo iniciar el worker de Stockfish: ' + String(e)))
        return
      }
      let stage: 'uci' | 'ready' | 'done' = 'uci'
      const timer = setTimeout(() => fail(new EngineError('Stockfish no respondió al iniciar')), 20000)
      const fail = (err: Error) => {
        clearTimeout(timer)
        if (stage !== 'done') {
          stage = 'done'
          reject(err)
        }
      }
      this.worker.onmessage = (event: MessageEvent) => {
        const line = (typeof event.data === 'string' ? event.data : String(event.data)).trim()
        if (stage === 'uci' && line === 'uciok') {
          stage = 'ready'
          this.send('isready')
          return
        }
        if (stage === 'ready' && line === 'readyok') {
          stage = 'done'
          clearTimeout(timer)
          resolve()
          return
        }
        this.lineHandler?.(line)
      }
      this.worker.onerror = (event) => {
        const err = new EngineError('Error del worker de Stockfish: ' + (event.message || 'desconocido'))
        if (stage !== 'done') fail(err)
        else this.crash(err)
      }
      this.send('uci')
    })
    return this.initPromise
  }

  private crash(err: Error) {
    this.dead = true
    const f = this.failCurrent
    this.failCurrent = null
    this.lineHandler = null
    this.worker?.terminate()
    this.worker = null
    this.initPromise = null
    f?.(err)
    this.onCrash?.(err)
  }

  private send(cmd: string) {
    this.worker?.postMessage(cmd)
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.then(
      () => undefined,
      () => undefined
    )
    return run
  }

  private async ready() {
    if (this.dead) throw new EngineError('Stockfish no está disponible')
    await this.init()
  }

  /**
   * Runs one search. Info lines from secondary MultiPV lines are ignored. If no bestmove arrives
   * after the soft timeout, the search is stopped; if it still does not answer, the worker is
   * considered dead and the task fails instead of hanging.
   */
  private search(fen: string, go: string, softTimeoutMs: number, signal?: AbortSignal, onInfo?: (a: EngineAnalysis) => void): Promise<EngineAnalysis> {
    let lastInfo: EngineAnalysis = { fen, depth: 0, score: {}, bestMove: null, pv: [] }
    return new Promise<EngineAnalysis>((resolve, reject) => {
      let aborted = false
      let hard: ReturnType<typeof setTimeout> | null = null
      const cleanup = () => {
        signal?.removeEventListener('abort', onAbort)
        clearTimeout(soft)
        if (hard) clearTimeout(hard)
        this.lineHandler = null
        this.failCurrent = null
      }
      const soft = setTimeout(() => {
        this.send('stop')
        hard = setTimeout(() => this.crash(new EngineError('Stockfish dejó de responder')), 8000)
      }, softTimeoutMs)
      const onAbort = () => {
        aborted = true
        this.send('stop')
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      this.failCurrent = (err) => {
        cleanup()
        reject(err)
      }
      this.lineHandler = (t) => {
        if (t.startsWith('info ')) {
          const parsed = parseInfoLine(t, fen)
          if (parsed && (parsed.multipv ?? 1) === 1) {
            lastInfo = {
              fen,
              depth: parsed.depth ?? lastInfo.depth,
              score: parsed.score ?? lastInfo.score,
              pv: parsed.pv.length > 0 ? parsed.pv : lastInfo.pv,
              bestMove: lastInfo.bestMove
            }
            if (!aborted) onInfo?.(lastInfo)
          }
        } else if (t.startsWith('bestmove')) {
          const bm = t.split(/\s+/)[1]
          cleanup()
          if (aborted) reject(abortError())
          else resolve({ ...lastInfo, bestMove: bm && bm !== '(none)' ? bm : null, fen })
        }
      }
      this.send('position fen ' + fen)
      this.send(go)
    })
  }

  private setSkill(level: number) {
    if (this.lastSkill === level) return
    this.send('setoption name Skill Level value ' + level)
    this.lastSkill = level
  }

  analyze(fen: string, req: AnalyzeRequest = {}): Promise<EngineAnalysis> {
    return this.enqueue(async () => {
      await this.ready()
      if (req.signal?.aborted) throw abortError()
      // Full strength for analysis: a reduced Skill Level (guided play) would distort evaluations.
      if (this.lastSkill !== null) this.setSkill(20)
      if (req.fresh) this.send('ucinewgame')
      const go = req.movetimeMs ? 'go movetime ' + req.movetimeMs : 'go depth ' + (req.depth ?? 12)
      const soft = req.movetimeMs ? req.movetimeMs * 4 + 15000 : 180000
      return this.search(fen, go, soft, req.signal, req.onInfo)
    })
  }

  /** Plays a move using Stockfish's Skill Level option. */
  move(fen: string, req: MoveRequest): Promise<EngineAnalysis> {
    return this.enqueue(async () => {
      await this.ready()
      if (req.signal?.aborted) throw abortError()
      this.setSkill(req.skillLevel)
      this.send('ucinewgame')
      return this.search(fen, 'go movetime ' + req.movetimeMs, req.movetimeMs * 3 + 15000, req.signal)
    })
  }

  stop() {
    this.send('stop')
  }

  terminate() {
    this.worker?.terminate()
    this.worker = null
    this.initPromise = null
    this.lineHandler = null
    this.failCurrent = null
    this.lastSkill = null
  }
}

export function parseInfoLine(
  line: string,
  fen: string
): { fen: string; depth?: number; multipv?: number; score?: EngineScore; pv: string[] } | null {
  if (!line.startsWith('info ')) return null
  const tokens = line.split(/\s+/)
  let depth: number | undefined
  let multipv: number | undefined
  let score: EngineScore | undefined
  let pv: string[] = []
  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i]
    if (tok === 'depth' && tokens[i + 1]) depth = Number(tokens[i + 1])
    else if (tok === 'multipv' && tokens[i + 1]) multipv = Number(tokens[i + 1])
    else if (tok === 'score' && tokens[i + 1] && tokens[i + 2]) {
      const kind = tokens[i + 1]
      const val = Number(tokens[i + 2])
      if (kind === 'cp' && Number.isFinite(val)) score = { cp: val }
      else if (kind === 'mate' && Number.isFinite(val)) score = { mate: val }
      i += 2
    } else if (tok === 'pv') {
      pv = tokens.slice(i + 1).filter(Boolean)
      break
    }
  }
  if (!score && depth === undefined) return null
  return { fen, depth, ...(multipv !== undefined ? { multipv } : {}), score, pv }
}

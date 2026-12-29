// Minimal native Stockfish UCI client used by build/verification scripts (Node only).
import { spawn } from 'node:child_process'

export class StockfishNative {
  constructor(path = '/tmp/opencode/stockfish/stockfish-ubuntu-x86-64-avx2') {
    this.path = path
    this.proc = null
    this.buffer = ''
    this.lines = []
    this.waiters = []
  }

  start() {
    if (this.proc) return
    this.proc = spawn(this.path, [], { stdio: ['pipe', 'pipe', 'inherit'] })
    this.proc.stdout.setEncoding('utf8')
    this.proc.stdout.on('data', (chunk) => {
      this.buffer += chunk
      let idx
      while ((idx = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, idx).trim()
        this.buffer = this.buffer.slice(idx + 1)
        const waiters = []
        for (let i = 0; i < this.waiters.length; i++) {
          const w = this.waiters[i]
          if (w.match(line)) {
            w.resolve(line)
            this.waiters.splice(i, 1)
            i--
          }
        }
        this.onLine?.(line)
      }
    })
  }

  send(cmd) {
    this.proc.stdin.write(cmd + '\n')
  }

  waitLine(match, timeoutMs = 120000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.indexOf(waiter)
        if (i >= 0) this.waiters.splice(i, 1)
        reject(new Error('Stockfish timeout'))
      }, timeoutMs)
      const waiter = {
        match,
        resolve: (line) => {
          clearTimeout(timer)
          resolve(line)
        }
      }
      this.waiters.push(waiter)
    })
  }

  async init() {
    this.start()
    this.send('uci')
    await this.waitLine((l) => l === 'uciok')
    this.send('isready')
    await this.waitLine((l) => l === 'readyok')
  }

  parseInfo(line) {
    if (!line.startsWith('info ') || !line.includes(' score ')) return null
    const tokens = line.split(/\s+/)
    let depth = 0
    let multipv = 1
    let score = null
    let pv = []
    for (let i = 1; i < tokens.length; i++) {
      const t = tokens[i]
      if (t === 'depth') depth = Number(tokens[++i])
      else if (t === 'multipv') multipv = Number(tokens[++i])
      else if (t === 'score' && tokens[i + 1] && tokens[i + 2]) {
        const kind = tokens[i + 1]
        const val = Number(tokens[i + 2])
        score = kind === 'cp' ? { cp: val } : { mate: val }
        i += 2
      } else if (t === 'pv') {
        pv = tokens.slice(i + 1)
        break
      }
    }
    return score ? { depth, multipv, score, pv } : null
  }

  async analyze(fen, { depth = 14, multipv = 1, movetime } = {}) {
    await this.init()
    this.send('setoption name MultiPV value ' + multipv)
    const finals = new Map()
    const onLine = (line) => {
      const info = this.parseInfo(line)
      if (info && info.depth > 0) {
        const prev = finals.get(info.multipv)
        if (!prev || info.depth >= prev.depth) finals.set(info.multipv, info)
      }
    }
    this.onLine = onLine
    let best = null
    const done = this.waitLine((l) => l.startsWith('bestmove'), movetime ? movetime * 10 + 60000 : 600000).then((l) => {
      best = l.split(/\s+/)[1]
    })
    this.send('position fen ' + fen)
    this.send(movetime ? 'go movetime ' + movetime : 'go depth ' + depth)
    await done
    this.onLine = null
    const lines = [...finals.values()].sort((a, b) => a.multipv - b.multipv)
    return { bestMove: best, lines }
  }

  /** Converts a side-to-move score to White POV centipawns. */
  static whiteScore(fen, score) {
    const side = fen.split(' ')[1] === 'b' ? 'b' : 'w'
    const sign = side === 'w' ? 1 : -1
    if (score.mate !== undefined) return { mateForWhite: score.mate * sign }
    return { cpWhite: (score.cp ?? 0) * sign }
  }

  quit() {
    try {
      this.send('quit')
    } catch {}
    this.proc?.kill()
    this.proc = null
  }
}

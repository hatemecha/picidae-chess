/**
 * Fits and checks the weights of src/lib/domain/reach.ts with the seed puzzles and their Lichess
 * ratings, using the same Stockfish build as the app. 70 % of the puzzles fit, 30 % check.
 *
 *   npx tsx scripts/calibrate-reach.ts
 *
 * It prints the weights; copy them to REACH_WEIGHTS by hand after reading the check.
 */
import { spawn } from 'node:child_process'
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { REACH_DEPTH, REACH_WEIGHTS, featureVector, moveFeatures, reachLimits, settledDepths } from '../src/lib/domain/reach'
import { parseInfoLine } from '../src/lib/engine/stockfish'

type Puzzle = { id: string; kind: string; fen: string; rating: number; solution: string[] }
const puzzles = (JSON.parse(readFileSync('src/lib/content/lichess.generated.json', 'utf8')) as Puzzle[]).filter((p) => p.kind === 'move')

// The bundled engine is CommonJS: this package is "type": "module", so Node needs a .cjs copy.
const dir = mkdtempSync(join(tmpdir(), 'picidae-reach-'))
const script = join(dir, 'stockfish-19-lite-single.cjs')
copyFileSync('public/engine/stockfish-19-lite-single.js', script)
copyFileSync('public/engine/stockfish-19-lite-single.wasm', join(dir, 'stockfish-19-lite-single.wasm'))

function engine() {
  const proc = spawn(process.execPath, [script])
  let buffer = ''
  let onLine: ((l: string) => void) | null = null
  proc.stdout.on('data', (d) => {
    buffer += d
    for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
      const line = buffer.slice(0, i).trim()
      buffer = buffer.slice(i + 1)
      onLine?.(line)
    }
  })
  proc.stdin.write('uci\n')
  return {
    search: (fen: string) =>
      new Promise<{ depth: number; pv: string[]; score: { cp?: number; mate?: number } }[]>((resolve) => {
        const infos: { depth: number; pv: string[]; score: { cp?: number; mate?: number } }[] = []
        onLine = (l) => {
          const p = parseInfoLine(l, fen)
          if (p?.score && p.depth) infos.push({ depth: p.depth, pv: p.pv, score: p.score })
          if (l.startsWith('bestmove')) {
            onLine = null
            resolve(infos)
          }
        }
        proc.stdin.write('ucinewgame\nposition fen ' + fen + '\ngo depth ' + REACH_DEPTH + '\n')
      }),
    quit: () => proc.kill()
  }
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
const rows: { x: number[]; y: number; check: boolean }[] = []
let next = 0
await Promise.all(
  Array.from({ length: Math.max(1, Math.floor(availableParallelism() / 2)) }, async () => {
    const e = engine()
    while (next < puzzles.length) {
      const p = puzzles[next++]!
      const depths = settledDepths(await e.search(p.fen), p.solution[0]!)
      const f = depths && moveFeatures(p.fen, p.solution[0]!, depths)
      if (f) rows.push({ x: featureVector(f), y: p.rating, check: hash(p.id) % 10 < 3 })
    }
    e.quit()
  })
)
setTimeout(() => rmSync(dir, { recursive: true, force: true }), 300)

/** Least squares with a tiny ridge, solved by Gauss-Jordan elimination. */
function fit(data: typeof rows): number[] {
  const n = data[0]!.x.length
  const a = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n + 1 }, (_, j) => data.reduce((s, r) => s + r.x[i]! * (j < n ? r.x[j]! : r.y), 0) + (i === j && i > 0 ? 1 : 0))
  )
  for (let i = 0; i < n; i++) {
    let p = i
    for (let k = i; k < n; k++) if (Math.abs(a[k]![i]!) > Math.abs(a[p]![i]!)) p = k
    ;[a[i], a[p]] = [a[p]!, a[i]!]
    for (let k = 0; k < n; k++) {
      if (k === i) continue
      const f = a[k]![i]! / a[i]![i]!
      for (let j = i; j <= n; j++) a[k]![j]! -= f * a[i]![j]!
    }
  }
  return a.map((r, i) => r[n]! / r[i]!)
}
function ranks(v: number[]): number[] {
  const o = v.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0])
  const r: number[] = []
  for (let i = 0, j = 0; i < o.length; i = j) {
    while (j < o.length && o[j]![0] === o[i]![0]) j++
    for (let k = i; k < j; k++) r[o[k]![1]] = (i + j - 1) / 2
  }
  return r
}
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length
function correlation(a: number[], b: number[]): number {
  const [ma, mb] = [mean(a), mean(b)]
  return a.reduce((s, x, i) => s + (x - ma) * (b[i]! - mb), 0) / Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0))
}

const w = fit(rows.filter((r) => !r.check)).map(Math.round)
const held = rows.filter((r) => r.check)
const score = (weights: number[]) => held.map((r) => r.x.reduce((s, x, i) => s + x * weights[i]!, 0))
const y = held.map((r) => r.y)
console.log('weights ' + JSON.stringify(w) + (JSON.stringify(w) === JSON.stringify(REACH_WEIGHTS) ? ' (same as the app)' : ' (the app uses ' + JSON.stringify(REACH_WEIGHTS) + ')'))
console.log(`puzzles ${rows.length} of ${puzzles.length}, held out ${held.length}`)
const s = score(w)
console.log(`held out: Spearman ${correlation(ranks(s), ranks(y)).toFixed(2)}, mean error ${mean(s.map((x, i) => Math.abs(x - y[i]!))).toFixed(0)} (always the mean: ${mean(y.map((x) => Math.abs(x - mean(y)))).toFixed(0)})`)
const median = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1]
for (const rating of [900, 1200, 1500, 1800]) {
  const lim = reachLimits(rating)
  const easy = y.filter((_, i) => s[i]! <= lim.likely)
  const hard = y.filter((_, i) => s[i]! >= lim.engine)
  const pct = (v: number[], ok: (x: number) => boolean) => (v.length ? Math.round((v.filter(ok).length / v.length) * 100) + ' %' : '–')
  console.log(`learner ${rating}: likely ${easy.length} (median ${median(easy)}, ${pct(easy, (x) => x <= rating + 200)} at most +200) · engine ${hard.length} (median ${median(hard)}, ${pct(hard, (x) => x > rating + 200)} above +200) · all ${pct(y, (x) => x <= rating + 200)} at most +200`)
}

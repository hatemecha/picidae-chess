import { describe, expect, it } from 'vitest'
import { freshStart, poolSize, remainingSeconds, runPool, type PoolEngine } from './pool'
import { abortError, EngineError, type AnalyzeRequest } from './stockfish'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
function engine(): PoolEngine & { closed: boolean; requests: AnalyzeRequest[] } {
  const e = {
    closed: false,
    requests: [] as AnalyzeRequest[],
    async analyze(fen: string, req: AnalyzeRequest) {
      e.requests.push(req)
      return { fen, depth: 1, score: { cp: 0 }, bestMove: null, pv: [] }
    },
    terminate() { e.closed = true }
  }
  return e
}
const never = () => { throw new Error('unexpected') }

describe('poolSize', () => {
  it('leaves room for the person and for small devices', () => {
    expect([1, 2, 4, 6, 8, 16].map((cores) => poolSize({ cores }))).toEqual([1, 1, 1, 2, 3, 3])
    expect(poolSize({ cores: 8, phone: true })).toBe(1)
    expect(poolSize({ cores: 8, memory: 2 })).toBe(1)
    expect(poolSize({})).toBe(1)
  })
})

describe('runPool', () => {
  it('runs every item once, several at a time, in order of arrival', async () => {
    const started: number[] = []
    let now = 0
    let most = 0
    const result = await runPool({
      items: [1, 2, 3, 4, 5, 6, 7], engines: [engine(), engine(), engine()], signal: new AbortController().signal, onItemError: never,
      job: async (i) => {
        started.push(i)
        most = Math.max(most, ++now)
        await wait(i % 2 ? 6 : 2)
        now--
      }
    })
    expect(result).toBe('done')
    expect(started).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(most).toBe(3)
  })

  it('a bad item is reported and the rest go on', async () => {
    const bad: number[] = []
    const done: number[] = []
    const result = await runPool({
      items: [1, 2, 3], engines: [engine()], signal: new AbortController().signal, onItemError: (i) => bad.push(i),
      job: async (i) => { if (i === 2) throw new Error('bad game'); done.push(i) }
    })
    expect([result, bad, done]).toEqual(['done', [2], [1, 3]])
  })

  it('a broken engine leaves and another one finishes its item, even when that was the last', async () => {
    const engines = [engine(), engine()]
    const done: number[] = []
    let calls = 0
    const result = await runPool({
      items: [1, 2], engines, signal: new AbortController().signal, onItemError: never,
      job: async (i) => {
        const mine = ++calls
        await wait(mine === 1 ? 15 : 1)
        if (mine === 1) throw new EngineError('crash')
        done.push(i)
      }
    })
    expect(result).toBe('done')
    expect(done).toEqual([2, 1])
    expect(engines[0]!.closed).toBe(true)
  })

  it('stops with an error when no engine is left', async () => {
    const result = await runPool({ items: [1, 2, 3], engines: [engine(), engine()], signal: new AbortController().signal, onItemError: never, job: async () => { throw new EngineError('crash') } })
    expect(result).toBe('engine')
  })

  it('cancelling stops every engine and takes no more items', async () => {
    const controller = new AbortController()
    const started: number[] = []
    const run = runPool({
      items: [1, 2, 3, 4, 5, 6], engines: [engine(), engine()], signal: controller.signal, onItemError: never,
      job: async (i) => { started.push(i); await wait(5); if (controller.signal.aborted) throw abortError() }
    })
    controller.abort()
    expect(await run).toBe('aborted')
    expect(started).toEqual([1, 2])
  })
})

it('each game starts with an empty engine memory', async () => {
  const e = engine()
  const one = freshStart(e)
  await one.analyze('a', { depth: 1 })
  await one.analyze('b', { depth: 1 })
  await freshStart(e).analyze('c', { depth: 1 })
  expect(e.requests.map((r) => !!r.fresh)).toEqual([true, false, true])
})

it('time left follows the pace, and stays quiet without data', () => {
  expect(remainingSeconds(1000, 10, 100)).toBeNull()
  expect(remainingSeconds(10_000, 0, 100)).toBeNull()
  expect(remainingSeconds(10_000, 20, 100)).toBe(40)
  expect(remainingSeconds(10_000, 100, 100)).toBeNull()
})

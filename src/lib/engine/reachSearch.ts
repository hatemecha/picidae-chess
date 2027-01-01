import { REACH_DEPTH, measureReach } from '../domain/reach'
import type { AnalyzedError, ReachMeasure } from '../domain/types'
import type { EngineAnalysis, EvalProvider } from './stockfish'

/** One fixed-depth search from a clean engine that tells how hard the best move was to find. */
export async function searchReach(err: AnalyzedError, provider: EvalProvider, signal?: AbortSignal): Promise<ReachMeasure> {
  const infos: EngineAnalysis[] = []
  const last = await provider.analyze(err.fenBefore, {
    depth: REACH_DEPTH,
    fresh: true,
    ...(signal ? { signal } : {}),
    onInfo: (i) => void infos.push(i)
  })
  return measureReach(err, infos.length ? infos : [last])
}

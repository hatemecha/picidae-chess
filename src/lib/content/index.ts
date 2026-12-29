import type { Exercise } from '../domain/types'
import { AUTHORED_EXERCISES } from './authored'
import { buildDrills } from './drills'

/**
 * Seed exercises. Authored items are available immediately; the Lichess puzzle set (≈1.5 MB of
 * JSON) is loaded on demand as a separate chunk by loadContent(). Arrays are filled in place so
 * existing references stay valid.
 */
export const BASE_EXERCISES: Exercise[] = [...AUTHORED_EXERCISES]
export const LICHESS_EXERCISES: Exercise[] = []
export const DRILL_EXERCISES: Exercise[] = []
export const BASE_EXERCISE_BY_ID: Record<string, Exercise> = Object.fromEntries(BASE_EXERCISES.map((e) => [e.id, e]))

let loading: Promise<void> | null = null

export function loadContent(): Promise<void> {
  if (!loading) {
    loading = import('./lichess.generated.json').then((mod) => {
      const list = (mod.default ?? mod) as unknown as Exercise[]
      for (const ex of list) {
        if (BASE_EXERCISE_BY_ID[ex.id]) continue
        LICHESS_EXERCISES.push(ex)
        BASE_EXERCISES.push(ex)
        BASE_EXERCISE_BY_ID[ex.id] = ex
      }
      const drills = buildDrills(
        LICHESS_EXERCISES.map((e) => ({ puzzleId: e.source.id ?? e.id, fen: e.fen, solution: e.solution, ...(e.source.url ? { url: e.source.url } : {}) }))
      )
      for (const ex of drills) {
        if (BASE_EXERCISE_BY_ID[ex.id]) continue
        DRILL_EXERCISES.push(ex)
        BASE_EXERCISES.push(ex)
        BASE_EXERCISE_BY_ID[ex.id] = ex
      }
    })
  }
  return loading
}

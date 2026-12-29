import type { Exercise } from './types'
import { applyAttempt, createCompetencyState, createEmptyState } from './mastery'

export function makeExercise(overrides: Partial<Exercise> & { id: string; competencyId: string }): Exercise {
  const { id, competencyId, ...rest } = overrides
  return {
    id,
    competencyId,
    mode: 'pattern',
    kind: 'move',
    fen: '4k3/8/8/8/8/8/8/4K3 w - - 0 1',
    side: 'w',
    rating: 1400,
    themes: [],
    prompt: { es: 'Prompt', en: 'Prompt' },
    solution: ['e1e2'],
    explanation: { es: 'Explicación', en: 'Explanation' },
    source: { name: 'authored' },
    ...rest
  }
}

export function stateWithAttempts(
  compId: string,
  items: { id: string; rating: number; novel?: boolean; outcome?: number; usedHint?: boolean; elapsedDays?: number; band?: number }[],
  startAt = Date.UTC(2026, 0, 1)
) {
  const state = createEmptyState(startAt)
  state.competencies[compId] = createCompetencyState(compId)
  let t = startAt
  for (const it of items) {
    t += 24 * 3600 * 1000
    const ex = makeExercise({ id: it.id, competencyId: compId, rating: it.rating, difficultyBand: it.band as 1 | 2 | 3 | 4 | 5 | undefined })
    applyAttempt(state, {
      exercise: ex,
      outcome: it.outcome ?? 1,
      usedHint: it.usedHint ?? false,
      timeSec: 20,
      wasNew: it.novel ?? true,
      at: t,
      ...(it.elapsedDays !== undefined ? { elapsedDays: it.elapsedDays } : {})
    })
  }
  return { state, now: t, ex: (id: string, rating: number) => makeExercise({ id, competencyId: compId, rating }) }
}

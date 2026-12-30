import { app } from './state.svelte'

export function pieceSrc(color: 'w' | 'b', type: string): string {
  const t = type.toLowerCase()
  const s = app.learner.settings
  const bird = t === 'n' && s.woodpeckerKnights
  return '/pieces/' + (bird ? 'picidae' : 'classic') + '/' + color + t.toUpperCase() + '.svg'
}

import { app } from './state.svelte'

/**
 * Image of a piece. Knights can be drawn as woodpeckers (Picidae), a variant of the cburnett knight
 * made for this app; every other piece, and the classic look, is cburnett.
 */
export function pieceSrc(color: 'w' | 'b', type: string): string {
  const t = type.toLowerCase()
  const s = app.learner.settings
  const bird = t === 'n' && s.woodpeckerKnights
  return '/pieces/' + (bird ? 'picidae' : 'cburnett') + '/' + color + t.toUpperCase() + '.svg'
}

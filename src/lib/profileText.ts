import { getCompetency } from './domain/competencies'
import type { Insight, NeedEvidence } from './domain/profile'
import { pick, t } from './i18n/index.svelte'

/** CSS class that sets the concept-family colour (--dom) for a competency. */
export function compDomainClass(id: string): string {
  try {
    return 'dom-' + getCompetency(id).domain
  } catch {
    return ''
  }
}

export function compTitle(id: string): string {
  try {
    return pick(getCompetency(id).title)
  } catch {
    return id
  }
}

export function insightText(i: Insight): string {
  const p: Record<string, string | number> = { ...i.params }
  if (typeof p.competency === 'string') p.competency = compTitle(p.competency)
  if (typeof p.phase === 'string') p.phase = t('phaseIn.' + p.phase)
  if (typeof p.side === 'string') p.side = p.side === 'w' ? t('common.whiteLower') : t('common.blackLower')
  if (typeof p.eval === 'number') p.eval = (p.eval > 0 ? '+' : '') + (p.eval / 100).toFixed(1)
  return t(i.key, p)
}

export function needEvidenceText(n: NeedEvidence, total: number): string {
  const parts = [t('need.games', { games: n.games, total })]
  if (n.errors > 0) parts.push(t('need.errors', { count: n.errors }))
  for (const s of n.signals) parts.push(t('need.signal.' + s))
  return parts.join(' · ')
}

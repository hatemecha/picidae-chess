import { ui } from './i18n/index.svelte'

export function relativeTime(ts: number, now = Date.now()): string {
  const diffSec = Math.round((ts - now) / 1000)
  const abs = Math.abs(diffSec)
  const rtf = new Intl.RelativeTimeFormat(ui.lang === 'en' ? 'en' : 'es', { numeric: 'auto' })
  if (abs < 60) return rtf.format(diffSec, 'second')
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour')
  return rtf.format(Math.round(diffSec / 86400), 'day')
}

export function shortDate(ts: number | undefined): string {
  if (!ts) return ''
  try {
    return new Date(ts).toLocaleDateString(ui.lang === 'en' ? 'en-GB' : 'es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
  } catch {
    return ''
  }
}

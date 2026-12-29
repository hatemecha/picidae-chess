import { es } from './es'
import { en } from './en'
import type { LText, Lang } from '../domain/types'

export const ui = $state<{ lang: Lang }>({ lang: 'es' })

export function setLang(lang: Lang) {
  ui.lang = lang === 'en' ? 'en' : 'es'
  if (typeof document !== 'undefined') document.documentElement.lang = ui.lang
}

export function t(key: string, params?: Record<string, string | number>): string {
  const dict = (ui.lang === 'en' ? en : es) as Record<string, string>
  const fallback = es as unknown as Record<string, string>
  let text = dict[key] ?? fallback[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.replaceAll('{' + k + '}', String(v))
  }
  return text
}

/** Like t(), but uses the "One" variant of the key when the count is exactly 1 and that variant exists. */
export function tn(key: string, count: number, params: Record<string, string | number> = {}): string {
  const dict = (ui.lang === 'en' ? en : es) as Record<string, string>
  const fallback = es as unknown as Record<string, string>
  const useOne = count === 1 && (dict[key + 'One'] ?? fallback[key + 'One']) !== undefined
  return t(useOne ? key + 'One' : key, { count, n: count, ...params })
}

export function pick(text: LText | undefined): string {
  if (!text) return ''
  return ui.lang === 'en' ? text.en : text.es
}

export function formatNumber(value: number, decimals = 0): string {
  try {
    return new Intl.NumberFormat(ui.lang === 'en' ? 'en-US' : 'es-ES', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).format(value)
  } catch {
    return value.toFixed(decimals)
  }
}

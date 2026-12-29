import type { ThemePref } from './domain/types'

const THEME_COLOR = { dark: '#121618', light: '#f6f5f1' }
let media: MediaQueryList | null = null
let current: ThemePref = 'dark'

function resolve(pref: ThemePref): 'dark' | 'light' {
  if (pref !== 'system') return pref
  return media?.matches ? 'light' : 'dark'
}

function paint(): void {
  const mode = resolve(current)
  document.documentElement.dataset.theme = mode
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[mode])
}

/** Applies the theme preference to <html data-theme>. 'system' follows prefers-color-scheme live. */
export function applyTheme(pref: ThemePref): void {
  current = pref
  if (!media && typeof window !== 'undefined' && window.matchMedia) {
    media = window.matchMedia('(prefers-color-scheme: light)')
    media.addEventListener('change', () => {
      if (current === 'system') paint()
    })
  }
  paint()
}

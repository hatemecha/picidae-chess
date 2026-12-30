<script lang="ts">
  import { onDestroy } from 'svelte'
  import { t } from '../i18n/index.svelte'

  /** Full screen for playing: the whole page, with the top bar hidden by CSS while it lasts. F toggles it. */
  const supported = typeof document !== 'undefined' && !!document.documentElement.requestFullscreen && document.fullscreenEnabled !== false
  let full = $state(typeof document !== 'undefined' && !!document.fullscreenElement)

  async function toggle() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    } catch {
      // Refused by the browser (for example without a user gesture): nothing to undo.
    }
  }

  function onKey(e: KeyboardEvent) {
    if (e.key.toLowerCase() !== 'f' || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return
    if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable="true"]')) return
    e.preventDefault()
    void toggle()
  }

  // Leaving the game or the session also leaves full screen.
  onDestroy(() => {
    if (typeof document !== 'undefined' && document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  })
</script>

<svelte:document onfullscreenchange={() => (full = !!document.fullscreenElement)} onkeydown={onKey} />

{#if supported}
  <button class="btn btn-ghost btn-sm fs-btn" type="button" aria-pressed={full} onclick={toggle} aria-keyshortcuts="F" aria-label={t(full ? 'common.fullscreenExit' : 'common.fullscreen')}>
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
      {#if full}<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />{:else}<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />{/if}
    </svg>
    <span class="fs-label" aria-hidden="true">{t(full ? 'common.fullscreenExit' : 'common.fullscreen')}</span>
    <kbd class="tiny" aria-hidden="true">F</kbd>
  </button>
{/if}

<style>
  .fs-btn { display: inline-flex; align-items: center; gap: 6px; }
  .fs-btn .icon { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
  kbd { font-family: inherit; border: 1px solid var(--border); border-radius: 4px; padding: 0 5px; color: var(--muted); line-height: 1.5; }
  @media (hover: none) { kbd { display: none; } }
  @media (max-width: 560px) { .fs-label { display: none; } }
</style>
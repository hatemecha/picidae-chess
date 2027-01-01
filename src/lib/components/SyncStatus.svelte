<script lang="ts">
  import { sync, stopAnalysis } from '../sync.svelte'
  import { t } from '../i18n/index.svelte'

  interface Props {
    compact?: boolean
  }
  let { compact = false }: Props = $props()
  const left = $derived(sync.secondsLeft === null ? '' : sync.secondsLeft < 60 ? t('sync.leftSoon') : t('sync.left', { minutes: Math.round(sync.secondsLeft / 60) }))
  const pct = $derived(sync.analyzedTotal > 0 ? Math.round((sync.analyzedDone / sync.analyzedTotal) * 100) : 0)
</script>

{#if sync.phase !== 'idle'}
  {#if compact}
    <span class="sync-pill" role="status">
      <span class="pulse" aria-hidden="true"></span>
      {#if sync.phase === 'analyzing'}
        {t('sync.pillAnalyzing', { done: sync.analyzedDone, total: sync.analyzedTotal })}
      {:else}
        {t('sync.pillFetching')}
      {/if}
    </span>
  {:else}
    <div class="sync-card" role="status">
      <div class="row-between">
        <strong class="small">
          {#if sync.phase === 'analyzing'}
            {t('sync.analyzing', { done: sync.analyzedDone, total: sync.analyzedTotal })}
          {:else if sync.phase === 'checking'}
            {t('account.checking')}
          {:else}
            {t('sync.fetching')}
          {/if}
        </strong>
        {#if sync.phase === 'analyzing'}
          <button class="btn btn-ghost btn-sm" type="button" onclick={stopAnalysis}>{t('sync.stop')}</button>
        {/if}
      </div>
      <div class="bar" aria-hidden="true">
        <span class="fill {sync.phase !== 'analyzing' ? 'indeterminate' : ''}" style="width: {sync.phase === 'analyzing' ? pct : 35}%"></span>
      </div>
      {#if sync.currentLabel}
        <p class="tiny subtle">{[left, sync.currentLabel].filter(Boolean).join(' · ')}</p>
      {/if}
      <p class="tiny subtle">{t('sync.keepTraining')}</p>
    </div>
  {/if}
{/if}

<style>
  .sync-pill {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: var(--text-caption);
    color: var(--accent);
    background: var(--accent-soft);
    border-radius: 999px;
    padding: 4px 10px;
    white-space: nowrap;
  }
  .pulse {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent);
    animation: pulse 1.4s ease-in-out infinite;
  }
  .sync-card {
    margin-bottom: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    padding: 14px 16px;
  }
  .bar {
    height: 6px;
    border-radius: 999px;
    background: var(--surface-2);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: var(--accent);
    border-radius: 999px;
    transition: width 300ms ease;
  }
  .fill.indeterminate {
    animation: slide 1.6s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.3;
    }
  }
  @keyframes slide {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(300%);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .pulse,
    .fill {
      animation: none;
      transition: none;
    }
  }
</style>

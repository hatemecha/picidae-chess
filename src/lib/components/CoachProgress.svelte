<script lang="ts">
  import { cancelCoachReport, coachRun } from '../coachRun.svelte'
  import { t } from '../i18n/index.svelte'

  /** Progress of the AI plan while it is being written (streamed, so the bar follows the real answer). */
  let { compact = false }: { compact?: boolean } = $props()
  const writing = $derived(coachRun.phase === 'writing')
  const pct = $derived(Math.round(coachRun.progress * 100))
</script>

{#if coachRun.busy}
  <div class={['coach-progress', { compact }]}>
    <div class="row-between">
      <span class="small" role="status">
        {#if coachRun.auto}<span class="subtle">{t('coach.run.auto.' + coachRun.auto)}</span>{' '}{/if}{writing ? t('coach.run.writing', { pct }) : t('coach.run.' + coachRun.phase)}
      </span>
      {#if !compact}<button class="btn btn-ghost btn-sm" type="button" onclick={cancelCoachReport}>{t('common.cancel')}</button>{/if}
    </div>
    <div class="bar" role="progressbar" aria-label={t('coach.run.label')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={writing ? pct : undefined}>
      <span class={['fill', { indeterminate: !writing }]} style:width={writing ? Math.max(4, pct) + '%' : '30%'}></span>
    </div>
  </div>
{/if}

<style>
  .coach-progress { display: grid; gap: 8px; }
  .coach-progress.compact { gap: 6px; }
  .bar { height: 6px; border-radius: 999px; background: var(--surface-2); overflow: hidden; }
  .compact .bar { height: 4px; }
  .fill { display: block; height: 100%; background: var(--accent); border-radius: 999px; transition: width 260ms ease; }
  .fill.indeterminate { animation: slide 1.5s ease-in-out infinite; }
  @keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(340%); } }
  @media (prefers-reduced-motion: reduce) { .fill { animation: none; transition: none; } }
  :global([data-reduced-motion='true']) .fill { animation: none; transition: none; }
</style>
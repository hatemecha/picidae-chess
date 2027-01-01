<script lang="ts">
  import { t, formatNumber } from '../i18n/index.svelte'
  import { winProbability } from '../domain/analysis'

  /** Who is ahead in the position on the board. The side at the bottom of the board fills from the bottom. */
  let { cp, orientation = 'w', side = 'w' }: { cp: number; orientation?: 'w' | 'b'; side?: 'w' | 'b' } = $props()
  const white = $derived(Math.max(2, Math.min(98, winProbability(cp) * 100)))
  const mine = $derived((side === 'w' ? cp : -cp) / 100)
</script>

<div class={['eval-bar', { flipped: orientation === 'b' }]} role="img" aria-label={t('review.evalBar', { value: (mine > 0 ? '+' : '') + formatNumber(mine, 1) })}>
  <span style="height: {white}%"></span>
</div>

<style>
  .eval-bar {
    width: 14px;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    border: 1px solid var(--board-frame);
    border-radius: var(--radius-xs);
    overflow: hidden;
    background: #3b3833;
  }
  .eval-bar.flipped { justify-content: flex-start; }
  .eval-bar span { display: block; background: #f4efe4; transition: height 180ms ease; }
  @media (prefers-reduced-motion: reduce) { .eval-bar span { transition: none; } }
</style>

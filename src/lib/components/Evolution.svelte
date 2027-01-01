<script lang="ts">
  import { app, getProfile } from '../state.svelte'
  import { t, formatNumber } from '../i18n/index.svelte'
  import { compDomainClass, compTitle } from '../profileText'
  import { shortDate } from '../time'

  const profile = $derived.by(() => {
    void app.gamesVersion
    return getProfile()
  })
  const evo = $derived(profile.evolution)
  const signed = (n: number) => (n > 0 ? '+' : '') + formatNumber(n, 1)

  function stageLine(s: NonNullable<typeof evo>['before']): string {
    const parts = [t('evo.games', { games: s.games, from: shortDate(s.from), to: shortDate(s.to) }), t('evo.severe', { n: formatNumber(s.severePerGame, 1) })]
    if (s.rating) parts.push(t('evo.rating', { rating: s.rating }))
    return parts.join(' · ')
  }
</script>

{#if evo}
  <section class="card evo-card" aria-labelledby="evo-title">
    <h2 id="evo-title">{t('evo.title')}</h2>
    <p class="small">
      {#if evo.detected}
        {t(evo.now.severePerGame < evo.before.severePerGame ? 'evo.detectedBetter' : 'evo.detectedWorse', { date: shortDate(evo.splitAt) })}
      {:else}
        {t('evo.halves')}
      {/if}
    </p>
    <div class="evo-grid">
      <div><h3 class="small subtle">{t('evo.before')}</h3><p class="small num">{stageLine(evo.before)}</p></div>
      <div><h3 class="small subtle">{t('evo.now')}</h3><p class="small num">{stageLine(evo.now)}</p></div>
    </div>
    <p class="small subtle" style="margin-top: 10px;">{t(evo.change.clear ? 'evo.clear' : 'evo.unclear', { low: signed(evo.change.low), high: signed(evo.change.high) })}</p>
    {#each [['fixed', evo.fixed], ['persistent', evo.persistent], ['emerging', evo.emerging]] as [kind, list] (kind)}
      {#if (list as string[]).length}
        <div class="evo-list">
          <h3 class="small">{t('evo.' + kind)}</h3>
          <p class="tiny subtle">{t('evo.' + kind + 'Note')}</p>
          <ul class="concepts small">
            {#each list as string[] as id (id)}
              <li class="concept {compDomainClass(id)}"><span class="dom-dot" aria-hidden="true"></span>{compTitle(id)}</li>
            {/each}
          </ul>
        </div>
      {/if}
    {/each}
    {#if !evo.fixed.length && !evo.persistent.length && !evo.emerging.length}
      <p class="small subtle" style="margin-top: 10px;">{t('evo.noChanges')}</p>
    {/if}
  </section>
{/if}

<style>
  .evo-card h2 { font-size: var(--text-title); margin-bottom: 4px; }
  .evo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 14px; padding: 12px 0; border-block: 1px solid var(--border); }
  .evo-list { margin-top: 14px; }
  .evo-list h3 { font-weight: 640; }
  .concepts { list-style: none; padding: 0; margin: 6px 0 0; display: flex; flex-wrap: wrap; gap: 6px 14px; }
  .concept { display: inline-flex; align-items: center; gap: 6px; }
  @media (max-width: 700px) {
    .evo-grid { grid-template-columns: 1fr; gap: 8px; }
  }
</style>

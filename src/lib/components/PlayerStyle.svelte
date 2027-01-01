<script lang="ts">
  import { app, getProfile, getStyle, openGameError, setView } from '../state.svelte'
  import { t, formatNumber } from '../i18n/index.svelte'
  import { compDomainClass, compTitle, traitText } from '../profileText'
  import CoachReport from './CoachReport.svelte'
  import { shortDate } from '../time'

  const profile = $derived.by(() => {
    void app.gamesVersion
    return getProfile()
  })
  const style = $derived.by(() => {
    void app.gamesVersion
    return getStyle()
  })
  const evo = $derived(profile.evolution)
  const signed = (n: number) => (n > 0 ? '+' : '') + formatNumber(n, 1)

  function stageLine(s: NonNullable<typeof evo>['before']): string {
    const parts = [t('evo.games', { games: s.games, from: shortDate(s.from), to: shortDate(s.to) }), t('evo.severe', { n: formatNumber(s.severePerGame, 1) })]
    if (s.rating) parts.push(t('evo.rating', { rating: s.rating }))
    return parts.join(' · ')
  }
</script>

<section class="card style-card" aria-labelledby="style-title">
  <h2 id="style-title">{t('style.title')}</h2>
  <p class="small subtle">{t('style.basis', { games: style.gamesUsed, timed: style.timedGames })}</p>
  {#if style.traits.length === 0 && style.strengths.length === 0}
    <p class="small" style="margin-top: 12px;">{t(style.gamesUsed >= 8 ? 'style.nothing' : 'style.needMore')}</p>
    {#if style.timedGames === 0}
      <p class="small" style="margin-top: 8px;">{t('style.playAssessment')} <button class="link-btn" type="button" onclick={() => setView('assessment')}>{t('match.title')}</button></p>
    {/if}
  {:else}
    <ul class="traits">
      {#each style.traits as tr (tr.id)}
        <li>
          <div class="row-between trait-head">
            <h3>{t('trait.' + tr.id + '.title')}</h3>
            {#if tr.examples[0]}
              <button class="btn btn-ghost btn-sm" type="button" onclick={() => openGameError(tr.examples[0]!.gameId, tr.examples[0]!.ply)}>{t('progress.seeExample')}</button>
            {/if}
          </div>
          <p class="small">{traitText(tr).evidence}</p>
          <p class="small advice"><strong>{t('style.advice')}</strong> {t('trait.' + tr.id + '.advice')}</p>
          {#if tr.trains.length}
            <p class="tiny subtle">{t('style.trains', { list: tr.trains.map(compTitle).join(', ') })}</p>
          {/if}
          {#if tr.confidence === 'medium'}<p class="tiny subtle">{t('style.medium')}</p>{/if}
        </li>
      {/each}
    </ul>
    {#if style.strengths.length}
      <h3 class="strengths-title">{t('style.strengths')}</h3>
      <ul class="traits">
        {#each style.strengths as tr (tr.id)}
          <li>
            <h3>{t('trait.' + tr.id + '.title')}</h3>
            <p class="small">{traitText(tr).evidence}</p>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
  <p class="tiny subtle" style="margin-top: 14px;">{t('style.honesty')}</p>
</section>

<CoachReport />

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
  .style-card h2, .evo-card h2 { font-size: var(--text-title); margin-bottom: 4px; }
  .traits { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 0; }
  .traits li { padding: 14px 0; border-top: 1px solid var(--border); display: grid; gap: 6px; }
  .traits h3 { font-size: var(--text-lead); font-weight: 640; }
  .trait-head { gap: 10px; }
  .advice strong { font-weight: 640; }
  .strengths-title { margin-top: 18px; font-size: var(--text-label); color: var(--accent); }
  .evo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-top: 14px; padding: 12px 0; border-block: 1px solid var(--border); }
  .evo-list { margin-top: 14px; }
  .evo-list h3 { font-weight: 640; }
  .concepts { list-style: none; padding: 0; margin: 6px 0 0; display: flex; flex-wrap: wrap; gap: 6px 14px; }
  .concept { display: inline-flex; align-items: center; gap: 6px; }
  @media (max-width: 700px) {
    .evo-grid { grid-template-columns: 1fr; gap: 8px; }
  }
</style>
<script lang="ts">
  import { app, getStyle, openGameError, setView } from '../state.svelte'
  import { t } from '../i18n/index.svelte'
  import { compTitle, traitText } from '../profileText'

  const style = $derived.by(() => {
    void app.gamesVersion
    return getStyle()
  })
</script>

<section class="style-card" aria-label={t('style.title')}>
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
              <button class="btn btn-ghost btn-sm" type="button" id={'trait-' + tr.id} onclick={() => openGameError(tr.examples[0]!.gameId, tr.examples[0]!.ply)}>{t('progress.seeExample')}</button>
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

<style>
  .traits { list-style: none; margin: 14px 0 0; padding: 0; display: grid; gap: 0; }
  .traits li { padding: 14px 0; border-top: 1px solid var(--border); display: grid; gap: 6px; }
  .traits h3 { font-size: var(--text-lead); font-weight: 640; }
  .trait-head { gap: 10px; }
  .advice strong { font-weight: 640; }
  .strengths-title { margin-top: 18px; font-size: var(--text-label); color: var(--accent); }
</style>

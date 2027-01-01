<script lang="ts">
  import { app, beginReviewSession, getPatterns, openPattern, patternExercises } from '../state.svelte'
  import { t, tn } from '../i18n/index.svelte'
  import type { Pattern } from '../domain/patterns'
  import Board from './Board.svelte'

  const TOP = 3
  const patterns = $derived.by(() => {
    void app.gamesVersion
    return getPatterns()
  })

  function sample(p: Pattern) {
    const c = p.cases[0]!
    const game = app.learner.games.find((g) => g.id === c.gameId)
    return game?.errors?.find((e) => e.ply === c.ply)
  }
  const arrow = (uci: string, color: 'red' | 'green') => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), color })
</script>

{#snippet item(p: Pattern)}
  {const err = $derived(sample(p))}
  {const ids = $derived(patternExercises(p))}
  <li class="pattern" data-pattern={p.id}>
    {#if err}
      <div class="mini">
        <Board fen={err.fenBefore} orientation={err.side} interactive={false} disabled presentational showCoordinates={false}
          arrows={[arrow(err.playedUci, 'red'), arrow(err.bestUci, 'green')]} />
      </div>
    {/if}
    <div class="stack-sm">
      <h3>{t('pattern.' + p.id + '.title')}</h3>
      <p class="small subtle">{t(p.id === 'repeatedMove' ? 'pattern.seenSame' : 'pattern.seen', { cases: p.cases.length, games: p.games })}</p>
      <p class="small">{t('pattern.' + p.id + '.tip')}</p>
      <div class="row">
        <button class="btn btn-sm" type="button" id={'pattern-' + p.key} onclick={() => openPattern(p)}>{tn('pattern.see', p.cases.length)}</button>
        {#if ids.length && !app.learner.activeSession}
          <button class="btn btn-ghost btn-sm" type="button" onclick={() => beginReviewSession(ids, Date.now(), 'reason.pattern')}>{tn(ids.length === p.cases.length ? 'pattern.trainAll' : 'pattern.train', ids.length)}</button>
        {/if}
      </div>
    </div>
  </li>
{/snippet}

{#if patterns.length}
  <section class="card patterns" aria-labelledby="patterns-title">
    <h2 id="patterns-title">{t('pattern.title')}</h2>
    <p class="small subtle">{t('pattern.note')}</p>
    <ul>
      {#each patterns.slice(0, TOP) as p (p.key)}{@render item(p)}{/each}
    </ul>
    {#if patterns.length > TOP}
      <details>
        <summary class="small">{tn('pattern.more', patterns.length - TOP)}</summary>
        <ul>
          {#each patterns.slice(TOP) as p (p.key)}{@render item(p)}{/each}
        </ul>
      </details>
    {/if}
  </section>
{/if}

<style>
  h2 { font-size: var(--text-title); margin-bottom: 4px; }
  h3 { font-size: var(--text-lead); font-weight: 640; }
  ul { list-style: none; margin: 10px 0 0; padding: 0; }
  .pattern {
    display: grid;
    grid-template-columns: 148px minmax(0, 1fr);
    gap: 18px;
    align-items: center;
    padding: 16px 0;
    border-top: 1px solid var(--border);
  }
  details { border-top: 1px solid var(--border); padding-top: 12px; }
  summary { cursor: pointer; font-weight: 600; }
  @media (max-width: 640px) {
    .pattern { grid-template-columns: 104px minmax(0, 1fr); gap: 14px; align-items: start; }
  }
</style>

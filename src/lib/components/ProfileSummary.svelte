<script lang="ts">
  import Board from './Board.svelte'
  import MoveText from './MoveText.svelte'
  import { app, getProfile, openGameError, setView } from '../state.svelte'
  import { t } from '../i18n/index.svelte'
  import { compDomainClass, compTitle, insightText, needEvidenceText } from '../profileText'
  import { MIN_GAMES_FOR_NEEDS } from '../domain/profile'
  import { describeConsequence } from '../domain/feedback'
  import { moveRef, pushRef, TONE_ARROW, type MoveRef } from '../domain/moves'

  const profile = $derived(getProfile())
  const top = $derived(profile.needs[0] ?? null)
  const others = $derived(profile.needs.slice(1, 3))
  const insights = $derived(profile.insights.filter((i) => i.key !== 'insight.topNeed').slice(0, 2))

  // One real position from the learner's games that shows the top need.
  const example = $derived.by(() => {
    if (!top) return null
    for (const ex of top.examples) {
      const game = app.learner.games.find((g) => g.id === ex.gameId)
      const err = game?.errors?.find((e) => e.ply === ex.ply)
      if (!game || !err) continue
      const moves: MoveRef[] = []
      const consequence = describeConsequence(err.fenBefore, err.playedUci, err.themeHints, moves)
      let text = consequence ? (app.learner.settings.lang === 'en' ? consequence.en : consequence.es) : ''
      if (!consequence) {
        const played = moveRef(err.fenBefore, err.playedUci, 'mine')
        if (!played) continue
        text = t('games.error.playedMove', { move: pushRef(moves, played) })
      }
      const opponent = game.learnerSide === 'w' ? game.black : game.white
      // The sentence follows "Against X, move 3:", so it continues in lower case.
      text = text.charAt(0).toLowerCase() + text.slice(1)
      return { game, err, moves, text, where: t('profile.exampleWhere', { opponent, move: err.moveNumber }) }
    }
    return null
  })

  let hoverMove = $state<MoveRef | null>(null)
  const boardFen = $derived(hoverMove ? hoverMove.fenBefore : (example?.err.fenBefore ?? ''))
  const boardArrows = $derived.by(() => {
    if (hoverMove) return [{ from: hoverMove.uci.slice(0, 2), to: hoverMove.uci.slice(2, 4), color: TONE_ARROW[hoverMove.tone] }]
    if (!example) return []
    return [{ from: example.err.playedUci.slice(0, 2), to: example.err.playedUci.slice(2, 4), color: 'red' as const }]
  })
</script>

{#if profile.gamesAnalyzed > 0}
  <section class="card profile-card" aria-labelledby="profile-title">
    <div class="row-between head">
      <h2 id="profile-title" class="card-title">{t('profile.title')}</h2>
      <button class="btn btn-ghost btn-sm" type="button" onclick={() => setView('progress')}>{t('profile.seeAll')}</button>
    </div>
    <p class="small subtle">
      {t('profile.basis', { games: profile.gamesAnalyzed })}{#if profile.rating}{' · ' + t('profile.rating', { rating: profile.rating.raw, source: profile.rating.source === 'chess.com' ? 'Chess.com' : 'Lichess', speed: t('speed.' + profile.rating.speed) })}{/if}
    </p>
    {#if profile.gamesAnalyzed < MIN_GAMES_FOR_NEEDS}
      <p class="small" style="margin-top: 10px;">{t('profile.needMore', { min: MIN_GAMES_FOR_NEEDS })}</p>
    {:else if !top}
      <p class="small" style="margin-top: 10px;">{t('profile.noNeeds')}</p>
    {:else}
      <div class="top">
        <p class="need-name {compDomainClass(top.competencyId)}"><span class="dom-dot" aria-hidden="true"></span>{compTitle(top.competencyId)}</p>
        <p class="small subtle">{needEvidenceText(top, profile.gamesAnalyzed)}{top.confidence === 'low' ? ' · ' + t('profile.fewData') : ''}</p>
      </div>
      {#if example}
        <div class={['example-board', { previewing: !!hoverMove }]}>
          <Board fen={boardFen} orientation={example.game.learnerSide ?? 'w'} interactive={false} disabled presentational arrows={boardArrows} showCoordinates={false} />
        </div>
        <p class="small example-text">
          <span class="subtle">{example.where}</span>
          <MoveText text={example.text} moves={example.moves} onPreview={(m) => (hoverMove = m)} onPin={(m) => (hoverMove = hoverMove === m ? null : m)} pinned={hoverMove} />
        </p>
        <button class="btn btn-sm" type="button" onclick={() => openGameError(example.game.id, example.err.ply)}>{t('profile.openExample')}</button>
      {/if}
      {#if others.length > 0}
        <div class="others">
          <p class="tiny subtle">{t('profile.alsoLabel')}</p>
          <ul>
            {#each others as need (need.competencyId)}
              <li class="small"><span class="need-inline {compDomainClass(need.competencyId)}"><span class="dom-dot" aria-hidden="true"></span>{compTitle(need.competencyId)}</span> <span class="subtle tiny">{needEvidenceText(need, profile.gamesAnalyzed)}</span></li>
            {/each}
          </ul>
        </div>
      {/if}
      {#if insights.length > 0}
        <ul class="insights small">
          {#each insights as ins (ins.key)}
            <li>{insightText(ins)}</li>
          {/each}
        </ul>
      {/if}
    {/if}
  </section>
{/if}

<style>
  .profile-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .head {
    flex-wrap: nowrap;
    align-items: baseline;
  }
  .head .card-title {
    margin: 0;
  }
  .head .btn {
    flex: none;
    margin-right: -8px;
  }
  .top {
    margin-top: 12px;
  }
  .need-name {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 640;
    font-size: var(--text-lead);
    margin: 2px 0;
  }
  .need-inline {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-weight: 560;
  }
  .example-board {
    max-width: 260px;
    margin-top: 10px;
    border-radius: var(--radius-sm);
    outline: 3px solid transparent;
    outline-offset: 2px;
  }
  .example-board.previewing {
    outline-color: var(--info);
  }
  .example-text {
    margin: 8px 0 8px;
    line-height: 1.7;
  }
  .example-text .subtle {
    margin-right: 4px;
  }
  .profile-card > .btn {
    align-self: flex-start;
  }
  .others {
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--border);
  }
  .others ul {
    list-style: none;
    margin: 4px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .insights {
    margin: 14px 0 0;
    padding: 12px 0 0 18px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
</style>
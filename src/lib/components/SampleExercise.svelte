<script lang="ts">
  import Board from './Board.svelte'
  import MoveText from './MoveText.svelte'
  import { t } from '../i18n/index.svelte'
  import { app } from '../state.svelte'
  import { applyUci, gameStatus } from '../domain/chessTools'
  import { moveRef, type MoveRef } from '../domain/moves'

  // Scholar's mate, one move from the end: shows what an exercise looks like before the learner shares anything.
  const START = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4'

  let fen = $state(START)
  let phase = $state<'asking' | 'wrong' | 'solved'>('asking')
  let played = $state<MoveRef | null>(null)
  let lastMove = $state<{ from: string; to: string } | null>(null)

  function onMove(uci: string) {
    if (phase === 'solved') return
    const applied = applyUci(START, uci)
    if (!applied) return
    if (gameStatus(applied.fen) === 'checkmate') {
      played = moveRef(START, uci, 'best')
      fen = applied.fen
      lastMove = { from: uci.slice(0, 2), to: uci.slice(2, 4) }
      phase = 'solved'
    } else {
      phase = 'wrong'
    }
  }

  function reset() {
    fen = START
    phase = 'asking'
    played = null
    lastMove = null
  }
</script>

<section class="sample" aria-labelledby="sample-title">
  <div class="row-between"><h2 id="sample-title">{t('sample.title')}</h2>
    <span class="small subtle">{t('session.turn.w')}</span>
  </div>
  <div class="board-slot">
    <Board {fen} marks={phase === 'wrong' ? ['h5'] : []} interactive={phase !== 'solved'} {lastMove} {onMove} showCoordinates={app.learner.settings.showCoordinates} />
  </div>
  <p class="line" role="status">
    {#if phase === 'solved' && played}
      <MoveText text={t('sample.right', { move: '{m0}' })} moves={[played]} plain />
    {:else if phase === 'wrong'}
      {t('sample.wrong')}
    {:else}
      {t('sample.prompt')}
    {/if}
  </p>
  {#if phase === 'solved'}
    <p class="small subtle">{t('sample.explain')}</p>
  {/if}
  <div class="foot">
    <span class="tiny subtle">{t('sample.note')}</span>
    {#if phase !== 'asking'}
      <button class="btn btn-ghost btn-sm" type="button" onclick={reset}>{t('sample.again')}</button>
    {/if}
  </div>
</section>

<style>
  .sample {
    display: grid;
    gap: 13px;
    padding-top: 4px;
  }
  .board-slot {
    width: 100%;
  }
  h2 { font-size: var(--text-lead); }
  .line {
    font-weight: 560;
  }
  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
</style>

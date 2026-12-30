<script lang="ts">
  import { Chess } from 'chess.js'
  import { onDestroy, onMount } from 'svelte'
  import Board from '../components/Board.svelte'
  import AssessmentReview from '../components/AssessmentReview.svelte'
  import { app, persistNow, setView, storeAnalyzedGame } from '../state.svelte'
  import { t } from '../i18n/index.svelte'
  import { analyzePgn } from '../domain/analysis'
  import { moveRef, moveWords } from '../domain/moves'
  import { eloToSkill, ensureEngine, lazyProvider } from '../engine/client'
  import { playMoveSound } from '../sound'
  import { relativeTime } from '../time'

  const chess = new Chess()
  const draft = $derived(app.learner.assessment)
  const controller = new AbortController()
  let fen = $state(chess.fen())
  let lastMove = $state<{ from: string; to: string } | null>(null)
  let opponentMove = $state<string | null>(null)
  let busy = $state<'reply' | 'analysis' | null>(null)
  let error = $state(false)
  let done = $state(0)
  let total = $state(0)
  let over = $state(false)
  let confirmFinish = $state(false)
  let since: number | null = null
  let elapsed = 0

  const reviewGame = $derived(app.assessmentReview ? app.learner.games.find((g) => g.id === app.assessmentReview) ?? null : null)
  const lastAssessment = $derived(
    [...app.learner.games].filter((g) => g.source === 'assessment' && g.analyzedAt).sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0))[0] ?? null
  )
  const myMoves = $derived(draft?.seconds.length ?? 0)

  function visibility() {
    const now = performance.now()
    if (since !== null) elapsed += now - since
    since = !document.hidden && !busy && !over && draft?.side === chess.turn() ? now : null
  }

  function describeLast() {
    const history = chess.history({ verbose: true })
    const last = history.at(-1)
    lastMove = last ?? null
    if (!last || !draft || last.color === draft.side) {
      opponentMove = null
      return
    }
    const ref = moveRef(last.before, last.from + last.to + (last.promotion ?? ''), 'reply')
    opponentMove = ref ? moveWords(ref, app.learner.settings.lang) : null
  }

  onMount(() => {
    if (!draft) return
    if (draft.pgn) chess.loadPgn(draft.pgn)
    elapsed = draft.pendingMs ?? 0
    fen = chess.fen()
    describeLast()
    over = chess.isGameOver()
    if (over) void analyze()
    else if (chess.turn() !== draft.side) void reply()
    else visibility()
  })
  function saveTime() {
    visibility()
    if (draft?.pgn && chess.turn() === draft.side && !over) {
      draft.pendingMs = elapsed
      void persistNow()
    }
  }
  onDestroy(() => {
    controller.abort()
    saveTime()
  })

  function start(side: 'w' | 'b') {
    app.assessmentReview = null
    chess.reset()
    fen = chess.fen()
    lastMove = null
    opponentMove = null
    over = false
    app.learner.assessment = { side, pgn: '', seconds: [], startedAt: Date.now() }
    chess.setHeader('White', side === 'w' ? 'Player' : 'Stockfish')
    chess.setHeader('Black', side === 'b' ? 'Player' : 'Stockfish')
    chess.setHeader('Event', 'Picidae ' + draft!.startedAt)
    if (side === 'b') void reply()
    else visibility()
  }

  function play(uci: string) {
    chess.move(uci)
    fen = chess.fen()
    describeLast()
    over = chess.isGameOver()
    if (over) chess.setHeader('Result', chess.isCheckmate() ? chess.turn() === 'b' ? '1-0' : '0-1' : '1/2-1/2')
    draft!.pgn = chess.pgn()
    void persistNow()
    playMoveSound(app.learner.settings.sound)
  }

  function onMove(uci: string) {
    if (!draft || busy || over || chess.turn() !== draft.side) return
    confirmFinish = false
    visibility()
    draft.seconds.push(Math.round(elapsed / 100) / 10)
    since = null
    elapsed = 0
    draft.pendingMs = 0
    play(uci)
    if (over) void analyze()
    else void reply()
  }

  async function reply() {
    busy = 'reply'
    error = false
    try {
      const engine = await ensureEngine()
      if (!engine) throw new Error()
      const result = await engine.move(fen, {
        skillLevel: eloToSkill(app.learner.placement?.rating ?? 1100), movetimeMs: 400, signal: controller.signal
      })
      if (controller.signal.aborted) return
      if (!result.bestMove) throw new Error()
      play(result.bestMove)
    } catch {
      error = true
    } finally {
      busy = null
    }
    if (over) void analyze()
    else visibility()
  }

  async function analyze() {
    if (!draft || busy || !draft.seconds.length) return
    confirmFinish = false
    busy = 'analysis'
    visibility()
    error = false
    try {
      const result = await analyzePgn(draft.pgn, {
        source: 'assessment', sourceId: String(draft.startedAt), learnerSide: draft.side,
        provider: lazyProvider(), depth: app.learner.settings.engineDepth, signal: controller.signal,
        onProgress: (d, n) => { done = d; total = n }
      })
      if (controller.signal.aborted) return
      const sourceId = String(draft.startedAt)
      result.game.moveSeconds = [...draft.seconds]
      result.game.playedAt = draft.startedAt
      storeAnalyzedGame(result, draft.side)
      app.assessmentReview = app.learner.games.find((g) => g.source === 'assessment' && g.sourceId === sourceId)?.id ?? result.game.id
      app.learner.assessment = undefined
      busy = null
      void persistNow()
    } catch {
      error = true
      busy = null
      visibility()
    }
  }

  function pause() {
    saveTime()
    setView('train')
  }

  function newGame() {
    app.assessmentReview = null
  }
</script>

<svelte:document onvisibilitychange={saveTime} />

<div class={['page-head', { 'match-head': !!draft }]}>
  <h1>{t('match.title')}</h1>
</div>

{#if reviewGame && !draft}
  {#key reviewGame.id}
    <AssessmentReview game={reviewGame} onNewGame={newGame} />
  {/key}
{:else}
  <div class="match">
    <Board {fen} {lastMove} orientation={draft?.side ?? 'w'} {onMove}
      disabled={!draft || busy !== null || over || chess.turn() !== draft.side}
      showCoordinates={app.learner.settings.showCoordinates} />
    <section class="stack">
      {#if !draft}
        <p>{t('match.intro')}</p>
        <p class="small subtle">{t('match.introLong')}</p>
        <div class="row">
          <button class="btn btn-primary" onclick={() => start('w')}>{t('match.playWhite')}</button>
          <button class="btn" onclick={() => start('b')}>{t('match.playBlack')}</button>
        </div>
        {#if lastAssessment}
          <p class="small subtle">
            {t('match.lastPlayed', { when: relativeTime(lastAssessment.playedAt ?? lastAssessment.importedAt) })}
            <button class="link-btn" type="button" onclick={() => (app.assessmentReview = lastAssessment.id)}>{t('match.reviewLast')}</button>
          </p>
        {/if}
        <div><button class="btn btn-ghost" onclick={() => setView('train')}>{t('common.back')}</button></div>
      {:else if busy === 'analysis'}
        <p role="status" class="lead">{t('match.analyzing')}</p>
        <progress max={total || 1} value={done} aria-label={t('match.analyzing')}></progress>
        <p class="small subtle">{t('match.analyzingNote')}</p>
      {:else}
        <p role="status" class="lead">
          {#if busy === 'reply'}{t('session.opponentTurn')}
          {:else if !over && chess.turn() === draft.side}{t('match.yourMove')}{/if}
        </p>
        {#if opponentMove && busy !== 'reply'}
          <p class="small"><span class="subtle">{t('match.opponentPlayed')}</span> {opponentMove}</p>
        {/if}
        <p class="small subtle num">{t('match.moveCount', { n: myMoves })}</p>
        {#if error}
          <p role="alert">{t('match.error')}</p>
          {#if chess.turn() !== draft.side && !over}<button class="btn" onclick={reply}>{t('match.retry')}</button>{/if}
          {#if over}<button class="btn" onclick={analyze}>{t('match.retryAnalysis')}</button>{/if}
        {/if}
        <div class="game-actions">
          <button class="btn btn-ghost btn-sm" type="button" onclick={pause}>{t('match.pause')}</button>
          {#if myMoves > 0 && !confirmFinish}
            <button class="btn btn-ghost btn-sm" type="button" onclick={() => (confirmFinish = true)}>{t('match.finishEarly')}</button>
          {/if}
        </div>
        {#if confirmFinish}
          <div class="confirm" role="alert">
            <p class="small">{t('match.finishConfirm')}</p>
            <div class="row">
              <button class="btn btn-sm" type="button" onclick={analyze}>{t('match.finishYes')}</button>
              <button class="btn btn-primary btn-sm" type="button" {@attach (n: HTMLElement) => n.focus()} onclick={() => (confirmFinish = false)}>{t('match.keepPlaying')}</button>
            </div>
          </div>
        {/if}
      {/if}
    </section>
  </div>
{/if}

<style>
  .match { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 24px; align-items: start; }
  .lead { font-size: var(--text-lead); font-weight: 640; min-height: 1.4em; }
  .game-actions { display: flex; gap: 8px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--border); }
  .confirm { display: grid; gap: 8px; }
  progress { width: 100%; height: 8px; accent-color: var(--accent); }
  @media (max-width: 900px) {
    .match { grid-template-columns: 1fr; gap: 16px; }
  }
</style>

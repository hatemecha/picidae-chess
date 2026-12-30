<script lang="ts">
  import { Chess } from 'chess.js'
  import { onDestroy, onMount } from 'svelte'
  import Board from '../components/Board.svelte'
  import { app, openGameError, persistNow, setView, storeAnalyzedGame } from '../state.svelte'
  import { t } from '../i18n/index.svelte'
  import { analyzePgn } from '../domain/analysis'
  import { eloToSkill, ensureEngine, lazyProvider } from '../engine/client'
  import { playMoveSound } from '../sound'

  const chess = new Chess()
  const draft = $derived(app.learner.assessment)
  const controller = new AbortController()
  let fen = $state(chess.fen())
  let lastMove = $state<{ from: string; to: string } | null>(null)
  let busy = $state<'reply' | 'analysis' | null>(null)
  let error = $state(false)
  let progress = $state('')
  let over = $state(false)
  let since: number | null = null
  let elapsed = 0

  function visibility() {
    const now = performance.now()
    if (since !== null) elapsed += now - since
    since = !document.hidden && !busy && !over && draft?.side === chess.turn() ? now : null
  }

  onMount(() => {
    if (!draft) return
    if (draft.pgn) chess.loadPgn(draft.pgn)
    elapsed = draft.pendingMs ?? 0
    fen = chess.fen()
    lastMove = chess.history({ verbose: true }).at(-1) ?? null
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
    app.learner.assessment = { side, pgn: '', seconds: [], startedAt: Date.now() }
    chess.setHeader('White', side === 'w' ? 'Player' : 'Stockfish')
    chess.setHeader('Black', side === 'b' ? 'Player' : 'Stockfish')
    chess.setHeader('Event', 'Picidae ' + draft!.startedAt)
    if (side === 'b') void reply()
    else visibility()
  }

  function play(uci: string) {
    const move = chess.move(uci)
    lastMove = { from: move.from, to: move.to }
    fen = chess.fen()
    over = chess.isGameOver()
    if (over) chess.setHeader('Result', chess.isCheckmate() ? chess.turn() === 'b' ? '1-0' : '0-1' : '1/2-1/2')
    draft!.pgn = chess.pgn()
    void persistNow()
    playMoveSound(app.learner.settings.sound)
  }

  function onMove(uci: string) {
    if (!draft || busy || over || chess.turn() !== draft.side) return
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
    busy = 'analysis'
    visibility()
    error = false
    try {
      const result = await analyzePgn(draft.pgn, {
        source: 'assessment', sourceId: String(draft.startedAt), learnerSide: draft.side,
        provider: lazyProvider(), depth: app.learner.settings.engineDepth, signal: controller.signal,
        onProgress: (done, total) => progress = done + ' / ' + total
      })
      if (controller.signal.aborted) return
      result.game.moveSeconds = [...draft.seconds]
      result.game.playedAt = draft.startedAt
      storeAnalyzedGame(result, draft.side)
      app.learner.assessment = undefined
      void persistNow()
      const worst = [...result.errors].sort((a, b) => b.cpLoss - a.cpLoss)[0]
      openGameError(result.game.id, worst?.ply ?? (result.game.learnerSide === 'b' ? 1 : 0))
    } catch {
      error = true
      busy = null
      visibility()
    }
  }
</script>

<svelte:document onvisibilitychange={saveTime} />

<div class="page-head"><h1>{t('match.title')}</h1></div>
<div class="match">
  <Board {fen} {lastMove} orientation={draft?.side ?? 'w'} {onMove}
    disabled={!draft || busy !== null || over || chess.turn() !== draft.side}
    showCoordinates={app.learner.settings.showCoordinates} />
  <section class="stack">
    {#if !draft}
      <p>{t('match.intro')}</p>
      <div class="row">
        <button class="btn btn-primary" onclick={() => start('w')}>{t('games.sideWhite')}</button>
        <button class="btn" onclick={() => start('b')}>{t('games.sideBlack')}</button>
      </div>
    {:else}
      <p role="status" class="lead">
        {#if busy === 'analysis'}{t('match.analyzing')} {progress}
        {:else if busy === 'reply'}{t('session.opponentTurn')}
        {:else if !over && chess.turn() === draft.side}{t('session.turn.' + draft.side)} · {t('match.move', { n: draft.seconds.length + 1 })}{/if}
      </p>
      {#if error}
        <p role="alert">{t('match.error')}</p>
        {#if chess.turn() !== draft.side && !over}<button class="btn" onclick={reply}>{t('match.retry')}</button>{/if}
      {/if}
      {#if !busy && draft.seconds.length}
        <p class="small subtle">{t('match.stopNote')}</p>
        <div><button class="btn btn-primary" onclick={analyze}>{t('match.analyze')}</button></div>
      {/if}
    {/if}
    <div><button class="btn btn-ghost" onclick={() => { if (!draft?.pgn) app.learner.assessment = undefined; setView('train') }}>{t(draft?.pgn ? 'session.exitConfirm' : 'common.cancel')}</button></div>
  </section>
</div>

<style>
  .match { display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: 24px; align-items: start; }
  .lead { font-size: var(--text-lead); font-weight: 640; }
  @media (max-width: 900px) {
    .match { grid-template-columns: 1fr; gap: 16px; }
  }
</style>

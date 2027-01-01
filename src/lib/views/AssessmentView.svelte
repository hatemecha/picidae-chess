<script lang="ts">
  import { asset } from '../asset'
  import { searchReach } from '../engine/reachSearch'
  import { Chess } from 'chess.js'
  import { onDestroy, onMount } from 'svelte'
  import Board from '../components/Board.svelte'
  import AssessmentReview from '../components/AssessmentReview.svelte'
  import FullscreenToggle from '../components/FullscreenToggle.svelte'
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
  let sanMoves = $state<string[]>([])
  let moveList = $state<HTMLOListElement | null>(null)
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

  // Captured material, read from the position (promotions can make a side "capture" less than zero).
  const START = { p: 8, n: 2, b: 2, r: 2, q: 1 } as const
  const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9 } as const
  const ORDER = ['q', 'r', 'b', 'n', 'p'] as const
  const material = $derived.by(() => {
    const board = fen.split(' ')[0] ?? ''
    const count = (ch: string) => [...board].filter((c) => c === ch).length
    const missing = (color: 'w' | 'b') =>
      ORDER.flatMap((p) => Array(Math.max(0, START[p] - count(color === 'w' ? p.toUpperCase() : p))).fill(p) as string[])
    const points = (color: 'w' | 'b') => ORDER.reduce((s, p) => s + VALUE[p] * count(color === 'w' ? p.toUpperCase() : p), 0)
    return { takenByWhite: missing('b'), takenByBlack: missing('w'), diff: points('w') - points('b') }
  })
  const movePairs = $derived(Array.from({ length: Math.ceil(sanMoves.length / 2) }, (_, i) => ({ n: i + 1, w: sanMoves[i * 2]!, b: sanMoves[i * 2 + 1] })))
  const level = $derived(app.learner.placement?.rating ?? 1100)

  function visibility() {
    const now = performance.now()
    if (since !== null) elapsed += now - since
    since = !document.hidden && !busy && !over && draft?.side === chess.turn() ? now : null
  }

  function describeLast() {
    const history = chess.history({ verbose: true })
    const last = history.at(-1)
    lastMove = last ?? null
    sanMoves = history.map((m) => m.san)
    queueMicrotask(() => moveList?.scrollTo({ top: moveList.scrollHeight, behavior: 'smooth' }))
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
        provider: lazyProvider('play'), depth: app.learner.settings.engineDepth, signal: controller.signal,
        onProgress: (d, n) => { done = d; total = n }
      })
      // Measured before saving, so the questions of the review do not change under the learner.
      for (const err of result.errors.filter((e) => e.side === draft.side)) err.reach = await searchReach(err, lazyProvider('play'), controller.signal)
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
  <div class={['match', { playing: !!draft }]}>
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
        {const me = $derived(draft.side)}
        {const them = $derived(me === 'w' ? 'b' : 'w')}
        {#snippet player(color: 'w' | 'b', name: string, detail: string)}
          {const taken = $derived(color === 'w' ? material.takenByWhite : material.takenByBlack)}
          {const ahead = $derived(color === 'w' ? material.diff : -material.diff)}
          <div class={['player', { turn: !over && chess.turn() === color }]}>
            <span class="player-dot {color}" aria-hidden="true"></span>
            <span class="player-name">{name}<span class="tiny subtle player-detail">{detail}</span></span>
            <span class="taken" aria-label={t('match.captured', { n: taken.length })}>
              {#each taken as p, i (p + i)}<img src={asset(`pieces/classic/${color === 'w' ? 'b' : 'w'}${p.toUpperCase()}.svg`)} alt="" />{/each}
              {#if ahead > 0}<span class="tiny subtle num">+{ahead}</span>{/if}
            </span>
          </div>
        {/snippet}
        {@render player(them, 'Stockfish', t('match.level', { elo: level }))}
        <div class="status-box">
          {#key (busy ?? '') + (chess.turn()) + (over ? 'o' : '')}
            <p role="status" class="lead fade-in">
              {#if busy === 'reply'}{t('match.thinking')}<span class="thinking" aria-hidden="true"><i></i><i></i><i></i></span>
              {:else if !over && chess.turn() === draft.side}{t('match.yourMove')}{/if}
            </p>
          {/key}
          {#if opponentMove && busy !== 'reply'}
            <p class="small fade-in"><span class="subtle">{t('match.opponentPlayed')}</span> {opponentMove}</p>
          {/if}
        </div>
        {#if movePairs.length}
          <ol class="moves num small" bind:this={moveList} aria-label={t('match.movesLabel')}>
            {#each movePairs as m (m.n)}
              <li>
                <span class="move-n subtle">{m.n}.</span>
                <span class={['san', { last: !m.b && m.n === movePairs.length }]}>{m.w}</span>
                {#if m.b}<span class={['san', { last: m.n === movePairs.length }]}>{m.b}</span>{/if}
              </li>
            {/each}
          </ol>
        {/if}
        {@render player(me, t('match.you'), t(me === 'w' ? 'match.asWhite' : 'match.asBlack'))}
        {#if error}
          <p role="alert">{t('match.error')}</p>
          {#if chess.turn() !== draft.side && !over}<button class="btn" onclick={reply}>{t('match.retry')}</button>{/if}
          {#if over}<button class="btn" onclick={analyze}>{t('match.retryAnalysis')}</button>{/if}
        {/if}
        <div class="game-actions">
          <FullscreenToggle />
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
  .lead { font-size: var(--text-lead); font-weight: 640; min-height: 1.4em; display: flex; align-items: center; gap: 10px; }
  .player { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); transition: border-color 200ms ease, background-color 200ms ease; }
  .player.turn { border-color: color-mix(in srgb, var(--accent) 70%, var(--border)); }
  .player-dot { width: 12px; height: 12px; border-radius: 50%; border: 1px solid var(--border); }
  .player-dot.w { background: #f2efe6; }
  .player-dot.b { background: #1b1f22; border-color: var(--muted); }
  .player-detail { margin-left: 8px; font-weight: 500; }
  .player-name { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .taken { display: inline-flex; align-items: center; min-height: 20px; }
  .taken img { width: 18px; height: 18px; margin-left: -5px; }
  .taken img:first-child { margin-left: 0; }
  .taken .num { margin-left: 6px; }
  .status-box { display: grid; gap: 4px; min-height: 4.2em; align-content: start; }
  .thinking { display: inline-flex; gap: 4px; }
  .thinking i { width: 6px; height: 6px; border-radius: 50%; background: var(--muted); animation: think 1.1s ease-in-out infinite; }
  .thinking i:nth-child(2) { animation-delay: 0.15s; }
  .thinking i:nth-child(3) { animation-delay: 0.3s; }
  @keyframes think { 0%, 80%, 100% { opacity: 0.25; transform: translateY(0); } 40% { opacity: 1; transform: translateY(-3px); } }
  .moves { list-style: none; margin: 0; padding: 8px 10px; max-height: 168px; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 2px 8px; border: 1px solid var(--border); border-radius: var(--radius-sm); scrollbar-width: thin; }
  .moves li { display: grid; grid-template-columns: 2.2em 1fr 1fr; gap: 4px; align-items: baseline; }
  .san { padding: 1px 4px; border-radius: 4px; }
  .san.last { background: var(--accent-soft); color: var(--text); animation: settle-in 220ms ease-out; }
  @keyframes settle-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
  /* Full screen: the board takes the height, the panel stays beside it. */
  :global(:root:fullscreen) .match.playing { --fs-board: min(calc(100dvh - 56px), calc(100vw - 460px), 1040px); grid-template-columns: var(--fs-board) 360px; justify-content: center; align-items: center; column-gap: 40px; min-height: calc(100dvh - 48px); }
  :global(:root:fullscreen) .match.playing :global(.board-wrap) { max-width: none; width: var(--fs-board); }
  .game-actions { display: flex; gap: 8px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--border); }
  .confirm { display: grid; gap: 8px; }
  progress { width: 100%; height: 8px; accent-color: var(--accent); }
  @media (max-width: 900px) {
    .match { grid-template-columns: 1fr; gap: 16px; }
    :global(:root:fullscreen) .match.playing { --fs-board: min(calc(100vw - 32px), calc(100dvh - 300px)); grid-template-columns: 1fr; align-items: start; min-height: 0; }
    .moves { max-height: 96px; }
  }
</style>

<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { Chess, type Move } from 'chess.js'
  import Board from '../components/Board.svelte'
  import EvalBar from '../components/EvalBar.svelte'
  import EvalGraph from '../components/EvalGraph.svelte'
  import MoveText from '../components/MoveText.svelte'
  import { app, beginReviewSession, closeReview, deleteGame, setGameSide, setView, stepReviewQueue, storeAnalyzedGame } from '../state.svelte'
  import { sync } from '../sync.svelte'
  import { t, pick, formatNumber } from '../i18n/index.svelte'
  import { analyzePgn, winProbability } from '../domain/analysis'
  import { moveToUci } from '../domain/chessTools'
  import { describeConsequence } from '../domain/feedback'
  import { figurineRest, lineRefs, moveNumberLabel, moveRef, moveWords, pushRef, TONE_ARROW, type MoveRef } from '../domain/moves'
  import { reachOf } from '../domain/reach'
  import type { AnalyzedError, GameRecord } from '../domain/types'
  import { lazyProvider } from '../engine/client'
  import { pieceSrc } from '../pieces'
  import { compTitle } from '../profileText'
  import { shortDate } from '../time'

  const target = $derived(app.review)
  const game = $derived(app.learner.games.find((g) => g.id === target?.gameId))
  const side = $derived(game?.learnerSide ?? 'w')
  const lang = $derived(app.learner.settings.lang)
  const moves = $derived.by((): Move[] => {
    const c = new Chess()
    try {
      if (game) c.loadPgn(game.pgn)
    } catch {
      return []
    }
    return c.history({ verbose: true })
  })
  const errors = $derived((game?.errors ?? []).filter((e) => !game?.learnerSide || e.side === game.learnerSide))
  const errorAt = $derived(new Map(errors.map((e) => [e.ply, e])))

  /** Ply on the board; -1 is the starting position. */
  let index = $state(0)
  /** Only in a mistake: what happened after the move, or what the best line was. */
  let mode = $state<'what' | 'best'>('what')
  let flipped = $state(false)
  let hoverMove = $state<MoveRef | null>(null)
  let pinnedMove = $state<MoveRef | null>(null)
  let listEl = $state<HTMLOListElement | null>(null)
  let confirmDelete = $state(false)
  let copied = $state<'ok' | 'error' | null>(null)
  let notice = $state<{ kind: 'ok' | 'error'; text: string } | null>(null)
  let controller = $state<AbortController | null>(null)

  // A new target (another game, or the next position of a pattern) starts at its move.
  let shownTarget = ''
  $effect.pre(() => {
    const key = target ? target.gameId + '|' + (target.ply ?? '') + '|' + (target.queue?.index ?? '') : ''
    if (!game || key === shownTarget) return
    shownTarget = key
    controller?.abort()
    notice = null
    copied = null
    confirmDelete = false
    go(target?.ply ?? errors[0]?.ply ?? (side === 'b' ? 1 : 0))
  })
  onDestroy(() => controller?.abort())

  const err = $derived(errorAt.get(index))
  const move = $derived(moves[index])
  const played = $derived(move ? moveRef(move.before, moveToUci(move), move.color === side ? 'mine' : 'reply') : null)
  const best = $derived(move && game?.bestMoves?.[index] ? moveRef(move.before, game.bestMoves[index]!, 'best') : null)
  const shown = $derived(hoverMove ?? pinnedMove)
  const text = $derived(err ? errorText(err) : null)
  const reply = $derived(text?.moves.find((m) => m.tone === 'reply') ?? null)
  const reach = $derived(err ? reachOf(err, app.learner.placement?.rating) : 'unknown')
  const arrow = (m: MoveRef) => ({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), color: TONE_ARROW[m.tone] })

  const view = $derived.by(() => {
    if (shown) return { fen: shown.fenBefore, arrows: [arrow(shown)], lastMove: null }
    if (!move) return { fen: moves[0]?.before ?? new Chess().fen(), arrows: [], lastMove: null }
    if (err && mode === 'best') return { fen: err.fenBefore, arrows: text?.line[0] ? [arrow(text.line[0])] : best ? [arrow(best)] : [], lastMove: null }
    if (err) return { fen: move.after, arrows: [...(played ? [arrow(played)] : []), ...(reply ? [arrow(reply)] : [])], lastMove: move }
    return { fen: move.after, arrows: [], lastMove: move }
  })
  const evals = $derived(game?.evalSeries)
  const boardEval = $derived(evals?.[err && mode === 'best' ? index : index + 1])
  const mineEval = (ply: number) => ((evals?.[ply] ?? 0) * (side === 'w' ? 1 : -1)) / 100
  const signed = (v: number) => (v > 0 ? '+' : '') + formatNumber(v, 1)
  /** The opponent gave something away: at least ten points of win probability. */
  const rivalSlip = $derived.by(() => {
    if (!move || !evals || move.color === side || evals[index + 1] === undefined) return false
    const p = (ply: number) => winProbability(mineEval(ply) * 100)
    return p(index + 1) - p(index) >= 0.1
  })
  const seconds = $derived.by(() => {
    if (!game || !move) return undefined
    if (game.moveSeconds) return move.color === side ? game.moveSeconds[Math.floor(index / 2)] : undefined
    const prev = index >= 2 ? game.clockSeries?.[index - 2] : game.clockInitialSec
    const left = game.clockSeries?.[index]
    if (prev === undefined || left === undefined) return undefined
    return Math.max(0, prev - left + (index >= 2 ? (game.clockIncrementSec ?? 0) : 0))
  })

  function errorText(e: AnalyzedError): { lines: string[]; moves: MoveRef[]; line: MoveRef[] } {
    const refs: MoveRef[] = []
    const lines: string[] = []
    const consequence = describeConsequence(e.fenBefore, e.playedUci, e.themeHints, refs)
    if (consequence) lines.push(pick(consequence))
    else {
      const mine = moveRef(e.fenBefore, e.playedUci, 'mine')
      if (mine) lines.push(t('games.error.playedMove', { move: pushRef(refs, mine) }))
    }
    const good = moveRef(e.fenBefore, e.bestUci, 'best')
    if (good) lines.push(t('games.error.bestMove', { move: pushRef(refs, good) }))
    return { lines, moves: refs, line: lineRefs(e.fenBefore, e.pv, e.side) }
  }

  function clock(sec: number): string {
    const s = Math.max(0, Math.round(sec))
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
  }

  // ---------- Moving around ----------
  function go(to: number) {
    hoverMove = null
    pinnedMove = null
    mode = 'what'
    index = Math.max(-1, Math.min(moves.length - 1, to))
    void tick().then(() => {
      // Keep the current move visible inside its own list, without moving the page.
      const el = listEl?.querySelector<HTMLElement>('[aria-current]')
      if (!el || !listEl) return
      const top = el.offsetTop - listEl.offsetTop
      if (top < listEl.scrollTop + 8 || top + el.offsetHeight > listEl.scrollTop + listEl.clientHeight - 8) listEl.scrollTop = top - listEl.clientHeight / 2
    })
  }
  const nextError = $derived(errors.find((e) => e.ply > index))
  const prevError = $derived(errors.findLast((e) => e.ply < index))
  function setMode(m: 'what' | 'best') {
    hoverMove = null
    pinnedMove = null
    mode = m
  }
  function pin(m: MoveRef) {
    pinnedMove = pinnedMove && pinnedMove.uci === m.uci && pinnedMove.fenBefore === m.fenBefore ? null : m
  }
  function onKey(e: KeyboardEvent) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return
    // Inside the board the arrows move the square cursor.
    if (e.target instanceof Element && e.target.closest('input, textarea, select, .board-wrap')) return
    if (e.key === 'ArrowLeft') go(index - 1)
    else if (e.key === 'ArrowRight') go(index + 1)
    else if (e.key === 'ArrowDown') { if (nextError) go(nextError.ply) }
    else if (e.key === 'ArrowUp') { if (prevError) go(prevError.ply) }
    else if (e.key === 'Home') go(-1)
    else if (e.key === 'End') go(moves.length - 1)
    else if (e.key === 'Escape' && (pinnedMove || mode === 'best')) setMode('what')
    else return
    e.preventDefault()
    // The move list has one tab stop, the current move: the focus follows it.
    if (listEl?.contains(document.activeElement)) void tick().then(() => listEl?.querySelector<HTMLElement>('[aria-current]')?.focus({ preventScroll: true }))
  }

  // ---------- Move list ----------
  const MARK = { blunder: '??', mistake: '?', inaccuracy: '?!' }
  const pairs = $derived.by(() => {
    const out: { n: number; plies: number[] }[] = []
    moves.forEach((m, i) => {
      const n = Number(m.before.split(' ')[5]) || 1
      const last = out[out.length - 1]
      if (last && last.n === n) last.plies.push(i)
      else out.push({ n, plies: [i] })
    })
    return out
  })
  function refOf(m: Move): MoveRef {
    return { san: m.san, uci: moveToUci(m), fenBefore: m.before, fenAfter: m.after, tone: 'mine', piece: m.piece, color: m.color, ...(m.captured ? { captured: m.captured } : {}) }
  }

  // ---------- Actions ----------
  const busy = $derived(sync.phase !== 'idle' || controller !== null)
  const title = $derived(!game ? '' : game.learnerSide === 'w' ? game.black : game.learnerSide === 'b' ? game.white : game.white + ' – ' + game.black)
  const result = $derived(!game ? '' : game.learnerResult ? t('games.result.' + game.learnerResult) : game.result === '*' ? t('match.partial') : game.result)
  const created = $derived(app.learner.personalExercises.filter((p) => p.origin?.gameId === game?.id).length)

  async function copyPgn() {
    try {
      await navigator.clipboard.writeText(game?.pgn ?? '')
      copied = 'ok'
    } catch {
      copied = 'error'
    }
  }

  async function reanalyze(g: GameRecord) {
    if (busy) return
    notice = null
    const own = new AbortController()
    controller = own
    try {
      const analyzed = await analyzePgn(g.pgn, {
        provider: lazyProvider(),
        depth: app.learner.settings.engineDepth,
        ...(g.learnerSide ? { learnerSide: g.learnerSide } : {}),
        source: g.source,
        ...(g.sourceId ? { sourceId: g.sourceId } : {}),
        ...(g.url ? { url: g.url } : {}),
        ...(g.clockSeries ? { clockSeries: g.clockSeries } : {}),
        ...(g.clockInitialSec !== undefined ? { clockInitialSec: g.clockInitialSec } : {}),
        ...(g.clockIncrementSec !== undefined ? { clockIncrementSec: g.clockIncrementSec } : {}),
        signal: own.signal
      })
      storeAnalyzedGame(analyzed, g.learnerSide)
      if (!own.signal.aborted) notice = { kind: 'ok', text: t('games.reanalyzed') }
    } catch (e) {
      // Leaving for another game cancels quietly; only «Cancelar» says so.
      if ((e as Error).name !== 'AbortError') notice = { kind: 'error', text: t('games.analyzeError') + ' ' + String((e as Error).message ?? e) }
      else if (game?.id === g.id) notice = { kind: 'ok', text: t('games.cancelled') }
    } finally {
      if (controller === own) controller = null
    }
  }

  function remove() {
    if (!game) return
    const id = game.id
    closeReview()
    deleteGame(id)
  }
</script>

<svelte:window onkeydown={onKey} />

<div class="review-head">
  <button class="btn btn-ghost btn-sm review-back" type="button" onclick={closeReview}>
    <svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>{t('common.back')}
  </button>
  <div>
    <h1>{t('games.vs')} {title}</h1>
    {#if game}<p class="small subtle">{[result, game.opening?.name, shortDate(game.playedAt), game.speed ? t('speed.' + game.speed) : ''].filter(Boolean).join(' · ')}</p>{/if}
  </div>
</div>

{#if target?.queue}
  {const q = $derived(target.queue)}
  <div class="queue row-between">
    <p class="small"><strong>{t('pattern.' + q.id + '.title')}</strong> <span class="subtle num" role="status">{t('review.queue', { current: q.index + 1, total: q.cases.length })}</span></p>
    <div class="row">
      <button class="btn btn-sm" type="button" disabled={q.index === 0} onclick={() => stepReviewQueue(-1)}>{t('review.queuePrev')}</button>
      <button class="btn btn-sm" type="button" disabled={q.index === q.cases.length - 1} onclick={() => stepReviewQueue(1)}>{t('review.queueNext')}</button>
    </div>
  </div>
{/if}

{#if notice}<div class="banner {notice.kind === 'error' ? 'banner-danger' : 'banner-ok'} small" role="status" style="margin-bottom: 14px;">{notice.text}</div>{/if}
{#if controller}
  <div class="banner small row-between" role="status" style="margin-bottom: 14px;">
    <span>{t('games.reanalyzing')}</span>
    <button class="btn btn-sm" type="button" onclick={() => controller?.abort()}>{t('games.cancel')}</button>
  </div>
{/if}

{#if !game}
  <p class="subtle">{t('review.gone')}</p>
{:else}
  {const orientation = $derived(flipped ? (side === 'w' ? 'b' : 'w') : side)}
  <div class={['review', { queued: !!target?.queue }]}>
    <section class="board-side" aria-label={t('review.boardLabel')}>
      <div class="board-line">
        {#if boardEval !== undefined}<EvalBar cp={boardEval} {orientation} {side} />{/if}
        <div class={['board-frame', { previewing: !!shown }]}>
          <Board fen={view.fen} {orientation} interactive={false} disabled lastMove={view.lastMove} arrows={view.arrows} showCoordinates={app.learner.settings.showCoordinates} />
        </div>
      </div>
      <p class="tiny preview-line" role="status">
        {#if shown}
          <strong>{t('session.preview.label')}</strong> {moveWords(shown, lang)}
          {#if pinnedMove}<button class="btn btn-sm" type="button" onclick={() => (pinnedMove = null)}>{t('session.preview.back')}</button>{/if}
        {:else if err && mode === 'best'}
          <span class="subtle">{t('review.legendBest')}</span>
        {:else if err}
          <span class="subtle">{t(reply ? 'review.legendWhat' : 'review.legendMine')}</span>
        {/if}
      </p>
      <div class="review-bar" role="group" aria-label={t('review.controls')}>
        <button class="btn" type="button" aria-label={t('review.start')} title={t('review.start')} disabled={index < 0} onclick={() => go(-1)}><svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M12 3L7 8l5 5M4 3v10" /></svg></button>
        <button class="btn" type="button" aria-label={t('review.prevMove')} title={t('review.prevMove')} disabled={index < 0} onclick={() => go(index - 1)}><svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg></button>
        <button class="btn" type="button" aria-label={t('review.nextMove')} title={t('review.nextMove')} disabled={index >= moves.length - 1} onclick={() => go(index + 1)}><svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg></button>
        {#if errors.length}<button class="btn next-error" type="button" disabled={!nextError} onclick={() => nextError && go(nextError.ply)}>{t('games.nextError')}</button>{/if}
        <button class="btn" type="button" aria-label={t('review.flip')} title={t('review.flip')} aria-pressed={flipped} onclick={() => (flipped = !flipped)}><svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 13V3M2.5 5.5L5 3l2.5 2.5M11 3v10M8.5 10.5L11 13l2.5-2.5" /></svg></button>
      </div>
      <p class="tiny subtle keys">{t('review.keys')}</p>
    </section>

    <div class="info stack">
      {#if !game.learnerSide}
        <div class="row">
          <span class="small">{t('games.sideLabel')}</span>
          <button class="btn btn-sm" type="button" onclick={() => setGameSide(game.id, 'w')}>{t('games.sideWhite')}</button>
          <button class="btn btn-sm" type="button" onclick={() => setGameSide(game.id, 'b')}>{t('games.sideBlack')}</button>
        </div>
      {/if}

      <section class="stack-sm explain" aria-live="polite" aria-label={t('review.explainLabel')}>
        {#if !move}
          <p class="small subtle">{t('review.startPosition')}</p>
        {:else}
          <p class="small">
            <strong class="num">{t('games.error.move', { n: pairs.find((p) => p.plies.includes(index))?.n ?? 1, side: move.color === 'w' ? t('common.white') : t('common.black') })}</strong>{#if seconds !== undefined}<span class="subtle num">{' · '}{t('match.time', { n: formatNumber(seconds, 1) })}</span>{/if}{#if game.clockSeries?.[index] !== undefined}<span class="subtle num">{' · '}{t('games.error.clock', { left: clock(game.clockSeries[index]!) })}</span>{/if}
          </p>
          {#if err && text}
            <p class="small">
              <span class="sev tag-{err.classification}">{t('games.classification.' + err.classification)}</span><span class="subtle num">{' · '}{t('review.errorOf', { n: errors.indexOf(err) + 1, total: errors.length })}</span>{#if err.missedWin}<span class="subtle">{' · '}{t('games.error.missedWin')}</span>{/if}{#if err.timeTrouble}<span class="subtle">{' · '}{t('games.error.timeTrouble')}</span>{/if}
            </p>
            <div class="chips" role="group" aria-label={t('review.views')}>
              <button type="button" class="chip" aria-pressed={mode === 'what'} onclick={() => setMode('what')}>{t('review.what')}</button>
              <button type="button" class="chip" aria-pressed={mode === 'best'} onclick={() => setMode('best')}>{t('review.bestLine')}</button>
            </div>
            {#if mode === 'what'}
              {#each text.lines as line, i (i)}
                <p class="review-line"><MoveText text={line} moves={text.moves} onPreview={(m) => (hoverMove = m)} onPin={pin} pinned={pinnedMove} /></p>
              {/each}
              {#if reach === 'likely' || reach === 'engine'}
                <p class="small">{t(reach === 'engine' ? 'review.reach.engine' : err.reach?.punished ? 'review.reach.punished' : 'review.reach.likely')}</p>
              {/if}
              <p class="tiny subtle">
                {t('games.error.concept')}: <strong>{compTitle(err.competenceId)}</strong>{#if err.competenceConfidence === 'low'}{' · '}{t('games.error.confidenceLow')}{/if}
              </p>
            {:else}
              <p class="small subtle">{t('games.error.pv')}</p>
              <p class="line-moves">
                {#each text.line as m, i (i)}
                  <span class="ply">{#if m.color === 'w' || i === 0}<span class="ply-num num">{moveNumberLabel(m)}</span>{/if}<MoveText text={'{m0}'} moves={[m]} onPreview={(x) => (hoverMove = x)} onPin={pin} pinned={pinnedMove} /></span>
                {/each}
              </p>
              <div><button class="btn btn-sm" type="button" onclick={() => setMode('what')}>{t('review.backToGame')}</button></div>
            {/if}
          {:else if played}
            <p>{t(move.color === side ? 'match.played' : 'review.rivalPlayed')} · {moveWords(played, lang)}</p>
            {#if game.analyzedAt && move.color === side}
              <p class="small subtle">{t(best?.uci === played.uci ? 'match.same' : 'match.noFlag')}</p>
            {:else if rivalSlip}
              <p class="small">{t('review.rivalSlip')}</p>
            {/if}
          {/if}
          {#if evals && evals[index + 1] !== undefined}
            <p class="tiny subtle num">{t('match.score')}: {signed(mineEval(index))} → {signed(mineEval(index + 1))}</p>
          {/if}
        {/if}
        {#if game.analyzedAt && errors.length === 0}<p class="small subtle">{t('review.noErrors')}</p>{/if}
      </section>

      {#if moves.length}
        <ol class="moves num" bind:this={listEl} aria-label={t('match.movesLabel')}>
          {#each pairs as p (p.plies[0])}
            <li>
              <span class="subtle n">{p.n}.</span>
              {#if moves[p.plies[0]!]!.color === 'b'}<span class="subtle">…</span>{/if}
              {#each p.plies as i (i)}
                {const m = $derived(refOf(moves[i]!))}
                {const e = $derived(errorAt.get(i))}
                <button type="button" class={['mv', e && 'tag-' + e.classification]} tabindex={i === Math.max(0, index) ? 0 : -1} aria-current={i === index ? 'step' : undefined}
                  aria-label={moveWords(m, lang) + (e ? '. ' + t('games.classification.' + e.classification) : '')} onclick={() => go(i)}>
                  {#if m.piece !== 'p' && !m.san.startsWith('O-O')}<img src={pieceSrc(m.color, m.piece)} alt="" />{/if}{figurineRest(m)}{#if e}<span class="mark">{MARK[e.classification]}</span>{/if}
                </button>
              {/each}
            </li>
          {/each}
        </ol>
      {/if}

      {#if evals && evals.length > 1}
        <EvalGraph series={evals} {side} markers={errors.map((e) => ({ ply: e.ply, kind: e.classification }))} selectedPly={index} onSelect={go} />
      {/if}

      {#if game.analyzedAt}
        <p class="tiny subtle">{t('games.analyzedWith', { source: t('games.analysisSource.' + (game.analysisSource ?? 'local')) })} · {t(created === 1 ? 'games.exercisesCreatedOne' : 'games.exercisesCreated', { count: created })}</p>
      {:else if game.learnerSide}
        <p class="small subtle">{t('games.waitingAnalysis')}</p>
      {/if}

      <div class="row">
        {#if game.analyzedAt && errors.length && !app.learner.activeSession}
          <button class="btn btn-primary" type="button" onclick={() => beginReviewSession(errors.map((e) => 'personal-' + game.id + '-' + e.ply), Date.now(), 'reason.game')}>{t('match.drill')}</button>
        {:else if game.source === 'assessment'}
          <button class="btn btn-primary" type="button" onclick={() => setView('train')}>{t('diagnosis.goTrain')}</button>
        {/if}
      </div>
      <div class="row quiet">
        <button class="btn btn-ghost btn-sm" type="button" onclick={copyPgn}>{t('review.copyPgn')}</button>
        {#if game.url}<a class="btn btn-ghost btn-sm" href={game.url} target="_blank" rel="noopener noreferrer">{t('games.openSource')}</a>{/if}
        <button class="btn btn-ghost btn-sm" type="button" onclick={() => reanalyze(game)} disabled={busy || !game.learnerSide}>
          {game.analyzedAt ? t('games.reanalyze', { depth: app.learner.settings.engineDepth }) : t('games.analyzeExisting')}
        </button>
        {#if confirmDelete}
          <button class="btn btn-danger btn-sm" type="button" onclick={remove}>{t('common.confirm')}</button>
          <button class="btn btn-ghost btn-sm" type="button" onclick={() => (confirmDelete = false)}>{t('common.cancel')}</button>
        {:else}
          <button class="btn btn-ghost btn-sm" type="button" onclick={() => (confirmDelete = true)}>{t('games.deleteGame')}</button>
        {/if}
      </div>
      <p class="tiny subtle" role="status">{copied ? t(copied === 'ok' ? 'review.copied' : 'review.copyFailed') : ''}</p>
    </div>
  </div>
{/if}

<style>
  .review-head { display: flex; align-items: flex-start; gap: 10px; margin: -12px 0 14px -10px; }
  .review-head h1 { font-size: var(--text-title); overflow-wrap: anywhere; }
  .review-head h1:focus { outline: none; }
  .review-back { flex: none; }
  .queue { gap: 10px; flex-wrap: wrap; padding: 10px 0; margin-bottom: 14px; border-block: 1px solid var(--border); }
  .review {
    --board: min(640px, max(340px, 100dvh - 246px), 100%);
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(320px, 400px);
    gap: 28px;
    align-items: start;
  }
  .review.queued { --board: min(640px, max(340px, 100dvh - 312px), 100%); }
  .board-side { position: sticky; top: 72px; min-width: 0; }
  .board-line { display: flex; gap: 8px; width: var(--board); margin-inline: auto; }
  .board-frame { flex: 1; min-width: 0; border-radius: var(--radius-sm); outline: 3px solid transparent; outline-offset: 2px; }
  .board-frame.previewing { outline-color: var(--info); }
  /* Nothing is dragged here: a swipe over the board scrolls the page. */
  .board-frame :global(.board) { touch-action: auto; }
  .preview-line { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 4px 10px; min-height: 32px; margin: 6px 0; text-align: center; }
  .preview-line strong { color: var(--info); }
  .review-bar { display: flex; justify-content: center; gap: 6px; }
  .review-bar .btn { min-width: 44px; justify-content: center; }
  .keys { text-align: center; margin-top: 8px; }
  @media (pointer: coarse) { .keys { display: none; } }
  .explain { min-height: 168px; }
  .review-line { line-height: 1.7; }
  .sev { font-weight: 600; }
  .tag-blunder { color: var(--danger); }
  .tag-mistake { color: var(--amber); }
  .tag-inaccuracy { color: var(--muted); }
  .line-moves { display: flex; flex-wrap: wrap; gap: 6px 10px; }
  .ply { display: inline-flex; align-items: center; gap: 3px; }
  .ply-num { color: var(--muted); font-size: var(--text-label); }
  .moves {
    list-style: none;
    margin: 0;
    padding: 6px;
    max-height: 236px;
    overflow-y: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: var(--text-label);
  }
  .moves li { display: grid; grid-template-columns: 2.4em 1fr 1fr; align-items: center; }
  .moves .n { padding-left: 4px; }
  .mv {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-height: 30px;
    padding: 2px 8px;
    border: 0;
    border-radius: var(--radius-xs);
    background: none;
    text-align: left;
    cursor: pointer;
  }
  .mv:not([class*='tag-']) { color: var(--ink); }
  .mv:hover { background: var(--surface-2); }
  .mv[aria-current] { background: var(--accent-soft); box-shadow: inset 0 0 0 1px var(--accent-line); font-weight: 650; }
  .mv img { width: 1.25em; height: 1.25em; padding: 1px; border-radius: var(--radius-xs); background: var(--board-light); }
  .mark { font-weight: 700; margin-left: 2px; }
  @media (pointer: coarse) { .mv { min-height: 44px; } }
  .quiet { margin-left: -10px; gap: 2px 6px; }
  @media (max-width: 900px) {
    .review, .review.queued { --board: min(560px, 100%); }
    .review { grid-template-columns: minmax(0, 1fr); gap: 12px; }
    .board-side { position: static; }
    .explain { min-height: 0; }
  }
  /* Phones: the controls stay within reach of the thumb and take the place of the navigation. */
  @media (max-width: 720px) {
    .review-head { margin-top: -12px; }
    .review-bar {
      position: fixed;
      inset: auto 0 0;
      z-index: 30;
      padding: 7px 10px calc(7px + env(safe-area-inset-bottom));
      background: var(--bg);
      border-top: 1px solid var(--border);
    }
    .review-bar .btn { flex: 1; padding-inline: 4px; }
    .review-bar .next-error { flex: 2.4; }
  }
</style>

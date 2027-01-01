<script lang="ts">
  import { untrack } from 'svelte'
  import Board from './Board.svelte'
  import MoveText from './MoveText.svelte'
  import { app, applyCoachPlan, beginReviewSession, openGameError, reducedMotion, saveReflection, setView } from '../state.svelte'
  import { cancelCoachReport, coachCallable, coachRun, generateCoachReport } from '../coachRun.svelte'
  import { compTitle } from '../profileText'
  import CoachProgress from './CoachProgress.svelte'
  import { t, pick, formatNumber } from '../i18n/index.svelte'
  import { describeConsequence } from '../domain/feedback'
  import { moveRef, pushRef, TONE_ARROW, type ArrowColor, type MoveRef } from '../domain/moves'
  import { GAME_REFLECTIONS, gameNotes, keyMistakes, type GameNote } from '../domain/style'
  import type { AnalyzedError, GameRecord, GameReflection } from '../domain/types'

  interface Props {
    game: GameRecord
    onNewGame: () => void
  }
  let { game, onNewGame }: Props = $props()

  // Asking the optional AI coach for a new plan right after the game.
  const openedAt = Date.now()
  const coachSettings = $derived(app.learner.settings.coach)
  const fresh = $derived(app.learner.coachReport && app.learner.coachReport.at >= openedAt ? app.learner.coachReport : undefined)
  const freshApplied = $derived(!!fresh && app.learner.coachPlan?.sourceAt === fresh.at)
  function toReport() {
    setView('progress')
    setTimeout(() => document.getElementById('coach-report')?.scrollIntoView({ block: 'start' }), 60)
  }

  const lang = $derived(app.learner.settings.lang)
  const side = $derived(game.learnerSide ?? 'w')
  const key = $derived(keyMistakes(game, 3, app.learner.placement?.rating))
  let skipped = $state(false)
  // Coming back to a game already reviewed starts at the first unanswered question (or the summary).
  const initial = untrack(() => keyMistakes(game, 3, app.learner.placement?.rating))
  const firstOpen = initial.findIndex((e) => !(untrack(() => game.reflections) ?? []).some((r) => r.ply === e.ply))
  let step = $state(firstOpen < 0 ? initial.length : firstOpen)
  /** The current question was answered: show the engine's view before moving on. */
  let revealed = $state(false)
  const answered = $derived(new Map((game.reflections ?? []).map((r) => [r.ply, r.reason])))
  const interviewing = $derived(!skipped && step < key.length)
  const current = $derived(interviewing ? key[step]! : null)
  const notes = $derived(gameNotes(game))
  const exerciseIds = $derived(app.learner.personalExercises.filter((p) => p.origin?.gameId === game.id).map((p) => p.id))

  function secondsAt(err: AnalyzedError): number | undefined {
    return game.moveSeconds?.[Math.floor(err.ply / 2)]
  }

  function explain(err: AnalyzedError): { lines: string[]; moves: MoveRef[] } {
    const moves: MoveRef[] = []
    const lines: string[] = []
    const consequence = describeConsequence(err.fenBefore, err.playedUci, err.themeHints, moves)
    if (consequence) lines.push(pick(consequence))
    const best = moveRef(err.fenBefore, err.bestUci, 'best')
    if (best) lines.push(t('games.error.bestMove', { move: pushRef(moves, best) }))
    return { lines, moves }
  }
  const played = $derived(current ? moveRef(current.fenBefore, current.playedUci, 'mine') : null)
  const explanation = $derived(current ? explain(current) : null)

  let hoverMove = $state<MoveRef | null>(null)
  let pinnedMove = $state<MoveRef | null>(null)
  const shown = $derived(hoverMove ?? pinnedMove)
  const arrows = $derived.by(() => {
    if (!current) return []
    if (shown) return [{ from: shown.uci.slice(0, 2), to: shown.uci.slice(2, 4), color: TONE_ARROW[shown.tone] }]
    const list: { from: string; to: string; color: ArrowColor }[] = [{ from: current.playedUci.slice(0, 2), to: current.playedUci.slice(2, 4), color: 'red' }]
    if (revealed) list.push({ from: current.bestUci.slice(0, 2), to: current.bestUci.slice(2, 4), color: 'green' })
    return list
  })

  function answer(reason: GameReflection | null) {
    if (!current) return
    if (reason) saveReflection(game.id, current.ply, reason)
    revealed = true
  }
  function next() {
    hoverMove = null
    pinnedMove = null
    revealed = false
    step++
  }

  // Thinking time per move: a bar per learner move, serious mistakes in red.
  const bars = $derived.by(() => {
    const secs = game.moveSeconds ?? []
    const errs = new Map((game.errors ?? []).filter((e) => e.side === side).map((e) => [Math.floor(e.ply / 2), e]))
    const sorted = [...secs].sort((a, b) => a - b)
    // Scale to the slow end of this game (95th percentile) so one long think does not flatten the rest.
    const cap = Math.max(1, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 1)
    return secs.map((s, i) => {
      const e = errs.get(i)
      return { i, s, h: Math.max(4, Math.min(1, s / cap) * 100), serious: !!e && e.classification !== 'inaccuracy' }
    })
  })

  function noteText(n: GameNote): string {
    const p = { ...n.params }
    for (const k of ['sec', 'usual', 'eval']) if (typeof p[k] === 'number') p[k] = formatNumber(p[k] as number, 1)
    if (typeof p.reason === 'string') p.reason = t('reflect.short.' + p.reason)
    return t(n.key, p)
  }

  const result = $derived(
    game.learnerResult ? t('games.result.' + game.learnerResult) : t('match.partial')
  )
</script>

{#if current && played}
  <section class="interview" aria-labelledby="interview-title">
    <div class="board-col">
      <div class={['board-frame', { previewing: !!shown }]}>
        <Board fen={shown ? shown.fenBefore : current.fenBefore} orientation={side} interactive={false} disabled {arrows}
          showCoordinates={app.learner.settings.showCoordinates} />
      </div>
      <p class="tiny subtle legend">{t(revealed ? 'games.error.legend' : 'review.legendMine')}</p>
    </div>
    <div class="stack side step-in" {@attach (n: HTMLElement) => { void step; if (!reducedMotion()) n.animate?.([{ opacity: 0, transform: 'translateX(10px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'ease-out' }) }}>
      <p class="small subtle num">{t('review.progress', { current: step + 1, total: key.length })}</p>
      <h2 id="interview-title" class="title">
        <MoveText text={t('review.question', { n: Math.floor(current.ply / 2) + 1, move: '{m0}' })} moves={[played]} plain />
      </h2>
      {#if secondsAt(current) !== undefined}
        <p class="small subtle">{t('review.thought', { sec: formatNumber(secondsAt(current)!, 1) })}</p>
      {/if}
      {#if !revealed}
        <p>{t('review.ask')}</p>
        <div class="answers" role="group" aria-label={t('review.ask')}>
          {#each GAME_REFLECTIONS as r (r)}
            <button class="btn answer" type="button" aria-pressed={answered.get(current.ply) === r} onclick={() => answer(r)}>{t('reflect.' + r)}</button>
          {/each}
        </div>
        <div class="row">
          <button class="btn btn-ghost btn-sm" type="button" onclick={() => answer(null)}>{t('review.dontKnow')}</button>
          <button class="btn btn-ghost btn-sm" type="button" onclick={() => (skipped = true)}>{t('review.skipAll')}</button>
        </div>
      {:else}
        <div class="stack-sm" aria-live="polite">
          <p class="small">
            <span class={current.classification === 'blunder' ? 'count count-danger' : 'count count-warn'}>{t('games.classification.' + current.classification)}</span>
          </p>
          {#if explanation}
            {#each explanation.lines as line, i (i)}
              <p><MoveText text={line} moves={explanation.moves} onPreview={(m) => (hoverMove = m)} onPin={(m) => (pinnedMove = pinnedMove?.uci === m.uci ? null : m)} pinned={pinnedMove} /></p>
            {/each}
          {/if}
          {#if answered.get(current.ply)}<p class="tiny subtle">{t('review.saved')}</p>{/if}
        </div>
        <div><button class="btn btn-primary" type="button" data-focus-fallback onclick={next}>{t(step + 1 < key.length ? 'review.next' : 'review.toSummary')}</button></div>
      {/if}
    </div>
  </section>
{:else}
  <section class="summary stack" aria-labelledby="summary-title">
    <div>
      <h2 id="summary-title" class="title">{t('review.summaryTitle', { result, moves: game.learnerMoves ?? bars.length })}</h2>
      <p class="small subtle">{t('review.summaryBody')}</p>
    </div>
    {#if bars.length >= 3}
      <figure class="times">
        <figcaption class="small">{t('review.timesTitle')}</figcaption>
        <div class="bars" role="img" aria-label={t('review.timesLabel', { count: bars.length, errors: bars.filter((b) => b.serious).length })}>
          {#each bars as b (b.i)}
            <span class={['bar', { serious: b.serious }]} style:height={b.h + '%'} style:animation-delay={Math.min(b.i * 14, 600) + 'ms'} title={t('match.move', { n: b.i + 1 }) + ' · ' + formatNumber(b.s, 1) + ' s'}></span>
          {/each}
        </div>
        <p class="tiny subtle legend-row"><span class="swatch" aria-hidden="true"></span>{t('review.timesLegend')}</p>
      </figure>
    {/if}
    {#if notes.length}
      <div>
        <h3 class="small">{t('review.notesTitle')}</h3>
        <ul class="notes">
          {#each notes as n (n.key)}<li>{noteText(n)}</li>{/each}
        </ul>
      </div>
    {/if}
    <div class="row">
      {#if exerciseIds.length}
        <button class="btn btn-primary" type="button" data-focus-fallback onclick={() => beginReviewSession(exerciseIds)}>{t('review.drill', { n: exerciseIds.length })}</button>
      {/if}
      <button class={['btn', { 'btn-primary': !exerciseIds.length }]} type="button" onclick={onNewGame}>{t('review.again')}</button>
      <button class="btn btn-ghost" type="button" id="review-full" onclick={() => openGameError(game.id, key[0]?.ply ?? (side === 'b' ? 1 : 0))}>{t('review.full')}</button>
    </div>
    <div class="coach-cta" aria-labelledby="coach-cta-title">
      <div class="coach-cta-text">
        <h3 id="coach-cta-title" class="small">{t('review.coachTitle')}</h3>
        {#if fresh?.plan}
          <p class="small" role="status">{t('review.coachReady', { concepts: fresh.plan.focus.map((f) => compTitle(f.id)).join(', ') })}{freshApplied ? ' ' + t('review.coachApplied') : ''}</p>
        {:else if fresh}
          <p class="small" role="status">{t('review.coachNoPlan')}</p>
        {:else if coachRun.busy}
          <CoachProgress compact />
        {:else}
          <p class="small subtle">{t('review.coachBody')} {!coachSettings ? t('review.coachOff') : coachSettings.provider === 'manual' ? t('review.coachManual') : coachSettings.auto === false ? t('review.coachAutoOff') : ''}</p>
        {/if}
        {#if coachRun.error && !coachRun.busy}<p class="small error-text" role="alert">{coachRun.error}</p>{/if}
      </div>
      <div class="row">
        {#if fresh?.plan && !freshApplied}
          <button class="btn btn-sm" type="button" onclick={() => fresh?.plan && applyCoachPlan(fresh.plan, fresh.at, fresh.model)}>{t('coach.plan.apply')}</button>
        {/if}
        {#if fresh}
          <button class="btn btn-ghost btn-sm" type="button" onclick={toReport}>{t('review.coachSee')}</button>
        {:else if coachRun.busy}
          <button class="btn btn-ghost btn-sm" type="button" onclick={cancelCoachReport}>{t('common.cancel')}</button>
        {:else if !coachSettings}
          <button class="btn btn-sm" type="button" onclick={() => setView('settings')}>{t('review.coachSetup')}</button>
        {:else if coachSettings.provider === 'manual'}
          <button class="btn btn-sm" type="button" onclick={toReport}>{t('review.coachToProfile')}</button>
        {:else if coachCallable()}
          <button class="btn btn-sm" type="button" onclick={() => void generateCoachReport()}>{t('review.coachRun')}</button>
        {:else}
          <button class="btn btn-sm" type="button" onclick={() => setView('settings')}>{t('review.coachSetup')}</button>
        {/if}
      </div>
    </div>
    <p class="small subtle">{t('review.profileNote')} <button class="link-btn" type="button" onclick={() => setView('progress')}>{t('review.profileLink')}</button></p>
  </section>
{/if}

<style>
  .interview { display: grid; grid-template-columns: minmax(0, 1fr) 360px; gap: 24px; align-items: start; }
  .title { font-size: var(--text-title); }
  .legend { margin-top: 8px; }
  .answers { display: grid; gap: 8px; }
  .answer { justify-content: flex-start; text-align: left; width: 100%; }
  .answer[aria-pressed='true'] { border-color: var(--accent); }
  .summary { max-width: 760px; }
  .coach-cta { display: flex; gap: 16px; align-items: center; justify-content: space-between; flex-wrap: wrap; padding: 14px 16px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); }
  .coach-cta-text { display: grid; gap: 4px; flex: 1 1 320px; }
  .coach-cta .error-text { color: var(--danger); }
  .times { margin: 0; }
  .bars {
    display: flex;
    align-items: flex-end;
    gap: 2px;
    height: 96px;
    margin-top: 8px;
    padding-bottom: 1px;
    border-bottom: 1px solid var(--border);
  }
  .bar { flex: 1 1 0; min-width: 2px; max-width: 18px; background: var(--muted); opacity: .55; border-radius: var(--radius-xs) var(--radius-xs) 0 0; }
  .bar.serious { background: var(--danger); opacity: 1; }
  @media (prefers-reduced-motion: no-preference) {
    .bar { transform-origin: bottom; animation: grow 420ms cubic-bezier(.22,.65,.28,1) both; }
    .summary > :global(*) { animation: rise 280ms ease-out both; }
    .summary > :global(*:nth-child(2)) { animation-delay: 60ms; }
    .summary > :global(*:nth-child(3)) { animation-delay: 120ms; }
    .summary > :global(*:nth-child(4)) { animation-delay: 180ms; }
    .summary > :global(*:nth-child(5)) { animation-delay: 240ms; }
  }
  @keyframes grow { from { transform: scaleY(0); } to { transform: scaleY(1); } }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  .legend-row { display: flex; align-items: center; gap: 6px; margin-top: 6px; }
  .swatch { width: 10px; height: 10px; background: var(--danger); border-radius: 2px; }
  .notes { margin: 6px 0 0; padding-left: 18px; display: grid; gap: 6px; }
  @media (max-width: 900px) {
    .interview { grid-template-columns: 1fr; gap: 16px; }
  }
</style>
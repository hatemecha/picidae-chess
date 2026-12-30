<script lang="ts">
  import { Chess } from 'chess.js'
  import { moveToUci } from '../domain/chessTools'
  import { pieceSrc } from '../pieces'
  import Board from '../components/Board.svelte'
  import EvalGraph from '../components/EvalGraph.svelte'
  import AccountLink from '../components/AccountLink.svelte'
  import SyncStatus from '../components/SyncStatus.svelte'
  import { app, addGames, beginReviewSession, deleteGame, persistSoon, setGameSide, setView, storeAnalyzedGame, updateSettings } from '../state.svelte'
  import { analyzePending, sync, syncNow, unlinkAccount, type AccountKind } from '../sync.svelte'
  import { t, pick, tn, formatNumber } from '../i18n/index.svelte'
  import { analyzePgn, createEngineCache } from '../domain/analysis'
  import { gameFromPgn, splitPgnGames } from '../domain/games'
  import type { AnalyzedError, GameRecord } from '../domain/types'
  import { lazyProvider } from '../engine/client'
  import { compTitle } from '../profileText'
  import MoveText from '../components/MoveText.svelte'
  import { describeConsequence } from '../domain/feedback'
  import { figurineRest, lineRefs, moveNumberLabel, moveRef, moveWords, pushRef, TONE_ARROW, type MoveRef } from '../domain/moves'
  import { relativeTime, shortDate } from '../time'

  let pgnText = $state('')
  let side = $state<'w' | 'b'>('w')
  let notice = $state<{ kind: 'ok' | 'error'; text: string } | null>(null)
  let expandedGame = $state<string | null>(null)
  let selected = $state<Record<string, number>>({})
  let confirmDelete = $state<string | null>(null)
  let reanalyzing = $state<string | null>(null)
  let limit = $state(20)
  let controller: AbortController | null = null
  const cache = createEngineCache()

  $effect(() => {
    const focus = app.gameFocus
    if (!focus) return
    app.gameFocus = null
    const index = games.findIndex((g) => g.id === focus.gameId)
    if (index < 0) return
    if (index >= limit) limit = index + 1
    expandedGame = focus.gameId
    selected = { ...selected, [focus.gameId]: focus.ply }
    queueMicrotask(() => document.getElementById('game-' + focus.gameId)?.scrollIntoView({ block: 'start' }))
  })

  const accounts = $derived(app.learner.settings.accounts)
  const games = $derived([...app.learner.games].sort((a, b) => (b.playedAt ?? b.importedAt) - (a.playedAt ?? a.importedAt)))
  const pendingSide = $derived(app.learner.games.filter((g) => !g.learnerSide).length)
  const pendingAnalysis = $derived(app.learner.games.filter((g) => !g.analyzedAt && g.learnerSide).length)
  const busy = $derived(sync.phase !== 'idle' || reanalyzing !== null)
  const rows = $derived(
    games.slice(0, limit).map((game) => ({
      game,
      res: resultLabel(game),
      c: counts(game),
      w: worst(game),
      errs: learnerErrors(game),
      err: selectedError(game),
      review: expandedGame === game.id && selectedError(game) ? reviewText(selectedError(game)!) : null
    }))
  )

  // Moves named in the review are chips: hover or focus shows them on the board, click keeps them.
  let hoverMove = $state<MoveRef | null>(null)
  let pinnedMove = $state<MoveRef | null>(null)
  const shownMove = $derived(hoverMove ?? pinnedMove)

  function reviewText(err: AnalyzedError): { lines: string[]; moves: MoveRef[]; line: MoveRef[] } {
    const moves: MoveRef[] = []
    const lines: string[] = []
    const consequence = describeConsequence(err.fenBefore, err.playedUci, err.themeHints, moves)
    if (consequence) lines.push(pick(consequence))
    else {
      const played = moveRef(err.fenBefore, err.playedUci, 'mine')
      if (played) lines.push(t('games.error.playedMove', { move: pushRef(moves, played) }))
    }
    const best = moveRef(err.fenBefore, err.bestUci, 'best')
    if (best) lines.push(t('games.error.bestMove', { move: pushRef(moves, best) }))
    return { lines, moves, line: lineRefs(err.fenBefore, err.pv, err.side) }
  }

  function pinMove(m: MoveRef) {
    pinnedMove = pinnedMove && pinnedMove.uci === m.uci && pinnedMove.fenBefore === m.fenBefore ? null : m
  }
  function clearPreview() {
    hoverMove = null
    pinnedMove = null
  }

  function learnerErrors(game: GameRecord): AnalyzedError[] {
    const all = game.errors ?? []
    return game.learnerSide ? all.filter((e) => e.side === game.learnerSide) : all
  }

  function counts(game: GameRecord) {
    const errs = learnerErrors(game)
    return {
      blunder: errs.filter((e) => e.classification === 'blunder').length,
      mistake: errs.filter((e) => e.classification === 'mistake').length,
      inaccuracy: errs.filter((e) => e.classification === 'inaccuracy').length
    }
  }

  function opponent(game: GameRecord): string {
    if (game.learnerSide === 'w') return game.black
    if (game.learnerSide === 'b') return game.white
    return game.white + ' – ' + game.black
  }

  function resultLabel(game: GameRecord): { text: string; cls: string } {
    if (game.learnerResult === 'win') return { text: t('games.result.win'), cls: 'res res-win' }
    if (game.learnerResult === 'loss') return { text: t('games.result.loss'), cls: 'res res-loss' }
    if (game.learnerResult === 'draw') return { text: t('games.result.draw'), cls: 'res res-draw' }
    return { text: game.result === '*' ? t('match.partial') : game.result, cls: 'res' }
  }

  function clock(sec: number | undefined): string {
    if (sec === undefined) return ''
    const s = Math.max(0, Math.round(sec))
    const m = Math.floor(s / 60)
    return m + ':' + String(s % 60).padStart(2, '0')
  }

  function errorTag(cls: string): string {
    if (cls === 'blunder') return 'count count-danger'
    if (cls === 'mistake') return 'count count-warn'
    return 'count subtle'
  }

  const currentGame = $derived(games.find((g) => g.id === expandedGame))
  const history = $derived.by(() => {
    const c = new Chess()
    if (currentGame?.analyzedAt) {
      try { c.loadPgn(currentGame.pgn) } catch { return [] }
    }
    return c.history({ verbose: true })
  })
  const ply = $derived(currentGame ? selected[currentGame.id] ?? (currentGame.learnerSide === 'b' ? 1 : 0) : 0)
  const turn = $derived(history[ply])
  const played = $derived(turn ? moveRef(turn.before, moveToUci(turn), 'mine') : null)
  const best = $derived(turn && currentGame?.bestMoves?.[ply] ? moveRef(turn.before, currentGame.bestMoves[ply]!, 'best') : null)
  const seconds = $derived.by(() => {
    const g = currentGame
    if (!g) return
    if (g.moveSeconds) return g.moveSeconds[Math.floor(ply / 2)]
    const prev = ply >= 2 ? g.clockSeries?.[ply - 2] : g.clockInitialSec
    const left = g.clockSeries?.[ply]
    if (prev !== undefined && left !== undefined) return Math.max(0, prev - left + (ply >= 2 ? g.clockIncrementSec ?? 0 : 0))
  })
  function browse(game: GameRecord, index: number) {
    clearPreview()
    selected = { ...selected, [game.id]: index }
  }
  function toggle(game: GameRecord) {
    clearPreview()
    expandedGame = expandedGame === game.id ? null : game.id
    const errs = learnerErrors(game)
    if (expandedGame && selected[game.id] === undefined) browse(game, errs[0]?.ply ?? (game.learnerSide === 'b' ? 1 : 0))
  }

  /** The learner's costliest mistake in a game, for the list row. */
  function worst(game: GameRecord): { moveNumber: number; side: 'w' | 'b'; piece: string; rest: string; words: string } | null {
    const errs = learnerErrors(game).filter((e) => e.classification !== 'inaccuracy')
    if (errs.length === 0) return null
    const e = errs.reduce((a, b) => (b.cpLoss > a.cpLoss ? b : a))
    const m = moveRef(e.fenBefore, e.playedUci, 'mine')
    if (!m) return null
    return { moveNumber: e.moveNumber, side: m.color, piece: m.piece.toUpperCase(), rest: figurineRest(m), words: moveWords(m, app.learner.settings.lang) }
  }

  function selectedError(game: GameRecord): AnalyzedError | undefined {
    const ply = selected[game.id]
    return learnerErrors(game).find((e) => e.ply === ply)
  }

  function step(game: GameRecord, dir: 1 | -1) {
    clearPreview()
    const errs = learnerErrors(game)
    if (errs.length === 0) return
    const idx = errs.findIndex((e) => e.ply === selected[game.id])
    const next = errs[Math.max(0, Math.min(errs.length - 1, (idx < 0 ? 0 : idx) + dir))]!
    selected = { ...selected, [game.id]: next.ply }
  }

  function selectPly(game: GameRecord, ply: number) {
    clearPreview()
    const first = game.learnerSide === 'b' ? 1 : 0
    const own = Math.max(first, ply - (ply % 2 === first ? 0 : 1))
    if (history[own]) browse(game, own)
  }

  function arrowsFor(err: AnalyzedError) {
    return [
      { from: err.playedUci.slice(0, 2), to: err.playedUci.slice(2, 4), color: 'red' as const },
      { from: err.bestUci.slice(0, 2), to: err.bestUci.slice(2, 4), color: 'green' as const }
    ]
  }

  async function importPgn(analyze: boolean) {
    notice = null
    const chunks = splitPgnGames(pgnText)
    if (chunks.length === 0) {
      notice = { kind: 'error', text: t('games.noPgn') }
      return
    }
    const now = Date.now()
    const records = chunks
      .map((pgn) => gameFromPgn(pgn, { source: 'pgn', learnerSide: side, now }))
      .filter((g): g is GameRecord => !!g)
    const added = addGames(records)
    const skipped = chunks.length - records.length
    notice = { kind: 'ok', text: tn('games.importedCount', added) + (skipped > 0 ? ' ' + t('games.skippedCount', { count: skipped }) : '') }
    pgnText = ''
    if (analyze && added > 0) await analyzePending()
  }

  async function reanalyze(game: GameRecord) {
    if (busy) return
    notice = null
    reanalyzing = game.id
    controller = new AbortController()
    try {
      const analyzed = await analyzePgn(game.pgn, {
        provider: lazyProvider(),
        depth: app.learner.settings.engineDepth,
        ...(game.learnerSide ? { learnerSide: game.learnerSide } : {}),
        source: game.source,
        ...(game.sourceId ? { sourceId: game.sourceId } : {}),
        ...(game.url ? { url: game.url } : {}),
        ...(game.clockSeries ? { clockSeries: game.clockSeries } : {}),
        ...(game.clockInitialSec !== undefined ? { clockInitialSec: game.clockInitialSec } : {}),
        ...(game.clockIncrementSec !== undefined ? { clockIncrementSec: game.clockIncrementSec } : {}),
        cache,
        signal: controller.signal
      })
      storeAnalyzedGame(analyzed, game.learnerSide)
      notice = { kind: 'ok', text: t('games.reanalyzed') }
    } catch (e) {
      if ((e as Error).name === 'AbortError') notice = { kind: 'ok', text: t('games.cancelled') }
      else notice = { kind: 'error', text: t('games.analyzeError') + ' ' + String((e as Error).message ?? e) }
    } finally {
      reanalyzing = null
      controller = null
    }
  }

  function chooseSide(game: GameRecord, s: 'w' | 'b') {
    setGameSide(game.id, s)
  }

  const linked = $derived(!!(accounts.lichess || accounts.chesscom))
  let lastUnlinked = $state<{ kind: AccountKind; user: string; label: string } | null>(null)
  function unlink(kind: AccountKind) {
    const user = accounts[kind]
    unlinkAccount(kind)
    if (user) lastUnlinked = { kind, user, label: kind === 'lichess' ? 'Lichess' : 'Chess.com' }
  }
  function undoUnlink() {
    if (!lastUnlinked) return
    app.learner.settings.accounts = { ...app.learner.settings.accounts, [lastUnlinked.kind]: lastUnlinked.user }
    persistSoon()
    lastUnlinked = null
  }

  function removeGame(id: string) {
    deleteGame(id)
    confirmDelete = null
    if (expandedGame === id) expandedGame = null
  }
  function createdLabel(gameId: string): string {
    const count = app.learner.personalExercises.filter((p) => p.origin?.gameId === gameId).length
    return count === 1 ? t('games.exercisesCreatedOne') : t('games.exercisesCreated', { count })
  }
</script>

<div class="page-head">
  <h1>{t('games.title')}</h1>
  <p class="subtle">{t('games.subtitle')}</p>
</div>

{#if notice}
  <div class="banner {notice.kind === 'error' ? 'banner-danger' : 'banner-ok'} small" role="status" style="margin-bottom: 14px;">
    {notice.text}
  </div>
{/if}

<div class={['games-grid', { linked: linked || !!lastUnlinked }]}>
  {#if !(linked || lastUnlinked)}{@render sideCol()}{/if}

  <section class="stack">
    <SyncStatus />
    {#if reanalyzing}
      <div class="banner small row-between" role="status">
        <span>{t('games.reanalyzing')}</span>
        <button class="btn btn-sm" type="button" onclick={() => controller?.abort()}>{t('games.cancel')}</button>
      </div>
    {/if}
    <div class="row-between">
      <h2 class="card-title" style="margin: 0;">{t('games.listTitle')} <span class="subtle num">({games.length})</span></h2>
      {#if pendingAnalysis > 0 && sync.phase === 'idle'}
        <button class="btn btn-sm" type="button" onclick={() => void analyzePending()}>{t('games.analyzePending', { count: pendingAnalysis })}</button>
      {/if}
    </div>
    {#if pendingSide > 0}
      <p class="small subtle">{t('games.pendingSide', { count: pendingSide })}</p>
    {/if}
    {#if games.length === 0}
      <div class="card">
        <p class="subtle small">{t('games.noGames')}</p>
      </div>
    {:else}
      <ul class="game-list">
        {#each rows as { game, res, c, w, errs, err, review } (game.id)}
          <li class="game {expandedGame === game.id ? 'open' : ''}" id={'game-' + game.id}>
            <button class="game-row" type="button" aria-expanded={expandedGame === game.id} onclick={() => toggle(game)}>
              <span class={res.cls}>{res.text}</span>
              <span class="game-main">
                <span class="game-opp">
                  {t('games.vs')} <strong>{opponent(game)}</strong>
                  {#if game.opponentElo}<span class="subtle num"> ({game.opponentElo})</span>{/if}
                </span>
                <span class="tiny subtle">{[game.opening?.name, shortDate(game.playedAt), game.speed ? t('speed.' + game.speed) : ''].filter(Boolean).join(' · ')}</span>
                {#if w}
                  <span class="key-error small">
                    {t('games.keyError', { move: w.moveNumber })}
                    <span class="fig"><img src={pieceSrc(w.side, w.piece)} alt="" aria-hidden="true" />{w.rest}</span>
                    <span class="sr-only">{w.words}</span>
                  </span>
                {/if}
              </span>
              <span class="game-tags">
                {#if game.analyzedAt}
                  {#if c.blunder > 0}<span class="count count-danger num">{c.blunder} {t(c.blunder === 1 ? 'games.short.blunderOne' : 'games.short.blunder')}</span>{/if}
                  {#if c.mistake > 0}<span class="count count-warn num">{c.mistake} {t(c.mistake === 1 ? 'games.short.mistakeOne' : 'games.short.mistake')}</span>{/if}
                  {#if c.blunder + c.mistake === 0}<span class="count count-ok">{t('games.clean')}</span>{/if}
                {:else if !game.learnerSide}
                  <span class="count subtle">{t('games.needSide')}</span>
                {:else}
                  <span class="count subtle">{t('games.notAnalyzed')}</span>
                {/if}
              </span>
            </button>

            {#if expandedGame === game.id}
              <div class="review">
                {#if !game.learnerSide}
                  <div class="row">
                    <span class="small">{t('games.sideLabel')}</span>
                    <button class="btn btn-sm" type="button" onclick={() => chooseSide(game, 'w')}>{t('games.sideWhite')}</button>
                    <button class="btn btn-sm" type="button" onclick={() => chooseSide(game, 'b')}>{t('games.sideBlack')}</button>
                  </div>
                {/if}
                {#if game.analyzedAt}
                  {#if game.evalSeries && game.evalSeries.length > 1}
                    <EvalGraph
                      series={game.evalSeries}
                      side={game.learnerSide ?? 'w'}
                      markers={errs.map((e) => ({ ply: e.ply, kind: e.classification }))}
                      selectedPly={ply}
                      onSelect={(ply) => selectPly(game, ply)}
                    />
                  {/if}
                  {#if game.learnerSide && turn && played}
                    <div class="row-between">
                      <div class="row">
                        <button class="btn btn-sm" aria-label={t('match.prev')} disabled={ply < 2} onclick={() => browse(game, ply - 2)}>‹</button>
                        <strong class="num">{t('match.move', { n: Math.floor(ply / 2) + 1 })} / {game.learnerMoves}</strong>
                        <button class="btn btn-sm" aria-label={t('match.next')} disabled={ply + 2 >= history.length} onclick={() => browse(game, ply + 2)}>›</button>
                      </div>
                      {#if seconds !== undefined}<span class="num small">{t('match.time', { n: formatNumber(seconds, 1) })}</span>{/if}
                    </div>
                    {#if game.evalSeries?.[ply + 1] !== undefined}
                      {const sign = $derived(game.learnerSide === 'w' ? 1 : -1)}
                      <p class="small subtle num">{t('match.score')} · {formatNumber(game.evalSeries[ply]! * sign / 100, 2)} → {formatNumber(game.evalSeries[ply + 1]! * sign / 100, 2)}</p>
                    {/if}
                  {/if}
                  {#if !err && played && turn && game.learnerSide}
                    <div class="review-grid">
                      <div class="review-board">
                        <Board fen={turn.before} orientation={game.learnerSide} interactive={false} disabled
                          lastMove={turn} arrows={best && best.uci !== played.uci ? [{ from: best.uci.slice(0, 2), to: best.uci.slice(2, 4), color: 'green' }] : []}
                          showCoordinates={app.learner.settings.showCoordinates} />
                      </div>
                      <div class="stack-sm" aria-live="polite">
                        <p>{t('match.played')} · {moveWords(played, app.learner.settings.lang)}</p>
                        <p class="small subtle">{t(best?.uci === played.uci ? 'match.same' : 'match.noFlag')}</p>
                        {#if best && best.uci !== played.uci}
                          <p>{t('match.best')} · {moveWords(best, app.learner.settings.lang)}</p>
                        {/if}
                        {#if errs.length}<button class="btn btn-sm" onclick={() => browse(game, errs[0]!.ply)}>{t('games.nextError')}</button>{/if}
                      </div>
                    </div>
                  {:else if errs.length === 0}
                    <p class="small subtle">{t('games.noErrors')}</p>
                  {:else if err}
                    <div class="review-grid">
                      <div class="review-board">
                        <div class={['board-frame', { previewing: !!shownMove }]}>
                          <Board
                            fen={shownMove ? shownMove.fenBefore : err.fenBefore}
                            orientation={game.learnerSide ?? 'w'}
                            interactive={false}
                            disabled
                            arrows={shownMove ? [{ from: shownMove.uci.slice(0, 2), to: shownMove.uci.slice(2, 4), color: TONE_ARROW[shownMove.tone] }] : arrowsFor(err)}
                            showCoordinates={app.learner.settings.showCoordinates}
                          />
                        </div>
                        <p class="tiny preview-line" role="status">
                          {#if shownMove}
                            <strong>{t('session.preview.label')}</strong> {moveWords(shownMove, app.learner.settings.lang)}
                            {#if pinnedMove}<button class="btn btn-sm" type="button" onclick={clearPreview}>{t('session.preview.back')}</button>{/if}
                          {:else}
                            <span class="subtle">{t('games.error.legend')}</span>
                          {/if}
                        </p>
                      </div>
                      <div class="review-side stack-sm">
                        <div class="row-between">
                          <p class="small">
                            <span class={errorTag(err.classification)}>{t('games.classification.' + err.classification)}</span>{#if err.missedWin}<span class="subtle"> · {t('games.error.missedWin')}</span>{/if}{#if err.timeTrouble}<span class="subtle"> · {t('games.error.timeTrouble')}</span>{/if}
                          </p>
                          <span class="row" style="gap: 4px;">
                            <button class="btn btn-sm" type="button" aria-label={t('games.prevError')} onclick={() => step(game, -1)}><svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg></button>
                            <span class="tiny subtle num">{errs.findIndex((e) => e.ply === err.ply) + 1}/{errs.length}</span>
                            <button class="btn btn-sm" type="button" aria-label={t('games.nextError')} onclick={() => step(game, 1)}><svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg></button>
                          </span>
                        </div>
                        <p class="small subtle">{t('games.error.move', { n: err.moveNumber, side: err.side === 'w' ? t('common.white') : t('common.black') })}</p>
                        {#if review}
                          {#each review.lines as line, i (i)}
                            <p class="review-line"><MoveText text={line} moves={review.moves} onPreview={(m) => (hoverMove = m)} onPin={pinMove} pinned={pinnedMove} /></p>
                          {/each}
                        {/if}
                        {#if err.clockLeftSec !== undefined}
                          <p class="tiny subtle">
                            {t('games.error.clock', { left: clock(err.clockLeftSec) })}
                          </p>
                        {/if}
                        {#if review && review.line.length > 1}
                          <div class="engine-line">
                            <p class="small subtle">{t('games.error.pv')}</p>
                            <p class="line-moves">
                              {#each review.line as m, i (i)}
                                <span class="ply">{#if m.color === 'w' || i === 0}<span class="ply-num num">{moveNumberLabel(m)}</span>{/if}<MoveText text={'{m0}'} moves={[m]} onPreview={(x) => (hoverMove = x)} onPin={pinMove} pinned={pinnedMove} /></span>
                              {/each}
                            </p>
                          </div>
                        {/if}
                        <p class="tiny subtle">
                          {t('games.error.concept')}: <strong>{compTitle(err.competenceId)}</strong>
                          {#if err.competenceConfidence === 'low'} · {t('games.error.confidenceLow')}{/if}
                        </p>
                      </div>
                    </div>
                  {/if}
                  <p class="tiny subtle">
                    {t('games.analyzedWith', { source: t('games.analysisSource.' + (game.analysisSource ?? 'local')), depth: game.analysisDepth ?? '?' })}
                    · {createdLabel(game.id)}
                  </p>
                {:else if game.learnerSide}
                  <p class="small subtle">{t('games.waitingAnalysis')}</p>
                {/if}
                <div class="row review-actions">
                  {#if game.analyzedAt && errs.length && !app.learner.activeSession}
                    <button class="btn btn-primary" onclick={() => beginReviewSession(errs.map((e) => 'personal-' + game.id + '-' + e.ply))}>{t('match.drill')}</button>
                  {:else if game.source === 'assessment'}
                    <button class="btn btn-primary" onclick={() => setView('train')}>{t('diagnosis.goTrain')}</button>
                  {/if}
                  {#if game.url}
                    <a class="btn btn-ghost btn-sm" href={game.url} target="_blank" rel="noopener noreferrer">{t('games.openSource')}</a>
                  {/if}
                  <button class="btn btn-ghost btn-sm" type="button" onclick={() => reanalyze(game)} disabled={busy || !game.learnerSide}>
                    {game.analyzedAt ? t('games.reanalyze', { depth: app.learner.settings.engineDepth }) : t('games.analyzeExisting')}
                  </button>
                  {#if confirmDelete === game.id}
                    <button class="btn btn-danger btn-sm" type="button" onclick={() => removeGame(game.id)}>{t('common.confirm')}</button>
                    <button class="btn btn-ghost btn-sm" type="button" onclick={() => (confirmDelete = null)}>{t('common.cancel')}</button>
                  {:else}
                    <button class="btn btn-ghost btn-sm" type="button" onclick={() => (confirmDelete = game.id)}>{t('games.deleteGame')}</button>
                  {/if}
                </div>
              </div>
            {/if}
          </li>
        {/each}
      </ul>
      {#if games.length > limit}
        <button class="btn" type="button" onclick={() => (limit += 20)}>{t('games.showMore', { count: games.length - limit })}</button>
      {/if}
    {/if}
  </section>
  {#if linked || lastUnlinked}{@render sideCol()}{/if}
</div>

{#snippet sideCol()}
  <section class="stack side-col">
    <div class="card">
      <h2 class="card-title">{t('games.accountsTitle')}</h2>
      {#if lastUnlinked}
        <p class="small undo-line" role="status">{t('games.unlinked', { label: lastUnlinked.label })} <button class="link-btn" data-focus-fallback type="button" onclick={undoUnlink}>{t('games.undo')}</button></p>
      {/if}
      {#if accounts.lichess || accounts.chesscom}
        <ul class="accounts">
          {#each [['lichess', 'Lichess', accounts.lichess], ['chesscom', 'Chess.com', accounts.chesscom]] as [kind, label, user] (kind)}
            {#if user}
              <li class="row-between">
                <span><span class="subtle small">{label}</span> <strong>{user}</strong></span>
                <button class="btn btn-ghost btn-sm" type="button" onclick={() => unlink(kind as AccountKind)}>{t('games.unlink')}</button>
              </li>
            {/if}
          {/each}
        </ul>
        <p class="tiny subtle">
          {app.learner.sync.lastSyncAt ? t('sync.last', { when: relativeTime(app.learner.sync.lastSyncAt) }) : t('sync.never')}
        </p>
        <div class="row" style="margin-top: 10px;">
          <button class="btn btn-sm" type="button" onclick={() => void syncNow()} disabled={busy}>{t('sync.now')}</button>
        </div>
        <p class="tiny subtle" style="margin-top: 8px;">{t('games.syncSettings')} <button class="link-btn" type="button" onclick={() => setView('settings')}>{t('games.syncSettingsCta')}</button></p>
        {#if sync.error}
          <p class="small error-text" role="alert">{t(sync.error)}</p>
        {/if}
        <p class="small subtle link-another">{t('games.linkAnother')}</p>
      {:else}
        <p class="small subtle" style="margin-bottom: 12px;">{t('games.accountsBody')}</p>
      {/if}
      <AccountLink />
    </div>

    <details class="card manual">
      <summary class="card-title">{t('games.importTitle')}</summary>
      <label class="field" for="pgn-input" style="margin-top: 10px;">
        <span class="field-label small">{t('games.pgnLabel')}</span>
        <textarea id="pgn-input" class="input" bind:value={pgnText} placeholder={t('games.pgnPlaceholder')} disabled={busy}></textarea>
      </label>
      <div class="field" style="margin-top: 10px;">
        <span class="field-label small">{t('games.sideLabel')}</span>
        <div class="chips">
          <button type="button" class="chip" aria-pressed={side === 'w'} onclick={() => (side = 'w')}>{t('games.sideWhite')}</button>
          <button type="button" class="chip" aria-pressed={side === 'b'} onclick={() => (side = 'b')}>{t('games.sideBlack')}</button>
        </div>
      </div>
      <div class="row" style="margin-top: 12px;">
        <button class="btn btn-primary" type="button" onclick={() => importPgn(true)} disabled={busy || !pgnText.trim()}>{t('games.analyze')}</button>
        <button class="btn" type="button" onclick={() => importPgn(false)} disabled={busy || !pgnText.trim()}>{t('games.saveOnly')}</button>
      </div>
      <p class="tiny subtle" style="margin-top: 8px;">{t('games.limitNote')}</p>
    </details>
  </section>
{/snippet}

<style>
  .undo-line {
    margin: 6px 0 10px;
  }
  .games-grid {
    display: grid;
    grid-template-columns: 340px minmax(0, 1fr);
    gap: 22px;
    align-items: start;
  }
  .accounts {
    list-style: none;
    margin: 0 0 6px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .manual summary {
    cursor: pointer;
    margin: 0;
  }
  .error-text {
    color: var(--danger);
  }
  .game-list {
    list-style: none;
    margin: 0;
    padding: 0;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--surface);
    overflow: hidden;
  }
  .game + .game {
    border-top: 1px solid var(--border);
  }
  .game-row {
    width: 100%;
    display: grid;
    grid-template-columns: 74px minmax(0, 1fr) auto;
    align-items: center;
    gap: 12px;
    border: 0;
    background: none;
    padding: 11px 14px;
    text-align: left;
  }
  .game-row:hover,
  .game.open .game-row {
    background: var(--surface-2);
  }
  .game-main {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .game-main > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .game-opp {
    font-size: var(--text-label);
  }
  .game-tags {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
    justify-content: flex-end;
  }
  /* Result and error counts are plain coloured words, not badges. */
  .res {
    font-size: var(--text-label);
    font-weight: 600;
    color: var(--muted);
  }
  .res-win {
    color: var(--accent);
  }
  .res-loss {
    color: var(--danger);
  }
  .count {
    font-size: var(--text-label);
    font-weight: 600;
    white-space: nowrap;
  }
  .count-danger {
    color: var(--danger);
  }
  .count-warn {
    color: var(--amber);
  }
  .count-ok {
    color: var(--accent);
  }
  .key-error {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 2px;
    color: var(--muted);
  }
  .fig {
    display: inline-flex;
    align-items: center;
    color: var(--ink);
    font-weight: 600;
  }
  .fig img {
    width: 1.25em;
    height: 1.25em;
    padding: 1px;
    margin-right: 2px;
    border-radius: var(--radius-xs);
    background: var(--board-light);
  }
  .review {
    padding: 14px;
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .review-grid {
    display: grid;
    grid-template-columns: minmax(0, 340px) minmax(0, 1fr);
    gap: 16px;
    align-items: start;
  }
  /* Quiet buttons start on the text edge, not 10px inside it. */
  .review-actions {
    margin-left: -10px;
    gap: 2px 6px;
  }
  .review-line {
    line-height: 1.7;
  }
  .board-frame {
    border-radius: var(--radius-sm);
    outline: 3px solid transparent;
    outline-offset: 3px;
  }
  .board-frame.previewing {
    outline-color: var(--info);
  }
  .preview-line {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 4px 10px;
    min-height: 32px;
    margin-top: 8px;
    text-align: center;
  }
  .preview-line strong {
    color: var(--info);
  }
  .line-moves {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    margin-top: 4px;
  }
  .ply {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .ply-num {
    color: var(--muted);
    font-size: var(--text-label);
  }
  .played {
    color: var(--danger);
    font-weight: 600;
  }
  .best {
    color: var(--accent);
  }
  .link-another {
    margin: 14px 0 8px;
  }
  /* Once an account is linked the game list is what matters: it comes first, accounts go to the side. */
  .games-grid.linked {
    grid-template-columns: minmax(0, 1fr) 340px;
  }
  @media (max-width: 980px) {
    .games-grid,
    .games-grid.linked {
      grid-template-columns: 1fr;
    }
  }
  @media (max-width: 640px) {
    .review-grid {
      grid-template-columns: 1fr;
    }
    .game-row {
      grid-template-columns: 58px minmax(0, 1fr);
    }
    .game-tags {
      grid-column: 2;
      justify-content: flex-start;
    }
  }
</style>

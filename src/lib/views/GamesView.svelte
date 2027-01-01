<script module lang="ts">
  // Kept while the app is open, so coming back from a game shows the same part of the list.
  const list = $state({ limit: 20 })
</script>

<script lang="ts">
  import { pieceSrc } from '../pieces'
  import AccountLink from '../components/AccountLink.svelte'
  import SyncStatus from '../components/SyncStatus.svelte'
  import { app, addGames, openGame, persistSoon, setView } from '../state.svelte'
  import { analyzePending, sync, syncNow, unlinkAccount, type AccountKind } from '../sync.svelte'
  import { t, tn } from '../i18n/index.svelte'
  import { gameFromPgn, splitPgnGames } from '../domain/games'
  import type { AnalyzedError, GameRecord } from '../domain/types'
  import { figurineRest, moveRef, moveWords } from '../domain/moves'
  import { relativeTime, shortDate } from '../time'

  let pgnText = $state('')
  let side = $state<'w' | 'b'>('w')
  let notice = $state<{ kind: 'ok' | 'error'; text: string } | null>(null)

  const accounts = $derived(app.learner.settings.accounts)
  const games = $derived([...app.learner.games].sort((a, b) => (b.playedAt ?? b.importedAt) - (a.playedAt ?? a.importedAt)))
  const pendingSide = $derived(app.learner.games.filter((g) => !g.learnerSide).length)
  const pendingAnalysis = $derived(app.learner.games.filter((g) => !g.analyzedAt && g.learnerSide).length)
  const busy = $derived(sync.phase !== 'idle')
  const rows = $derived(
    games.slice(0, list.limit).map((game) => ({
      game,
      res: resultLabel(game),
      c: counts(game),
      w: worst(game)
    }))
  )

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

  /** The learner's costliest mistake in a game, for the list row. */
  function worst(game: GameRecord): { moveNumber: number; side: 'w' | 'b'; piece: string; rest: string; words: string } | null {
    const errs = learnerErrors(game).filter((e) => e.classification !== 'inaccuracy')
    if (errs.length === 0) return null
    const e = errs.reduce((a, b) => (b.cpLoss > a.cpLoss ? b : a))
    const m = moveRef(e.fenBefore, e.playedUci, 'mine')
    if (!m) return null
    return { moveNumber: e.moveNumber, side: m.color, piece: m.piece.toUpperCase(), rest: figurineRest(m), words: moveWords(m, app.learner.settings.lang) }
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
        {#each rows as { game, res, c, w } (game.id)}
          <li class="game">
            <button class="game-row" id={'game-' + game.id} type="button" onclick={() => openGame(game.id)}>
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
          </li>
        {/each}
      </ul>
      {#if games.length > list.limit}
        <button class="btn" type="button" onclick={() => (list.limit += 20)}>{t('games.showMore', { count: games.length - list.limit })}</button>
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
  .game-row:hover {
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
    .game-row {
      grid-template-columns: 58px minmax(0, 1fr);
    }
    .game-tags {
      grid-column: 2;
      justify-content: flex-start;
    }
  }
</style>

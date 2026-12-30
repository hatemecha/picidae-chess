<script lang="ts">
  import { draftAnswers, discardDraft } from './DiagnosisView.svelte'
  import { app, beginSession, discardActiveSession, plannedSession, restoreActiveSession, setView, updateSettings } from '../state.svelte'
  import { t, pick, formatNumber } from '../i18n/index.svelte'
  import { flattenPlan } from '../domain/planner'
  import PlanPreview from '../components/PlanPreview.svelte'
  import AccountLink from '../components/AccountLink.svelte'
  import SyncStatus from '../components/SyncStatus.svelte'
  import ProfileSummary from '../components/ProfileSummary.svelte'
  import SampleExercise from '../components/SampleExercise.svelte'
  import { sync, syncNow } from '../sync.svelte'
  import { relativeTime } from '../time'

  let minutes = $state(app.learner.settings.defaultMinutes)
  let customMinutes = $state(String(app.learner.settings.defaultMinutes))
  let dismissedDiagnostic = $state(false)
  const presets = [5, 15, 30, 60]

  const now = $derived(Date.now())
  // Recompute when games are analysed in the background so the plan adapts immediately.
  const plan = $derived.by(() => {
    void app.gamesVersion
    return plannedSession(minutes, now)
  })
  const accounts = $derived(app.learner.settings.accounts)
  const hasAccount = $derived(!!(accounts.lichess || accounts.chesscom))
  const onboarding = $derived(
    !hasAccount && app.learner.games.length === 0 && app.learner.history.length === 0 && !app.learner.diagnostic && !app.learner.activeSession
  )
  const showDiagnostic = $derived(
    !onboarding && !hasAccount && app.learner.games.length === 0 && !app.learner.diagnostic && app.learner.history.length === 0 && !dismissedDiagnostic
  )
  let draftCount = $state(draftAnswers())
  const active = $derived(app.learner.activeSession)
  const activeDone = $derived(active ? active.cursor : 0)
  const activeTotal = $derived(active ? flattenPlan(active.plan).length : 0)
  const activeBlock = $derived.by(() => {
    if (!active) return null
    const flat = flattenPlan(active.plan)
    return flat[Math.min(active.cursor, flat.length - 1)] ?? null
  })

  function chooseTime(m: number) {
    minutes = m
    customMinutes = String(m)
  }
  function applyCustom() {
    const n = Number(customMinutes)
    if (Number.isFinite(n) && n >= 3) minutes = Math.min(120, Math.round(n))
    else customMinutes = String(minutes)
  }
  const lastSession = $derived(app.learner.history[app.learner.history.length - 1] ?? null)
  const lastSessionLine = $derived(
    lastSession
      ? t('train.lastSession', {
          when: relativeTime(lastSession.endedAt),
          minutes: Math.max(1, Math.round((lastSession.endedAt - lastSession.startedAt) / 60000)),
          clean: lastSession.attempts.filter((a) => a.outcome >= 1).length,
          total: lastSession.attempts.length
        })
      : ''
  )
  function start() {
    discarded = undefined
    if (minutes !== app.learner.settings.defaultMinutes) updateSettings({ defaultMinutes: minutes })
    const p = beginSession(minutes, Date.now())
    if (!p || p.blocks.length === 0) {
      minutes = 15
      customMinutes = '15'
    }
  }
  function resume() {
    setView('session')
  }
  function startDiagnostic() {
    setView('diagnosis')
  }
  let confirmDiscard = $state(false)
  let discarded = $state<ReturnType<typeof discardActiveSession>>(undefined)
  function discard() {
    confirmDiscard = false
    discarded = discardActiveSession()
  }
  function undoDiscard() {
    if (discarded) restoreActiveSession(discarded)
    discarded = undefined
  }
</script>

<div class={onboarding ? "sr-only" : "page-head"}>
  <h1>{t('train.title')}</h1>
</div>

<div class={['train-grid', { welcome: onboarding }]}>
  <section class="stack" aria-label={t('train.title')}>
    <SyncStatus />

    {#if draftCount > 0}
      <div class="card resume-card">
        <div class="card-title">{t('train.draftTitle')}</div>
        <p class="subtle small">{t('train.draftBody', { n: draftCount })}</p>
        <div class="row" style="margin-top: 10px;">
          <button class="btn btn-primary" type="button" onclick={startDiagnostic}>{t('train.draftContinue')}</button>
          <button class="btn btn-ghost" type="button" onclick={() => { discardDraft(); draftCount = 0 }}>{t('train.draftDiscard')}</button>
        </div>
      </div>
    {/if}

    {#if onboarding}
      <div class="onboarding">
        <h2>{t('onboarding.title')}</h2>
        <p class="subtle">{t('onboarding.body')}</p>
        <div style="margin-top: 16px;">
          <AccountLink prominent />
        </div>
        <div class="onboarding-alt">
          <h3 class="small subtle">{t('onboarding.or')}</h3>
          {#each [
            { title: app.learner.assessment ? 'match.resume' : 'match.title', action: () => setView('assessment'), note: 'onboarding.play', piece: 'K' },
            { title: 'onboarding.diagnostic', action: startDiagnostic, note: 'onboarding.quiz', piece: 'N' },
            { title: 'onboarding.fromZero', action: () => beginSession(5), note: 'onboarding.learn', piece: 'P' }
          ] as route}
            <button type="button" class="route" aria-label={t(route.title)} onclick={route.action}>
              <img src="/pieces/classic/w{route.piece}.svg" alt="" />
              <span><strong>{t(route.title)}</strong><span class="small subtle">{t(route.note)}</span></span>
              <svg class="icon" viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4 6 6-6 6"/></svg>
            </button>
          {/each}
        </div>
      </div>
    {/if}

    {#if discarded && !active}
      <p class="small banner" role="status">{t('train.discarded')} <button class="link-btn" data-focus-fallback type="button" onclick={undoDiscard}>{t('games.undo')}</button></p>
    {/if}

    {#if active}
      <div class="card resume-card">
        <div class="row-between">
          <div>
            <div class="card-title">{t('train.resumeTitle')}</div>
            <p class="subtle small">{t('train.resumeBody')}</p>
          </div>
        </div>
        {#if activeBlock}
          <p class="small" style="margin-top: 10px;">
            {t('session.itemLabel', { current: active.cursor + 1, total: activeTotal })} ·
            {activeBlock ? t('block.' + activeBlock.block) : ''}
          </p>
        {/if}
        <div class="row" style="margin-top: 14px;">
          <button class="btn btn-primary btn-lg" data-focus-fallback type="button" onclick={resume}>{t('train.ctaContinue')}</button>
          {#if !confirmDiscard}
            <button class="btn btn-ghost" type="button" onclick={() => (confirmDiscard = true)}>{t('train.discardSession')}</button>
          {/if}
        </div>
        {#if confirmDiscard}
          <div class="discard-confirm" role="alert">
            <p class="small">{t('train.discardConfirm', { done: activeDone, total: activeTotal })}</p>
            <div class="row">
              <button class="btn btn-danger btn-sm" type="button" onclick={discard}>{t('train.discardYes')}</button>
              <button class="btn btn-sm" type="button" {@attach (n: HTMLElement) => n.focus()} onclick={() => (confirmDiscard = false)}>{t('train.discardKeep')}</button>
            </div>
          </div>
        {/if}
      </div>
    {:else if !onboarding}
      <div class="card train-main">
        <div class="row-between">
          <h2>{t('train.timeQuestion')}</h2>
        </div>
        <div class="time-row">
          <div class="chips" role="group" aria-label={t('train.timeQuestion')}>
            {#each presets as p (p)}
              <button type="button" class="chip" aria-pressed={minutes === p} onclick={() => chooseTime(p)}>
                {p} {t('common.minutesShort')}
              </button>
            {/each}
          </div>
          <label class="custom" for="custom-minutes">
            <span class="sr-only">{t('train.customTime')}</span>
            <input
              id="custom-minutes"
              class="input custom-input"
              type="number"
              min="3"
              max="120"
              inputmode="numeric"
              bind:value={customMinutes}
              onchange={applyCustom}
              aria-label={t('train.customTime')}
            />
            <span class="subtle small">{t('common.minutesShort')}</span>
          </label>
        </div>
        <p class="tiny subtle" style="margin-top: 6px;">{t('train.timeRemembered')}</p>
        <div class="row" style="margin-top: 18px;">
          <button class="btn btn-primary btn-lg" type="button" onclick={start} disabled={plan.blocks.length === 0}>
            {t('train.cta')}
          </button>
          <span class="small subtle">{t('train.noPressure')}</span>
        </div>
        {#if lastSession && lastSession.attempts.length > 0}<p class="small subtle" style="margin-top: 10px;">{lastSessionLine}</p>{/if}
        {#if plan.blocks.length === 0}
          <p class="small subtle" style="margin-top: 10px;">{t('train.planEmpty')}</p>
        {/if}
        <hr class="sep" />
        <PlanPreview {plan} />
      </div>
    {/if}

    {#if !onboarding}<div><button class="btn" onclick={() => setView('assessment')}>{t(app.learner.assessment ? 'match.resume' : 'match.title')}</button></div>{/if}

    {#if showDiagnostic && !active}
      <div class="banner diagnostic-banner">
        <div class="row-between">
          <div style="max-width: 520px;">
            <div class="card-title" style="margin-bottom: 4px;">{t('train.diagnosticTitle')}</div>
            <p class="small subtle">{t('train.diagnosticBody')}</p>
          </div>
          <div class="row">
            <button class="btn" type="button" onclick={startDiagnostic}>{t('train.diagnosticCta')}</button>
            <button class="btn btn-ghost btn-sm" type="button" onclick={() => (dismissedDiagnostic = true)}>{t('common.retryLater')}</button>
          </div>
        </div>
      </div>
    {/if}
  </section>

  <aside class="stack">
    {#if onboarding}<SampleExercise />{/if}
    <ProfileSummary />
    {#if hasAccount}
      <div class="sync-line small">
        <span class="subtle">
          {accounts.lichess ? 'Lichess: ' + accounts.lichess : ''}{accounts.lichess && accounts.chesscom ? ' · ' : ''}{accounts.chesscom ? 'Chess.com: ' + accounts.chesscom : ''}
        </span>
        <span class="subtle tiny">
          {app.learner.sync.lastSyncAt ? t('sync.last', { when: relativeTime(app.learner.sync.lastSyncAt) }) : t('sync.never')}
        </span>
        {#if sync.error}
          <span class="tiny error-text" role="alert">{t(sync.error)}</span>
        {/if}
        <button class="btn btn-sm" type="button" onclick={() => void syncNow()} disabled={sync.phase !== 'idle'}>{t('sync.now')}</button>
      </div>
    {:else if !onboarding}
      <div class="card link-card">
        <div class="card-title">{t('train.linkTitle')}</div>
        <p class="small subtle" style="margin-bottom: 12px;">{t('train.linkBody')}</p>
        <AccountLink />
      </div>
    {/if}
    {#if app.learner.diagnostic}
      <p class="small subtle">{t('train.diagnosticDone')}</p>
    {/if}
  </aside>
</div>

<style>
  .discard-confirm {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--border);
    display: grid;
    gap: 8px;
  }
  .train-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 340px;
    gap: 22px;
    align-items: start;
  }
  .train-main h2 { font-size: var(--text-title); }
  .welcome {
    grid-template-columns: minmax(0, 1.1fr) minmax(400px, 1fr);
    gap: clamp(40px, 6vw, 84px);
    margin-top: clamp(6px, 3vh, 42px);
    align-items: center;
  }
  .welcome aside { grid-column: 1; grid-row: 1; }
  .onboarding h2 { font-size: var(--text-display); letter-spacing: -.035em; }
  .onboarding p { margin-top: 10px; max-width: 46ch; }
  .onboarding-alt { margin-top: 28px; }
  .onboarding-alt h3 { font-weight: 540; margin-bottom: 6px; }
  .route {
    display: grid;
    width: 100%;
    grid-template-columns: 32px 1fr auto;
    gap: 14px;
    align-items: center;
    text-align: left;
    background: none;
    padding: 14px 4px;
    border: none;
    border-bottom: 1px solid var(--border);
  }
  .route img { width: 32px; background: var(--board-dark); padding: 2px; border-radius: var(--radius-sm); }
  .route strong { display: block; font-weight: 620; }
  .route .icon { color: var(--muted); }
  .route:hover strong, .route:hover .icon { color: var(--accent); }
  @media (max-width: 900px) {
    .welcome { margin: 0 auto; max-width: 540px; }
    .welcome aside { grid-column: auto; grid-row: auto; }
    .route { padding-block: 11px; }
    .route strong { font-size: var(--text-label); }
    .onboarding-alt { margin-top: 20px; }
  }
  .time-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 14px;
  }
  .custom {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  @media (pointer: coarse) {
    .custom-input {
      --custom-h: 44px;
    }
  }
  .custom-input {
    width: 76px;
    min-height: var(--custom-h, 36px);
    padding: 6px 10px;
  }
  .diagnostic-banner {
    padding: 16px;
  }
  .sync-line {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    padding: 2px 0;
  }
  .error-text {
    color: var(--danger);
  }
  .resume-card {
    border-color: var(--accent);
  }
  @media (max-width: 900px) {
    .train-grid {
      grid-template-columns: 1fr;
    }
  }
</style>

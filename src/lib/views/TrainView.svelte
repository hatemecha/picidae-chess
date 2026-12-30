<script lang="ts">
  import { untrack } from 'svelte'
  import { draftAnswers, discardDraft } from './DiagnosisView.svelte'
  import { app, beginSession, discardActiveSession, getProfile, getStyle, plannedSession, restoreActiveSession, setView, updateSettings } from '../state.svelte'
  import { t, tn } from '../i18n/index.svelte'
  import { flattenPlan } from '../domain/planner'
  import { recommendNext, type Door } from '../domain/home'
  import { coachProgress } from '../domain/coachPlan'
  import { coachRun } from '../coachRun.svelte'
  import CoachProgress from '../components/CoachProgress.svelte'
  import PlanPreview from '../components/PlanPreview.svelte'
  import AccountLink from '../components/AccountLink.svelte'
  import SyncStatus from '../components/SyncStatus.svelte'
  import SampleExercise from '../components/SampleExercise.svelte'
  import { sync, syncNow } from '../sync.svelte'
  import { relativeTime } from '../time'
  import { compTitle } from '../profileText'
  import { MIN_GAMES_FOR_NEEDS } from '../domain/profile'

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
  const profile = $derived.by(() => {
    void app.gamesVersion
    return getProfile()
  })
  const style = $derived.by(() => {
    void app.gamesVersion
    return getStyle()
  })
  const accounts = $derived(app.learner.settings.accounts)
  const hasAccount = $derived(!!(accounts.lichess || accounts.chesscom))
  const onboarding = $derived(
    !hasAccount && app.learner.games.length === 0 && app.learner.history.length === 0 && !app.learner.diagnostic && !app.learner.activeSession && !app.learner.assessment
  )
  const showDiagnostic = $derived(
    !onboarding && !hasAccount && app.learner.games.length === 0 && !app.learner.diagnostic && app.learner.history.length === 0 && !dismissedDiagnostic
  )
  let draftCount = $state(draftAnswers())
  const active = $derived(app.learner.activeSession)
  const activeDone = $derived(active ? active.cursor : 0)
  const activeTotal = $derived(active ? flattenPlan(active.plan).length : 0)
  const planItems = $derived(flattenPlan(plan))
  const draft = $derived(app.learner.assessment)
  const assessments = $derived(app.learner.games.filter((g) => g.source === 'assessment' && g.analyzedAt).sort((a, b) => (b.playedAt ?? 0) - (a.playedAt ?? 0)))
  const lastReal = $derived(
    [...app.learner.games].filter((g) => g.source !== 'assessment').sort((a, b) => (b.playedAt ?? b.importedAt) - (a.playedAt ?? a.importedAt))[0]
  )

  const coachPlan = $derived(app.learner.coachPlan)
  const coachStep = $derived(coachPlan ? coachProgress(coachPlan, now) : undefined)
  const coachEntry = $derived(coachStep?.current)
  const coachDone = $derived(!!coachStep?.doneToday)
  const coachDoneDays = $derived(new Set(coachPlan?.done.map((d) => d.day) ?? []))
  // Today's training step brings its own length; choosing another one is still possible.
  const coachStepMinutes = $derived(!coachDone && coachEntry?.action === 'train' ? coachEntry.minutes : undefined)
  $effect(() => {
    const m = coachStepMinutes
    if (m) untrack(() => chooseTime(m))
  })

  const next = $derived(
    recommendNext({
      now,
      activeSession: !!active,
      assessmentDraft: !!draft?.pgn,
      assessmentsPlayed: assessments.length,
      ...(assessments[0]?.playedAt ? { lastAssessmentAt: assessments[0].playedAt } : {}),
      gamesAnalyzed: profile.gamesAnalyzed,
      personalInPlan: planItems.filter((i) => app.learner.personalExercises.some((p) => p.id === i.exerciseId)).length,
      planItems: planItems.length,
      style,
      ...(lastReal ? { lastGame: { at: lastReal.playedAt ?? lastReal.importedAt, ...(lastReal.learnerResult ? { result: lastReal.learnerResult } : {}) } } : {}),
      ...(coachEntry ? { coachToday: { day: coachEntry, done: coachDone } } : {})
    })
  )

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
  function startTraining() {
    if (active) {
      setView('session')
      return
    }
    discarded = undefined
    if (minutes !== app.learner.settings.defaultMinutes && minutes !== coachStepMinutes) updateSettings({ defaultMinutes: minutes })
    const p = beginSession(minutes, Date.now())
    if (!p || p.blocks.length === 0) {
      minutes = 15
      customMinutes = '15'
    }
  }
  function startDiagnostic() {
    setView('diagnosis')
  }
  function open(door: Door) {
    if (door === 'assessment') setView('assessment')
    else if (door === 'training') startTraining()
    else setView('progress')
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

  const minutesOf = (sec: number) => Math.max(1, Math.round(sec / 60))
  const risks = $derived(style.traits.length)
  const doors = $derived([
    {
      id: 'assessment' as Door,
      piece: 'K',
      title: t(draft?.pgn ? 'match.resume' : 'match.title'),
      body: t('home.assessmentBody'),
      status: draft?.pgn
        ? t('home.assessmentDraft', { n: draft.seconds.length })
        : assessments[0]
          ? t('home.assessmentLast', { when: relativeTime(assessments[0].playedAt ?? assessments[0].importedAt) })
          : t('home.assessmentNever')
    },
    {
      id: 'training' as Door,
      piece: 'N',
      title: t(active ? 'train.ctaContinue' : 'home.trainingTitle'),
      body: active
        ? t('home.trainingActive', { done: activeDone, total: activeTotal })
        : plan.blocks.length
          ? t('home.trainingBody', { minutes: minutesOf(plan.estimatedSec), count: planItems.length, first: t(plan.blocks[0]!.titleKey) })
          : t('train.planEmpty'),
      status: lastSession && lastSession.attempts.length > 0
        ? t('home.trainingLast', { when: relativeTime(lastSession.endedAt), clean: lastSession.attempts.filter((a) => a.outcome >= 1).length, total: lastSession.attempts.length })
        : t('train.noPressure')
    },
    {
      id: 'profile' as Door,
      piece: 'Q',
      title: t('home.profileTitle'),
      body: profile.gamesAnalyzed >= MIN_GAMES_FOR_NEEDS && profile.needs[0] && profile.needs[0].confidence !== 'low'
        ? t('home.profileTop', { competency: compTitle(profile.needs[0].competencyId) })
        : assessments.length || profile.gamesAnalyzed
          ? t('home.profileEarly')
          : t('home.profileEmpty'),
      status: risks
        ? tn('home.profileTraits', risks)
        : profile.evolution?.fixed.length
          ? tn('home.profileFixed', profile.evolution.fixed.length)
          : t('home.profileBasis', { games: profile.gamesAnalyzed + assessments.length })
    }
  ])
</script>

<div class={onboarding ? 'sr-only' : 'page-head'}>
  <h1>{t('train.title')}</h1>
</div>

{#if discarded && !active}
  <p class="small banner" role="status" style="margin-bottom: 16px;">{t('train.discarded')} <button class="link-btn" data-focus-fallback type="button" onclick={undoDiscard}>{t('games.undo')}</button></p>
{/if}

{#if onboarding}
  <div class="train-grid welcome">
    <section class="stack" aria-label={t('train.title')}>
      <SyncStatus />
      {#if draftCount > 0}{@render draftCard()}{/if}
      <div class="onboarding">
        <h2>{t('onboarding.title')}</h2>
        <p class="subtle">{t('onboarding.body')}</p>
        <div style="margin-top: 16px;">
          <AccountLink prominent />
        </div>
        <div class="onboarding-alt">
          <h3 class="small subtle">{t('onboarding.or')}</h3>
          {#each [
            { title: 'match.title', action: () => setView('assessment'), note: 'onboarding.play', piece: 'K' },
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
    </section>
    <aside class="stack"><SampleExercise /></aside>
  </div>
{:else}
  <SyncStatus />
  {#if draftCount > 0}<div style="margin-bottom: 16px;">{@render draftCard()}</div>{/if}

  <section class="doors" aria-label={t('home.doorsLabel')}>
    {#each doors as door (door.id)}
      {const recommended = $derived(next.door === door.id)}
      <button type="button" class={['door', { recommended }]} onclick={() => open(door.id)} data-door={door.id}
        aria-label={door.title} aria-describedby={(recommended ? 'next-reason ' : '') + 'door-body-' + door.id + ' door-status-' + door.id}>
        <span class="door-head">
          <img src="/pieces/classic/w{door.piece}.svg" alt="" aria-hidden="true" />
          {#if recommended}<span class="door-flag small" aria-hidden="true">{t('home.recommended')}</span>{/if}
        </span>
        <strong class="door-title">{door.title}</strong>
        {#if recommended}
          <span class="door-reason small" id="next-reason"><span class="sr-only">{t('home.recommended')}: </span>{t(next.key, next.params)}</span>
        {/if}
        <span class="door-body small" id={'door-body-' + door.id}>{door.body}</span>
        <span class="door-status tiny subtle" id={'door-status-' + door.id}>{door.status}</span>
        <svg class="icon door-go" viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4 6 6-6 6"/></svg>
      </button>
    {/each}
  </section>

  {#if coachPlan || coachRun.busy}
    <section class="coach-week" aria-labelledby="coach-week-title">
      <div class="row-between">
        <h2 id="coach-week-title" class="small">{coachStep ? t('home.coachWeek', { done: coachStep.done, total: coachStep.total }) : t('home.coachWeekTitle')}</h2>
        <button class="link-btn small" type="button" onclick={() => setView('progress')}>{t('home.coachWeekSee')}</button>
      </div>
      <CoachProgress compact />
      {#if coachPlan && coachStep}
        {#if coachStep.over}
          <p class="small subtle">{t('home.coachWeekDone')}</p>
        {:else}
          <ol class="week-strip">
            {#each coachPlan.week as d (d.day)}
              <li class={{ today: d.day === coachEntry?.day, past: coachDoneDays.has(d.day) }} aria-current={d.day === coachEntry?.day ? 'step' : undefined}>
                <span class="tiny subtle">{coachDoneDays.has(d.day) ? '✓ ' : ''}{t('coach.plan.day', { n: d.day })}</span>
                <span class="small">{t('coach.action.' + d.action)}{d.minutes ? ' · ' + d.minutes + ' ' + t('common.minutesShort') : ''}</span>
              </li>
            {/each}
          </ol>
          {#if coachEntry}
            <p class="small">{coachDone ? t('home.coachNext', { action: t('coach.action.' + coachEntry.action) }) + ' ' : ''}{coachEntry.note}</p>
          {/if}
        {/if}
      {/if}
    </section>
  {/if}

  <div class="train-grid below">
    <section class="stack">
      {#if active}
        <div class="card">
          <h2 class="card-title">{t('train.resumeTitle')}</h2>
          <p class="small subtle">{t('train.discardIntro', { done: activeDone, total: activeTotal })}</p>
          {#if !confirmDiscard}
            <div style="margin-top: 10px;"><button class="btn btn-ghost btn-sm" type="button" onclick={() => (confirmDiscard = true)}>{t('train.discardSession')}</button></div>
          {:else}
            <div class="discard-confirm" role="alert">
              <p class="small">{t('train.discardConfirm', { done: activeDone, total: activeTotal })}</p>
              <div class="row">
                <button class="btn btn-danger btn-sm" type="button" onclick={discard}>{t('train.discardYes')}</button>
                <button class="btn btn-sm" type="button" {@attach (n: HTMLElement) => n.focus()} onclick={() => (confirmDiscard = false)}>{t('train.discardKeep')}</button>
              </div>
            </div>
          {/if}
        </div>
      {:else}
        <div class="card">
          <div class="row-between">
            <h2 class="card-title">{t('home.planTitle')}</h2>
          </div>
          <div class="time-row">
            <span class="small subtle">{t('home.duration')}</span>
            <div class="chips" role="group" aria-label={t('train.timeQuestion')}>
              {#each presets as p (p)}
                <button type="button" class="chip" aria-pressed={minutes === p} onclick={() => chooseTime(p)}>
                  {p} {t('common.minutesShort')}
                </button>
              {/each}
            </div>
            <label class="custom" for="custom-minutes">
              <span class="sr-only">{t('train.customTime')}</span>
              <input id="custom-minutes" class="input custom-input" type="number" min="3" max="120" inputmode="numeric"
                bind:value={customMinutes} onchange={applyCustom} aria-label={t('train.customTime')} />
              <span class="subtle small">{t('common.minutesShort')}</span>
            </label>
          </div>
          <hr class="sep" />
          <PlanPreview {plan} />
          <div class="row" style="margin-top: 14px;">
            <button class="btn" type="button" onclick={startTraining} disabled={plan.blocks.length === 0}>{t('train.cta')}</button>
          </div>
        </div>
      {/if}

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
      {:else}
        <div class="card link-card">
          <div class="card-title">{t('train.linkTitle')}</div>
          <p class="small subtle" style="margin-bottom: 12px;">{t('train.linkBody')}</p>
          <AccountLink />
        </div>
      {/if}
      <div class="more">
        <h2 class="small subtle">{t('home.moreTitle')}</h2>
        <button type="button" class="route" onclick={startDiagnostic}>
          <span><strong>{t('onboarding.diagnostic')}</strong><span class="small subtle">{t(app.learner.diagnostic ? 'train.diagnosticDone' : 'onboarding.quiz')}</span></span>
          <svg class="icon" viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4 6 6-6 6"/></svg>
        </button>
        <button type="button" class="route" onclick={() => setView('games')}>
          <span><strong>{t('home.gamesTitle')}</strong><span class="small subtle">{t('home.gamesBody')}</span></span>
          <svg class="icon" viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4 6 6-6 6"/></svg>
        </button>
      </div>
    </aside>
  </div>
{/if}

{#snippet draftCard()}
  <div class="card resume-card">
    <div class="card-title">{t('train.draftTitle')}</div>
    <p class="subtle small">{t('train.draftBody', { n: draftCount })}</p>
    <div class="row" style="margin-top: 10px;">
      <button class="btn btn-primary" type="button" onclick={startDiagnostic}>{t('train.draftContinue')}</button>
      <button class="btn btn-ghost" type="button" onclick={() => { discardDraft(); draftCount = 0 }}>{t('train.draftDiscard')}</button>
    </div>
  </div>
{/snippet}

<style>
  @media (hover: hover) and (prefers-reduced-motion: no-preference) {
    .door:hover { transform: translateY(-2px); box-shadow: 0 8px 22px -14px rgb(0 0 0 / 0.7); }
    .door:hover .door-go { transform: translateX(3px); }
  }
  .door-go { transition: transform .18s ease; }
  @media (prefers-reduced-motion: no-preference) {
    .doors .door { animation: door-in 320ms ease-out both; }
    .doors .door:nth-child(2) { animation-delay: 50ms; }
    .doors .door:nth-child(3) { animation-delay: 100ms; }
  }
  @keyframes door-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
  .coach-week { margin: 0 0 20px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--radius-sm); display: grid; gap: 10px; }
  .coach-week h2 { font-size: var(--text-small, 0.875rem); font-weight: 600; }
  .week-strip { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
  .week-strip li { display: grid; gap: 2px; padding: 6px 8px; border: 1px solid var(--border); border-radius: var(--radius-sm); min-width: 0; }
  .week-strip li.past { opacity: 0.55; }
  .week-strip li.today { border-color: var(--accent); background: var(--accent-soft); }
  .week-strip li { transition: background-color 200ms ease, border-color 200ms ease, opacity 200ms ease; }
  @media (max-width: 640px) {
    .week-strip { grid-template-columns: 1fr; gap: 4px; }
    .week-strip li { grid-template-columns: 4.5em 1fr; align-items: baseline; padding: 5px 10px; }
  }
  .doors {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
    margin-bottom: 26px;
  }
  .door {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    text-align: left;
    padding: 18px 20px 16px;
    min-height: 196px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    color: var(--ink);
    cursor: pointer;
    transition: border-color .15s ease, background-color .15s ease, transform .18s ease, box-shadow .18s ease;
  }
  .door:hover { border-color: var(--border-strong, var(--muted)); background: var(--surface-2); }
  .door.recommended { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
  .door-head { display: flex; align-items: center; justify-content: space-between; width: 100%; margin-bottom: 6px; }
  .door-head img { width: 34px; height: 34px; background: var(--board-dark); padding: 2px; border-radius: var(--radius-sm); }
  .door-flag { color: var(--accent); font-weight: 600; }
  .door-title { font-size: var(--text-title); font-weight: 640; line-height: 1.25; padding-right: 22px; }
  .door-reason { color: var(--ink); }
  .door-body { color: var(--muted); }
  .door-status { margin-top: auto; padding-top: 8px; }
  .door-go { position: absolute; right: 16px; bottom: 16px; color: var(--muted); }
  .door:hover .door-go, .door.recommended .door-go { color: var(--accent); }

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
  .more .route { grid-template-columns: 1fr auto; padding: 12px 2px; }
  .more h2 { font-weight: 540; margin-bottom: 2px; }
  .route img { width: 32px; background: var(--board-dark); padding: 2px; border-radius: var(--radius-sm); }
  .route strong { display: block; font-weight: 620; }
  .route .icon { color: var(--muted); }
  .route:hover strong, .route:hover .icon { color: var(--accent); }
  .time-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 12px;
  }
  .custom { display: inline-flex; align-items: center; gap: 6px; }
  @media (pointer: coarse) {
    .custom-input { --custom-h: 44px; }
  }
  .custom-input { width: 76px; min-height: var(--custom-h, 36px); padding: 6px 10px; }
  .diagnostic-banner { padding: 16px; }
  .sync-line { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding: 2px 0; }
  .error-text { color: var(--danger); }
  .resume-card { border-color: var(--accent); }
  @media (max-width: 900px) {
    .doors { grid-template-columns: 1fr; gap: 10px; margin-bottom: 20px; }
    .door { min-height: 0; padding: 14px 16px; }
    .door-head img { width: 28px; height: 28px; }
    .train-grid { grid-template-columns: 1fr; }
    .welcome { margin: 0 auto; max-width: 540px; }
    .welcome aside { grid-column: auto; grid-row: auto; }
    .route { padding-block: 11px; }
    .route strong { font-size: var(--text-label); }
    .onboarding-alt { margin-top: 20px; }
  }
</style>
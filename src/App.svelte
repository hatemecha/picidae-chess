<script lang="ts">
  import { asset } from './lib/asset'
  import { app, setView, type View } from './lib/state.svelte'
  import { t } from './lib/i18n/index.svelte'
  import TrainView from './lib/views/TrainView.svelte'
  import SessionView from './lib/views/SessionView.svelte'
  import ProgressView from './lib/views/ProgressView.svelte'
  import GamesView from './lib/views/GamesView.svelte'
  import GameReview from './lib/views/GameReview.svelte'
  import SettingsView from './lib/views/SettingsView.svelte'
  import AssessmentView from './lib/views/AssessmentView.svelte'
  import DiagnosisView from './lib/views/DiagnosisView.svelte'
  import SyncStatus from './lib/components/SyncStatus.svelte'
  import { applyUpdate } from './lib/update'
  import { applyTheme } from './lib/theme'
  import { untrack } from 'svelte'
  import { measurePending, sync } from './lib/sync.svelte'
  import { maybeRefreshCoach } from './lib/coachRun.svelte'

  $effect(() => {
    applyTheme(app.learner.settings.theme)
  })
  $effect(() => {
    document.documentElement.dataset.reducedMotion = String(!!app.learner.settings.reducedMotion)
  })

  // The AI plan rewrites itself when there is new evidence: checked when the screen changes, after a
  // game is stored or a session ends, and never in the middle of a sync.
  $effect(() => {
    if (!app.ready || sync.phase !== 'idle') return
    void app.view
    void app.gamesVersion
    void app.learner.history.length
    untrack(() => maybeRefreshCoach())
  })

  // Measure how hard the learner's mistakes were while the engine is free (never during a game against it).
  const engineFree = () => app.ready && !app.loadError && sync.phase === 'idle' && !['assessment', 'session'].includes(app.view)
  $effect(() => {
    void app.gamesVersion
    if (engineFree()) untrack(() => void measurePending(engineFree))
  })

  const tabs: { id: View; key: string }[] = [
    { id: 'train', key: 'nav.train' },
    { id: 'progress', key: 'nav.progress' },
    { id: 'games', key: 'nav.games' },
    { id: 'settings', key: 'nav.settings' }
  ]

  const viewTitle: Record<View, string> = {"train":"nav.train","session":"session.pageTitle","diagnosis":"diagnosis.title","assessment":"match.title","progress":"nav.progress","games":"nav.games","review":"review.pageTitle","settings":"nav.settings"} as Record<View, string>
  let firstView = true
  // Announce the screen change: update the title and move the focus to the new heading.
  $effect(() => {
    const view = app.view
    document.title = t(viewTitle[view]) + ' · ' + t('app.title')
    if (firstView) {
      firstView = false
      return
    }
    queueMicrotask(() => {
      const h = document.querySelector<HTMLElement>('main h1')
      if (!h) return
      h.tabIndex = -1
      h.focus({ preventScroll: true })
    })
  })

  function focusHeading() {
    const h = document.querySelector<HTMLElement>('main h1')
    if (!h) return
    h.tabIndex = -1
    h.focus()
  }

  // When an action removes the control that had the focus (a button that is replaced by its result),
  // the focus goes to the marked next step, or to the screen heading, never to the page body.
  $effect(() => {
    let before: Element | null = null
    // With a pointer the focus has not moved yet at pointerdown: remember the control that was pressed.
    const remember = (e: Event) => {
      const t = e.target instanceof Element ? e.target.closest('button, a, input, select, textarea, [tabindex]') : null
      before = e.type === 'pointerdown' ? t : document.activeElement
    }
    const settle = () => {
      const lost = before
      before = null
      if (!lost || lost === document.body) return
      // Check a few times: async actions first disable the control and remove it a moment later.
      let tries = 0
      const check = () => {
        const active = document.activeElement
        if (active && active !== document.body && active !== lost) return
        const gone = !lost.isConnected
        const blocked = !gone && (lost as HTMLButtonElement).disabled
        if (!gone && !blocked) return
        if (gone) {
          const next = document.querySelector<HTMLElement>('[data-focus-fallback]')
          if (next) next.focus()
          else focusHeading()
          return
        }
        if (++tries < 40) setTimeout(check, 50)
      }
      setTimeout(check, 0)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') settle()
    }
    document.addEventListener('pointerdown', remember, true)
    document.addEventListener('keydown', remember, true)
    document.addEventListener('click', settle)
    document.addEventListener('keyup', onKey)
    return () => {
      document.removeEventListener('pointerdown', remember, true)
      document.removeEventListener('keydown', remember, true)
      document.removeEventListener('click', settle)
      document.removeEventListener('keyup', onKey)
    }
  })

  function nav(id: View) {
    setView(id)
  }
</script>

<div class="app-shell">
  <a class="skip-link" href="#main" onclick={(e) => { e.preventDefault(); focusHeading() }}>{t('app.skip')}</a>
  <header class="topbar">
    <div class="topbar-inner">
      <button class="brand" type="button" onclick={() => nav('train')} aria-label={t('app.title') + ' — ' + t('nav.train')}>
        <img class="brand-mark" src={asset('icon.svg')} alt="" aria-hidden="true" />
        <span>{t('app.title')}</span>
      </button>
      <span class="topbar-status"><SyncStatus compact /></span>
      <nav class="nav" aria-label={t('nav.primaryLabel')}>
        {#each tabs as tab (tab.id)}
          <button
            type="button"
            class={app.view === tab.id || (tab.id === 'train' && (app.view === 'session' || app.view === 'assessment' || app.view === 'diagnosis')) || (tab.id === 'games' && app.view === 'review') ? 'active' : ''}
            aria-current={app.view === tab.id ? 'page' : undefined}
            onclick={() => nav(tab.id)}
          >
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              {#if tab.id === 'train'}
                <path d="M4 20h16l-2-4H6zM7 16c1-2 3-4 3-6a4 4 0 1 1 4 0c0 2 2 4 3 6M9 10h6"/>
              {:else if tab.id === 'progress'}
                <path d="M4 19V13m7 6V8m7 11V4"/>
              {:else if tab.id === 'games'}
                <rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>
              {:else}
                <path d="M3 7h3m6 0h9M3 17h9m6 0h3"/><circle cx="9" cy="7" r="3"/><circle cx="15" cy="17" r="3"/>
              {/if}
            </svg>
            {t(tab.key)}
          </button>
        {/each}
      </nav>
    </div>
  </header>

  <main class="page" id="main">
    {#if !app.ready}
      <p class="subtle" role="status">{t('common.loading')}</p>
    {:else}
      {#if app.loadError}
        <div class="banner banner-danger row-between small" role="alert" style="margin-bottom: 16px;">
          <span>{t('app.loadError')}</span>
          <button class="btn btn-sm" type="button" onclick={() => setView('settings')}>{t('app.loadErrorCta')}</button>
        </div>
      {/if}
      {#if app.updateAvailable}
        <div class="banner banner-ok row-between small" role="status" style="margin-bottom: 16px;">
          <span>{t('app.updateAvailable')}</span>
          <button class="btn btn-sm" type="button" onclick={applyUpdate}>{t('app.updateApply')}</button>
        </div>
      {/if}
      {#if app.saveError}
        <div class="banner banner-danger" role="alert" style="margin-bottom: 16px;">{app.saveError}</div>
      {/if}
      {#if app.view === 'train'}
        <TrainView />
      {:else if app.view === 'session'}
        <SessionView />
      {:else if app.view === 'assessment'}
        <AssessmentView />
      {:else if app.view === 'diagnosis'}
        <DiagnosisView />
      {:else if app.view === 'progress'}
        <ProgressView />
      {:else if app.view === 'games'}
        <GamesView />
      {:else if app.view === 'review'}
        <GameReview />
      {:else if app.view === 'settings'}
        <SettingsView />
      {/if}
    {/if}
  </main>
</div>

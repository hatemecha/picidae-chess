<script lang="ts">
  import { asset } from '../asset'
  import { app, deleteAllData, exportDataJson, importDataJson, persistSoon, reportPayload, updateGameFilter, updateSettings } from '../state.svelte'
  import { untrack } from 'svelte'
  import { coachProviders, CoachError, DEFAULT_MODELS, listModels, type ModelOption } from '../coachLlm'
  import { SPEEDS, type CoachSettings, type Speed } from '../domain/types'
  import { t } from '../i18n/index.svelte'

  let notice = $state<{ kind: 'ok' | 'error'; text: string } | null>(null)
  let confirmDelete = $state(false)
  let fileInput = $state<HTMLInputElement | null>(null)

  function setDefaultMinutes(event: Event) {
    const n = Number((event.currentTarget as HTMLInputElement).value)
    if (Number.isFinite(n)) updateSettings({ defaultMinutes: Math.min(120, Math.max(3, Math.round(n))) })
  }
  function setDepth(event: Event) {
    const n = Number((event.currentTarget as HTMLInputElement).value)
    if (Number.isFinite(n)) updateSettings({ engineDepth: Math.min(18, Math.max(6, Math.round(n))) })
  }
  function setBulkDepth(event: Event) {
    const n = Number((event.currentTarget as HTMLInputElement).value)
    if (Number.isFinite(n)) updateSettings({ bulkDepth: Math.min(18, Math.max(6, Math.round(n))) })
  }
  function toggleSpeed(s: Speed) {
    const on = app.learner.settings.speeds
    const next = SPEEDS.filter((x) => (x === s ? !on.includes(x) : on.includes(x)))
    if (next.length) updateGameFilter({ speeds: next })
  }
  function setSyncGames(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const n = Number(input.value)
    if (Number.isFinite(n) && n > 0) updateGameFilter({ syncGames: Math.min(300, Math.max(10, Math.round(n))) })
    input.value = String(app.learner.settings.syncGames)
  }
  function exportAll() {
    const blob = new Blob([exportDataJson()], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = t('export.filename')
    a.click()
    URL.revokeObjectURL(url)
  }
  function chooseFile() {
    fileInput?.click()
  }
  async function onFile(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      const text = await file.text()
      await importDataJson(text)
      notice = { kind: 'ok', text: t('settings.importOk') }
    } catch (e) {
      notice = { kind: 'error', text: t('settings.importError') }
    }
  }
  const coach = $derived(app.learner.settings.coach)
  let showPayload = $state(false)
  const payloadJson = $derived(showPayload ? JSON.stringify(reportPayload(), null, 1) : '')
  function toggleCoach(on: boolean) {
    if (on) updateSettings({ coach: { provider: 'manual', apiKey: '', model: '', baseUrl: 'https://openrouter.ai/api/v1' } })
    else {
      delete app.learner.settings.coach
      persistSoon()
    }
  }
  function setCoach(patch: Partial<CoachSettings>) {
    if (!coach) return
    const next = { ...coach, ...patch }
    if (patch.provider && patch.provider !== coach.provider && (!coach.model || coach.model === DEFAULT_MODELS[coach.provider])) next.model = DEFAULT_MODELS[patch.provider]
    updateSettings({ coach: next })
  }
  const field = (e: Event) => (e.currentTarget as HTMLInputElement).value.trim()

  // Models available to the learner's account, loaded from the provider.
  let models = $state<ModelOption[]>([])
  let modelsState = $state<'idle' | 'loading' | 'error'>('idle')
  let modelsError = $state('')
  let otherModel = $state(false)
  let modelsRequest: AbortController | null = null
  async function loadModels() {
    modelsRequest?.abort()
    models = []
    modelsError = ''
    const c = app.learner.settings.coach
    if (!c || c.provider === 'manual' || (c.provider !== 'opencode' && c.provider !== 'opencodeGo' && !c.apiKey)) {
      modelsState = 'idle'
      return
    }
    const request = new AbortController()
    modelsRequest = request
    modelsState = 'loading'
    try {
      models = await listModels($state.snapshot(c), request.signal)
      modelsState = 'idle'
      otherModel = !!c.model && models.length > 0 && !models.some((m) => m.id === c.model)
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
      modelsState = 'error'
      modelsError = e instanceof CoachError ? t('coach.report.error.' + e.kind, { status: e.status ?? '' }) : t('coach.report.error.network')
    }
  }
  // Reload when the feature is turned on, the provider changes or data is imported.
  $effect(() => {
    void app.learner.settings.coach?.provider
    untrack(() => void loadModels())
  })
  const priceFmt = $derived(new Intl.NumberFormat(app.learner.settings.lang, { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
  function modelLabel(m: ModelOption): string {
    return m.input !== undefined && m.output !== undefined
      ? t('settings.coachModelPrice', { name: m.name, input: priceFmt.format(m.input), output: priceFmt.format(m.output) })
      : m.name
  }
  function chooseModel(e: Event) {
    const v = (e.currentTarget as HTMLSelectElement).value
    if (v === '__other') otherModel = true
    else {
      otherModel = false
      setCoach({ model: v })
    }
  }
  function chooseProvider(prov: CoachSettings['provider']) {
    setCoach({ provider: prov })
    otherModel = false
  }

  async function removeAll() {
    await deleteAllData()
    confirmDelete = false
    notice = null
  }
</script>

<div class="page-head">
  <h1>{t('settings.title')}</h1>
</div>

<div class="settings-grid">
  <section class="stack">
    {#if notice}
      <div class="banner {notice.kind === 'error' ? 'banner-danger' : 'banner-ok'} small" role="status">{notice.text}</div>
    {/if}
    <div class="card stack">
      <div class="field" role="group" aria-labelledby="lang-label">
        <span class="field-label" id="lang-label">{t('settings.language')}</span>
        <div class="chips">
          {#each ['es', 'en'] as const as l (l)}
            <button type="button" class="chip" lang={l} aria-pressed={app.learner.settings.lang === l} onclick={() => updateSettings({ lang: l })}>{l === 'es' ? t('settings.languageEs') : t('settings.languageEn')}</button>
          {/each}
        </div>
      </div>

      <div class="field" role="group" aria-labelledby="theme-label">
        <span class="field-label" id="theme-label">{t('settings.theme')}</span>
        <div class="chips">
          {#each ['dark', 'light', 'system'] as const as mode (mode)}
            <button type="button" class="chip" aria-pressed={app.learner.settings.theme === mode} onclick={() => updateSettings({ theme: mode })}>{t('settings.theme.' + mode)}</button>
          {/each}
        </div>
      </div>

      <label class="bird-option" for="bird-knights">
        <input id="bird-knights" type="checkbox" checked={app.learner.settings.woodpeckerKnights} onchange={(e) => updateSettings({ woodpeckerKnights: (e.currentTarget as HTMLInputElement).checked })} />
        <span class="bird-tile" aria-hidden="true"><img src={asset('pieces/picidae/wN.svg')} alt="" /><img src={asset('pieces/picidae/bN.svg')} alt="" /></span>
        <span>
          <span class="field-label">{t('settings.woodpecker')}</span>
          <span class="field-hint" style="display: block;">{t('settings.woodpeckerDesc')}</span>
        </span>
      </label>

      <label class="field" for="minutes-setting">
        <span class="field-label">{t('settings.defaultMinutes')}</span>
        <span class="row" style="gap: 8px; align-items: center;"><input id="minutes-setting" class="input short-input" type="number" min="3" max="120" value={app.learner.settings.defaultMinutes} onchange={setDefaultMinutes} /><span class="small subtle">{t('common.minUnit')}</span></span>
      </label>

      <div>
        <label class="check-row" for="no-pressure">
          <input id="no-pressure" type="checkbox" checked={app.learner.settings.noPressure} onchange={(e) => updateSettings({ noPressure: (e.currentTarget as HTMLInputElement).checked })} />
          <span>
            <span class="field-label">{t('settings.noPressure')}</span>
            <span class="field-hint" style="display: block;">{t('settings.noPressureDesc')}</span>
          </span>
        </label>
        <label class="check-row" for="coordinates">
          <input id="coordinates" type="checkbox" checked={app.learner.settings.showCoordinates} onchange={(e) => updateSettings({ showCoordinates: (e.currentTarget as HTMLInputElement).checked })} />
          <span class="field-label">{t('settings.coordinates')}</span>
        </label>
        <label class="check-row" for="reduced-motion">
          <input id="reduced-motion" type="checkbox" checked={app.learner.settings.reducedMotion} onchange={(e) => updateSettings({ reducedMotion: (e.currentTarget as HTMLInputElement).checked })} />
          <span class="field-label">{t('settings.reducedMotion')}</span>
        </label>
        <label class="check-row" for="sound">
          <input id="sound" type="checkbox" checked={app.learner.settings.sound} onchange={(e) => updateSettings({ sound: (e.currentTarget as HTMLInputElement).checked })} />
          <span>
            <span class="field-label">{t('settings.sound')}</span>
            <span class="field-hint" style="display: block;">{t('settings.soundDesc')}</span>
          </span>
        </label>
      </div>

      <label class="check-row" for="auto-sync-setting">
        <input id="auto-sync-setting" type="checkbox" checked={app.learner.settings.autoSync} onchange={(e) => updateSettings({ autoSync: (e.currentTarget as HTMLInputElement).checked })} />
        <span>
          <span class="field-label">{t('settings.autoSync')}</span>
          <span class="field-hint" style="display: block;">{t('settings.autoSyncDesc')}</span>
        </span>
      </label>

      <div class="field" role="group" aria-labelledby="speeds-label" aria-describedby="speeds-hint">
        <span class="field-label" id="speeds-label">{t('settings.speeds')}</span>
        <div class="chips">
          {#each SPEEDS as s (s)}
            {const on = $derived(app.learner.settings.speeds.includes(s))}
            <button type="button" class="chip" aria-pressed={on} disabled={on && app.learner.settings.speeds.length === 1} onclick={() => toggleSpeed(s)}>{t('settings.speed.' + s)}</button>
          {/each}
        </div>
        <span class="field-hint" id="speeds-hint">{t('settings.speedsDesc')}</span>
      </div>

      <label class="field" for="sync-games-setting">
        <span class="field-label">{t('settings.syncGames')}</span>
        <input id="sync-games-setting" class="input short-input" type="number" min="10" max="300" value={app.learner.settings.syncGames} onchange={setSyncGames} />
        <span class="field-hint">{t('settings.syncGamesDesc')}</span>
      </label>

      <details class="advanced">
        <summary class="field-label">{t('settings.advanced')}</summary>
        <div class="stack advanced-body">
          <label class="field" for="depth-setting">
            <span class="field-label">{t('settings.engineDepth')}</span>
            <input id="depth-setting" class="input short-input" type="number" min="6" max="18" value={app.learner.settings.engineDepth} onchange={setDepth} />
            <span class="field-hint">{t('settings.engineDepthDesc')}</span>
          </label>

          <label class="field" for="bulk-depth-setting">
            <span class="field-label">{t('settings.bulkDepth')}</span>
            <input id="bulk-depth-setting" class="input short-input" type="number" min="6" max="18" value={app.learner.settings.bulkDepth} onchange={setBulkDepth} />
            <span class="field-hint">{t('settings.bulkDepthDesc')}</span>
          </label>
        </div>
      </details>
    </div>

    <div class="card stack">
      <h2 class="card-title">{t('settings.coachTitle')}</h2>
      <p class="small subtle">{t('settings.coachIntro')}</p>
      <label class="check-row" for="coach-on">
        <input id="coach-on" type="checkbox" checked={!!coach} onchange={(e) => toggleCoach((e.currentTarget as HTMLInputElement).checked)} />
        <span class="field-label">{t('settings.coachOn')}</span>
      </label>
      {#if coach}
        <div class="field" role="group" aria-labelledby="coach-provider-label">
          <span class="field-label" id="coach-provider-label">{t('settings.coachProvider')}</span>
          <div class="chips">
            {#each coachProviders(coach.provider) as prov (prov)}
              <button type="button" class="chip" aria-pressed={coach.provider === prov} onclick={() => chooseProvider(prov)}>{t('settings.coachProvider.' + prov)}</button>
            {/each}
          </div>
        </div>
        {#if coach.provider === 'manual'}
          <p class="small">{t('settings.coachManualHint')}</p>
        {:else}
          {#if coach.provider === 'opencode'}<p class="small">{t('settings.coachOpencodeHint')}</p>{:else if coach.provider === 'opencodeGo'}<p class="small">{t('settings.coachOpencodeGoHint')}</p>{/if}
          <label class="field" for="coach-key">
            <span class="field-label">{t('settings.coachKey')}</span>
            <input id="coach-key" class="input" type="password" autocomplete="off" spellcheck="false" value={coach.apiKey} oninput={(e) => setCoach({ apiKey: field(e) })} onchange={() => void loadModels()} />
            <span class="field-hint">{t('settings.coachKeyHint')}</span>
          </label>
          <div class="field">
            <div class="row-between">
              <label class="field-label" for="coach-model">{t('settings.coachModel')}</label>
              <button class="link-btn tiny" type="button" onclick={() => void loadModels()} disabled={modelsState === 'loading'}>{t('settings.coachModelsRefresh')}</button>
            </div>
            {#if models.length && !otherModel}
              <select id="coach-model" class="input" value={coach.model} onchange={chooseModel}>
                {#if !coach.model}<option value="" disabled>{t('settings.coachModelPick')}</option>{/if}
                {#each models as m (m.id)}<option value={m.id}>{modelLabel(m)}</option>{/each}
                <option value="__other">{t('settings.coachModelOther')}</option>
              </select>
            {:else}
              <input id="coach-model" class="input" type="text" spellcheck="false" value={coach.model} placeholder={coach.provider === 'openai' ? 'gpt-…' : ''} onchange={(e) => setCoach({ model: field(e) })} />
              {#if models.length}<button class="link-btn tiny" type="button" style="justify-self: start;" onclick={() => (otherModel = false)}>{t('settings.coachModelBack')}</button>{/if}
            {/if}
            {#if modelsState === 'loading'}
              <span class="field-hint" role="status">{t('settings.coachModelLoading')}</span>
            {:else if modelsState === 'error'}
              <span class="field-hint" role="alert">{t('settings.coachModelsError', { reason: modelsError })}</span>
            {:else if coach.provider !== 'opencode' && coach.provider !== 'opencodeGo' && !coach.apiKey}
              <span class="field-hint">{t('settings.coachModelsNeedKey')}</span>
            {/if}
          </div>
          {#if coach.provider === 'openai'}
            <label class="field" for="coach-url">
              <span class="field-label">{t('settings.coachUrl')}</span>
              <input id="coach-url" class="input" type="url" spellcheck="false" value={coach.baseUrl} onchange={(e) => { setCoach({ baseUrl: field(e) }); void loadModels() }} />
              <span class="field-hint">{t('settings.coachUrlHint')}</span>
            </label>
          {/if}
        {/if}
        {#if coach.provider !== 'manual'}
          <label class="check-row" for="coach-auto">
            <input id="coach-auto" type="checkbox" checked={coach.auto !== false} onchange={(e) => setCoach({ auto: (e.currentTarget as HTMLInputElement).checked })} />
            <span class="field-label">{t('settings.coachAuto')}</span>
          </label>
          <p class="field-hint">{t('settings.coachAutoHint')}</p>
        {/if}
        <p class="small">{t(coach.provider === 'manual' ? 'settings.coachPrivacyManual' : 'settings.coachPrivacy')}</p>
        <details bind:open={showPayload}>
          <summary class="small">{t('settings.coachPayload')}</summary>
          {#if showPayload}<pre class="payload tiny">{payloadJson}</pre>{/if}
        </details>
      {/if}
    </div>

    <div class="card stack">
      <h2 class="card-title">{t('settings.dataTitle')}</h2>
      <p class="small subtle">{t('settings.dataNote')}</p>
      <div class="row">
        <button class="btn" type="button" onclick={exportAll}>{t('settings.export')}</button>
        <button class="btn" type="button" onclick={chooseFile}>{t('settings.import')}</button>
        <input class="sr-only" tabindex="-1" aria-hidden="true" type="file" accept="application/json,.json" bind:this={fileInput} onchange={onFile} />
      </div>
      <hr class="sep" />
      {#if !confirmDelete}
        <div>
          <button class="btn btn-danger" type="button" onclick={() => (confirmDelete = true)}>{t('settings.deleteAll')}</button>
        </div>
      {:else}
        <div class="banner banner-danger small" role="alert">
          <strong>{t('settings.deleteTitle')}</strong>
          <p style="margin-top: 4px;">{t('settings.deleteBody')}</p>
          <div class="row" style="margin-top: 10px;">
            <button class="btn btn-danger" type="button" onclick={removeAll}>{t('settings.deleteConfirm')}</button>
            <button class="btn btn-ghost" type="button" onclick={() => (confirmDelete = false)}>{t('common.cancel')}</button>
          </div>
        </div>
      {/if}
    </div>
  </section>

  <aside class="stack">
    <div class="card">
      <h2 class="card-title">{t('settings.aboutTitle')}</h2>
      <p class="small" style="margin-top: 6px;">{t('settings.aboutBody')}</p>
      <p class="small subtle" style="margin-top: 8px;">{t('about.disclaimer')}</p>
      <p class="tiny subtle" style="margin-top: 12px;">{t('settings.version')}</p>
      <p class="tiny subtle" style="margin-top: 6px;">{t('settings.license')}</p>
    </div>
    <details class="card small">
      <summary class="card-title" style="cursor: pointer; margin-bottom: 0;">{t('settings.methodology')}</summary>
      <div class="stack-sm" style="margin-top: 10px;">
        <p>{t('settings.method.woodpecker')}</p>
        <p>{t('settings.method.fsrs')}</p>
        <p>{t('settings.method.practice')}</p>
        <p>{t('settings.method.limits')}</p>
      </div>
    </details>
  </aside>
</div>

<style>
  .payload { max-height: 320px; overflow: auto; background: var(--surface-2); padding: 10px; border-radius: var(--radius-sm); white-space: pre-wrap; word-break: break-word; margin-top: 8px; }
  .bird-option {
    display: flex;
    align-items: center;
    gap: 10px;
    cursor: pointer;
  }
  .bird-option input {
    width: 17px;
    height: 17px;
    accent-color: var(--accent);
    flex: none;
  }
  .bird-tile {
    display: flex;
    border-radius: var(--radius-xs);
    background: var(--board-light);
  }
  .bird-tile img {
    width: 34px;
    height: 34px;
  }

  .settings-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 330px;
    gap: 20px;
    align-items: start;
  }
  .short-input {
    max-width: 120px;
  }
  @media (max-width: 860px) {
    .settings-grid {
      grid-template-columns: 1fr;
    }
  }
  .advanced {
    border-top: 1px solid var(--border);
    padding-top: 12px;
  }
  .advanced summary {
    cursor: pointer;
  }
  .advanced-body {
    margin-top: 12px;
  }
</style>

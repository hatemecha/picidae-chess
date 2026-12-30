<script lang="ts">
  import { app, deleteAllData, exportDataJson, importDataJson, updateSettings } from '../state.svelte'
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
        <span class="bird-tile" aria-hidden="true"><img src="/pieces/picidae/wN.svg" alt="" /><img src="/pieces/picidae/bN.svg" alt="" /></span>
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

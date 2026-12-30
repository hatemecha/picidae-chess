<script lang="ts">
  import { app, persistSoon, reportPayload, setView } from '../state.svelte'
  import { t } from '../i18n/index.svelte'
  import { CoachError, manualPrompt, reportBlocks, requestReport } from '../coachLlm'
  import { relativeTime } from '../time'

  const MAX_REPORT = 20000
  const coach = $derived(app.learner.settings.coach)
  const manual = $derived(coach?.provider === 'manual')
  const ready = $derived(!!coach && (manual || (!!coach.apiKey && !!coach.model && (coach.provider !== 'openai' || !!coach.baseUrl))))
  const report = $derived(app.learner.coachReport)
  const blocks = $derived(report ? reportBlocks(report.text) : [])
  let busy = $state(false)
  let error = $state<string | null>(null)
  let controller: AbortController | null = null
  let pasting = $state(false)
  let pasted = $state('')
  let copyState = $state<'idle' | 'copied' | 'failed'>('idle')
  let promptText = $state('')

  async function generate() {
    if (!coach || busy) return
    busy = true
    error = null
    controller = new AbortController()
    try {
      const { text, cost } = await requestReport($state.snapshot(coach), reportPayload(), controller.signal)
      app.learner.coachReport = { text, at: Date.now(), model: coach.model, ...(cost !== undefined ? { cost } : {}) }
      persistSoon()
    } catch (e) {
      if ((e as Error).name === 'AbortError') error = null
      else if (e instanceof CoachError) error = t('coach.report.error.' + e.kind, { status: e.status ?? '' })
      else error = t('coach.report.error.http', { status: '' })
    } finally {
      busy = false
      controller = null
    }
  }

  async function copyPrompt() {
    promptText = manualPrompt(reportPayload())
    pasting = true
    try {
      await navigator.clipboard.writeText(promptText)
      copyState = 'copied'
    } catch {
      copyState = 'failed'
    }
  }

  function savePasted() {
    const text = pasted.trim().slice(0, MAX_REPORT)
    if (!text) return
    app.learner.coachReport = { text, at: Date.now(), model: '' }
    persistSoon()
    pasting = false
    pasted = ''
    copyState = 'idle'
  }
</script>

{#if !coach}
  <p class="tiny subtle">{t('coach.report.offer')} <button class="link-btn" type="button" onclick={() => setView('settings')}>{t('coach.report.toSettings')}</button></p>
{:else}
  <section class="card report" aria-labelledby="report-title">
    <div class="row-between">
      <h2 id="report-title">{t('coach.report.title')}</h2>
      {#if manual}
        {#if !pasting}<button class="btn btn-sm" type="button" onclick={copyPrompt}>{t('coach.report.copy')}</button>{/if}
      {:else if ready}
        {#if busy}
          <button class="btn btn-sm" type="button" onclick={() => controller?.abort()}>{t('common.cancel')}</button>
        {:else}
          <button class="btn btn-sm" type="button" onclick={generate}>{t(report ? 'coach.report.regenerate' : 'coach.report.generate')}</button>
        {/if}
      {/if}
    </div>
    {#if !ready}
      <p class="small" style="margin-top: 8px;">{t(coach.apiKey ? 'coach.report.incomplete' : 'coach.report.noKey')} <button class="link-btn" type="button" onclick={() => setView('settings')}>{t('coach.report.toSettings')}</button></p>
    {/if}
    {#if pasting}
      <div class="paste stack">
        <p class="small" role="status">{t(copyState === 'failed' ? 'coach.report.copyFailed' : 'coach.report.copied')}</p>
        {#if copyState === 'failed'}<textarea class="input prompt-text tiny" readonly rows="6" aria-label={t('coach.report.copy')} value={promptText}></textarea>{/if}
        <label class="field" for="report-paste">
          <span class="field-label">{t('coach.report.pasteLabel')}</span>
          <textarea id="report-paste" class="input" rows="8" maxlength={MAX_REPORT} bind:value={pasted}></textarea>
        </label>
        <div class="row-gap">
          <button class="btn btn-primary btn-sm" type="button" disabled={!pasted.trim()} onclick={savePasted}>{t('coach.report.save')}</button>
          <button class="btn btn-sm" type="button" onclick={() => { pasting = false; pasted = ''; copyState = 'idle' }}>{t('common.cancel')}</button>
        </div>
      </div>
    {/if}
    {#if busy}<p class="small subtle" role="status" style="margin-top: 8px;">{t('coach.report.busy')}</p>{/if}
    {#if error}<p class="small error-text" role="alert" style="margin-top: 8px;">{error}</p>{/if}
    {#if report && !busy}
      <div class="report-body">
        {#each blocks as b, i (i)}
          {#if b.kind === 'p'}<p>{b.text}</p>{:else}<ul>{#each b.items as item, j (j)}<li>{item}</li>{/each}</ul>{/if}
        {/each}
      </div>
      <p class="tiny subtle">{report.model ? t('coach.report.meta', { when: relativeTime(report.at), model: report.model }) : t('coach.report.metaManual', { when: relativeTime(report.at) })}{report.cost !== undefined ? ' ' + t('coach.report.cost', { cost: report.cost < 0.01 ? '< 0,01' : report.cost.toFixed(3) }) : ''}</p>
    {:else if ready && !busy && !error && !pasting}
      <p class="small subtle" style="margin-top: 8px;">{t(manual ? 'coach.report.emptyManual' : 'coach.report.empty')}</p>
    {/if}
  </section>
{/if}

<style>
  .report h2 { font-size: var(--text-title); }
  .report-body { display: grid; gap: 10px; margin: 12px 0 10px; max-width: 68ch; }
  .report-body ul { margin: 0; padding-left: 20px; display: grid; gap: 4px; }
  .error-text { color: var(--danger); }
  .paste { margin-top: 12px; max-width: 68ch; }
  .paste textarea { width: 100%; resize: vertical; font: inherit; }
  .prompt-text { font-family: var(--font-mono, monospace); }
  .row-gap { display: flex; gap: 8px; flex-wrap: wrap; }
</style>

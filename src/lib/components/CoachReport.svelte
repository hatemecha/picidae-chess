<script lang="ts">
  import { app, applyCoachPlan, clearCoachPlan, conceptNow, reportPayload, setView, updateSettings } from '../state.svelte'
  import { t } from '../i18n/index.svelte'
  import { manualPrompt, reportBlocks } from '../coachLlm'
  import { coachAutoOn, coachRun, generateCoachReport, storeCoachAnswer } from '../coachRun.svelte'
  import { coachProgress, effectiveSkip, focusSettled, type CoachPlan } from '../domain/coachPlan'
  import { compTitle } from '../profileText'
  import { relativeTime } from '../time'
  import CoachProgress from './CoachProgress.svelte'

  const MAX_REPORT = 20000
  const coach = $derived(app.learner.settings.coach)
  const manual = $derived(coach?.provider === 'manual')
  const ready = $derived(!!coach && (manual || (!!coach.apiKey && !!coach.model && (coach.provider !== 'openai' || !!coach.baseUrl))))
  const report = $derived(app.learner.coachReport)
  const applied = $derived(app.learner.coachPlan)
  const auto = $derived(coachAutoOn())
  /** What to show: the plan in force, or a proposal that was not applied (automatic updates off). */
  const proposal = $derived(report?.plan && (!applied || applied.sourceAt !== report.at) ? report.plan : undefined)
  const shown = $derived<CoachPlan | undefined>(applied ?? proposal)
  const progress = $derived(applied ? coachProgress(applied, Date.now()) : undefined)
  const skipInForce = $derived(applied ? new Set(effectiveSkip(applied, (id) => conceptNow(id))) : undefined)
  const legacyBlocks = $derived(report && !report.plan ? reportBlocks(report.text) : [])
  let pasting = $state(false)
  let pasted = $state('')
  let copyState = $state<'idle' | 'copied' | 'failed'>('idle')
  let promptText = $state('')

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
    const text = pasted.trim()
    if (!text) return
    storeCoachAnswer(text, '')
    pasting = false
    pasted = ''
    copyState = 'idle'
  }

  function setAuto(on: boolean) {
    if (coach) updateSettings({ coach: { ...coach, auto: on } })
  }

  const doneDays = $derived(new Set(applied?.done.map((d) => d.day) ?? []))
</script>

{#if !coach}
  <p class="tiny subtle">{t('coach.report.offer')} <button class="link-btn" type="button" onclick={() => setView('settings')}>{t('coach.report.toSettings')}</button></p>
{:else}
  <section class="card report" id="coach-report" aria-labelledby="report-title">
    <div class="row-between head">
      <div>
        <h2 id="report-title">{t('coach.report.title')}</h2>
        {#if applied}
          <p class="tiny subtle">{t(auto && !manual ? 'coach.status.auto' : 'coach.status.manual', { when: relativeTime(applied.appliedAt) })}{report?.cost !== undefined && report.at === applied.sourceAt ? ' ' + t('coach.report.cost', { cost: report.cost < 0.01 ? '< 0,01' : report.cost.toFixed(3) }) : ''}</p>
        {/if}
      </div>
      {#if manual}
        {#if !pasting}<button class="btn btn-sm" type="button" onclick={copyPrompt}>{t('coach.report.copy')}</button>{/if}
      {:else if ready && !coachRun.busy}
        <button class="btn btn-sm" type="button" onclick={() => void generateCoachReport()}>{t(shown ? 'coach.report.regenerate' : 'coach.report.generate')}</button>
      {/if}
    </div>
    {#if !ready}
      <p class="small">{t(coach.apiKey ? 'coach.report.incomplete' : 'coach.report.noKey')} <button class="link-btn" type="button" onclick={() => setView('settings')}>{t('coach.report.toSettings')}</button></p>
    {/if}
    <CoachProgress />
    {#if coachRun.error && !coachRun.busy}<p class="small error-text" role="alert">{coachRun.error}</p>{/if}
    {#if pasting}
      <div class="paste stack">
        <p class="small" role="status">{t(copyState === 'failed' ? 'coach.report.copyFailed' : 'coach.report.copied')}</p>
        {#if copyState === 'failed'}<textarea class="input prompt-text tiny" readonly rows="6" aria-label={t('coach.report.copy')} value={promptText}></textarea>{/if}
        <label class="field" for="report-paste">
          <span class="field-label">{t('coach.report.pasteLabel')}</span>
          <textarea id="report-paste" class="input" rows="8" maxlength={MAX_REPORT * 2} bind:value={pasted}></textarea>
        </label>
        <div class="row-gap">
          <button class="btn btn-primary btn-sm" type="button" disabled={!pasted.trim()} onclick={savePasted}>{t('coach.report.save')}</button>
          <button class="btn btn-sm" type="button" onclick={() => { pasting = false; pasted = ''; copyState = 'idle' }}>{t('common.cancel')}</button>
        </div>
      </div>
    {/if}

    {#if shown}
      <div class="plan">
        {#if proposal}<p class="small proposal-note">{t('coach.plan.proposalNote')}</p>{/if}
        {#if shown.why}
          <p class="why">{shown.why}</p>
        {:else if report?.text && (proposal || report.at === applied?.sourceAt)}
          <details class="old-text">
            <summary class="small">{t('coach.report.oldText')}</summary>
            <div class="report-body">
              {#each reportBlocks(report.text) as b, i (i)}
                {#if b.kind === 'p'}<p>{b.text}</p>{:else}<ul>{#each b.items as item, j (j)}<li>{item}</li>{/each}</ul>{/if}
              {/each}
            </div>
          </details>
        {/if}

        <div class="grid">
          <div class="cell">
            <h3>{t('coach.plan.focus')}</h3>
            <ol class="focus">
              {#each shown.focus as f (f.id)}
                {const settled = $derived(!!applied && !proposal && focusSettled(conceptNow(f.id)))}
                <li class={{ settled }}>
                  <strong>{compTitle(f.id)}</strong>{#if settled}<span class="tag tiny">{t('coach.plan.settled')}</span>{/if}
                  {#if f.why}<span class="small subtle">{f.why}</span>{/if}
                </li>
              {/each}
            </ol>
          </div>
          <div class="cell">
            <h3>{t('coach.plan.skip')}</h3>
            {#if shown.skip.length}
              <ul class="skip">
                {#each shown.skip as s (s.id)}
                  {const back = $derived(!!skipInForce && !skipInForce.has(s.id))}
                  <li title={s.why}><span class="small">{compTitle(s.id)}</span>{#if back}<span class="tag tiny warn">{t('coach.plan.skipBack')}</span>{/if}</li>
                {/each}
              </ul>
              <p class="tiny subtle">{t('coach.plan.skipNote')}</p>
            {:else}
              <p class="small subtle">{t('coach.plan.skipNone')}</p>
            {/if}
          </div>
          <div class="cell">
            <h3>{t('coach.plan.session')}</h3>
            <p class="small">{t('coach.plan.minutes', { n: shown.minutes })} · {t('coach.mix.personal.' + shown.mix.personal)} · {t('coach.mix.new.' + shown.mix.newConcepts)}</p>
            <p class="small"><span class="subtle">{t('coach.plan.routine')}:</span> {shown.routine}</p>
            {#if shown.afterMistake}<p class="small"><span class="subtle">{t('coach.plan.afterMistake')}:</span> {shown.afterMistake}</p>{/if}
          </div>
        </div>

        {#if shown.week.length}
          <div class="week-wrap">
            <h3>{t('coach.plan.week')}{progress ? ' · ' + t('coach.plan.weekDone', { done: progress.done, total: progress.total }) : ''}</h3>
            <ol class="week">
              {#each shown.week as d (d.day)}
                {const isCurrent = $derived(!proposal && progress?.current?.day === d.day)}
                <li class={{ done: !proposal && doneDays.has(d.day), current: isCurrent }} aria-current={isCurrent ? 'step' : undefined}>
                  <span class="step num tiny" aria-hidden="true">{!proposal && doneDays.has(d.day) ? '✓' : d.day}</span>
                  <span class="small"><strong>{t('coach.action.' + d.action)}</strong>{d.minutes ? ' · ' + d.minutes + ' ' + t('common.minutesShort') : ''}</span>
                  {#if d.note}<span class="small subtle">{d.note}</span>{/if}
                </li>
              {/each}
            </ol>
            <p class="tiny subtle">{t('coach.plan.weekNote')}</p>
          </div>
        {/if}

        <div class="row-gap foot">
          {#if proposal}
            <button class="btn btn-primary btn-sm" type="button" onclick={() => report && applyCoachPlan(proposal, report.at, report.model)}>{t('coach.plan.apply')}</button>
          {/if}
          {#if applied}<button class="btn btn-ghost btn-sm" type="button" onclick={clearCoachPlan}>{t('coach.plan.revert')}</button>{/if}
        </div>
        {#if !manual}
          <label class="check-row small">
            <input type="checkbox" checked={auto} onchange={(e) => setAuto((e.currentTarget as HTMLInputElement).checked)} />
            <span>{t('coach.auto.label')}</span>
          </label>
        {/if}
        {#if report?.model || report}
          <p class="tiny subtle">{report?.model ? t('coach.report.meta', { when: relativeTime(report.at), model: report.model }) : report ? t('coach.report.metaManual', { when: relativeTime(report.at) }) : ''}</p>
        {/if}
      </div>
    {:else if report}
      <div class="report-body">
        {#each legacyBlocks as b, i (i)}
          {#if b.kind === 'p'}<p>{b.text}</p>{:else}<ul>{#each b.items as item, j (j)}<li>{item}</li>{/each}</ul>{/if}
        {/each}
      </div>
      {#if coachRun.planMissing}<p class="small subtle">{t('coach.plan.invalid')}</p>{/if}
    {:else if ready && !coachRun.busy && !coachRun.error && !pasting}
      <p class="small subtle">{t(manual ? 'coach.report.emptyManual' : auto ? 'coach.report.emptyAuto' : 'coach.report.empty')}</p>
    {/if}
  </section>
{/if}

<style>
  .report { display: grid; gap: 12px; }
  .report h2 { font-size: var(--text-title); }
  .head { align-items: flex-start; gap: 12px; }
  .error-text { color: var(--danger); }
  .paste { max-width: 68ch; }
  .paste textarea { width: 100%; resize: vertical; font: inherit; }
  .prompt-text { font-family: var(--font-mono, monospace); }
  .row-gap { display: flex; gap: 8px; flex-wrap: wrap; }
  .report-body { display: grid; gap: 10px; max-width: 68ch; }
  .report-body ul { margin: 0; padding-left: 20px; display: grid; gap: 4px; }
  .plan { display: grid; gap: 16px; }
  .why { font-size: var(--text-lead, 1.05rem); max-width: 64ch; line-height: 1.5; }
  .proposal-note { color: var(--muted); }
  .old-text .report-body { margin-top: 10px; }
  .plan h3 { font-size: var(--text-small, 0.875rem); font-weight: 600; color: var(--muted); margin-bottom: 8px; }
  .grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .cell { padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--radius-sm); display: grid; gap: 6px; align-content: start; }
  .focus { margin: 0; padding-left: 20px; display: grid; gap: 8px; list-style: decimal; }
  .focus li::marker { color: var(--muted); font-size: 0.875rem; }
  .focus li { display: list-item; }
  .focus li > .small { display: block; margin-top: 2px; }
  .focus li.settled strong { text-decoration: line-through; text-decoration-color: var(--muted); color: var(--muted); }
  .tag { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); }
  .tag.warn { background: color-mix(in srgb, var(--danger) 16%, transparent); color: var(--danger); }
  .skip { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; }
  .skip li { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; padding: 3px 10px; border: 1px solid var(--border); border-radius: 999px; }
  .skip .tag { margin-left: 0; }
  .week { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
  .week li { display: grid; grid-template-columns: 1.75rem 13em 1fr; gap: 10px; align-items: baseline; padding: 6px 8px; border-radius: var(--radius-sm); transition: background-color 200ms ease; }
  .week li.current { background: var(--accent-soft); }
  .week li.done { color: var(--muted); }
  .step { display: inline-grid; place-items: center; width: 1.5rem; height: 1.5rem; border-radius: 50%; border: 1px solid var(--border); align-self: center; }
  .week li.done .step { background: var(--accent); border-color: var(--accent); color: var(--bg, #111); }
  .week li.current .step { border-color: var(--accent); color: var(--accent); }
  .foot { align-items: center; }
  .check-row { display: flex; gap: 8px; align-items: center; }
  @media (prefers-reduced-motion: no-preference) {
    .plan > * { animation: rise 300ms ease-out both; }
    .plan > :nth-child(2) { animation-delay: 50ms; }
    .plan > :nth-child(3) { animation-delay: 100ms; }
    .plan > :nth-child(4) { animation-delay: 150ms; }
  }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
  @media (max-width: 640px) {
    .week li { grid-template-columns: 1.75rem 1fr; }
    .week li > :last-child { grid-column: 2; }
  }
</style>
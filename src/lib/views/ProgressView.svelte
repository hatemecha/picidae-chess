<script lang="ts">
  import { app, getPatterns, getProfile, openGameError, setView } from '../state.svelte'
  import { t, pick, formatNumber } from '../i18n/index.svelte'
  import { COMPETENCIES, getCompetency, type Competency } from '../domain/competencies'
  import { recentDecisions } from '../domain/coaching'
  import { isAssumed, stageLabelKey } from '../domain/mastery'
  import { BASE_EXERCISES } from '../content'
  import { MIN_GAMES_FOR_NEEDS, type NeedEvidence } from '../domain/profile'
  import type { CompetencyState, MasteryStage } from '../domain/types'
  import { compDomainClass, compTitle, insightText, needEvidenceText } from '../profileText'
  import CoachReport from '../components/CoachReport.svelte'
  import Evolution from '../components/Evolution.svelte'
  import PatternList from '../components/PatternList.svelte'
  import PlayerStyle from '../components/PlayerStyle.svelte'

  const BASE_COMP: Record<string, string> = Object.fromEntries(BASE_EXERCISES.map((e) => [e.id, e.competencyId]))
  const TREND_MIN_GAMES = 10
  const DOMAINS: Competency['domain'][] = ['rules', 'vision', 'tactics', 'calculation', 'defense', 'opening', 'positional', 'endgame', 'clock']

  const now = $derived(Date.now())
  let expanded = $state<string | null>(null)
  const learner = $derived(app.learner)
  const profile = $derived(getProfile())
  // With patterns on screen the detail is folded; without them it is all there is to read.
  const hasPatterns = getPatterns().length > 0
  const needById = $derived(new Map(profile.needs.map((n) => [n.competencyId, n])))

  function stageOf(id: string): MasteryStage {
    return learner.competencies[id]?.stage ?? 'unseen'
  }
  function countStage(stage: MasteryStage): number {
    return COMPETENCIES.filter((c) => stageOf(c.id) === stage).length
  }
  function dueCount(id: string): number {
    let n = 0
    for (const [exId, card] of Object.entries(learner.cards)) {
      const ex = learner.personalExercises.find((p) => p.id === exId)
      const competency = ex?.competencyId ?? BASE_COMP[exId]
      if (competency === id && new Date(card.dueAt).getTime() <= now) n++
    }
    return n
  }
  function itemCount(c: CompetencyState | undefined): number {
    return c ? Object.keys(c.items).length : 0
  }
  function novelCount(c: CompetencyState | undefined): number {
    return c ? Object.values(c.items).filter((i) => i.novelFirstTryNoHelp > 0).length : 0
  }
  function bestDelayed(c: CompetencyState | undefined): number {
    return c ? Object.values(c.items).reduce((m, i) => Math.max(m, i.bestDelayedSuccessDays), 0) : 0
  }
  function formatAbility(c: CompetencyState): string {
    const sign = c.ability > 0 ? '+' : ''
    return sign + formatNumber(c.ability, 2) + ' ± ' + formatNumber(c.uncertainty, 2)
  }
  function stageClass(stage: MasteryStage): string {
    return 'stage stage-' + stage
  }

  const retentionTotals = $derived.by(() => {
    let checks = 0
    let passed = 0
    for (const c of Object.values(learner.competencies)) {
      checks += c.retention.checks
      passed += c.retention.passed
    }
    return { checks, passed }
  })
  const transferPositive = $derived(Object.values(learner.competencies).reduce((n, c) => n + c.gameEvidence.positive, 0))

  type Row = {
    comp: Competency
    c: CompetencyState | undefined
    stage: MasteryStage
    assumed: boolean
    due: number
    need: NeedEvidence | undefined
  }
  const rowFor = (comp: Competency): Row => ({
    comp,
    c: learner.competencies[comp.id],
    stage: stageOf(comp.id),
    assumed: isAssumed(learner, comp.id),
    due: dueCount(comp.id),
    need: needById.get(comp.id)
  })
  // Inside each domain: what is in progress first, then what is learned, then what is still untouched.
  const stageRank = (r: Row) => (r.stage === 'practicing' ? 0 : r.stage === 'consolidated' || r.stage === 'learned' ? 1 : r.assumed ? 2 : 3)
  const groups = $derived(
    DOMAINS.map((domain) => ({
      domain,
      rows: COMPETENCIES.filter((c) => c.domain === domain)
        .map(rowFor)
        .sort((a, b) => stageRank(a) - stageRank(b))
    })).filter((g) => g.rows.length > 0)
  )
  const allRows = $derived(groups.flatMap((g) => g.rows))
  const isNeed = (r: Row) => !!r.need && r.need.confidence !== 'low'
  /** What the learner is working on: detected needs first, then concepts in practice or with reviews due. */
  const working = $derived(
    allRows
      // A need nobody has trained yet is already shown in the games diagnosis above.
      .filter((r) => (isNeed(r) && (r.c?.attempts ?? 0) > 0) || r.stage === 'practicing' || r.due > 0)
      .sort((x, y) => Number(isNeed(y)) - Number(isNeed(x)) || (y.need?.score ?? 0) - (x.need?.score ?? 0) || y.due - x.due)
  )
  const mastered = $derived(allRows.filter((r) => (r.stage === 'learned' || r.stage === 'consolidated') && !working.includes(r)))
  // The top need, the phase split and the before/now comparison already have their own sections here.
  const insights = $derived(profile.insights.filter((i) => !['insight.topNeed', 'insight.phase', 'insight.stageBetter', 'insight.stageWorse', 'insight.fixed'].includes(i.key)))
  const needMax = $derived(Math.max(0.0001, ...profile.needs.map((n) => n.score)))
  const phaseTotal = $derived(profile.phase.opening + profile.phase.middlegame + profile.phase.endgame)
  const dueTotal = $derived(allRows.reduce((n, r) => n + r.due, 0))

  /** The game diagnosis in plain sentences; clauses without data are left out. */
  const gamesSummary = $derived.by(() => {
    const parts: string[] = []
    parts.push(t('progress.summary.games', { games: profile.gamesAnalyzed }))
    if (profile.rating) parts.push(t('progress.summary.rating', { rating: profile.rating.raw, source: profile.rating.source === 'chess.com' ? 'Chess.com' : 'Lichess', speed: t('speed.' + profile.rating.speed) }))
    if (profile.severePerGame !== null) parts.push(t('progress.summary.severe', { n: formatNumber(profile.severePerGame, 1) }))
    if (profile.conversion.winningGames > 0) parts.push(t('progress.summary.conversion', { converted: profile.conversion.converted, total: profile.conversion.winningGames }))
    if (profile.time.seriousErrorsWithClock > 0 && profile.time.timeTroubleErrors > 0) parts.push(t('progress.summary.time', { pct: Math.round((profile.time.timeTroubleErrors / profile.time.seriousErrorsWithClock) * 100) }))
    return parts.join(' ')
  })

  /** Training evidence in plain sentences. */
  const trainingSummary = $derived.by(() => {
    if (learner.history.length === 0) return t('progress.train.none')
    const parts = [
      t(learner.history.length === 1 ? 'progress.train.summaryOne' : 'progress.train.summary', {
        sessions: learner.history.length,
        learned: countStage('learned') + countStage('consolidated'),
        practicing: countStage('practicing')
      })
    ]
    if (dueTotal > 0) parts.push(t('progress.train.due', { n: dueTotal }))
    if (retentionTotals.checks > 0) parts.push(t('progress.train.retention', { passed: retentionTotals.passed, checks: retentionTotals.checks }))
    if (transferPositive > 0) parts.push(t('progress.train.transfer', { n: transferPositive }))
    return parts.join(' ')
  })
  const phaseMax = $derived(Math.max(0.01, profile.phase.opening, profile.phase.middlegame, profile.phase.endgame))
  /** Rolling mean (window 5) of severe errors per game, oldest → newest. */
  const trend = $derived.by(() => {
    const v = profile.trend.map((x) => x.severe)
    return v.map((_, i) => {
      const w = v.slice(Math.max(0, i - 4), i + 1)
      return w.reduce((s, x) => s + x, 0) / w.length
    })
  })
  const trendPath = $derived.by(() => {
    // A line through a handful of games says nothing; wait for enough of them.
    if (trend.length < TREND_MIN_GAMES) return ''
    const max = Math.max(1, ...trend)
    return trend.map((v, i) => (i === 0 ? 'M' : 'L') + ((i / (trend.length - 1)) * 300).toFixed(1) + ' ' + (56 - (v / max) * 50).toFixed(1)).join(' ')
  })

  function exportReport() {
    const report = {
      app: 'picidae',
      kind: 'progress-report',
      exportedAt: new Date().toISOString(),
      profile,
      placement: learner.placement ?? null,
      metrics: {
        retentionChecks: retentionTotals.checks,
        retentionPassed: retentionTotals.passed,
        positiveGameEvidence: transferPositive
      },
      competencies: Object.values(learner.competencies).map((c) => ({
        id: c.id,
        title: getCompetency(c.id).title,
        stage: c.stage,
        ability: c.ability,
        uncertainty: c.uncertainty,
        attempts: c.attempts,
        accuracy: c.accuracy,
        avgTimeSec: c.avgTimeSec,
        recentDecisions: recentDecisions(learner, c.id),
        retention: c.retention,
        gameEvidence: c.gameEvidence,
        distinctItems: itemCount(c),
        novelNoHelpItems: novelCount(c),
        bestDelayedDays: bestDelayed(c),
        stageHistory: c.stageHistory
      })),
      sessions: learner.history.map((h) => ({ id: h.id, startedAt: h.startedAt, endedAt: h.endedAt, plannedMinutes: h.plannedMinutes, attempts: h.attempts.length })),
      note: 'Descriptive report of practice evidence. It does not establish causal improvement.'
    }
    const blob = new Blob([JSON.stringify(report, null, 1)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'picidae-informe.json'
    a.click()
    URL.revokeObjectURL(url)
  }
</script>

<div class="page-head">
  <h1>{t('progress.title')}</h1>
</div>

{#snippet compRow(row: Row, scope: string)}
  <li>
    <button class="comp-row" type="button" aria-expanded={expanded === scope + row.comp.id} onclick={() => (expanded = expanded === scope + row.comp.id ? null : scope + row.comp.id)}>
      <span class="comp-name {compDomainClass(row.comp.id)}"><span class="dom-dot" aria-hidden="true"></span>{pick(row.comp.title)}</span>
      <span class="comp-meta">
        {#if row.need && row.need.confidence !== 'low'}<span class="need-word">{t('progress.needTag')}</span>{/if}
        {#if row.due > 0}<span class="due small num">{t('progress.dueShort', { n: row.due })}</span>{/if}
        {#if row.stage === 'unseen' && row.assumed}
          {#if !(row.need && row.need.confidence !== 'low')}<span class="stage stage-unseen">{t('stage.assumed')}</span>{/if}
        {:else if !(scope === 'w:' && row.stage === 'practicing')}
          <span class={stageClass(row.stage)}>{t(stageLabelKey(row.stage))}</span>
        {/if}
      </span>
    </button>
    {#if expanded === scope + row.comp.id}
      <div class="detail">
        <p class="small">{pick(row.comp.description)}</p>
        {#if row.comp.gameEvidenceOnly}<p class="small subtle" style="margin-top: 4px;">{t('progress.gameOnly')}</p>{/if}
        {#if row.need}<p class="small" style="margin-top: 6px;">{t('progress.needDetail')}: {needEvidenceText(row.need, profile.gamesAnalyzed)}</p>{/if}
        {#if !row.c || row.c.attempts === 0}
          {#if row.need}
            <p class="small subtle" style="margin-top: 6px;">{t('progress.needNoTraining')}</p>
          {:else}
            <p class="small subtle" style="margin-top: 6px;">{row.assumed ? t('progress.assumedDetail') : t('progress.noEvidence')}</p>
          {/if}
        {:else}
          {const recent = $derived(recentDecisions(learner, row.comp.id))}
          <p class="small subtle" style="margin-top: 4px;">{t('stage.' + row.stage + '.desc')}</p>
          <div class="detail-grid">
            <div><div class="tiny subtle">{t('progress.accuracy')}</div><div class="num small">{Math.round(row.c.accuracy * 100)}%</div></div>
            <div><div class="tiny subtle">{t('progress.reviewedItems')}</div><div class="num small">{itemCount(row.c)}</div></div>
            <div><div class="tiny subtle">{t('progress.noHelpNovel')}</div><div class="num small">{novelCount(row.c)}</div></div>
            <div><div class="tiny subtle">{t('progress.delayedRetention')}</div><div class="num small">{bestDelayed(row.c) > 0 ? formatNumber(bestDelayed(row.c), 0) + ' ' + t('common.days') : '—'}</div></div>
            <div><div class="tiny subtle">{t('progress.gameEvidence')}</div><div class="num small">+{row.c.gameEvidence.positive} / −{row.c.gameEvidence.negative}</div></div>
            {#if recent.median !== null}
              <div><div class="tiny subtle">{t('coach.time', { n: recent.timed })}</div><div class="num small">{formatNumber(recent.median, 1)} s</div></div>
            {/if}
            <div><div class="tiny subtle">{t('progress.estimate')}</div><div class="num small">{formatAbility(row.c)}</div></div>
          </div>
          {#if recent.count >= 2}
            <p class="small" style="margin-top: 10px;">
              {t('coach.recent', { n: recent.count, misses: recent.misses })}
              {#if recent.repeated}
                {t('coach.repeated', { reason: t('coach.' + recent.repeated) })} {t('coach.tip.' + recent.repeated)}
              {:else if recent.later >= 2}
                {t('coach.later', { n: recent.later })} {t('coach.tip.later')}
              {/if}
            </p>
          {/if}
        {/if}
        {#if row.comp.prerequisites.length > 0}
          <p class="small subtle" style="margin-top: 8px;">{t('progress.prerequisites')}: {row.comp.prerequisites.map((p) => compTitle(p)).join(' · ')}</p>
        {/if}
      </div>
    {/if}
  </li>
{/snippet}

<div class="stack profile-top">
  {#if profile.gamesAnalyzed > 0}<p class="summary">{gamesSummary}</p>{/if}
  <PatternList />
  <Evolution />
  <CoachReport />
</div>

<h2 class="sr-only">{t('progress.moreTitle')}</h2>
<details class="fold" open={!hasPatterns}>
  <summary>{t('style.title')}</summary>
  <PlayerStyle />
</details>

{#if profile.gamesAnalyzed > 0}
  <details class="fold" open={!hasPatterns}>
  <summary>{t('progress.gamesTitle')}</summary>
  <section class="diag" aria-label={t('progress.gamesTitle')}>

    {#if profile.gamesAnalyzed < MIN_GAMES_FOR_NEEDS}
      <p class="small" style="margin-top: 14px;">{t('profile.needMore', { min: MIN_GAMES_FOR_NEEDS })}</p>
    {:else}
      <div class="diag-grid">
        <div>
          <h3>{t('progress.needsTitle')}</h3>
          {#if profile.needs.length === 0}
            <p class="small subtle">{t('profile.noNeeds')}</p>
          {:else}
            <ol class="needs">
              {#each profile.needs.slice(0, 6) as need (need.competencyId)}
                <li>
                  <div class="row-between need-head">
                    <span class="need-name {compDomainClass(need.competencyId)}"><span class="dom-dot" aria-hidden="true"></span>{compTitle(need.competencyId)}</span>
                    {#if need.examples[0]}
                      <button class="btn btn-ghost btn-sm" type="button" id={'need-' + need.competencyId} onclick={() => openGameError(need.examples[0]!.gameId, need.examples[0]!.ply)}>{t('progress.seeExample')}</button>
                    {/if}
                  </div>
                  {#if profile.needs.length > 1}
                    <div class="bar" aria-hidden="true"><span class="bar-danger" style="width: {Math.max(5, Math.round((need.score / needMax) * 100))}%"></span></div>
                  {/if}
                  <p class="tiny subtle">{needEvidenceText(need, profile.gamesAnalyzed)}{need.confidence === 'low' ? ' · ' + t('profile.fewData') : ''}</p>
                </li>
              {/each}
            </ol>
            <p class="tiny subtle" style="margin-top: 10px;">{t('progress.needsNote')}</p>
          {/if}
        </div>
        <div class="stack">
          {#if insights.length > 0}
            <div>
              <h3>{t('progress.insightsTitle')}</h3>
              <ul class="insights small">
                {#each insights as ins (ins.key)}
                  <li>{insightText(ins)}</li>
                {/each}
              </ul>
            </div>
          {/if}
          {#if phaseTotal > 0}
            <div>
              <h3>{t('progress.phaseTitle')}</h3>
              {#each ['opening', 'middlegame', 'endgame'] as ph (ph)}
                <div class="phase-row small">
                  <span>{t('phase.' + ph)}</span>
                  <div class="bar"><span class="bar-danger" style="width: {Math.round((profile.phase[ph as 'opening'] / phaseMax) * 100)}%"></span></div>
                  <span class="num subtle">{Math.round((profile.phase[ph as 'opening'] / phaseTotal) * 100)}%</span>
                </div>
              {/each}
            </div>
          {/if}
          {#if trendPath}
            <div>
              <h3>{t('progress.trendTitle')}</h3>
              <svg class="trend" viewBox="0 0 300 60" role="img" aria-label={t('progress.trendLabel')}>
                <path d={trendPath} />
              </svg>
              <p class="tiny subtle">{t('progress.trendNote', { count: profile.trend.length })}</p>
            </div>
          {/if}
        </div>
      </div>

      {#if profile.openings.length > 0}
        <h3 style="margin-top: 20px;">{t('progress.openingsTitle')}</h3>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>{t('progress.openingCol')}</th>
                <th>{t('progress.sideCol')}</th>
                <th class="num">{t('progress.gamesCol')}</th>
                <th class="num">{t('progress.scoreCol')}</th>
                <th class="num">{t('progress.evalCol')}</th>
              </tr>
            </thead>
            <tbody>
              {#each profile.openings as o (o.key)}
                <tr>
                  <td>{o.name}</td>
                  <td>{o.side === 'w' ? t('common.white') : t('common.black')}</td>
                  <td class="num">{o.games}</td>
                  <td class="num">{Math.round(o.score * 100)}%</td>
                  <td class="num {o.avgEvalAfterOpening !== null && o.avgEvalAfterOpening <= -80 ? 'neg' : ''}">
                    {o.avgEvalAfterOpening === null ? '—' : (o.avgEvalAfterOpening > 0 ? '+' : '') + formatNumber(o.avgEvalAfterOpening / 100, 1)}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    {/if}
  </section>
  </details>
{:else}
  <div class="banner" style="margin-bottom: 18px;">
    <div class="row-between">
      <span class="small">{t('progress.noGamesYet')}</span>
      <button class="btn btn-sm" type="button" onclick={() => setView('games')}>{t('progress.goGames')}</button>
    </div>
  </div>
{/if}

<details class="fold" open={!hasPatterns}>
<summary>{t('progress.trainingTitle')}</summary>
<section class="training" aria-label={t('progress.trainingTitle')}>
  <p class="summary">{trainingSummary}</p>

  {#if working.length > 0}
    <h3>{t('progress.workingTitle')}</h3>
    <ul class="comp-list">
      {#each working as row (row.comp.id)}{@render compRow(row, 'w:')}{/each}
    </ul>
  {/if}
  {#if mastered.length > 0}
    <h3>{t('progress.masteredTitle')}</h3>
    <ul class="comp-list">
      {#each mastered as row (row.comp.id)}{@render compRow(row, 'm:')}{/each}
    </ul>
  {/if}

  <details class="all-comps">
    <summary>{t('progress.allTitle', { n: COMPETENCIES.length })}</summary>
    {#if learner.placement}
      <p class="small subtle" style="margin-top: 10px;">{t('progress.placementNote', { rating: learner.placement.rating, count: learner.placement.assumed.length })}</p>
    {/if}
    <div class="domains">
      {#each groups as group (group.domain)}
        <section class="domain">
          <h4 class="domain-title">{t('domain.' + group.domain)}</h4>
          <ul class="comp-list">
            {#each group.rows as row (row.comp.id)}{@render compRow(row, 'a:')}{/each}
          </ul>
        </section>
      {/each}
    </div>
  </details>
</section>
</details>

<p class="tiny subtle notes">{t('progress.legend')} {t('progress.experimentalNote')}</p>
<div class="row" style="margin-top: 12px;">
  <button class="btn" type="button" onclick={exportReport}>{t('progress.exportReport')}</button>
  <button class="btn btn-ghost" type="button" onclick={() => setView('diagnosis')}>{t('progress.redoDiagnostic')}</button>
</div>
<style>
  .profile-top { margin-bottom: 22px; }
  .fold {
    border-top: 1px solid var(--border);
    padding: 4px 0;
  }
  .fold > summary {
    cursor: pointer;
    padding: 14px 0;
    font-size: var(--text-title);
    font-weight: 640;
  }
  .fold > :global(section) {
    margin: 2px 0 20px;
  }
  .diag h3,
  .training h3 {
    font-size: var(--text-body);
    margin-bottom: 8px;
  }
  .training h3 {
    margin-top: 20px;
  }
  .summary {
    margin-top: 6px;
    max-width: 72ch;
    line-height: 1.6;
  }
  .need-head {
    gap: 8px;
    flex-wrap: nowrap;
  }
  .need-head .btn {
    flex: none;
    margin-right: -8px;
  }
  .need-word {
    font-size: var(--text-caption);
    font-weight: 600;
    color: var(--danger);
  }
  .all-comps {
    margin-top: 20px;
    border-top: 1px solid var(--border);
    padding-top: 14px;
  }
  .all-comps summary {
    cursor: pointer;
    font-weight: 600;
    font-size: var(--text-body);
  }
  .domain-title {
    margin: 0 0 2px;
    font-size: var(--text-label);
    font-weight: 600;
    color: var(--muted);
  }
  .notes {
    margin-top: 16px;
    max-width: 90ch;
  }
  .diag-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
    gap: 28px;
    margin-top: 22px;
  }
  .needs {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .need-name {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-weight: 600;
    font-size: var(--text-label);
  }
  .bar {
    height: 6px;
    margin: 5px 0 3px;
    border-radius: 999px;
    background: var(--surface-2);
    overflow: hidden;
    flex: 1;
  }
  .bar span {
    display: block;
    height: 100%;
    border-radius: 999px;
    background: var(--accent);
  }
  .bar .bar-danger {
    background: var(--danger);
    opacity: 0.75;
  }
  .insights {
    margin: 0;
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .phase-row {
    display: grid;
    grid-template-columns: 110px minmax(0, 1fr) 40px;
    align-items: center;
    gap: 10px;
  }
  .trend {
    width: 100%;
    height: 64px;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
  }
  .trend path {
    fill: none;
    stroke: var(--danger);
    stroke-width: 2;
    vector-effect: non-scaling-stroke;
  }
  .neg {
    color: var(--danger);
  }
  .table-wrap {
    overflow-x: auto;
  }
  .section-title {
    font-size: var(--text-lead);
    margin-bottom: 12px;
  }
  .domains {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
    gap: 18px 32px;
    align-items: start;
    margin-top: 14px;
  }
  .comp-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .comp-list li + li {
    border-top: 1px solid var(--border);
  }
  .comp-row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    border: 0;
    background: none;
    padding: 9px 0;
    text-align: left;
  }
  .comp-name {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-label);
    font-weight: 540;
  }
  .comp-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .stage {
    font-size: var(--text-label);
    white-space: nowrap;
  }
  .stage-unseen {
    color: var(--muted);
  }
  .stage-practicing {
    color: var(--amber);
    font-weight: 600;
  }
  .stage-learned,
  .stage-consolidated {
    color: var(--accent);
    font-weight: 600;
  }
  .due {
    color: var(--amber);
    white-space: nowrap;
  }
  .detail {
    padding: 0 0 12px;
  }
  .detail-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
    margin-top: 10px;
  }
  @media (max-width: 820px) {
    .diag-grid {
      grid-template-columns: 1fr;
    }
    .detail-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>

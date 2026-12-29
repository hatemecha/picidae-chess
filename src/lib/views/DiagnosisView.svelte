<script module lang="ts">
  // An assessment in progress survives leaving the screen (it is short, so it is kept in memory, not stored).
  let draft: Record<string, unknown> | null = null
</script>

<script lang="ts">
  import { onDestroy } from 'svelte'
  import { DIAGNOSTIC_AREAS } from '../domain/diagnostic'
  import Board from '../components/Board.svelte'
  import { BASE_EXERCISES } from '../content'
  import {
    answerDiagnosticItem,
    buildDiagnosticRecord,
    createDiagnostic,
    finishDiagnosticEarly,
    isDiagnosticCorrect,
    nextDiagnosticItem,
    type DiagnosticState, diagnosticMaxItems } from '../domain/diagnostic'
  import { acceptedFirstMoves, applyUci } from '../domain/chessTools'
  import { getCompetency } from '../domain/competencies'
  import type { DiagnosticRecord, Exercise } from '../domain/types'
  import { pick, t, tn } from '../i18n/index.svelte'
  import { app, applyDiagnostic, setView } from '../state.svelte'
  import FeedbackIcon from '../components/FeedbackIcon.svelte'
  import MoveText from '../components/MoveText.svelte'
  import { explanationIsLesson } from '../domain/feedback'
  import { moveRef } from '../domain/moves'

  let started = $state(false)
  let diag = $state<DiagnosticState | null>(null)
  let ex = $state<Exercise | null>(null)
  let fen = $state('')
  let selectedOptions = $state<number[]>([])
  let answered = $state(false)
  let confirmFinish = $state(false)
  let lastCorrect = $state(false)
  let record = $state<DiagnosticRecord | null>(null)
  let selectedMove = $state<string | null>(null)
  let resultAreas = $state<DiagnosticState['areas'] | null>(null)

  if (draft) {
    const d = draft as { diag: DiagnosticState; ex: Exercise; fen: string; selectedOptions: number[]; answered: boolean; lastCorrect: boolean; selectedMove: string | null }
    started = true
    diag = d.diag
    ex = d.ex
    fen = d.fen
    selectedOptions = d.selectedOptions
    answered = d.answered
    lastCorrect = d.lastCorrect
    selectedMove = d.selectedMove
    draft = null
  }
  onDestroy(() => {
    draft = started && diag && !record && diag.answers.length > 0 ? $state.snapshot({ diag, ex, fen, selectedOptions, answered, lastCorrect, selectedMove }) : null
  })
  function beforeUnload(e: BeforeUnloadEvent) {
    if (started && diag && !record && diag.answers.length > 0) e.preventDefault()
  }
  /** Correct answers out of those asked in the area of a competency. */
  function areaEvidence(competencyId: string): { correct: number; asked: number } | null {
    const area = DIAGNOSTIC_AREAS.find((a) => a.competencies.includes(competencyId))
    const prog = area && resultAreas ? resultAreas[area.id] : null
    return prog && prog.asked > 0 ? { correct: prog.correct, asked: prog.asked } : null
  }

  function start() {
    started = true
    record = null
    diag = createDiagnostic()
    advance()
  }

  function advance() {
    if (!diag) return
    if (diag.finished || !diag.currentItemId) {
      // nextDiagnosticItem may finish the diag; call it to settle the final diag first.
      const res = nextDiagnosticItem(diag, BASE_EXERCISES)
      diag = res.state
      if (!res.exercise) {
        finish()
        return
      }
      ex = res.exercise
    } else {
      const res = nextDiagnosticItem(diag, BASE_EXERCISES)
      diag = res.state
      if (!res.exercise) {
        finish()
        return
      }
      ex = res.exercise
    }
    fen = ex.fen
    selectedOptions = []
    selectedMove = null
    answered = false
    lastCorrect = false
  }

  function finish() {
    if (!diag) return
    const rec = buildDiagnosticRecord(diag, Date.now())
    record = rec
    resultAreas = diag.areas
    applyDiagnostic(rec)
    diag = null
    ex = null
  }

  function finishEarly() {
    if (!diag || !started) return
    // Nothing answered: nothing to estimate, so nothing is saved and the invitation stays in Entrenar.
    if (diag.answers.length === 0) {
      diag = null
      ex = null
      started = false
      setView('train')
      return
    }
    diag = finishDiagnosticEarly(diag)
    finish()
  }

  // The answer of a move question, as a chip; the engine's raw line is never shown.
  const bestRef = $derived(ex && ex.kind !== 'choice' && ex.solution[0] ? moveRef(ex.fen, ex.solution[0], 'best') : null)

  function onKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || answered || !ex?.choice) return
    const el = e.target as HTMLElement | null
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
    if (e.key === 'Enter' && selectedOptions.length > 0 && !(el && el.closest('button, a'))) {
      e.preventDefault()
      submitChoice()
      return
    }
    const digit = Number(e.key)
    if (digit >= 1 && digit <= ex.choice.options.length) {
      e.preventDefault()
      toggleOption(digit - 1)
    }
  }

  function submitAnswer(correct: boolean) {
    if (!diag || !ex || answered) return
    answered = true
    lastCorrect = correct
    diag = answerDiagnosticItem(diag, correct, Date.now(), BASE_EXERCISES)
  }

  function submitChoice() {
    if (!ex || ex.kind !== 'choice' || answered || selectedOptions.length === 0) return
    submitAnswer(isDiagnosticCorrect(ex, { options: selectedOptions }))
  }

  function toggleOption(i: number) {
    if (answered || !ex?.choice) return
    if (ex.choice.correct.length > 1) {
      selectedOptions = selectedOptions.includes(i) ? selectedOptions.filter((x) => x !== i) : [...selectedOptions, i]
    } else {
      selectedOptions = [i]
    }
  }

  function onBoardMove(uci: string) {
    if (!ex || answered) return
    const applied = applyUci(fen, uci)
    if (!applied) return
    fen = applied.fen
    selectedMove = uci
    submitAnswer(acceptedFirstMoves(ex).includes(uci))
  }

  function levelKey(ability: number): string {
    if (ability >= 1.1) return 'diagnosis.level.solid'
    if (ability >= 0.25) return 'diagnosis.level.intermediate'
    if (ability >= -0.6) return 'diagnosis.level.basic'
    return 'diagnosis.level.initial'
  }

  const answeredCount = $derived(diag ? diag.answers.length : 0)
  const resultEstimates = $derived.by(() => {
    if (!record) return []
    const order = new Map(
      ['rules.movement', 'rules.check', 'vision.squares', 'vision.threats', 'tactics.mate-basic', 'tactics.mate-patterns', 'tactics.fork', 'tactics.pin', 'tactics.skewer', 'tactics.discovered', 'tactics.deflection', 'tactics.removing-defender', 'tactics.backrank', 'tactics.intermediate', 'calculation.candidates', 'defense.prophylaxis', 'defense.defend', 'opening.principles', 'positional.activity', 'positional.pawns', 'positional.weaknesses', 'positional.plan', 'endgame.basics', 'endgame.technique', 'endgame.defense'].map((id, i) => [id, i])
    )
    return [...record.estimates]
      .filter((e) => e.evidenceCount > 0)
      .sort((a, b) => (order.get(a.competencyId) ?? 99) - (order.get(b.competencyId) ?? 99))
  })
</script>

<svelte:window onkeydown={onKey} onbeforeunload={beforeUnload} />

{#if record}
  <div class="page-head">
    <h1>{t('diagnosis.resultTitle')}</h1>
    <p class="subtle">{t('diagnosis.resultBody')}</p>
  </div>
  <div class="stack">
    {#if resultEstimates.length > 0}<div class="banner small">
      {record.ruleKnowledge === 'solid' ? t('diagnosis.ruleSolid') : record.ruleKnowledge === 'basic' ? t('diagnosis.ruleBasic') : t('diagnosis.ruleUnknown')}
    </div>{/if}
    <div class="card">
      <h2 class="card-title">{t('diagnosis.estimated')}</h2>
      {#if resultEstimates.length === 0}
        <p class="small subtle">{t('diagnosis.noAnswers')}</p>
      {:else}
        <ul class="estimate-list">
          {#each resultEstimates as est (est.competencyId)}
            <li>
              <div class="row-between">
                <span>{pick(getCompetency(est.competencyId).title)}</span>
                <span class="small subtle">{t(levelKey(est.ability))}</span>
              </div>
              {#if areaEvidence(est.competencyId)}
                <span class="tiny subtle">{t('diagnosis.evidenceCorrect', { correct: areaEvidence(est.competencyId)!.correct, n: areaEvidence(est.competencyId)!.asked })}</span>
              {:else}
                <span class="tiny subtle">{t('diagnosis.evidenceNone')}</span>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if record.skipped.length > 0}
        <p class="tiny subtle" style="margin-top: 12px;">{t('diagnosis.skippedNote')}</p>
      {/if}
      {#if resultEstimates.length > 0}<p class="tiny subtle" style="margin-top: 10px;">{t('diagnosis.estimateNote')}</p>{/if}
    </div>
    <div>
      <button class="btn btn-primary btn-lg" type="button" onclick={() => setView('train')}>{t('diagnosis.goTrain')}</button>
    </div>
  </div>
{:else if !started}
  <div class="page-head">
    <h1>{t('diagnosis.title')}</h1>
  </div>
  <div class="card narrow">
    <h2 class="card-title">{t('diagnosis.formTitle')}</h2>
    <p style="margin-top: 6px;">{t('diagnosis.formBody')}</p>
    <p class="small subtle" style="margin-top: 10px;">{t('diagnosis.intro')}</p>
    <div class="row" style="margin-top: 18px;">
      <button class="btn btn-primary btn-lg" type="button" onclick={start}>{t('diagnosis.begin')}</button>
      <button class="btn btn-ghost" type="button" onclick={() => setView('train')}>{t('diagnosis.skip')}</button>
    </div>
  </div>
{:else if ex && diag}
  <h1 class="sr-only">{t('diagnosis.title')}</h1>
  <div class="session-top row-between">
    <div>
      <div class="small subtle num">{t('diagnosis.progress', { current: answered ? Math.max(1, answeredCount) : answeredCount + 1, total: diagnosticMaxItems() })}
        {#if ex}
          · {pick(getCompetency(ex.competencyId).title)}
        {/if}
      </div>
    </div>
    {#if !confirmFinish}
      <button class="btn btn-ghost btn-sm" type="button" onclick={() => (answeredCount === 0 ? finishEarly() : (confirmFinish = true))}>{t('diagnosis.finishEarly')}</button>
    {/if}
  </div>

  {#if confirmFinish}
    <div class="banner small finish-confirm" role="alert">
      <p>{tn('diagnosis.finishConfirm', answeredCount)}</p>
      <div class="row">
        <button class="btn btn-sm" type="button" onclick={() => { confirmFinish = false; finishEarly() }}>{t('diagnosis.finishYes')}</button>
        <button class="btn btn-sm btn-primary" type="button" {@attach (n: HTMLElement) => n.focus()} onclick={() => (confirmFinish = false)}>{t('diagnosis.finishKeep')}</button>
      </div>
    </div>
  {/if}
  <div class="session-grid">
    <section class="board-col">
        <Board
          fen={fen}
          orientation={ex.side}
          interactive={!answered && ex.kind !== 'choice'}
          disabled={answered || ex.kind === 'choice'}
          showCoordinates={app.learner.settings.showCoordinates}
          arrows={answered && !lastCorrect && ex.kind !== 'choice' && ex.solution[0] ? [{ from: ex.solution[0].slice(0, 2), to: ex.solution[0].slice(2, 4), color: 'green' }] : []}
          lastMove={selectedMove ? { from: selectedMove.slice(0, 2), to: selectedMove.slice(2, 4) } : null}
          onMove={onBoardMove}
        />
        <p class="tiny subtle board-help">{t('session.pressKeyHint')}</p>
      </section>
    <aside class="panel-col stack">
      <div class="card">
        <div class="row-between">
          <span class="small subtle">{t('mode.' + ex.mode)}</span>
        </div>
        <p class="prompt">{pick(ex.prompt)}</p>

        {#if ex.kind === 'choice' && ex.choice}
          <p class="small subtle" style="margin-top: 8px;">
            {ex.choice.correct.length > 1 ? t('session.pickAll') : t('session.pickOne')}
          </p>
          <div class="choice-list" role="group" aria-label={pick(ex.prompt)}>
            {#each ex.choice.options as opt, i (i)}
              <button
                type="button"
                class="choice {answered ? (ex.choice.correct.includes(i) ? 'correct' : selectedOptions.includes(i) ? 'wrong' : '') : selectedOptions.includes(i) ? 'selected' : ''}"
                aria-label={pick(opt)}
                aria-pressed={selectedOptions.includes(i)}
                disabled={answered}
                onclick={() => toggleOption(i)}
              >
                <span class="choice-index" aria-hidden="true">{i + 1}</span>
                <span>{pick(opt)}</span>
                {#if answered && ex.choice.correct.includes(i)}
                  <svg class="icon choice-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
                {/if}
              </button>
            {/each}
          </div>
          {#if !answered}
            <div class="row" style="margin-top: 14px;">
              <button class="btn btn-primary" type="button" onclick={submitChoice} disabled={selectedOptions.length === 0}>{t('session.submit')}</button>
            </div>
          {/if}
        {:else if !answered}
          <p class="small subtle" style="margin-top: 8px;">{t('session.yourMove')}</p>
        {/if}

        {#if answered}
          <div class="feedback {lastCorrect ? 'feedback-correct' : 'feedback-incorrect'}" role="status" aria-live="polite">
            <div class="feedback-title"><FeedbackIcon kind={lastCorrect ? 'correct' : 'incorrect'} />{lastCorrect ? t('feedback.correct') : t('feedback.incorrect')}</div>
            {#if !lastCorrect && bestRef}
              <p class="fb-line"><MoveText text={t('diagnosis.bestWas', { move: '{m0}' })} moves={[bestRef]} /></p>
            {/if}
            {#if explanationIsLesson(ex)}<p class="fb-line">{pick(ex.explanation)}</p>{/if}
          </div>
          {#if diag && diag.finished}
            <div class="row" style="margin-top: 14px;">
              <button class="btn btn-primary" data-focus-fallback type="button" onclick={finish}>{t('diagnosis.seeResult')}</button>
            </div>
          {:else}
            <div class="row" style="margin-top: 14px;">
              <button class="btn btn-primary" data-focus-fallback type="button" onclick={advance}>{t('diagnosis.nextQuestion')}</button>
            </div>
          {/if}
        {/if}
      </div>
      <p class="tiny subtle">{t('diagnosis.adaptiveStop')}</p>
    </aside>
  </div>
{:else}
  <div class="card">
    <p class="subtle">{t('common.loading')}</p>
    <button class="btn" type="button" style="margin-top: 12px;" onclick={() => setView('train')}>{t('session.backToTrain')}</button>
  </div>
{/if}

<style>
  .finish-confirm {
    display: grid;
    gap: 8px;
    margin-bottom: 14px;
  }
  .narrow {
    max-width: 620px;
  }
  .session-top {
    margin-bottom: 16px;
  }
  .session-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 360px;
    gap: 24px;
    align-items: start;
  }
  .board-col {
    min-width: 0;
  }
  .panel-col {
    min-width: 0;
  }
  .prompt {
    font-size: var(--text-lead);
    font-weight: 560;
    line-height: 1.4;
    margin-top: 10px;
  }
  .choice-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 10px;
  }
  .estimate-list {
    list-style: none;
    padding: 0;
    margin: 8px 0 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
    gap: 8px 18px;
  }
  .estimate-list li {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 0;
    border-bottom: 1px solid var(--border);
    font-size: var(--text-label);
  }
  @media (max-width: 900px) {
    .session-grid {
      grid-template-columns: 1fr;
      gap: 16px;
    }
  }
</style>

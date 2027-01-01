<script lang="ts">
  import { asset } from '../asset'
  import { Chess, type Square } from 'chess.js'
  import { onMount, onDestroy } from 'svelte'
  import Board from '../components/Board.svelte'
  import FullscreenToggle from '../components/FullscreenToggle.svelte'
  import { app, beginReviewSession, reducedMotion, exerciseLastMove, finishActiveSession, getExercise, getStyle, pauseSession, personalContext, recordExerciseAttempt, saveItemProgress, setActiveCursor, setView } from '../state.svelte'
  import { t, pick, tn, formatNumber } from '../i18n/index.svelte'
  import FeedbackIcon from '../components/FeedbackIcon.svelte'
  import { pieceSrc } from '../pieces'
  import { readDecision, recentDecisions, REFLECTIONS } from '../domain/coaching'
  import { flattenPlan } from '../domain/planner'
  import MoveText from '../components/MoveText.svelte'
  import { acceptedFirstMoves, applyUci, gameStatus } from '../domain/chessTools'
  import { buildHints, choiceFeedback, describeConsequence, describeCorrect, describeWrongMove, withExplanation, type FeedbackArrow, type FeedbackResult, type Hint } from '../domain/feedback'
  import { lineRefs, moveNumberLabel, moveRef, moveWords, pushRef, TONE_ARROW, type MoveRef } from '../domain/moves'
  import { keyIdeaFor } from '../content/keyIdeas'
  import { getCompetency } from '../domain/competencies'
  import type { Decision, Exercise, PersonalExercise, SessionRecord } from '../domain/types'
  import type { SessionSummary } from '../domain/summary'
  import { eloToSkill, ensureEngine } from '../engine/client'
  import { playMoveSound } from '../sound'

  type Arrow = FeedbackArrow
  type Stage = 'answering' | 'solved'

  let itemIndex = $state(0)
  let stage = $state<Stage>('answering')
  let currentFen = $state('')
  let plyIndex = $state(0)
  let attemptCount = $state(0)
  let hintLevel = $state(0)
  let hints = $state<Hint[]>([])
  let usedHint = $state(false)
  let solutionRevealed = $state(false)
  let feedback = $state<FeedbackResult | null>(null)
  // A short routine aimed at the learner's riskiest tendency, read once per session.
  const style = getStyle()
  const routine = style.traits.find((tr) => tr.id === 'impulsive' || tr.id === 'threatBlind' || tr.id === 'greedy')?.id ?? null
  const tilted = style.traits.some((tr) => tr.id === 'tilt')
  // An applied coach plan brings its own routine and after-mistake line.
  const coachRoutine = app.learner.coachPlan?.routine
  const coachAfter = app.learner.coachPlan?.afterMistake
  let arrows = $state<Arrow[]>([])
  let lastMove = $state<{ from: string; to: string } | null>(null)
  let choiceSelected = $state<number[]>([])
  let choiceRevealed = $state(false)
  let decision = $state<Decision>({})
  let accumulated = 0
  let runningSince: number | null = null
  let hidden = $state(document.hidden)
  let saving = $state(false)
  let opponentThinking = $state(false)
  let showExit = $state(false)
  let closedByPlay = $state(false)
  let feedbackEl = $state<HTMLElement | null>(null)
  let nextBtn = $state<HTMLButtonElement | null>(null)
  let disposed = false
  let elapsedSec = $state(0)
  let clockTimer: ReturnType<typeof setInterval> | null = null

  // Guided play state
  let playMoves = $state(0)
  let playBusy = $state(false)
  let playStatus = $state<'playing' | 'won' | 'failed'>('playing')
  let playEngineError = $state(false)

  let summary = $state<SessionSummary | null>(null)
  let finishedRecord = $state<SessionRecord | null>(null)

  const active = $derived(app.learner.activeSession)
  const items = $derived(active ? flattenPlan(active.plan) : [])
  const total = $derived(items.length)
  const planned = $derived(items[Math.min(itemIndex, Math.max(0, total - 1))] ?? null)
  const exercise = $derived(planned ? getExercise(planned.exerciseId) : undefined)
  const comp = $derived(exercise ? getCompetency(exercise.competencyId) : null)
  const currentHint = $derived(hintLevel > 0 && hints.length > 0 ? hints[Math.min(hintLevel, hints.length) - 1] : null)
  const boardInteractive = $derived(
    !!exercise &&
      stage === 'answering' &&
      !saving &&
      !opponentThinking &&
      (!solutionRevealed || exercise.kind === 'move') &&
      (exercise.kind === 'play'
        ? playStatus === 'playing' && !playBusy && !playEngineError
        : exercise.kind === 'move')
  )
  // On a move exercise the last hint step is the solution itself: tell the learner before they ask for it.
  const hintsRevealAtEnd = $derived(exercise?.kind === 'move' && hints.length >= 2)
  const realHints = $derived(hintsRevealAtEnd ? hints.length - 1 : hints.length)
  const realHintsLeft = $derived(Math.max(0, realHints - hintLevel))
  const nextHintIsSolution = $derived(hintsRevealAtEnd && realHintsLeft === 0)
  const totalMovesFor = (ex: Exercise) => (ex.solution.length ? Math.ceil(ex.solution.length / 2) : 1)

  // Progress by block, so the learner sees where they are in the session and what each part is for.
  const segments = $derived.by(() => {
    if (!active) return []
    let start = 0
    return active.plan.blocks
      .filter((b) => b.items.length > 0)
      .map((b) => {
        const seg = { type: b.type, titleKey: b.titleKey, reasonKey: b.reasonKey, start, count: b.items.length }
        start += b.items.length
        return seg
      })
  })
  const doneCount = $derived(itemIndex + (stage === 'solved' ? 1 : 0))
  const currentSegment = $derived(segments.find((g) => itemIndex >= g.start && itemIndex < g.start + g.count) ?? null)
  const attemptTotal = $derived(summary ? summary.worked.reduce((n, r) => n + r.attempts, 0) : 0)
  // The next goal gets its own section only when it is not already the concept listed under «Para reforzar».
  const showNextGoal = $derived(!!summary?.nextGoalId && !summary.needsWork.some((n) => n.competencyId === summary!.nextGoalId))
  // With several concepts listed above, only retention news is new; with one, the list above is hidden.
  const shownImproved = $derived(summary ? (summary.worked.length > 1 ? summary.improved.filter((i) => i.reason === 'retention') : summary.improved) : [])
  const missedIds = $derived.by(() => {
    const pending = new Set<string>()
    for (const a of finishedRecord?.attempts ?? []) {
      if (a.outcome === 1) pending.delete(a.exerciseId)
      else if (a.outcome === 0) pending.add(a.exerciseId)
    }
    return [...pending]
  })
  $effect(() => {
    if (summary) document.title = t('session.finishTitle') + ' · ' + t('app.title')
  })
  const cleanTotal = $derived(summary ? summary.worked.reduce((n, r) => n + r.firstTryNoHelp, 0) : 0)
  const failedTotal = $derived(summary ? summary.worked.reduce((n, r) => n + r.failed, 0) : 0)
  const helpedTotal = $derived(Math.max(0, attemptTotal - cleanTotal - failedTotal))
  const personal = $derived(exercise ? personalContext(exercise) : null)
  const keyIdea = $derived(exercise ? keyIdeaFor(exercise) : null)
  const guided = $derived(exercise?.themes.includes('firstCapture'))
  const capture = $derived(guided || exercise?.themes.includes('captureTest'))
  const capturePiece = $derived(guided && exercise ? new Chess(exercise.fen).get(exercise.solution[0]!.slice(0, 2) as Square)?.type : null)
  const recovered = $derived.by(() => {
    const missed = new Set<string>()
    const solved = new Set<string>()
    for (const a of finishedRecord?.attempts ?? []) {
      if (a.decision?.missAt || a.outcome === 0) missed.add(a.exerciseId)
      if (missed.has(a.exerciseId) && a.outcome > 0) solved.add(a.exerciseId)
    }
    return solved.size
  })
  const showKeyIdea = $derived(!capture && !!keyIdea && (stage === 'solved' || solutionRevealed))

  const reminder = $derived.by(() => {
    if (!exercise || planned?.retry || exercise.openingLine || exercise.kind === 'play' || capture || feedback || hintLevel || plyIndex || planned?.block === 'application' || planned?.block === 'retention') return ''
    const recent = recentDecisions(app.learner, exercise.competencyId)
    if (recent.repeated) return t('coach.tip.' + recent.repeated)
    return recent.later >= 2 && exercise.solution.length > 1 ? t('coach.tip.later') : ''
  })

  // ----- Moves mentioned in text: hovering or focusing one shows it on the board -----
  let hoverMove = $state<MoveRef | null>(null)
  let pinnedMove = $state<MoveRef | null>(null)
  /** Step of the solution line shown on the board: null = live position, 0 = start, k = after k moves. */
  let lineStep = $state<number | null>(null)
  let boardColEl = $state<HTMLElement | null>(null)

  function previewMove(m: MoveRef | null) {
    hoverMove = m
  }
  function pinMove(m: MoveRef) {
    lineStep = null
    pinnedMove = pinnedMove === m ? null : m
    if (pinnedMove && narrow()) boardColEl?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }
  function clearPreview() {
    hoverMove = null
    pinnedMove = null
    lineStep = null
  }

  const taskView = $derived.by((): { text: string; moves: MoveRef[] } => {
    const ex = exercise
    if (!ex) return { text: '', moves: [] }
    if (personal && plyIndex > 0) return { text: t('session.do.continueLine'), moves: [] }
    if (planned?.retry && personal) return { text: t('coach.recall'), moves: [] }
    if (personal?.playedUci) {
      const played = moveRef(ex.fen, personal.playedUci, 'mine')
      if (played) return { text: t('session.task.personal', { move: '{m0}' }), moves: [played] }
    }
    const text = pick(ex.prompt)
    if (ex.kind !== 'move' && ex.kind !== 'play') return { text, moves: [] }
    // The side to move is shown next to the task, so drop the generated "Black to move." prefix.
    const stripped = text.replace(/^(Juegan|Juegas con) (las )?(blancas|negras)[.:,]\s*/i, '').replace(/^(White|Black) to (move|play)[.:,]\s*/i, '')
    return { text: stripped || t('session.yourMove'), moves: [] }
  })

  // What happened in the learner's own game, with the moves as chips.
  const contextView = $derived.by((): { lines: string[]; moves: MoveRef[] } | null => {
    const ex = exercise
    if (!ex || !personal || planned?.retry || plyIndex > 0) return null
    const moves: MoveRef[] = []
    const severity = t('classArticle.' + personal.classification)
    const lines = [
      personal.opponent
        ? t('session.context.game', { opponent: personal.opponent, move: personal.moveNumber, severity })
        : t('session.context.gameNoName', { move: personal.moveNumber, severity })
    ]
    const origin = (ex as PersonalExercise).origin
    const error = app.learner.games.find((g) => g.id === origin.gameId)?.errors?.find((e) => e.ply === origin.ply)
    const position = ex.fen.split(' ', 4).join(' ')
    const occurrences = new Set(app.learner.personalExercises.filter((e) => e.fen.split(' ', 4).join(' ') === position).map((e) => e.origin.gameId))
    if (occurrences.size > 1) lines.push(t('coach.repeatPosition', { n: occurrences.size }))
    if (error?.timeSpentSec !== undefined) lines.push(t('match.time', { n: formatNumber(error.timeSpentSec, 1) }) + '.')
    if (personal.playedUci) {
      const consequence = describeConsequence(ex.fen, personal.playedUci, ex.themes, moves)
      if (consequence) lines.push(pick(consequence))
      else {
        const played = moveRef(ex.fen, personal.playedUci, 'mine')
        if (played) lines.push(t('session.context.played', { move: pushRef(moves, played) }))
      }
    }
    return { lines, moves }
  })

  // The full solution, step by step: the engine line from the game when available, else the exercise line.
  const lineMoves = $derived.by((): MoveRef[] => {
    const ex = exercise
    if (!ex || ex.kind !== 'move') return []
    let ucis = ex.solution
    if (personal) {
      const origin = (ex as PersonalExercise).origin
      const err = app.learner.games.find((g) => g.id === origin.gameId)?.errors?.find((e) => e.ply === origin.ply)
      if (err && err.pv[0] === ex.solution[0] && err.pv.length > ucis.length) ucis = err.pv
    }
    return lineRefs(ex.fen, ucis, ex.side)
  })
  const showLine = $derived(lineMoves.length > 1 && (stage === 'solved' || solutionRevealed))

  function stepLine(delta: number) {
    hoverMove = null
    pinnedMove = null
    const next = Math.max(0, Math.min(lineMoves.length, (lineStep ?? (delta > 0 ? -1 : 0)) + delta))
    lineStep = next
  }

  const arrowOf = (m: MoveRef): Arrow => ({ from: m.uci.slice(0, 2), to: m.uci.slice(2, 4), color: TONE_ARROW[m.tone] })

  // What the board shows: a previewed move, a step of the solution line, or the live position.
  const boardView = $derived.by(() => {
    const m = hoverMove ?? pinnedMove
    if (m) return { fen: m.fenBefore, arrows: [arrowOf(m)], lastMove: null, marks: [] as string[], preview: moveWords(m, app.learner.settings.lang) }
    if (lineStep !== null && exercise) {
      if (lineStep === 0) return { fen: exercise.fen, arrows: [], lastMove: exerciseLastMove(exercise), marks: [] as string[], preview: t('session.line.start') }
      const step = lineMoves[lineStep - 1]
      if (step) {
        return {
          fen: step.fenAfter,
          arrows: [arrowOf(step)],
          lastMove: null,
          marks: [] as string[],
          preview: t('session.line.after', { n: lineStep, total: lineMoves.length, move: moveWords(step, app.learner.settings.lang) })
        }
      }
    }
    const marks = currentHint?.mark && stage === 'answering' && !solutionRevealed ? [currentHint.mark] : choiceRevealed ? reachSquares : []
    return { fen: currentFen, arrows, lastMove, marks, preview: null as string | null }
  })
  const previewing = $derived(boardView.preview !== null)
  // «How many legal moves» questions: once answered, the squares themselves are marked so the count can be checked.
  const reachSquares = $derived.by((): string[] => {
    const ex = exercise
    if (!ex || ex.kind !== 'choice' || !ex.themes.includes('mobility')) return []
    const sq = / en ([a-h][1-8])\?/.exec(ex.prompt.es)?.[1]
    if (!sq) return []
    try {
      return new Chess(ex.fen).moves({ square: sq as Square, verbose: true }).map((m) => m.to)
    } catch {
      return []
    }
  })

  const legend = $derived.by(() => {
    const out: { cls: string; key: string }[] = []
    if (boardView.lastMove) out.push({ cls: 'last', key: 'session.legend.last' })
    const colors = new Set(boardView.arrows.map((a) => a.color))
    if (colors.has('red')) out.push({ cls: 'red', key: 'session.legend.yourMove' })
    if (colors.has('blue')) out.push({ cls: 'blue', key: 'session.legend.reply' })
    if (colors.has('green')) out.push({ cls: 'green', key: 'session.legend.best' })
    if (boardView.marks.length) out.push({ cls: 'mark', key: choiceRevealed && reachSquares.length ? 'session.legend.reach' : 'session.legend.hint' })
    return out
  })

  // One sentence that always says what to do now.
  const instruction = $derived.by((): { text: string; moves: MoveRef[] } => {
    const ex = exercise
    const plain = (text: string) => ({ text, moves: [] as MoveRef[] })
    if (!ex) return plain('')
    if (stage === 'solved') return plain(itemIndex + 1 < total ? t('session.do.next') : t('session.do.finish'))
    if (saving) return plain(t('session.thinking'))
    if (opponentThinking || playBusy) return plain(t('session.opponentTurn'))
    if (ex.kind === 'choice') {
      if (attemptCount > 0) return plain(t('session.do.choiceAgain'))
      return plain(ex.choice && ex.choice.correct.length > 1 ? t('session.do.choiceMulti') : t('session.do.choice'))
    }
    if (ex.kind === 'play') return plain(playEngineError ? t('session.engineError') : t('session.do.play'))
    if (solutionRevealed) {
      const best = ex.solution[plyIndex] ? moveRef(currentFen, ex.solution[plyIndex]!, 'best') : null
      if (best) return { text: t('session.do.playSolution', { move: '{m0}' }), moves: [best] }
    }
    if (capture) return plain(attemptCount ? t('coach.retry') : guided ? pick(ex.hint) : t('coach.take'))
    if (ex.openingLine && !planned?.retry && !app.learner.cards[ex.id] && !feedback) return plain(pick(ex.openingLine.goals[plyIndex / 2]))
    if (feedback?.kind === 'incorrect') return plain(t('session.do.moveAgain'))
    if (plyIndex > 0) return plain(t('session.do.continueLine'))
    return plain(t('session.do.move'))
  })
  const narrow = () => typeof window !== 'undefined' && window.matchMedia?.('(max-width: 900px)').matches

  // On phones the feedback sits under the board: bring it into view when it appears.
  $effect(() => {
    void stage
    if (!feedback || !feedbackEl || !narrow()) return
    feedbackEl.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' })
  })

  // Enter continues once an item is closed.
  $effect(() => {
    if (stage === 'solved' && nextBtn) nextBtn.focus({ preventScroll: !narrow() })
  })

  function activeSeconds() {
    const ms = accumulated + (runningSince === null ? 0 : performance.now() - runningSince)
    return Math.round(ms / 100) / 10
  }

  function syncClock() {
    const now = performance.now()
    if (runningSince !== null) accumulated += now - runningSince
    runningSince = hidden || showExit || saving || opponentThinking || playBusy || solutionRevealed || stage !== 'answering' ? null : now
  }
  $effect(syncClock)

  function visibilityChanged() {
    hidden = document.hidden
    syncClock()
    if (hidden && !saving && stage === 'answering' && active?.cursor === itemIndex) storeProgress()
  }

  onMount(() => {
    clockTimer = setInterval(() => {
      if (!hidden && !showExit) elapsedSec += 1
    }, 1000)
    const as = app.learner.activeSession
    if (!as) return
    const flat = flattenPlan(as.plan)
    if (as.cursor >= flat.length) {
      void finishNow()
      return
    }
    loadItemAt(as.cursor)
  })

  onDestroy(() => {
    if (!saving && stage === 'answering' && active?.cursor === itemIndex && exercise) storeProgress()
    disposed = true
    if (clockTimer) clearInterval(clockTimer)
  })

  function clockText(sec: number): string {
    const m = Math.floor(sec / 60)
    const s = sec % 60
    return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0')
  }

  function resetItem(ex: Exercise) {
    stage = 'answering'
    currentFen = ex.fen
    plyIndex = 0
    attemptCount = 0
    hintLevel = 0
    usedHint = false
    solutionRevealed = false
    closedByPlay = false
    feedback = null
    arrows = []
    lastMove = exerciseLastMove(ex)
    clearPreview()
    choiceSelected = []
    choiceRevealed = false
    decision = {}
    accumulated = 0
    runningSince = hidden ? null : performance.now()
    saving = false
    opponentThinking = false
    playMoves = 0
    playBusy = false
    playStatus = 'playing'
    playEngineError = false
    if (ex.kind === 'choice' && ex.choice) hints = choiceHints(ex)
    else if (ex.kind === 'play') hints = [{ text: ex.explanation, moves: [] }]
    else {
      hints = buildHints(ex, ex.fen, ex.solution[0])
      if (ex.themes.includes('firstCapture')) hints.shift()
    }
  }

  /** Hint for an answer option question: rules out one wrong option instead of giving the answer away. */
  function choiceHints(ex: Exercise): Hint[] {
    const c = ex.choice!
    const wrong = c.options.map((_, idx) => idx).filter((idx) => !c.correct.includes(idx))
    if (wrong.length === 0 || c.options.length <= 2) return [{ text: { es: 'Mira bien el tablero antes de elegir: cada opción describe algo que puedes comprobar en él.', en: 'Look closely at the board before choosing: each option describes something you can check on it.' }, moves: [] }]
    const out = c.options[wrong[wrong.length - 1]!]!
    return [{ text: { es: 'Puedes descartar «' + out.es + '».', en: 'You can rule out “' + out.en + '”.' }, moves: [] }]
  }

  function loadItemAt(index: number) {
    const as = app.learner.activeSession
    if (!as) return
    const flat = flattenPlan(as.plan)
    if (index >= flat.length) {
      void finishNow()
      return
    }
    itemIndex = index
    const ex = getExercise(flat[index]!.exerciseId)
    if (!ex) {
      // Missing exercise (e.g. deleted game): move on without penalising.
      if (index + 1 >= flat.length) void finishNow()
      else {
        setActiveCursor(index + 1)
        loadItemAt(index + 1)
      }
      return
    }
    resetItem(ex)
    // Restore unfinished progress so leaving and resuming cannot erase failures, hints or a revealed solution.
    const prog = as.itemProgress
    if (prog && prog.cursor === index && ex.kind !== 'play') {
      decision = readDecision(prog.decision)
      if (prog.activeSec && Number.isFinite(prog.activeSec) && prog.activeSec > 0) accumulated = prog.activeSec * 1000
      const step = prog.plyIndex
      if (step && step > 0 && step % 2 === 0 && ex.solution[step]) {
        const prev = lineRefs(ex.fen, ex.solution, ex.side)[step - 1]
        if (prev) {
          plyIndex = step
          currentFen = prev.fenAfter
          lastMove = { from: prev.uci.slice(0, 2), to: prev.uci.slice(2, 4) }
          hints = buildHints(ex, currentFen, ex.solution[step])
        }
      }
      attemptCount = prog.failures
      usedHint = prog.usedHint
      hintLevel = Math.min(prog.hintLevel, hints.length)
      if (prog.revealed && ex.kind === 'move') revealByHint(ex)
    }
    if (ex.kind === 'play' && app.engineStatus === 'error') {
      playEngineError = true
    }
  }

  function storeProgress() {
    saveItemProgress({ cursor: itemIndex, plyIndex, activeSec: activeSeconds(), decision: { ...decision }, failures: attemptCount, usedHint, hintLevel, revealed: solutionRevealed })
  }

  async function finishNow() {
    const res = await finishActiveSession(Date.now())
    if (res) {
      summary = res.summary
      finishedRecord = res.record
    } else {
      setView('train')
    }
  }

  async function completeItem(outcome: number) {
    const ex = exercise
    if (!ex || saving) return
    saving = true
    const timeSec = Math.max(1, activeSeconds())
    try {
      // The cursor advances in the same persisted write as the attempt (no double counting on reload).
      // The summary is shown only after the learner has seen the feedback for the last item.
      await recordExerciseAttempt(ex, outcome, usedHint, timeSec, Date.now(), itemIndex + 1, decision.firstSec !== undefined ? { ...decision } : undefined)
    } catch (e) {
      console.error('Failed to record attempt', e)
    }
    stage = 'solved'
    saving = false
  }

  function nextItem() {
    if (saving) return
    const as = app.learner.activeSession
    if (!as) return
    if (itemIndex + 1 >= total) {
      void finishNow()
      return
    }
    loadItemAt(as.cursor)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  function skipUnavailable() {
    if (saving) return
    const as = app.learner.activeSession
    if (!as) return
    if (itemIndex + 1 >= total) void finishNow()
    else {
      setActiveCursor(itemIndex + 1)
      loadItemAt(itemIndex + 1)
    }
  }

  // H asks for a hint without leaving the keyboard (never while typing or with the exit dialog open).
  function onWindowKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey || showExit) return
    const el = e.target as HTMLElement | null
    if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
    // 1–4 pick an answer option, as the numbers on the options suggest.
    const digit = Number(e.key)
    if (exercise?.kind === 'choice' && exercise.choice && digit >= 1 && digit <= exercise.choice.options.length) {
      e.preventDefault()
      toggleChoice(digit - 1)
      return
    }
    if (e.key === 'Enter' && exercise?.kind === 'choice' && choiceSelected.length > 0 && !(el && el.closest('a, button:not(.choice)'))) {
      e.preventDefault()
      submitChoice()
      return
    }
    if (e.key.toLowerCase() !== 'h') return
    if (hintLevel < hints.length && !saving && !opponentThinking) {
      e.preventDefault()
      requestHint()
    }
  }

  function requestHint() {
    const ex = exercise
    if (!ex || stage !== 'answering' || saving || opponentThinking || solutionRevealed) return
    if (hintLevel >= hints.length) return
    usedHint = true
    hintLevel += 1
    if (ex.kind === 'move' && hints.length >= 2 && hintLevel >= hints.length) {
      revealByHint(ex)
    }
    storeProgress()
  }

  function revealByHint(ex: Exercise) {
    const expected = ex.solution[plyIndex]
    if (!expected) return
    solutionRevealed = true
    clearPreview()
    const best = moveRef(currentFen, expected, 'best')
    arrows = [{ from: expected.slice(0, 2), to: expected.slice(2, 4), color: 'green' }]
    if (best && ex.openingLine) {
      feedback = { kind: 'solution', lines: [{ es: 'En esta variante se juega {m0}.', en: 'This line uses {m0}.' }, ex.openingLine.goals[plyIndex / 2]!], moves: [best], arrows }
      return
    }
    feedback = withExplanation('solution', best ? (ex.mode === 'strategy' ? { es: 'Una buena jugada es {m0}.', en: 'A good move is {m0}.' } : { es: 'La mejor jugada es {m0}.', en: 'The best move is {m0}.' }) : null, ex, best ? [best] : [], arrows)
  }

  function revealByAttempts(ex: Exercise, wrongUci: string) {
    const expected = ex.solution[plyIndex]!
    solutionRevealed = true
    const fb = describeWrongMove(ex, currentFen, wrongUci, expected, 2)
    feedback = fb
    arrows = fb.arrows
  }

  function onBoardMove(uci: string) {
    const ex = exercise
    if (!ex || stage !== 'answering' || saving || opponentThinking) return
    if (!solutionRevealed) decision.firstSec ??= activeSeconds()
    if (ex.kind === 'play') {
      void handlePlayMove(uci)
      return
    }
    if (ex.kind !== 'move') return
    const expected = ex.solution[plyIndex]
    if (!expected) return
    clearPreview()

    if (solutionRevealed) {
      if (uci === expected) {
        const applied = applyUci(currentFen, uci)
        if (!applied) return
        closedByPlay = true
        currentFen = applied.fen
        lastMove = { from: uci.slice(0, 2), to: uci.slice(2, 4) }
        arrows = []
        void completeItem(0)
      }
      // Any other move: the instruction line already says which move closes the exercise.
      return
    }

    const accepted = plyIndex === 0 ? acceptedFirstMoves(ex) : [expected]
    // Any checkmate is as good as the reference mate.
    const expectedMates = gameStatus(applyUci(currentFen, expected)?.fen ?? currentFen) === 'checkmate'
    const altMate = uci !== expected && expectedMates && gameStatus(applyUci(currentFen, uci)?.fen ?? currentFen) === 'checkmate'
    if (altMate) {
      const ref = moveRef(currentFen, uci, 'best')
      const applied = applyUci(currentFen, uci)!
      currentFen = applied.fen
      lastMove = { from: uci.slice(0, 2), to: uci.slice(2, 4) }
      arrows = []
      playMoveSound(app.learner.settings.sound)
      feedback = withExplanation('correct', ref ? { es: 'Jaque mate con {m0}.', en: 'Checkmate with {m0}.' } : null, ex, ref ? [ref] : [], [])
      void completeItem(attemptCount === 0 && !decision.missAt && !usedHint ? 1 : 0.5)
      return
    }
    if (accepted.includes(uci)) {
      const applied = applyUci(currentFen, uci)
      if (!applied) return
      const outcome = attemptCount === 0 && !decision.missAt && !usedHint ? 1 : 0.5
      const isAlternative = plyIndex === 0 && uci !== expected && (ex.alternatives ?? []).includes(uci)
      const from = uci.slice(0, 2)
      const to = uci.slice(2, 4)
      const ref = moveRef(currentFen, uci, 'best')
      currentFen = applied.fen
      lastMove = { from, to }
      arrows = []
      playMoveSound(app.learner.settings.sound)
      if (isAlternative) {
        feedback = withExplanation('correct', ref ? { es: '{m0} también es buena.', en: '{m0} is good too.' } : null, ex, ref ? [ref] : [], [{ from, to, color: 'green' }])
        void completeItem(outcome)
        return
      }
      const nextIdx = plyIndex + 1
      if (nextIdx >= ex.solution.length) {
        feedback = describeCorrect(ex, ex.fen, ex.solution[0]!)
        if (ex.solution.length > 1) {
          feedback = withExplanation('correct', { es: 'Has encontrado toda la línea.', en: 'You found the whole line.' }, ex, [], [{ from, to, color: 'green' }])
        }
        void completeItem(outcome)
        return
      }
      feedback = null
      // Opponent scripted reply.
      opponentThinking = true
      const reply = ex.solution[nextIdx]!
      const fenAfterPlayer = currentFen
      const delay = reducedMotion() ? 0 : 380
      setTimeout(() => {
        if (disposed) return
        const rep = applyUci(fenAfterPlayer, reply)
        opponentThinking = false
        if (!rep) {
          void completeItem(outcome)
          return
        }
        currentFen = rep.fen
        lastMove = { from: reply.slice(0, 2), to: reply.slice(2, 4) }
        playMoveSound(app.learner.settings.sound)
        plyIndex = nextIdx + 1
        // Hints follow the current move of the line.
        const nextExpected = ex.solution[plyIndex]
        if (nextExpected) {
          if (decision.missAt) attemptCount = 0
          hints = buildHints(ex, currentFen, nextExpected)
          hintLevel = 0
          storeProgress()
        }
        if (plyIndex >= ex.solution.length) {
          feedback = withExplanation('correct', { es: 'Has encontrado toda la línea.', en: 'You found the whole line.' }, ex)
          void completeItem(outcome)
        }
      }, delay)
      return
    }

    decision.missAt ??= plyIndex / 2 + 1
    attemptCount += 1
    if (attemptCount >= 2) {
      revealByAttempts(ex, uci)
    } else {
      feedback = describeWrongMove(ex, currentFen, uci, expected, 1)
      arrows = feedback.arrows
    }
    storeProgress()
  }

  // ---------- Choice items ----------
  function toggleChoice(idx: number) {
    const ex = exercise
    if (!ex || ex.kind !== 'choice' || !ex.choice || stage !== 'answering' || choiceRevealed || saving) return
    const multi = ex.choice.correct.length > 1
    if (multi) {
      choiceSelected = choiceSelected.includes(idx) ? choiceSelected.filter((x) => x !== idx) : [...choiceSelected, idx]
    } else {
      choiceSelected = [idx]
    }
  }

  function submitChoice() {
    const ex = exercise
    if (!ex || ex.kind !== 'choice' || !ex.choice || stage !== 'answering' || saving) return
    if (choiceSelected.length === 0) return
    decision.firstSec ??= activeSeconds()
    const correct = [...ex.choice.correct].sort((a, b) => a - b).join(',')
    const chosen = [...choiceSelected].sort((a, b) => a - b).join(',')
    if (correct === chosen) {
      choiceRevealed = true
      feedback = withExplanation('correct', null, ex)
      void completeItem(attemptCount === 0 && !decision.missAt && !usedHint ? 1 : 0.5)
      return
    }
    decision.missAt ??= 1
    attemptCount += 1
    const correctText = ex.choice.correct.map((i) => pick(ex.choice!.options[i])).join(' · ')
    if (attemptCount >= 2) {
      choiceRevealed = true
      feedback = withExplanation('solution', { es: 'Respuesta correcta: ' + correctText + '.', en: 'Correct answer: ' + correctText + '.' }, ex)
      void completeItem(0)
    } else {
      feedback = { kind: 'incorrect', lines: choiceFeedback(ex, choiceSelected[0]!), moves: [], arrows: [] }
      choiceSelected = []
      storeProgress()
    }
  }

  // ---------- Guided play ----------
  function playFeedback(kind: 'correct' | 'solution', textEs: string, textEn: string) {
    const ex = exercise
    feedback = ex ? withExplanation(kind, { es: textEs, en: textEn }, ex) : { kind, lines: [{ es: textEs, en: textEn }], moves: [], arrows: [] }
  }

  function finishPlay(success: boolean, ex: Exercise, detailEs: string, detailEn: string) {
    playStatus = success ? 'won' : 'failed'
    const goalEs = ex.play?.goal === 'draw' ? t('session.playGoalDraw') : t('session.playGoalWin')
    if (success) {
      playFeedback('correct', 'Objetivo conseguido. ' + detailEs, 'Goal achieved. ' + detailEn)
      void completeItem(usedHint ? 0.5 : 1)
    } else {
      playFeedback('solution', 'No se alcanzó el objetivo (' + goalEs + '). ' + detailEs + ' Volverá como repaso.', 'Goal not reached. ' + detailEn + ' It will return for review.')
      void completeItem(0)
    }
  }

  async function handlePlayMove(uci: string) {
    const ex = exercise
    if (!ex || !ex.play || stage !== 'answering' || playBusy || playStatus !== 'playing') return
    const applied = applyUci(currentFen, uci)
    if (!applied) return
    currentFen = applied.fen
    lastMove = { from: uci.slice(0, 2), to: uci.slice(2, 4) }
    arrows = []
    playMoveSound(app.learner.settings.sound)
    playMoves += 1
    const st = gameStatus(currentFen)
    if (st === 'checkmate') {
      finishPlay(true, ex, 'Has dado jaque mate.', 'You delivered checkmate.')
      return
    }
    if (st === 'stalemate' || st === 'draw') {
      if (ex.play.goal === 'draw') finishPlay(true, ex, st === 'stalemate' ? 'Has ahogado al rival: tablas.' : 'Posición de tablas.', st === 'stalemate' ? 'You stalemated the opponent: draw.' : 'Drawn position.')
      else finishPlay(false, ex, 'La partida terminó en tablas.', 'The game ended in a draw.')
      return
    }
    if (playMoves >= ex.play.maxMoves) {
      finishPlay(false, ex, 'Se agotó el límite de jugadas.', 'The move limit was reached.')
      return
    }
    playBusy = true
    const eng = await ensureEngine()
    if (disposed) return
    if (!eng) {
      playBusy = false
      playEngineError = true
      return
    }
    try {
      const best = await eng.move(currentFen, {
        skillLevel: eloToSkill(ex.play.engineElo),
        movetimeMs: ex.play.engineElo < 900 ? 350 : 600
      })
      if (disposed || stage !== 'answering') return
      playBusy = false
      const reply = best.bestMove ? applyUci(currentFen, best.bestMove) : null
      if (!best.bestMove || !reply) {
        // Never leave the engine's pieces movable by the learner.
        playEngineError = true
        return
      }
      currentFen = reply.fen
      lastMove = { from: best.bestMove.slice(0, 2), to: best.bestMove.slice(2, 4) }
      playMoveSound(app.learner.settings.sound)
      const after = gameStatus(currentFen)
      if (after === 'checkmate') {
        finishPlay(false, ex, 'El motor dio jaque mate.', 'The engine delivered checkmate.')
      } else if (after === 'stalemate' || after === 'draw') {
        if (ex.play.goal === 'draw') finishPlay(true, ex, 'Tablas conseguidas.', 'Draw achieved.')
        else finishPlay(false, ex, 'La posición terminó en tablas, no en victoria.', 'The position ended in a draw, not a win.')
      } else if (playMoves >= ex.play.maxMoves) {
        finishPlay(false, ex, 'Se agotó el límite de jugadas.', 'The move limit was reached.')
      }
    } catch (e) {
      playBusy = false
      if ((e as Error).name !== 'AbortError') playEngineError = true
    }
  }

  function abortPlay() {
    const ex = exercise
    if (!ex || ex.kind !== 'play' || stage !== 'answering' || saving) return
    finishPlay(false, ex, 'Abandonaste la posición.', 'You abandoned the position.')
  }

  function optionClass(idx: number): string {
    const ex = exercise
    if (!ex?.choice) return ''
    const selected = choiceSelected.includes(idx)
    if (choiceRevealed) {
      if (ex.choice.correct.includes(idx)) return 'correct'
      if (selected) return 'wrong'
    }
    return selected ? 'selected' : ''
  }

  function compName(id: string): string {
    try {
      return pick(getCompetency(id).title)
    } catch {
      return id
    }
  }

  function domClass(id: string): string {
    try {
      return 'dom-' + getCompetency(id).domain
    } catch {
      return ''
    }
  }

  function focusHeading(node: HTMLElement) {
    node.tabIndex = -1
    node.focus({ preventScroll: true })
  }

  function autofocus(node: HTMLElement) {
    node.focus()
  }

  // The exit dialog is modal: keep Tab inside it, close with Escape wherever the focus is, and hand the focus back.
  let exitOpener: HTMLElement | null = null
  function openExit() {
    exitOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    showExit = true
  }
  function trapFocus(node: HTMLElement) {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        showExit = false
        return
      }
      if (e.key !== 'Tab') return
      const stops = [...node.querySelectorAll<HTMLElement>('button:not(:disabled)')]
      const first = stops[0]
      const last = stops[stops.length - 1]
      if (!first || !last) return
      const at = document.activeElement
      if (!node.contains(at) || (e.shiftKey && at === first)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (!e.shiftKey && at === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      exitOpener?.focus()
    }
  }
</script>

<svelte:window onkeydown={onWindowKey} />
<svelte:document onvisibilitychange={visibilityChanged} />

{#if summary}
  <div class="page-head">
    <h1 {@attach focusHeading}>{t('session.finishTitle')}</h1>
  </div>
  <div class="summary">
    {#if attemptTotal > 0}
      <p class="finish-line">{tn('session.finishScoreLine', attemptTotal, { clean: cleanTotal, helped: helpedTotal, failed: failedTotal, attempts: attemptTotal, minutes: summary.durationMin })}</p>
    {:else}
      <p class="finish-line">{t('session.finishDuration', { minutes: summary.durationMin })}</p>
    {/if}

    {#if recovered}
      <p>{t(recovered === 1 ? 'coach.recovered' : 'coach.recoveredMany', { n: recovered })}</p>
    {/if}

    <!-- With a single concept the opening sentence already gives the counts: no separate list. -->
    {#if summary.worked.length > 1}
      <section class="summary-section" aria-labelledby="sum-worked">
        <h2 id="sum-worked">{t('session.finishWorked')}</h2>
        <ul class="summary-list">
          {#each summary.worked as row (row.competencyId)}
            <li class="worked-row {domClass(row.competencyId)}">
              <div class="row-between">
                <span class="concept"><span class="dom-dot" aria-hidden="true"></span><strong>{compName(row.competencyId)}</strong></span>
                <span class="small subtle num">{t(row.attempts === 1 ? 'summary.workedRowOne' : 'summary.workedRow', { solved: row.solved, attempts: row.attempts })}</span>
              </div>
              <span class={['meter', { none: row.solved === 0 }]} aria-hidden="true"><span style="width: {row.attempts ? Math.round((row.solved / row.attempts) * 100) : 0}%"></span></span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if summary.needsWork.length > 0}
      <section class="summary-section" aria-labelledby="sum-needs">
        <h2 id="sum-needs">{t('session.finishNeeds')}</h2>
        <ul class="summary-list">
          {#each summary.needsWork as item (item.competencyId)}
            <li class={domClass(item.competencyId)}>
              <span class="concept"><span class="dom-dot" aria-hidden="true"></span><strong>{compName(item.competencyId)}</strong></span>
              <span class="small subtle">{t(item.failed === 1 ? 'summary.needs.failuresOne' : 'summary.needs.failures', { failed: item.failed })}{item.hinted > 0 ? t('summary.needs.hinted', { hinted: item.hinted }) : ''}</span>
              {#if item.competencyId === summary.nextGoalId && !showNextGoal}<span class="small">{t('session.nextHere')}</span>{/if}
              {#if keyIdeaFor({ competencyId: item.competencyId, themes: [] })}
                <p class="remember-idea"><span class="remember-label">{t('session.remember')}:</span> {pick(keyIdeaFor({ competencyId: item.competencyId, themes: [] })!)}</p>
              {/if}
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if shownImproved.length > 0}
      <section class="summary-section" aria-labelledby="sum-improved">
        <h2 id="sum-improved">{t('session.finishImproved')}</h2>
        <ul class="summary-list">
          {#each shownImproved as item (item.competencyId + item.reason)}
            <li>
              <strong>{compName(item.competencyId)}</strong>
              <span class="small subtle">
                {item.reason === 'retention'
                  ? t(item.count === 1 ? 'summary.improved.retentionOne' : 'summary.improved.retention', { count: item.count })
                  : t(item.count === 1 ? 'summary.improved.solidOne' : 'summary.improved.solid', { count: item.count })}
              </span>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if summary.nextGoalId && showNextGoal}
      <section class="summary-section" aria-labelledby="sum-next">
        <h2 id="sum-next">{t('session.finishNext')}</h2>
        <p>{t('session.finishNextValue', { competency: compName(summary.nextGoalId) })}</p>
        {#if summary.needsWork.some((n) => n.competencyId !== summary!.nextGoalId)}<p class="small subtle" style="margin-top: 4px;">{t('session.finishNextReviews')}</p>{/if}
      </section>
    {:else if summary.improved.length === 0 && summary.needsWork.length === 0}
      <p class="small subtle">{t('session.finishNone')}</p>
    {/if}

    <p class="tiny subtle summary-note">{t('session.finishNote')}</p>
    <div class="row">
      <button class="btn btn-primary btn-lg" type="button" onclick={() => { summary = null; setView('train') }}>{t('session.backToTrain')}</button>
      {#if missedIds.length > 0}
        <button class="btn btn-lg" type="button" onclick={() => { summary = null; beginReviewSession(missedIds) }}>{tn('session.reviewMissed', missedIds.length)}</button>
      {/if}
    </div>
  </div>{:else if active && exercise && planned && comp && currentFen}
  <div class="session-head">
    <button class="btn btn-ghost btn-sm exit-btn" type="button" onclick={openExit}>{t('session.exit')}</button>
    <div
      class="progress"
      role="progressbar"
      aria-label={t('session.progressLabel')}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={doneCount}
      aria-valuetext={t('session.itemLabel', { current: itemIndex + 1, total })}
    >
      {#each segments as seg (seg.start)}
        <span class="seg {seg === currentSegment ? 'current' : ''}" style="flex: {seg.count} 1 0;">
          <span class="seg-fill" style="width: {Math.round((Math.min(seg.count, Math.max(0, doneCount - seg.start)) / seg.count) * 100)}%"></span>
        </span>
      {/each}
    </div>
    <span class="small subtle num">{t('session.itemLabel', { current: itemIndex + 1, total })}</span>
    {#if !app.learner.settings.noPressure}
      <span class="small subtle num" aria-label={t('session.elapsed')}>{clockText(elapsedSec)}</span>
    {/if}
    <FullscreenToggle />
  </div>
  {#if currentSegment && !capture && (!exercise.openingLine || planned.retry)}
    <p class="block-line small">
      <strong>{t(currentSegment.titleKey)}</strong>
      {#if itemIndex === currentSegment.start}<span class="subtle">· {t(currentSegment.reasonKey)}</span>{/if}
    </p>
  {/if}

  <h1 class="sr-only">{t('session.pageTitle')}</h1>
  <div class={['session-grid', { compact: capture || exercise.openingLine }]}>
    <header class="task">
      <div class="task-meta">
        {#if capturePiece}
          <span class="pair" aria-hidden="true">
            <img src={pieceSrc('w', capturePiece)} alt="" />
            <svg viewBox="0 0 24 24"><path d="M3 12h17m-7-7 7 7-7 7" /></svg>
            <img src={pieceSrc('b', 'p')} alt="" />
          </span>
        {:else if exercise.kind === 'move' || exercise.kind === 'play'}
          <span class="turn"><img class="turn-king" src={asset(`pieces/classic/${exercise.side}K.svg`)} alt="" aria-hidden="true" />{t('session.turn.' + exercise.side)}</span>
        {/if}
        {#if !guided}<span class="concept {domClass(comp.id)}"><span class="dom-dot" aria-hidden="true"></span>{capture ? t('block.application') : pick(comp.title)}</span>{/if}
        {#if exercise.kind === 'move' && exercise.solution.length > 1}
          <span class="small subtle num">{t('session.lineStep', { n: plyIndex / 2 + 1, total: totalMovesFor(exercise) })}</span>
        {/if}
      </div>
      <h2 class="prompt"><MoveText text={taskView.text} moves={taskView.moves} onPreview={previewMove} onPin={pinMove} pinned={pinnedMove} /></h2>
      {#if contextView}
        <p class="context">
          {#each contextView.lines as line, i (i)}<MoveText text={line + ' '} moves={contextView.moves} onPreview={previewMove} onPin={pinMove} pinned={pinnedMove} skipTab={taskView.moves} />{/each}
        </p>
      {/if}
      {#if itemIndex === 0 && taskView.moves.length + (contextView?.moves.length ?? 0) > 0 && !feedback}
        <p class="tiny subtle">{t('session.chipTip')}</p>
      {/if}
      {#if exercise.openingLine && !planned.retry}
        <p class="small subtle">{t('coach.repertoire')}</p>
      {:else if reminder}
        <p class="learn-intro">{reminder}</p>
      {:else if !capture && planned.block === 'learn' && plyIndex === 0 && attemptCount === 0 && hintLevel === 0 && !feedback}
        <p class="learn-intro small">{pick(comp.description)}</p>
      {/if}
      {#if (exercise.kind === 'move' || exercise.kind === 'play') && !guided && !feedback}
        {#if attemptCount > 0 && (coachAfter || tilted)}
          <p class="routine tiny">{coachAfter ?? t('routine.tilt')}</p>
        {:else if plyIndex === 0 && (coachRoutine || routine)}
          <p class="routine tiny">{coachRoutine ?? t('routine.' + routine)}</p>
        {/if}
      {/if}
    </header>

    <section class="board-col" aria-label={t('board.label')} bind:this={boardColEl}>
      <div class={['board-frame', { previewing }]}>
        <Board
          fen={boardView.fen}
          orientation={exercise.side}
          interactive={boardInteractive}
          arrows={boardView.arrows}
          lastMove={boardView.lastMove}
          marks={boardView.marks}
          disabled={!boardInteractive || previewing}
          showCoordinates={app.learner.settings.showCoordinates}
          onMove={onBoardMove}
        />
      </div>
      {#if previewing}
        <div class="preview-bar small" role="status">
          <span><strong>{t('session.preview.label')}</strong> {boardView.preview}</span>
          {#if pinnedMove || lineStep !== null}
            <button class="btn btn-sm" type="button" onclick={clearPreview}>{t('session.preview.back')}</button>
          {/if}
        </div>
      {:else if legend.length > 0}
        <ul class="legend tiny" aria-label={t('session.legend.label')}>
          {#each legend as item (item.cls)}
            <li><span class="swatch swatch-{item.cls}" aria-hidden="true"></span>{t(item.key)}</li>
          {/each}
        </ul>
      {/if}
      <p class="tiny subtle board-help">{t('session.pressKeyHint')}</p>
    </section>

    <div class="panel">
      {#if exercise.kind === 'choice' && exercise.choice}
        <div class="choice-list" role="group" aria-label={pick(exercise.prompt)}>
          {#each exercise.choice.options as opt, i (i)}
            <button
              type="button"
              class="choice {optionClass(i)}"
              aria-label={pick(opt) + (choiceRevealed ? (exercise.choice.correct.includes(i) ? ' · ' + t('choice.correctMark') : choiceSelected.includes(i) ? ' · ' + t('choice.wrongMark') : '') : '')}
              aria-pressed={choiceSelected.includes(i)}
              disabled={stage !== 'answering' || choiceRevealed || saving}
              onclick={() => toggleChoice(i)}
            >
              <span class="choice-index" aria-hidden="true">{i + 1}</span>
              <span>{pick(opt)}</span>
              {#if choiceRevealed && exercise.choice.correct.includes(i)}
                <svg class="icon choice-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" /></svg>
              {:else if choiceRevealed && choiceSelected.includes(i)}
                <svg class="icon choice-mark wrong-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
              {/if}
            </button>
          {/each}
        </div>
      {/if}

      {#if exercise.kind === 'play' && exercise.play}
        <div class="play-meta small">
          <span><strong>{t('session.playGoalLabel')}:</strong> {exercise.play.goal === 'draw' ? t('session.playGoalDraw') : t('session.playGoalWin')}</span>
          <span class="num subtle">{t('session.playMoves', { n: playMoves, max: exercise.play.maxMoves })}</span>
        </div>
      {/if}

      {#if feedback}
        <div class="feedback feedback-{feedback.kind}" role="status" aria-live="polite" bind:this={feedbackEl}>
          <div class="feedback-title">
            <FeedbackIcon kind={feedback.kind} />
            {feedback.kind === 'incorrect' && exercise.openingLine ? t('coach.line') : feedback.kind === 'correct' ? t(decision.missAt ? 'coach.gotIt' : 'feedback.correct') : feedback.kind === 'solution' ? t('feedback.solution') : t('feedback.incorrect')}
          </div>
          {#if capture && feedback.kind === 'correct' && !guided && !usedHint && !attemptCount && active?.attempts.at(-1)?.wasNew && stage === 'solved'}
            <p class="fb-line">{t('coach.transfer')}</p>
          {/if}
          {#each feedback.lines as line, i (i)}
            <p class="fb-line"><MoveText text={pick(line)} moves={feedback.moves} onPreview={previewMove} onPin={pinMove} pinned={pinnedMove} /></p>
          {/each}
          {#if showKeyIdea && keyIdea}
            <p class="remember"><span class="remember-label">{t('session.remember')}:</span> {pick(keyIdea)}</p>
          {/if}
        </div>
      {/if}

      {#if feedback?.kind === 'incorrect' && !solutionRevealed}
        <details class="reflection small">
          <summary>{t('coach.ask')}</summary>
          <div class="row">
            {#each REFLECTIONS as why}
              <button type="button" class="chip" aria-pressed={decision.reflection === why}
                onclick={() => { decision.reflection = decision.reflection === why ? undefined : why; storeProgress() }}>{t('coach.' + why)}</button>
            {/each}
          </div>
          {#if decision.reflection}<p>{t('coach.tip.' + decision.reflection)}</p>{/if}
        </details>
      {/if}

      {#if currentHint && stage === 'answering' && !solutionRevealed}
        <div class="hint-box small" role="status">
          <div class="hint-label">{t('session.hint')} {hintLevel}/{realHints}</div>
          <p><MoveText text={pick(currentHint.text)} moves={currentHint.moves} onPreview={previewMove} onPin={pinMove} pinned={pinnedMove} /></p>
        </div>
      {/if}

      {#if showLine}
        <section class="line" aria-labelledby="line-title">
          <div class="line-head">
            <h3 id="line-title" class="line-title">{t('session.line.title')}</h3>
            <div class="stepper">
              <button class="btn btn-sm step-btn" type="button" aria-label={t('session.line.prev')} disabled={lineStep === null || lineStep <= 0} onclick={() => stepLine(-1)}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" /></svg>
              </button>
              <span class="small subtle num step-count">{lineStep ?? 0}/{lineMoves.length}</span>
              <button class="btn btn-sm step-btn" type="button" aria-label={t('session.line.next')} disabled={lineStep !== null && lineStep >= lineMoves.length} onclick={() => stepLine(1)}>
                <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 3l5 5-5 5" /></svg>
              </button>
            </div>
          </div>
          <p class="line-moves">
            {#each lineMoves as m, i (i)}
              <span class="ply">{#if m.color === 'w' || i === 0}<span class="ply-num num">{moveNumberLabel(m)}</span>{/if}<MoveText text={'{m0}'} moves={[m]} onPreview={previewMove} onPin={() => { pinnedMove = null; lineStep = i + 1 }} pinned={lineStep === i + 1 ? m : null} /></span>
            {/each}
          </p>
          <p class="tiny subtle">{t('session.line.help')}</p>
        </section>
      {/if}

      {#if stage === 'solved' && closedByPlay}
        <p class="small subtle" role="status">{t('session.closed')}</p>
      {/if}

      {#if !(feedback && stage === 'solved') && !(capture && currentHint && !solutionRevealed) && !(personal && plyIndex > 0 && !solutionRevealed && !feedback)}
        <p class="instruction"><MoveText text={instruction.text} moves={instruction.moves} onPreview={previewMove} onPin={pinMove} pinned={pinnedMove} /></p>
      {/if}

      <div class="row panel-actions">
        {#if stage === 'answering'}
          {#if exercise.kind === 'choice'}
            <button class="btn btn-primary" type="button" onclick={submitChoice} disabled={choiceSelected.length === 0 || choiceRevealed || saving}>
              {t('session.submit')}
            </button>
          {/if}
          {#if solutionRevealed}
            <button class="btn btn-primary" data-focus-fallback type="button" onclick={async () => { await completeItem(0); nextItem() }} disabled={saving}>
              {t('session.nextItem')}
            </button>
          {/if}
          {#if hintLevel < hints.length && !solutionRevealed}
            <button class="btn" type="button" onclick={requestHint} disabled={saving || opponentThinking}>
              {nextHintIsSolution ? t('session.showSolution') : tn('session.hintsLeft', realHintsLeft)}
            </button>
            {#if nextHintIsSolution}<span class="tiny subtle">{t('session.showSolutionNote')}</span>{/if}
          {/if}
          {#if exercise.kind === 'play' && playStatus === 'playing' && !playEngineError}
            <button class="btn btn-ghost btn-sm" type="button" onclick={abortPlay} disabled={saving || playBusy}>
              {t('session.playAbort')}
            </button>
          {/if}
          {#if playEngineError}
            <button class="btn" type="button" onclick={skipUnavailable}>{t('session.skipUnavailable')}</button>
          {/if}
        {:else if stage === 'solved'}
          <button class="btn btn-primary btn-next" type="button" bind:this={nextBtn} onclick={nextItem} disabled={saving}>
            {itemIndex + 1 < total ? t('session.nextItem') : t('common.finish')}
          </button>
        {/if}
      </div>
      {#if exercise.source.name === 'lichess' && exercise.source.id}
        <p class="tiny subtle source-note">
          {t('session.lichessPuzzle', { id: exercise.source.id })} · {t('common.license')}: CC0
        </p>
      {/if}
    </div>
  </div>

  {#if showExit}
    <div class="modal-backdrop" role="presentation" onclick={(e) => { if (e.target === e.currentTarget) showExit = false }}>
      <div
        class="modal card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="exit-title"
        tabindex="-1"
        {@attach trapFocus}
      >
        <h2 id="exit-title" class="card-title">{t('session.exitTitle')}</h2>
        <p class="small subtle">{t('session.exitBody')}</p>
        <div class="row" style="margin-top: 16px; justify-content: flex-end;">
          <button class="btn" type="button" {@attach autofocus} onclick={() => (showExit = false)}>{t('common.cancel')}</button>
          <button class="btn btn-primary" type="button" onclick={() => { showExit = false; pauseSession() }}>{t('session.exitConfirm')}</button>
        </div>
      </div>
    </div>
  {/if}
{:else}
  <div class="card">
    <p class="subtle">{t('train.planEmpty')}</p>
    <button class="btn btn-primary" type="button" style="margin-top: 12px;" onclick={() => setView('train')}>{t('session.backToTrain')}</button>
  </div>
{/if}

<style>
  .routine { color: var(--muted); border-left: 2px solid var(--amber); padding-left: 8px; }
  .session-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .exit-btn {
    margin-left: -10px;
  }
  .progress {
    flex: 1;
    display: flex;
    gap: 4px;
    min-width: 80px;
  }
  .seg {
    min-width: 14px;
    height: 6px;
    border-radius: var(--radius-xs);
    /* The track itself reaches 3:1 against the page (WCAG 1.4.11). */
    background: color-mix(in srgb, var(--muted) 78%, var(--bg));
    overflow: hidden;
  }
  .seg.current {
    background: color-mix(in srgb, var(--muted) 80%, var(--bg));
  }
  .seg-fill {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 200ms ease-out;
  }
  .block-line {
    margin: 8px 0 18px;
  }
  .session-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    grid-template-rows: auto 1fr;
    grid-template-areas:
      'board task'
      'board panel';
    column-gap: 36px;
    align-items: start;
  }
  .compact {
    margin-top: 12px;
  }
  .pair {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .pair img {
    width: 40px;
    height: 40px;
    padding: 2px;
    background: var(--board-light);
    border-radius: var(--radius-sm);
  }
  .pair svg {
    width: 22px;
    fill: none;
    stroke: var(--muted);
    stroke-width: 2;
  }
  .reflection summary {
    cursor: pointer;
    color: var(--muted);
    padding-block: 8px;
  }
  .reflection p {
    margin-top: 8px;
  }
  .task {
    grid-area: task;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-bottom: 14px;
  }
  @media (min-width: 901px) {
    .board-col :global(.board-wrap) { max-width: min(640px, max(390px, 100dvh - 214px)); }
    .board-help { text-align: center; margin-top: 12px; }
    /* Full screen: the board takes the height, the panel sits right next to it, and the head spans both. */
    :global(:root:fullscreen) .session-grid { grid-template-columns: var(--fs-board) 380px; justify-content: center; column-gap: 40px; }
    :global(:root:fullscreen) .board-col :global(.board-wrap) { max-width: none; width: var(--fs-board); }
    :global(:root:fullscreen) .session-head { width: calc(var(--fs-board) + 420px); max-width: 100%; margin-inline: auto; }
    :global(:root:fullscreen) .board-help { margin-top: 8px; }
  }
  :global(:root:fullscreen) .board-col :global(.board-wrap) { max-width: none; width: var(--fs-board); }
  .board-col {
    grid-area: board;
    min-width: 0;
  }
  .panel {
    grid-area: panel;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .task-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 14px;
  }
  .turn {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-weight: 640;
    font-size: var(--text-label);
  }
  .turn-king {
    width: 24px;
    height: 24px;
    padding: 1px;
    border-radius: var(--radius-sm);
    background: var(--board-light);
  }
  .concept {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: var(--text-label);
    color: var(--muted);
  }
  .prompt {
    font-size: var(--text-headline);
    font-weight: 660;
    line-height: 1.3;
    letter-spacing: -0.015em;
    text-wrap: balance;
  }
  /* A piece chip in a heading must not stretch the line it sits on. */
  .prompt :global(.move-chip) {
    margin-block: -0.12em;
    vertical-align: baseline;
  }
  .context {
    line-height: 1.7;
  }
  .context strong {
    color: var(--ink);
  }
  .learn-intro {
    color: var(--muted);
  }
  .learn-intro strong {
    color: var(--ink);
  }
  .legend {
    list-style: none;
    min-height: 32px;
    align-items: center;
    margin: 10px 0 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px 16px;
    color: var(--ink);
  }
  .legend li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .swatch {
    width: 18px;
    height: 6px;
    border-radius: var(--radius-xs);
  }
  .swatch-red { background: var(--arrow-red); }
  .swatch-blue { background: var(--arrow-blue); }
  .swatch-green { background: var(--arrow-green); }
  .swatch-mark {
    width: 12px;
    height: 12px;
    border-radius: var(--radius-xs);
    box-shadow: inset 0 0 0 3px var(--arrow-amber);
    background: var(--board-light);
  }
  .swatch-last {
    height: 12px;
    width: 12px;
    border-radius: var(--radius-xs);
    background: linear-gradient(var(--last-move), var(--last-move)), var(--board-light);
  }
  .choice-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .play-meta {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .hint-box {
    padding: 11px 13px;
    border: 1px solid var(--amber-line);
    background: var(--amber-soft);
    border-radius: var(--radius-sm);
  }
  .hint-label {
    color: var(--amber);
    font-weight: 640;
    margin-bottom: 3px;
  }
  .line-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 6px;
  }
  .line-title {
    font-size: var(--text-body);
    font-weight: 640;
  }
  .stepper {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .step-btn {
    width: 34px;
    height: 32px;
    padding: 0;
  }
  .step-btn svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .step-count {
    min-width: 34px;
    text-align: center;
  }
  .line-moves {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    margin-bottom: 4px;
  }
  .ply {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }
  .ply-num {
    color: var(--muted);
    font-size: var(--text-label);
  }
  /* While a move is previewed the ring hugs the board itself, not the wider column. */
  .board-frame :global(.board) {
    outline: 2px solid transparent;
    outline-offset: 2px;
  }
  .board-frame.previewing :global(.board) {
    outline-color: var(--info);
  }
  .preview-bar {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 6px 12px;
    margin-top: 10px;
    min-height: 32px;
  }
  .preview-bar strong {
    color: var(--info);
  }
  .instruction {
    font-size: var(--text-body);
  }
  .panel-actions {
    gap: 8px;
  }
  /* Phones: the next step is always on screen, just above the bottom navigation. */
  @media (max-width: 900px) {
    .panel-actions {
      position: fixed;
      left: 0;
      right: 0;
      bottom: var(--bottom-nav, 0px);
      z-index: 25;
      padding: 10px 14px;
      background: var(--bg);
      border-top: 1px solid var(--border);
    }
    .session-grid {
      padding-bottom: 72px;
    }
    :global(.feedback) {
      scroll-margin-bottom: calc(var(--bottom-nav, 0px) + 84px);
    }
    :global(html:has(.panel-actions)) {
      scroll-padding-bottom: calc(var(--bottom-nav, 0px) + 84px);
    }
  }
  .btn-next {
    padding: 11px 22px;
  }
  .source-note {
    padding-top: 9px;
    border-top: 1px solid var(--border);
  }
  .summary {
    max-width: 680px;
    display: flex;
    flex-direction: column;
    gap: 26px;
  }
  .finish-line {
    font-size: var(--text-lead);
    line-height: 1.5;
  }
  .summary-section h2 {
    font-size: var(--text-body);
    margin-bottom: 10px;
  }
  .summary-note {
    margin-top: -8px;
  }
  .remember-idea {
    margin-top: 4px;
    line-height: 1.45;
  }
  .summary-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .summary-list li {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .summary-list .concept,
  .summary-list .concept strong {
    color: var(--ink);
  }
  .meter {
    display: block;
    height: 4px;
    border-radius: var(--radius-xs);
    background: color-mix(in srgb, var(--muted) 62%, var(--bg));
    overflow: hidden;
  }
  .meter.none {
    background: var(--danger-soft);
  }
  .meter span {
    display: block;
    height: 100%;
    background: var(--muted);
  }
  .remember-title {
    margin-top: 20px;
  }
  .remember-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .remember-list p {
    margin-top: 2px;
    font-weight: 600;
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: var(--backdrop);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 50;
    padding: 16px;
  }
  .modal {
    max-width: 420px;
    width: 100%;
  }
  @media (max-width: 900px) {
    .session-grid {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: none;
      grid-template-areas:
        'task'
        'board'
        'panel';
    }
    .task {
      padding-bottom: 12px;
    }
    .prompt {
      font-size: var(--text-lead);
    }
    .panel {
      margin-top: 14px;
    }
    .board-help {
      display: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .seg-fill {
      transition: none;
    }
  }
</style>
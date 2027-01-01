import type { AppliedCoachPlan, CoachPlan } from './coachPlan'
export type Lang = 'es' | 'en'

export interface LText {
  es: string
  en: string
}

export type TrainingMode =
  | 'pattern'
  | 'calculation'
  | 'defense'
  | 'strategy'
  | 'conversion'
  | 'rules'
  | 'vision'
  | 'play'

export type ExerciseKind = 'move' | 'choice' | 'play'

export type ExerciseSourceName = 'lichess' | 'authored' | 'personal'

export interface ExerciseSource {
  name: ExerciseSourceName
  id?: string
  url?: string
  license?: string
}

export interface ExerciseChoice {
  options: LText[]
  correct: number[]
}

export interface PlayConfig {
  engineElo: number
  /** Side the engine plays. The learner plays the other side. */
  engineSide: 'w' | 'b'
  goal: 'win' | 'draw'
  maxMoves: number
}

export interface Exercise {
  id: string
  competencyId: string
  mode: TrainingMode
  kind: ExerciseKind
  /** FEN of the starting position. Active color is the learner's side. */
  fen: string
  side: 'w' | 'b'
  /** Difficulty proxy in Elo-like scale (Lichess puzzle rating or authored estimate). */
  rating: number
  themes: string[]
  prompt: LText
  /** UCI moves. Even indices are learner moves, odd indices are scripted replies. */
  solution: string[]
  /** UCI of the opponent move that led to this position, highlighted so the learner sees what just happened. */
  lastMove?: string
  /** Extra acceptable first moves (UCI) for positions with several good moves. */
  alternatives?: string[]
  choice?: ExerciseChoice
  explanation: LText
  openingLine?: { prefix: string[]; goals: LText[] }
  hint?: LText
  source: ExerciseSource
  play?: PlayConfig
  /** Positions that belong to the same pattern drill set. */
  patternSet?: string
  difficultyBand?: 1 | 2 | 3 | 4 | 5
}

export interface PersonalExercise extends Exercise {
  origin: {
    gameId: string
    ply: number
    playedSan: string
    bestSan: string
    evalBeforeWhite: number
    evalAfterWhite: number
    centipawnLoss: number
    classification: ErrorClass
    competenceId: string
    reach?: ReachMeasure
  }
}

export type MasteryStage = 'unseen' | 'practicing' | 'learned' | 'consolidated'

export interface ItemEvidence {
  itemId: string
  seen: number
  /** First-try correct with no hints, ever. */
  firstTryNoHelp: number
  /** First-try no-help successes on positions the learner had never seen before that attempt. */
  novelFirstTryNoHelp: number
  /** Difficulty bands in which the learner has at least one first-try no-help success. */
  noHelpBands: number[]
  /** Difficulty bands in which the learner solved an unseen position first try without help. */
  novelNoHelpBands: number[]
  /** Longest interval (days) after which the learner still solved this item (with or without help). */
  bestDelayedSuccessDays: number
  lastOutcome: number
  lastAt: number
  lastUsedHint: boolean
  lastMode: TrainingMode
  lastBand: number
}

export interface CompetencyState {
  id: string
  /** IRT-like ability estimate in logits. */
  ability: number
  /** Standard deviation of the ability estimate. */
  uncertainty: number
  attempts: number
  successes: number
  /** Exponentially weighted accuracy (0..1). */
  accuracy: number
  /** Exponentially weighted solve time in seconds. */
  avgTimeSec: number
  lastPracticedAt?: number
  /** Last few outcomes, newest last. Used for deterioration detection. */
  recentOutcomes: number[]
  retention: { checks: number; passed: number }
  /** Timestamps of the latest passed / failed delayed retention check (elapsed >= 7 days). */
  lastRetentionPassAt?: number
  lastRetentionFailureAt?: number
  gameEvidence: { positive: number; negative: number }
  items: Record<string, ItemEvidence>
  stage: MasteryStage
  stageHistory: { stage: MasteryStage; at: number; reason: string }[]
}

export interface StoredCard {
  stability: number
  stabilityFast?: number
  difficulty: number
  state: number
  scheduleStatus?: string
  dueAt: string
  lastReviewAt: string | null
  cardId: string
  reps: number
  lapses: number
  scheduledDays: number
  learningStep?: number
}

export interface ExerciseStat {
  exerciseId: string
  seen: number
  firstTryNoHelp: number
  firstSeenAt: number
  lastSeenAt: number
  lastOutcome: number
  bestTimeSec?: number
  timesCorrect: number
}

export interface WoodpeckerState {
  setId: string
  cycle: number
  cycleTargetSec: number
  items: Record<string, { attempts: number; failures: number; lastRoundOk: boolean }>
  lastCycleAt?: number
  completedCycles: number
}

export type BlockType =
  | 'review'
  | 'personal'
  | 'learn'
  | 'practice'
  | 'application'
  | 'retention'
  | 'woodpecker'
  | 'play'
  | 'strategy'
  | 'mixed'

export interface PlannedItem {
  retry?: boolean
  exerciseId: string
  /** Competency the item trains (blocks can mix competencies only in 'mixed'). */
  competencyId?: string
  mode: TrainingMode
  block: BlockType
  /** Approximate time allotted in seconds. */
  estimatedSec: number
}

export interface SessionBlock {
  type: BlockType
  competencyId: string
  titleKey: string
  reasonKey: string
  reasonParams?: Record<string, string | number>
  items: PlannedItem[]
  estimatedSec: number
}

export interface SessionPlan {
  id: string
  createdAt: number
  minutes: number
  blocks: SessionBlock[]
  estimatedSec: number
  rationale: { key: string; params?: Record<string, string | number> }[]
}

export type Reflection = 'rush' | 'overlook' | 'unsure'

export interface Decision {
  firstSec?: number
  /** First incorrect learner move in the line, counting from one. */
  missAt?: number
  reflection?: Reflection
}

export interface AttemptRecord {
  decision?: Decision
  exerciseId: string
  competencyId: string
  mode: TrainingMode
  outcome: number // 1 first-try, 0.5 with help/retry, 0 failed
  usedHint: boolean
  timeSec: number
  elapsedDays?: number
  wasNew: boolean
  at: number
}

export interface SessionRecord {
  id: string
  startedAt: number
  endedAt: number
  plannedMinutes: number
  blocks: { type: BlockType; competencyId: string; itemIds: string[] }[]
  attempts: AttemptRecord[]
  summaryKey?: string
}

export type ErrorClass = 'blunder' | 'mistake' | 'inaccuracy'
export type GamePhase = 'opening' | 'middlegame' | 'endgame'

/** Evaluation provided by an external source (Lichess server analysis) for the position after a ply. */
export interface PrecomputedEval {
  /** Centipawns from White's point of view. */
  cp?: number
  /** Mate distance from White's point of view (positive: White mates). */
  mate?: number
  /** Best move (UCI) for the position before this ply, when the source flagged the ply. */
  best?: string
  /** Best line in SAN starting with `best`, when available. */
  variation?: string
}

export interface GameRecord {
  id: string
  source: 'lichess' | 'chess.com' | 'pgn' | 'assessment'
  sourceId?: string
  url?: string
  white: string
  black: string
  result: string
  timeControl?: string
  playedAt?: number
  pgn: string
  learnerSide?: 'w' | 'b'
  importedAt: number
  analyzedAt?: number
  analysisDepth?: number
  /** 'lichess' when server evaluations were reused, 'local' when Stockfish WASM evaluated every position. */
  analysisSource?: 'lichess' | 'local' | 'hybrid'
  errors?: AnalyzedError[]
  opening?: { eco?: string; name?: string }
  learnerElo?: number
  opponentElo?: number
  rated?: boolean
  /** bullet | blitz | rapid | classical | correspondence (as reported by the source or derived from TimeControl). */
  speed?: string
  clockInitialSec?: number
  clockIncrementSec?: number
  /** Normalised termination: mate, resign, timeout, draw, other. */
  termination?: string
  learnerResult?: 'win' | 'draw' | 'loss'
  /** Number of moves played by the learner. */
  learnerMoves?: number
  /** White-POV centipawns for every position (start + after each ply), clamped to ±2000. */
  evalSeries?: number[]
  bestMoves?: (string | null)[]
  /** Seconds per learner move in a local assessment, excluding the engine and hidden tab. */
  moveSeconds?: number[]
  /** Remaining clock in seconds after each ply, when the source records clocks. */
  clockSeries?: number[]
  /** External evaluations waiting to be used by the analysis step (dropped after analysis). */
  precomputed?: PrecomputedEval[]
  /** Game evidence marks applied to competencies, so re-analysis can undo them. */
  evidenceApplied?: { competencyId: string; positive: boolean }[]
  /** The learner's own explanation of key mistakes, asked after an assessment game. */
  reflections?: { ply: number; reason: GameReflection }[]
}

/** Why the learner thinks a key move went wrong (answered after an assessment game). */
export type GameReflection = 'overlook' | 'rush' | 'miscalc' | 'noplan' | 'greed'

/** What the fixed-depth search says about one mistake (see reach.ts). Empty when it was not conclusive. */
export interface ReachMeasure {
  /** Difficulty of finding the best move, on a scale fitted to puzzle ratings. Never shown. */
  score?: number
  /** The opponent punishes the move at once: mate in one, or a piece for nothing. */
  punished?: 'mate' | 'piece'
}

export interface AnalyzedError {
  /** Missing until the background pass measures it. */
  reach?: ReachMeasure
  ply: number
  moveNumber: number
  side: 'w' | 'b'
  fenBefore: string
  playedUci: string
  playedSan: string
  bestUci: string
  bestSan: string
  evalBefore: number
  evalAfter: number
  cpLoss: number
  classification: ErrorClass
  missedWin: boolean
  missedDefense: boolean
  phase: GamePhase
  competenceId: string
  competenceConfidence: 'high' | 'low'
  explanation: LText
  pv: string[]
  themeHints: string[]
  personalExerciseId?: string
  /** Seconds left on the learner's clock after the move, when known. */
  clockLeftSec?: number
  /** Seconds spent on the move, when known. */
  timeSpentSec?: number
  /** True when the move was played with little time left (see methodology). */
  timeTrouble?: boolean
}

export interface DiagnosticRecord {
  missedIds?: string[]
  completedAt: number
  estimates: { competencyId: string; ability: number; uncertainty: number; evidenceCount: number }[]
  ruleKnowledge: 'unknown' | 'basic' | 'solid'
  skipped: string[]
}

export type ThemePref = 'dark' | 'light' | 'system'

export const SPEEDS = ['bullet', 'blitz', 'rapid', 'classical', 'correspondence'] as const
export type Speed = (typeof SPEEDS)[number]

export interface Settings {
  lang: Lang
  /** Colour theme. Dark by default. */
  theme: ThemePref
  defaultMinutes: number
  noPressure: boolean
  showCoordinates: boolean
  /** Knights drawn as woodpeckers (the bird that names the app). Opt-in. */
  woodpeckerKnights: boolean
  reducedMotion: boolean
  engineDepth: number
  sound: boolean
  /** Linked public usernames. Only used to download the learner's own public games. */
  accounts: { lichess?: string; chesscom?: string }
  /** Fetch and analyse new games automatically when the app opens. */
  autoSync: boolean
  /** Speeds that are downloaded, analysed and counted in the profile. */
  speeds: Speed[]
  /** Most games asked for in each download. */
  syncGames: number
  /** Stockfish depth for background analysis of many games. */
  bulkDepth: number
  /** Optional written report by a language model, with the learner's own key. Off when absent. */
  coach?: CoachSettings
}

export interface CoachSettings {
  /** 'manual': the learner copies the prompt into any assistant and pastes the answer back; nothing is sent. */
  provider: 'manual' | 'opencodeGo' | 'opencode' | 'anthropic' | 'openai'
  /** Stored only on this device and never included in exports. */
  apiKey: string
  model: string
  /** OpenAI-compatible endpoint base (for example https://api.openai.com/v1). */
  baseUrl: string
  /** Keep the plan current by itself when there is new evidence (on unless set to false). */
  auto?: boolean
}

/** Placement derived from rated games (or the diagnostic): skips introductions the player does not need. */
export interface Placement {
  /** Lichess-equivalent rating used for placement. */
  rating: number
  source: 'lichess' | 'chess.com' | 'diagnostic'
  speed?: string
  games: number
  /** Competencies assumed known at this level (prerequisites satisfied, not introduced from scratch). */
  assumed: string[]
  at: number
}

export interface SyncState {
  lichessLastGameAt?: number
  chesscomLastGameAt?: number
  lastSyncAt?: number
  lastError?: string
}

export interface LearnerState {
  version: number
  createdAt: number
  settings: Settings
  competencies: Record<string, CompetencyState>
  cards: Record<string, StoredCard>
  exerciseStats: Record<string, ExerciseStat>
  woodpecker: Record<string, WoodpeckerState>
  history: SessionRecord[]
  games: GameRecord[]
  personalExercises: PersonalExercise[]
  assessment?: { pgn: string; side: 'w' | 'b'; startedAt: number; seconds: number[]; pendingMs?: number }
  diagnostic?: DiagnosticRecord
  activeSession?: ActiveSessionState
  placement?: Placement
  sync: SyncState
  /** Last written report from the optional language model. */
  coachReport?: { text: string; at: number; model: string; cost?: number; plan?: CoachPlan }
  /** Training plan in force, applied automatically or by the learner. */
  coachPlan?: AppliedCoachPlan
  /** Last automatic plan update and whether it worked (throttles the next one). */
  coachAuto?: { at: number; ok: boolean }
}

export interface ActiveSessionState {
  plan: SessionPlan
  startedAt: number
  /** Index into the flattened item queue. */
  cursor: number
  attempts: AttemptRecord[]
  itemStartedAt: number
  completed: boolean
  /** Unfinished progress on the current item, so leaving and resuming cannot erase failures or hints. */
  itemProgress?: ItemProgress
}

export interface ItemProgress {
  decision?: Decision
  activeSec?: number
  plyIndex?: number
  cursor: number
  failures: number
  usedHint: boolean
  hintLevel: number
  revealed: boolean
}

export interface AttemptInput {
  exercise: Exercise
  outcome: number
  usedHint: boolean
  timeSec: number
  wasNew: boolean
  at: number
  elapsedDays?: number
  band?: number
  retainedOk?: boolean
}

export interface SelectionContext {
  now: number
  minutes: number
  exercises: Exercise[]
  state: LearnerState
}

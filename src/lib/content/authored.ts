import { es } from '../i18n/es'
import { en } from '../i18n/en'
import type { Exercise, LText, TrainingMode } from '../domain/types'

const dictEs = es as Record<string, string>
const dictEn = en as Record<string, string>
function T(key: string): LText {
  return { es: dictEs[key] ?? key, en: dictEn[key] ?? key }
}
function num(n: number): LText {
  return { es: String(n), en: String(n) }
}

const NO_SOLUTION: string[] = []

function choice(
  id: string,
  competencyId: string,
  mode: TrainingMode,
  fen: string,
  side: 'w' | 'b',
  rating: number,
  promptKey: string,
  explanationKey: string,
  options: LText[],
  correct: number[],
  themes: string[]
): Exercise {
  return {
    id,
    competencyId,
    mode,
    kind: 'choice',
    fen,
    side,
    rating,
    themes,
    prompt: T(promptKey),
    solution: NO_SOLUTION,
    choice: { options, correct },
    explanation: T(explanationKey),
    source: { name: 'authored', license: 'GPL-3.0-or-later' }
  }
}

function playItem(
  id: string,
  competencyId: string,
  fen: string,
  side: 'w' | 'b',
  rating: number,
  promptKey: string,
  explanationKey: string,
  engineElo: number,
  goal: 'win' | 'draw',
  maxMoves: number,
  themes: string[]
): Exercise {
  return {
    id,
    competencyId,
    mode: 'play',
    kind: 'play',
    fen,
    side,
    rating,
    themes,
    prompt: T(promptKey),
    solution: NO_SOLUTION,
    explanation: T(explanationKey),
    source: { name: 'authored', license: 'GPL-3.0-or-later' },
    play: { engineElo, engineSide: side === 'w' ? 'b' : 'w', goal, maxMoves }
  }
}

function strategy(
  id: string,
  competencyId: string,
  fen: string,
  side: 'w' | 'b',
  rating: number,
  explanationKey: string,
  acceptable: string[],
  themes: string[]
): Exercise {
  const [first, ...alts] = acceptable
  if (!first) throw new Error('strategy item without moves: ' + id)
  return {
    id,
    competencyId,
    mode: 'strategy',
    kind: 'move',
    fen,
    side,
    rating,
    themes,
    prompt: T('content.strategy.prompt'),
    solution: [first],
    alternatives: alts,
    explanation: T(explanationKey),
    source: { name: 'authored', license: 'GPL-3.0-or-later' }
  }
}

export const RULES_EXERCISES: Exercise[] = [
  choice(
    'rules-movement-1',
    'rules.movement',
    'rules',
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'w',
    800,
    'content.rules.movement.prompt1',
    'content.rules.movement.exp1',
    [T('content.choice.startYes'), T('content.choice.startNo')],
    [1],
    ['rules', 'castling']
  ),
  choice(
    'rules-movement-2',
    'rules.movement',
    'rules',
    'rnbqkbnr/ppp1pppp/8/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3',
    'w',
    900,
    'content.rules.movement.prompt2',
    'content.rules.movement.exp2',
    [T('content.choice.epExd6'), T('content.choice.epDxd6'), T('content.choice.epCastle'), T('content.choice.epNone')],
    [0],
    ['rules', 'enPassant']
  ),
  choice(
    'rules-movement-3',
    'rules.movement',
    'rules',
    '4k3/P7/8/8/8/8/8/4K3 w - - 0 1',
    'w',
    700,
    'content.rules.movement.prompt3',
    'content.rules.movement.exp3',
    [T('content.choice.dame'), T('content.choice.dameRook'), T('content.choice.allFour'), T('content.choice.dameOnly')],
    [2],
    ['rules', 'promotion']
  ),
  choice(
    'rules-movement-4',
    'rules.movement',
    'rules',
    '4k3/8/8/8/3N4/8/8/4K3 w - - 0 1',
    'w',
    600,
    'content.rules.movement.prompt4',
    'content.rules.movement.exp4',
    [num(4), num(6), num(8), num(10)],
    [2],
    ['rules', 'knight']
  ),
  choice(
    'rules-movement-5',
    'rules.movement',
    'rules',
    '4k3/8/8/8/8/8/3P4/4K3 w - - 0 1',
    'w',
    500,
    'content.rules.movement.prompt5',
    'content.rules.movement.exp5',
    [num(1), num(2), num(3), T('content.choice.none')],
    [1],
    ['rules', 'pawn']
  )
]

export const CHECK_EXERCISES: Exercise[] = [
  choice(
    'rules-check-1',
    'rules.check',
    'rules',
    '4k3/8/8/8/8/8/4R3/4K3 b - - 0 1',
    'b',
    600,
    'content.rules.check.prompt1',
    'content.rules.check.exp1',
    [T('content.choice.yes'), T('content.choice.no')],
    [0],
    ['rules', 'check']
  ),
  choice(
    'rules-check-2',
    'rules.check',
    'rules',
    'r1bqkb1r/pppp1Qpp/2n2n2/4p3/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 0 4',
    'b',
    700,
    'content.rules.check.prompt2',
    'content.rules.check.exp2',
    [T('content.choice.check'), T('content.choice.checkmate'), T('content.choice.stalemate'), T('content.choice.normal')],
    [1],
    ['rules', 'checkmate']
  ),
  choice(
    'rules-check-3',
    'rules.check',
    'rules',
    '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1',
    'b',
    750,
    'content.rules.check.prompt3',
    'content.rules.check.exp3',
    [T('content.choice.checkmate'), T('content.choice.stalemate'), T('content.choice.check'), T('content.choice.repetition')],
    [1],
    ['rules', 'stalemate']
  ),
  choice(
    'rules-check-4',
    'rules.check',
    'rules',
    '4k3/8/8/8/8/8/4r3/R3K3 w Q - 0 1',
    'w',
    800,
    'content.rules.check.prompt4',
    'content.rules.check.exp4',
    [T('content.choice.ra2'), T('content.choice.re1'), T('content.choice.legalCapture'), T('content.choice.kd8')],
    [2],
    ['rules', 'legality']
  ),
  choice(
    'rules-check-5',
    'rules.check',
    'rules',
    'k4r2/8/8/8/8/8/8/4K2R w K - 0 1',
    'w',
    850,
    'content.rules.check.prompt5',
    'content.rules.check.exp5',
    [
      T('content.choice.castleYes'),
      T('content.choice.castleF1Attacked'),
      T('content.choice.castleCheck'),
      T('content.choice.castleRookPinned')
    ],
    [1],
    ['rules', 'castling', 'legality']
  )
]

export const VISION_EXERCISES: Exercise[] = [
  choice(
    'vision-squares-1',
    'vision.squares',
    'vision',
    '4k3/8/8/8/8/2N5/8/4K3 w - - 0 1',
    'w',
    500,
    'content.vision.squares.prompt1',
    'content.vision.squares.exp1',
    [num(6), num(8), num(4), num(7)],
    [1],
    ['vision', 'knight']
  ),
  choice(
    'vision-squares-2',
    'vision.squares',
    'vision',
    '4k3/8/8/8/8/8/8/4K3 w - - 0 1',
    'w',
    500,
    'content.vision.squares.prompt2',
    'content.vision.squares.exp2',
    [T('content.choice.a1'), T('content.choice.d4'), T('content.choice.e4'), T('content.choice.h8')],
    [2],
    ['vision', 'colours']
  ),
  choice(
    'vision-squares-3',
    'vision.squares',
    'vision',
    '4k3/8/8/8/8/8/8/2B1K3 w - - 0 1',
    'w',
    550,
    'content.vision.squares.prompt3',
    'content.vision.squares.exp3',
    [num(5), num(6), num(7), num(8)],
    [2],
    ['vision', 'bishop']
  ),
  choice(
    'vision-squares-4',
    'vision.squares',
    'vision',
    '4k3/8/8/8/8/8/3P4/3R1K2 w - - 0 1',
    'w',
    600,
    'content.vision.squares.prompt4',
    'content.vision.squares.exp4',
    [num(3), num(4), num(5), num(9)],
    [1],
    ['vision', 'rook']
  ),
  choice(
    'vision-squares-5',
    'vision.squares',
    'vision',
    'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
    'w',
    550,
    'content.vision.squares.prompt5',
    'content.vision.squares.exp5',
    [T('content.choice.f3'), T('content.choice.g3'), T('content.choice.e1'), T('content.choice.h2')],
    [0],
    ['vision', 'knight']
  )
]

export const THREAT_EXERCISES: Exercise[] = [
  choice(
    'vision-threats-1',
    'vision.threats',
    'vision',
    '5rk1/8/2nq4/8/2BP4/8/8/5RK1 w - - 0 1',
    'w',
    700,
    'content.vision.threats.prompt1',
    'content.vision.threats.exp1',
    [T('content.choice.rookF1'), T('content.choice.bishopC4'), T('content.choice.pawnD4'), T('content.choice.nonePiece')],
    [2],
    ['vision', 'hangingPiece']
  ),
  choice(
    'vision-threats-2',
    'vision.threats',
    'vision',
    '4k3/8/8/4q3/4P3/8/8/4K3 w - - 0 1',
    'w',
    750,
    'content.vision.threats.prompt2',
    'content.vision.threats.exp2',
    [T('content.choice.kingE1'), T('content.choice.pawnE4'), T('content.choice.nonePiece')],
    [1],
    ['vision', 'pin']
  ),
  choice(
    'vision-threats-3',
    'vision.threats',
    'vision',
    '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
    'w',
    600,
    'content.vision.threats.prompt3',
    'content.vision.threats.exp3',
    [T('content.choice.yes'), T('content.choice.no')],
    [1],
    ['vision', 'safety']
  ),
  choice(
    'vision-threats-4',
    'vision.threats',
    'vision',
    '4k3/8/8/8/8/8/2n5/R3K3 w - - 0 1',
    'w',
    800,
    'content.vision.threats.prompt4',
    'content.vision.threats.exp4',
    [T('content.choice.queenSideRook'), T('content.choice.nonePiece'), T('content.choice.peon'), T('content.choice.kingE1')],
    [0],
    ['vision', 'fork']
  ),
  choice(
    'vision-threats-5',
    'vision.threats',
    'vision',
    '4k3/1r6/8/8/8/8/6B1/4K3 w - - 0 1',
    'w',
    750,
    'content.vision.threats.prompt5',
    'content.vision.threats.exp5',
    [T('content.choice.bb7'), T('content.choice.bg2f3'), T('content.choice.kd2'), T('content.choice.nonePiece')],
    [0],
    ['vision', 'hangingPiece']
  )
]

export const PLAY_EXERCISES: Exercise[] = [
  playItem(
    'play-kqk',
    'tactics.mate-basic',
    '4k3/8/8/8/8/8/8/3QK3 w - - 0 1',
    'w',
    700,
    'content.play.kqk.prompt',
    'content.play.kqk.exp',
    500,
    'win',
    20,
    ['play', 'endgame', 'mate']
  ),
  playItem(
    'play-krk',
    'tactics.mate-basic',
    '4k3/8/8/8/8/8/8/R3K3 w - - 0 1',
    'w',
    750,
    'content.play.krk.prompt',
    'content.play.krk.exp',
    500,
    'win',
    30,
    ['play', 'endgame', 'mate']
  ),
  playItem(
    'play-kpwin',
    'endgame.basics',
    '6k1/8/8/5KPP/8/8/8/8 w - - 0 1',
    'w',
    850,
    'content.play.kpwin.prompt',
    'content.play.kpwin.exp',
    600,
    'win',
    25,
    ['play', 'endgame', 'pawnEndgame']
  ),
  playItem(
    'play-krpconv',
    'endgame.technique',
    '8/6k1/p5p1/5K2/6P1/8/8/R7 w - - 0 1',
    'w',
    1200,
    'content.play.krpconv.prompt',
    'content.play.krpconv.exp',
    900,
    'win',
    35,
    ['play', 'endgame', 'rookEndgame']
  ),
  playItem(
    'play-kpdraw',
    'endgame.defense',
    '8/8/8/4k3/4P3/4K3/8/8 b - - 0 1',
    'b',
    950,
    'content.play.kpdraw.prompt',
    'content.play.kpdraw.exp',
    800,
    'draw',
    25,
    ['play', 'endgame', 'pawnEndgame']
  )
]

export const STRATEGY_EXERCISES: Exercise[] = [
  strategy(
    'strategy-opening-1',
    'opening.principles',
    'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
    'w',
    1100,
    'content.strategy.op1',
    ['e1g1', 'c2c3', 'd2d3'],
    ['opening', 'development']
  ),
  strategy(
    'strategy-opening-2',
    'opening.principles',
    'rnbqkb1r/ppp2ppp/4pn2/3p4/2PP4/2N5/PP2PPPP/R1BQKBNR w KQkq - 2 4',
    'w',
    1100,
    'content.strategy.op2',
    ['c4d5', 'c1g5', 'g1f3'],
    ['opening', 'development']
  ),
  strategy(
    'strategy-opening-3',
    'opening.principles',
    'rnbqkb1r/1p2pppp/p2p1n2/8/3NP3/2N5/PPP2PPP/R1BQKB1R w KQkq - 0 6',
    'w',
    1200,
    'content.strategy.op3',
    ['c1e3', 'f1e2', 'c1g5'],
    ['opening', 'development']
  ),
  strategy(
    'strategy-activity-1',
    'positional.activity',
    'r1bqrnk1/pp2bppp/2p2n2/3p2B1/3P4/2NBPN2/PPQ2PPP/R4RK1 w - - 2 11',
    'w',
    1400,
    'content.strategy.pa1',
    ['h2h3', 'a1e1', 'f3e5'],
    ['middlegame', 'activity']
  ),
  strategy(
    'strategy-activity-2',
    'positional.activity',
    'rnbq1rk1/2p1bppp/p2p1n2/1p2p3/3PP3/1BP2N1P/PP3PP1/RNBQR1K1 b - - 0 10',
    'b',
    1500,
    'content.strategy.pa2',
    ['b8d7', 'c8b7'],
    ['opening', 'activity']
  ),
  strategy(
    'strategy-pawns-1',
    'positional.pawns',
    'rnb1qrk1/ppp1b1pp/3ppn2/5p2/2PP4/2N2NP1/PP2PPBP/R1BQ1RK1 w - - 2 8',
    'w',
    1300,
    'content.strategy.pp1',
    ['b2b4', 'f1e1', 'b2b3'],
    ['middlegame', 'pawnStructure']
  ),
  strategy(
    'strategy-pawns-2',
    'positional.pawns',
    'rn1q1rk1/pp3ppp/2p1pn2/5b2/PbBP4/2N1PN2/1P3PPP/R1BQ1RK1 w - - 3 9',
    'w',
    1400,
    'content.strategy.pp2',
    ['d1e2', 'f3h4'],
    ['opening', 'pawnStructure']
  ),
  strategy(
    'strategy-weaknesses-1',
    'positional.weaknesses',
    'r1bq1rk1/pp2bppp/2n2n2/2pp4/3P4/2N2NP1/PP2PPBP/R1BQ1RK1 w - - 5 9',
    'w',
    1250,
    'content.strategy.pw1',
    ['d4c5', 'c1g5', 'c1e3'],
    ['middlegame', 'isolatedPawn']
  ),
  strategy(
    'strategy-weaknesses-2',
    'positional.weaknesses',
    'rnbq1rk1/ppp2pbp/3p1np1/3Pp3/2P1P3/2N2N2/PP2BPPP/R1BQK2R b KQ - 0 7',
    'b',
    1500,
    'content.strategy.pw2',
    ['b8a6', 'a7a5', 'b8d7'],
    ['middlegame', 'pawnChain']
  ),
  strategy(
    'strategy-plan-1',
    'positional.plan',
    'r2qk2r/pp1n1ppp/2pb1n2/3p2B1/3P4/2NQPN2/PP3PPP/R3K2R w KQkq - 3 10',
    'w',
    1400,
    'content.strategy.pl1',
    ['e1g1', 'g5f4'],
    ['middlegame', 'minorityAttack']
  ),
  strategy(
    'strategy-plan-2',
    'positional.plan',
    'r1bq1rk1/p4ppp/1pnbpn2/2pp4/3P4/2PBPNB1/PP1N1PPP/R2QK2R w KQ - 0 9',
    'w',
    1350,
    'content.strategy.pl2',
    ['e3e4', 'd1e2', 'f3e5'],
    ['middlegame', 'plan']
  )
]

export const AUTHORED_EXERCISES: Exercise[] = [
  ...RULES_EXERCISES,
  ...CHECK_EXERCISES,
  ...VISION_EXERCISES,
  ...THREAT_EXERCISES,
  ...PLAY_EXERCISES,
  ...STRATEGY_EXERCISES
]

export function authoredText(key: string): LText {
  return T(key)
}

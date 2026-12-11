import {
  applyMove,
  applyRealtimeMove,
  chebyshev,
  findKing,
  finishSubTurn,
  getLegalMoves,
  performAmnesiaAction,
  performStandAbility,
  skipMobilization,
} from './engine.ts';
import {
  AIDifficulty,
  Color,
  GameState,
  Move,
  PIECE_VALUES,
  PieceType,
  STAND_CATALOG,
  StandId,
  oppositeColor,
} from './types.ts';

const PAWN_PST = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [55, 55, 60, 65, 65, 60, 55, 55],
  [20, 25, 30, 40, 40, 30, 25, 20],
  [8, 12, 18, 28, 28, 18, 12, 8],
  [4, 6, 12, 22, 22, 12, 6, 4],
  [4, -2, -4, 4, 4, -4, -2, 4],
  [5, 10, 10, -15, -15, 10, 10, 5],
  [0, 0, 0, 0, 0, 0, 0, 0],
];

const KNIGHT_PST = [
  [-45, -30, -25, -25, -25, -25, -30, -45],
  [-30, -15, 0, 5, 5, 0, -15, -30],
  [-20, 5, 15, 20, 20, 15, 5, -20],
  [-20, 10, 20, 25, 25, 20, 10, -20],
  [-20, 5, 20, 25, 25, 20, 5, -20],
  [-20, 10, 15, 20, 20, 15, 10, -20],
  [-30, -15, 0, 8, 8, 0, -15, -30],
  [-45, -30, -25, -25, -25, -25, -30, -45],
];

const BISHOP_PST = [
  [-20, -10, -10, -10, -10, -10, -10, -20],
  [-10, 5, 0, 0, 0, 0, 5, -10],
  [-10, 10, 10, 12, 12, 10, 10, -10],
  [-10, 0, 12, 16, 16, 12, 0, -10],
  [-10, 5, 10, 16, 16, 10, 5, -10],
  [-10, 10, 10, 10, 10, 10, 10, -10],
  [-10, 6, 0, 0, 0, 0, 6, -10],
  [-20, -10, -10, -10, -10, -10, -10, -20],
];

const ROOK_PST = [
  [0, 0, 4, 8, 8, 4, 0, 0],
  [12, 18, 18, 22, 22, 18, 18, 12],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [-5, 0, 0, 0, 0, 0, 0, -5],
  [0, 0, 4, 8, 8, 4, 0, 0],
];

const QUEEN_PST = [
  [-20, -10, -10, -5, -5, -10, -10, -20],
  [-10, 0, 0, 0, 0, 0, 0, -10],
  [-10, 0, 5, 5, 5, 5, 0, -10],
  [-5, 0, 5, 8, 8, 5, 0, -5],
  [0, 0, 5, 8, 8, 5, 0, -5],
  [-10, 5, 5, 5, 5, 5, 0, -10],
  [-10, 0, 5, 0, 0, 0, 0, -10],
  [-20, -10, -10, -5, -5, -10, -10, -20],
];

function getPstValue(type: PieceType, r: number, c: number, color: Color): number {
  const row = color === 'w' ? r : 7 - r;
  switch (type) {
    case 'p':
      return PAWN_PST[row][c];
    case 'n':
      return KNIGHT_PST[row][c];
    case 'b':
      return BISHOP_PST[row][c];
    case 'r':
      return ROOK_PST[row][c];
    case 'q':
      return QUEEN_PST[row][c];
    case 'k':
      return 0;
  }
}

function evaluateBoard(state: GameState, perspective: Color): number {
  if (state.result) {
    if (state.result.winner === 'draw') return 0;
    return state.result.winner === perspective ? 999999 : -999999;
  }

  let score = 0;
  const whiteKing = findKing(state.board, 'w');
  const blackKing = findKing(state.board, 'b');

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (!p) continue;

      let val: number;
      if (state.mode === 'hidden_setup' && !p.revealed && p.color !== perspective) {
        val = 310;
      } else {
        const effType = state.mode === 'amnesia' && p.amnesiaType ? p.amnesiaType : p.type;
        val = PIECE_VALUES[effType] + getPstValue(effType, r, c, p.color);
      }

      if (state.mode === 'amnesia' && p.amnesiaType) {
        val -= 25;
      }

      if (state.mode === 'iron_hand' && p.type !== 'k' && p.type !== 'p') {
        const ownKing = p.color === 'w' ? whiteKing : blackKing;
        if (ownKing) {
          const dist = chebyshev(ownKing, { r, c });
          val += dist <= 2 ? 28 : -18;
        }
      }

      if (state.mode === 'iron_hand' && p.type === 'k') {
        const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
        val += Math.round((7 - centerDist) * 10);
      }

      // Drone warfare: Operator pawns with active drone are extra valuable!
      if (state.mode === 'drone_warfare' && p.type === 'p' && p.linkedId) {
        val += 180;
      }

      // Stand battle: Requiem bonus & Arrow proximity
      if (state.mode === 'stand_battle' && state.standBattle?.arrowSquare) {
        if (p.isStand || p.type === 'k') {
          const dArrow = chebyshev({ r, c }, state.standBattle.arrowSquare);
          val += (7 - dArrow) * 18;
        }
      }

      score += p.color === perspective ? val : -val;
    }
  }

  if (state.mode === 'stand_battle' && state.standBattle) {
    if (state.standBattle[perspective].requiem) score += 450;
    if (state.standBattle[oppositeColor(perspective)].requiem) score -= 450;
  }

  if (state.inCheck === perspective) score -= 45;
  if (state.inCheck === oppositeColor(perspective)) score += 45;

  return score;
}

function scoreMoveOrder(state: GameState, move: Move): number {
  let score = 0;
  const target = state.board[move.to.r][move.to.c];
  const mover = state.board[move.from.r][move.from.c];

  if (target && mover) {
    const victimVal =
      state.mode === 'hidden_setup' && !target.revealed ? 320 : PIECE_VALUES[target.type];
    score += 10 * victimVal - PIECE_VALUES[mover.type];
    if (target.linkedId) score += 250; // Prioritize sniping operator pawns!
  }
  if (move.isRangedStrike || move.isAAStrike || move.isRearStrike) {
    score += 420;
  }
  if (move.promotion) score += PIECE_VALUES[move.promotion];
  if (move.isCastling) score += 65;

  if (state.mode === 'stand_battle' && state.standBattle?.arrowSquare) {
    if (
      move.to.r === state.standBattle.arrowSquare.r &&
      move.to.c === state.standBattle.arrowSquare.c
    ) {
      score += 800;
    }
  }

  const centerBonus = 4 - (Math.abs(3.5 - move.to.r) + Math.abs(3.5 - move.to.c));
  score += centerBonus * 3;
  return score;
}

function orderMoves(state: GameState, moves: Move[]): Move[] {
  return [...moves].sort((a, b) => scoreMoveOrder(state, b) - scoreMoveOrder(state, a));
}

function safeApply(state: GameState, mv: Move): GameState {
  if (state.mode === 'realtime_cd') {
    const p = state.board[mv.from.r][mv.from.c];
    if (!p) return state;
    return applyRealtimeMove(state, p.color, mv, Date.now() + 10000);
  }
  return applyMove(state, mv, true);
}

function minimax(
  state: GameState,
  depth: number,
  alpha: number,
  beta: number,
  maximizingPerspective: Color
): number {
  if (
    depth === 0 ||
    state.phase === 'GAME_OVER' ||
    state.phase === 'DECLARE_ORDER'
  ) {
    return evaluateBoard(state, maximizingPerspective);
  }

  if (
    state.phase === 'MOBILIZATION' ||
    state.phase === 'BLITZ_SECOND' ||
    state.phase === 'TANK_FOLLOWUP'
  ) {
    const actor =
      state.phase === 'MOBILIZATION' ? state.pendingMobilization! : state.turn;
    const subMoves = orderMoves(state, getLegalMoves(state, actor)).slice(0, 4);
    const candidates: GameState[] = [
      state.phase === 'MOBILIZATION' ? skipMobilization(state) : finishSubTurn(state),
    ];
    for (const m of subMoves) {
      candidates.push(safeApply(state, m));
    }
    const isMax = actor === maximizingPerspective;
    if (isMax) {
      let best = -Infinity;
      for (const next of candidates) {
        best = Math.max(best, minimax(next, depth, alpha, beta, maximizingPerspective));
        alpha = Math.max(alpha, best);
        if (beta <= alpha) break;
      }
      return best;
    } else {
      let best = Infinity;
      for (const next of candidates) {
        best = Math.min(best, minimax(next, depth, alpha, beta, maximizingPerspective));
        beta = Math.min(beta, best);
        if (beta <= alpha) break;
      }
      return best;
    }
  }

  const moves = orderMoves(state, getLegalMoves(state, state.turn));
  if (moves.length === 0) return evaluateBoard(state, maximizingPerspective);

  // Limit branching on ultra-dense boards
  const cappedMoves = moves.length > 36 ? moves.slice(0, 26) : moves;
  const isMax = state.turn === maximizingPerspective;

  if (isMax) {
    let best = -Infinity;
    for (const mv of cappedMoves) {
      const next = safeApply(state, mv);
      const val = minimax(next, depth - 1, alpha, beta, maximizingPerspective);
      best = Math.max(best, val);
      alpha = Math.max(alpha, best);
      if (beta <= alpha) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const mv of cappedMoves) {
      const next = safeApply(state, mv);
      const val = minimax(next, depth - 1, alpha, beta, maximizingPerspective);
      best = Math.min(best, val);
      beta = Math.min(beta, best);
      if (beta <= alpha) break;
    }
    return best;
  }
}

export function chooseAIStand(): StandId {
  const pool = STAND_CATALOG.map((s) => s.id);
  return pool[Math.floor(Math.random() * pool.length)];
}

export function chooseAIDeclarePiece(state: GameState, aiColor: Color): string | null {
  const candidates: { id: string; score: number }[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (!p || p.color !== aiColor) continue;
      if (p.type === 'p' && (state.dictatorship?.bishopsLost ?? 0) >= 2) continue;
      candidates.push({ id: p.id, score: PIECE_VALUES[p.type] });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0].id;
}

export function maybeTriggerAIStandAbility(
  state: GameState,
  aiColor: Color
): GameState {
  if (state.mode !== 'stand_battle' || !state.standBattle || state.turn !== aiColor) {
    return state;
  }
  const ps = state.standBattle[aiColor];
  const enemy = oppositeColor(aiColor);

  // Killer Queen: detonate if any enemy piece stands on a bomb!
  if (ps.standId === 'killer_queen' && ps.bombSquares.length > 0) {
    const enemyOnBomb = ps.bombSquares.some((b) => {
      const occ = state.board[b.r][b.c];
      return occ && occ.color === enemy && !occ.isStand && occ.type !== 'k';
    });
    if (enemyOnBomb) {
      return performStandAbility(state, aiColor, { kind: 'detonate' });
    }
  }

  if (ps.cooldown > 0) return state;

  if (ps.standId === 'star_platinum' && state.fullMoveNumber >= 3 && Math.random() < 0.45) {
    return performStandAbility(state, aiColor, { kind: 'za_warudo' });
  }
  if (ps.standId === 'gold_experience') {
    const deadAlly = state.captured[enemy].find((p) => p.type === 'n' || p.type === 'b');
    if (deadAlly) {
      return performStandAbility(state, aiColor, { kind: 'gold_revive', pieceId: deadAlly.id });
    }
  }
  if (ps.standId === 'killer_queen') {
    // Arm an adjacent empty/friendly square
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = state.board[r][c];
        if (p && p.color === aiColor && p.isStand) {
          const targets = [
            { r: r - 1, c },
            { r: r - 1, c: c - 1 },
            { r: r - 1, c: c + 1 },
          ].filter((sq) => sq.r >= 0 && sq.c >= 0 && sq.c < 8 && state.board[sq.r][sq.c]?.color !== enemy);
          if (targets.length > 0 && Math.random() < 0.5) {
            return performStandAbility(state, aiColor, { kind: 'arm_bomb', square: targets[0] });
          }
        }
      }
    }
  }

  return state;
}

export function maybeTriggerAIAmnesiaAction(
  state: GameState,
  aiColor: Color
): GameState {
  if (state.mode !== 'amnesia' || !state.amnesia || state.turn !== aiColor || state.phase !== 'PLAYING') {
    return state;
  }

  const lastEntry = state.history[state.history.length - 1];
  if (
    !state.amnesia.forgottenOrderUsed[aiColor] &&
    state.amnesia.prevSnapshotJson &&
    (state.inCheck === aiColor || (lastEntry?.color !== aiColor && lastEntry?.notation.includes('×'))) &&
    Math.random() < 0.4
  ) {
    return performAmnesiaAction(state, aiColor, { kind: 'forgotten_order' });
  }

  if (
    state.amnesia.pawnSwapCooldown[aiColor] === 0 &&
    state.fullMoveNumber >= 3 &&
    Math.random() < 0.3
  ) {
    return performAmnesiaAction(state, aiColor, { kind: 'swap_pawns' });
  }

  return state;
}

export function chooseAIMove(
  state: GameState,
  aiColor: Color,
  difficulty: AIDifficulty
): Move | 'skip_mobilization' | 'finish_subturn' | null {
  if (state.phase === 'MOBILIZATION' && state.pendingMobilization === aiColor) {
    const mobMoves = getLegalMoves(state, aiColor);
    let bestAction: Move | 'skip_mobilization' = 'skip_mobilization';
    let bestScore = evaluateBoard(skipMobilization(state), aiColor);
    for (const mv of mobMoves) {
      const next = applyMove(state, mv);
      const score = evaluateBoard(next, aiColor);
      if (score > bestScore) {
        bestScore = score;
        bestAction = mv;
      }
    }
    return bestAction;
  }

  if (
    (state.phase === 'BLITZ_SECOND' || state.phase === 'TANK_FOLLOWUP') &&
    state.turn === aiColor
  ) {
    const subMoves = orderMoves(state, getLegalMoves(state, aiColor));
    let bestAction: Move | 'finish_subturn' = 'finish_subturn';
    let bestScore = evaluateBoard(finishSubTurn(state), aiColor);
    for (const mv of subMoves.slice(0, 12)) {
      const next = applyMove(state, mv);
      const score = evaluateBoard(next, aiColor);
      if (score > bestScore) {
        bestScore = score;
        bestAction = mv;
      }
    }
    return bestAction;
  }

  if (state.phase === 'REAR_STRIKE' && state.droneRearStrikeColor === aiColor) {
    const strikes = orderMoves(state, getLegalMoves(state, aiColor));
    return strikes[0] ?? null;
  }

  if (state.mode === 'realtime_cd') {
    if (state.phase !== 'PLAYING') return null;
    const legal = orderMoves(state, getLegalMoves(state, aiColor));
    if (legal.length === 0) return null;
    // Pick highest scoring move (king capture first!)
    let bestMove = legal[0];
    let bestVal = -Infinity;
    for (const mv of legal.slice(0, 20)) {
      const target = state.board[mv.to.r][mv.to.c];
      if (target?.type === 'k') return mv;
      const val = scoreMoveOrder(state, mv) + (Math.random() * 12);
      if (val > bestVal) {
        bestVal = val;
        bestMove = mv;
      }
    }
    return bestMove;
  }

  if (state.phase !== 'PLAYING' || state.turn !== aiColor) return null;

  const legal = orderMoves(state, getLegalMoves(state, aiColor));
  if (legal.length === 0) return null;

  if (difficulty === 'novice') {
    const scored = legal.slice(0, 20).map((mv) => ({
      mv,
      score: minimax(safeApply(state, mv), 1, -Infinity, Infinity, aiColor),
    }));
    scored.sort((a, b) => b.score - a.score);
    const pool = scored.slice(0, Math.min(3, scored.length));
    if (Math.random() < 0.65) return pool[0].mv;
    return pool[Math.floor(Math.random() * pool.length)].mv;
  }

  const depth = difficulty === 'tactician' ? 2 : 3;
  const candidateLimit =
    difficulty === 'master' && legal.length > 28 ? 22 : Math.min(legal.length, 32);

  let bestMove = legal[0];
  let bestVal = -Infinity;
  let alpha = -Infinity;

  for (let i = 0; i < candidateLimit; i++) {
    const mv = legal[i];
    const next = safeApply(state, mv);
    const val = minimax(next, depth - 1, alpha, Infinity, aiColor);
    if (val > bestVal) {
      bestVal = val;
      bestMove = mv;
    }
    alpha = Math.max(alpha, bestVal);
  }

  return bestMove;
}

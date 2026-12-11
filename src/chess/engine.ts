import {
  countAdjacentAllies,
  createInitialAmnesiaState,
  isVisibleInAmnesia,
  performAmnesiaAction,
  tickAmnesiaTurn,
} from './amnesia.ts';
import {
  checkArrowPickup,
  createInitialStandBattleState,
  findStandSquare,
  performStandAbility,
  pullStandTowardsKing,
  selectPlayerStand,
  tickStandTurnState,
} from './standBattle.ts';
import {
  type ClientGameState,
  type ClientPiece,
  type Color,
  type GameMode,
  type GameState,
  type HistoryEntry,
  type Move,
  type Piece,
  type PieceType,
  type RealtimeClock,
  type Square,
  oppositeColor,
  squareToAlgebraic,
} from './types.ts';

export { selectPlayerStand, performStandAbility, performAmnesiaAction };

function makePiece(
  id: string,
  color: Color,
  type: PieceType,
  revealed = true,
  hasMoved = false,
  extra?: Partial<Piece>
): Piece {
  return { id, color, type, hasMoved, revealed, ...extra };
}

function emptyBoard(): (Piece | null)[][] {
  return Array.from({ length: 8 }, () => Array<Piece | null>(8).fill(null));
}

export function cloneBoard(board: (Piece | null)[][]): (Piece | null)[][] {
  return board.map((row) =>
    row.map((p) =>
      p
        ? {
            ...p,
            posHistory: p.posHistory ? p.posHistory.map((sq) => ({ ...sq })) : undefined,
          }
        : null
    )
  );
}

export function cloneGameState(state: GameState): GameState {
  return {
    ...state,
    board: cloneBoard(state.board),
    enPassantTarget: state.enPassantTarget ? { ...state.enPassantTarget } : null,
    setupReady: { ...state.setupReady },
    history: state.history.map((h) => ({ ...h, from: { ...h.from }, to: { ...h.to } })),
    captured: {
      w: state.captured.w.map((p) => ({ ...p })),
      b: state.captured.b.map((p) => ({ ...p })),
    },
    lastMove: state.lastMove
      ? { from: { ...state.lastMove.from }, to: { ...state.lastMove.to } }
      : null,
    result: state.result ? { ...state.result } : null,
    realtime: state.realtime
      ? {
          w: { ...state.realtime.w },
          b: { ...state.realtime.b },
        }
      : undefined,
    dictatorship: state.dictatorship
      ? {
          ...state.dictatorship,
          lastBlackCaptureSquare: state.dictatorship.lastBlackCaptureSquare
            ? { ...state.dictatorship.lastBlackCaptureSquare }
            : null,
        }
      : undefined,
    fabian: state.fabian
      ? {
          blackHasCaptured: state.fabian.blackHasCaptured,
          scorchedTiles: state.fabian.scorchedTiles.map((t) => ({ ...t })),
          isolatedQueenAs: { ...state.fabian.isolatedQueenAs },
          knightCooldownSkip: { ...state.fabian.knightCooldownSkip },
        }
      : undefined,
    standBattle: state.standBattle
      ? JSON.parse(JSON.stringify(state.standBattle))
      : undefined,
    amnesia: state.amnesia
      ? {
          forgottenOrderUsed: { ...state.amnesia.forgottenOrderUsed },
          pawnSwapCooldown: { ...state.amnesia.pawnSwapCooldown },
          kingDazed: state.amnesia.kingDazed,
          visitedSquares: { ...state.amnesia.visitedSquares },
          prevSnapshotJson: state.amnesia.prevSnapshotJson,
        }
      : undefined,
  };
}

function populateRow(
  board: (Piece | null)[][],
  row: number,
  color: Color,
  types: PieceType[],
  revealed: boolean
) {
  for (let c = 0; c < 8; c++) {
    board[row][c] = makePiece(`${color}-${row}-${c}-${types[c]}`, color, types[c], revealed);
  }
}

function createDroneWarfareBoard(): (Piece | null)[][] {
  const board = emptyBoard();
  // White: back row 7: R, N, Q, Q, K, N, N, R
  const wBack: PieceType[] = ['r', 'n', 'q', 'q', 'k', 'n', 'n', 'r'];
  populateRow(board, 7, 'w', wBack, true);
  // White: row 6: P, P, P, R(AA), N(FPV), P, P, P
  const wRow6: PieceType[] = ['p', 'p', 'p', 'r', 'n', 'p', 'p', 'p'];
  populateRow(board, 6, 'w', wRow6, true);
  // White: row 5: 2 free assault pawns on d3, e3
  board[5][3] = makePiece('w-5-3-p', 'w', 'p', true);
  board[5][4] = makePiece('w-5-4-p', 'w', 'p', true);

  // Black mirrors
  const bBack: PieceType[] = ['r', 'n', 'q', 'q', 'k', 'n', 'n', 'r'];
  populateRow(board, 0, 'b', bBack, true);
  const bRow1: PieceType[] = ['p', 'p', 'p', 'r', 'n', 'p', 'p', 'p'];
  populateRow(board, 1, 'b', bRow1, true);
  board[2][3] = makePiece('b-2-3-p', 'b', 'p', true);
  board[2][4] = makePiece('b-2-4-p', 'b', 'p', true);

  // Link 6 drones to 6 operator pawns per color
  const linkColor = (backRow: number, midRow: number) => {
    const pairs: [Square, Square, number][] = [
      [{ r: backRow, c: 1 }, { r: midRow, c: 0 }, 1], // b1/b8 <-> a2/a7
      [{ r: backRow, c: 6 }, { r: midRow, c: 1 }, 2], // g1/g8 <-> b2/b7
      [{ r: backRow, c: 5 }, { r: midRow, c: 2 }, 3], // f1/f8 <-> c2/c7
      [{ r: midRow, c: 4 }, { r: midRow, c: 5 }, 4], // e2/e7 <-> f2/f7
      [{ r: backRow, c: 2 }, { r: midRow, c: 6 }, 5], // c1/c8 <-> g2/g7 (Shahed)
      [{ r: backRow, c: 3 }, { r: midRow, c: 7 }, 6], // d1/d8 <-> h2/h7 (Shahed)
    ];
    for (const [dSq, pSq, num] of pairs) {
      const drone = board[dSq.r][dSq.c]!;
      const op = board[pSq.r][pSq.c]!;
      drone.linkedId = op.id;
      drone.linkNumber = num;
      op.linkedId = drone.id;
      op.linkNumber = num;
    }
  };
  linkColor(7, 6);
  linkColor(0, 1);

  return board;
}

export function createInitialState(mode: GameMode): GameState {
  if (mode === 'stand_battle') {
    return createInitialStandBattleState(null, null);
  }
  if (mode === 'amnesia') {
    return createInitialAmnesiaState();
  }

  let board = emptyBoard();
  const isHidden = mode === 'hidden_setup';
  const revealed = !isHidden;

  if (
    mode === 'classic' ||
    mode === 'iron_hand' ||
    mode === 'hidden_setup' ||
    mode === 'realtime_cd' ||
    mode === 'fabian'
  ) {
    const back: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
    populateRow(board, 0, 'b', back, revealed);
    populateRow(board, 7, 'w', back, revealed);
    populateRow(board, 1, 'b', Array(8).fill('p'), revealed);
    populateRow(board, 6, 'w', Array(8).fill('p'), revealed);
  } else if (mode === 'mongol') {
    // Пішаки поміняні з кіньми: 2-й/7-й ряди — суцільні коні, 1-й/8-й — пішаки + тура + король
    const back: PieceType[] = ['p', 'p', 'p', 'r', 'k', 'p', 'p', 'p'];
    const front: PieceType[] = ['n', 'n', 'n', 'n', 'n', 'n', 'n', 'n'];
    populateRow(board, 0, 'b', back, true);
    populateRow(board, 7, 'w', back, true);
    populateRow(board, 1, 'b', front, true);
    populateRow(board, 6, 'w', front, true);
  } else if (mode === 'pawn_horde') {
    const back: PieceType[] = ['p', 'p', 'p', 'p', 'k', 'p', 'p', 'p'];
    populateRow(board, 0, 'b', back, true);
    populateRow(board, 7, 'w', back, true);
    populateRow(board, 1, 'b', Array(8).fill('p'), true);
    populateRow(board, 6, 'w', Array(8).fill('p'), true);
  } else if (mode === 'dictatorship') {
    const back: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
    populateRow(board, 0, 'b', back, true);
    populateRow(board, 7, 'w', back, true);
    populateRow(board, 1, 'b', Array(8).fill('p'), true);
    populateRow(board, 6, 'w', Array(8).fill('p'), true);
    // 9th pawn for White on e3 (row 5, col 4)
    board[5][4] = makePiece('w-5-4-p-extra', 'w', 'p', true);
  } else if (mode === 'drone_warfare') {
    board = createDroneWarfareBoard();
  }

  const now = Date.now();
  return {
    mode,
    phase: isHidden ? 'SETUP' : 'PLAYING',
    board,
    turn: 'w',
    enPassantTarget: null,
    halfMoveClock: 0,
    fullMoveNumber: 1,
    pendingMobilization: null,
    setupReady: { w: !isHidden, b: !isHidden },
    history: [],
    captured: { w: [], b: [] },
    lastMove: null,
    inCheck: null,
    result: null,
    realtime:
      mode === 'realtime_cd'
        ? {
            w: { charges: 1, lastTickAt: now },
            b: { charges: 1, lastTickAt: now },
          }
        : undefined,
    dictatorship:
      mode === 'dictatorship'
        ? {
            blitzMovesLeft: 2,
            blitzUsedPieceId: null,
            tankPieceId: null,
            bishopsLost: 0,
            bunkerActive: false,
            declaredPieceId: null,
            lastBlackCaptureSquare: null,
            forbiddenRecaptureBy: null,
          }
        : undefined,
    fabian:
      mode === 'fabian'
        ? {
            blackHasCaptured: false,
            scorchedTiles: [],
            isolatedQueenAs: {},
            knightCooldownSkip: {},
          }
        : undefined,
    droneRearStrikeColor: null,
  };
}

export function isHomeSquare(color: Color, sq: Square): boolean {
  if (sq.r < 0 || sq.r > 7 || sq.c < 0 || sq.c > 7) return false;
  return color === 'w' ? sq.r >= 6 : sq.r <= 1;
}

export function swapSetupPieces(
  state: GameState,
  color: Color,
  sq1: Square,
  sq2: Square
): GameState {
  if (state.mode !== 'hidden_setup' || state.phase !== 'SETUP') return state;
  if (state.setupReady[color]) return state;
  if (!isHomeSquare(color, sq1) || !isHomeSquare(color, sq2)) return state;

  const next = cloneGameState(state);
  const p1 = next.board[sq1.r][sq1.c];
  const p2 = next.board[sq2.r][sq2.c];
  if (p1 && p1.color !== color) return state;
  if (p2 && p2.color !== color) return state;

  next.board[sq1.r][sq1.c] = p2;
  next.board[sq2.r][sq2.c] = p1;
  return next;
}

export function randomizeSetup(state: GameState, color: Color): GameState {
  if (state.mode !== 'hidden_setup' || state.phase !== 'SETUP') return state;
  if (state.setupReady[color]) return state;

  const next = cloneGameState(state);
  const rows = color === 'w' ? [6, 7] : [0, 1];
  const pieces: Piece[] = [];
  for (const r of rows) {
    for (let c = 0; c < 8; c++) {
      const p = next.board[r][c];
      if (p) pieces.push(p);
    }
  }
  for (let i = pieces.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [pieces[i], pieces[j]] = [pieces[j], pieces[i]];
  }
  let idx = 0;
  for (const r of rows) {
    for (let c = 0; c < 8; c++) {
      next.board[r][c] = pieces[idx++] ?? null;
    }
  }
  return next;
}

export function resetSetup(state: GameState, color: Color): GameState {
  if (state.mode !== 'hidden_setup' || state.phase !== 'SETUP') return state;
  if (state.setupReady[color]) return state;

  const next = cloneGameState(state);
  const back: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  const backRow = color === 'w' ? 7 : 0;
  const pawnRow = color === 'w' ? 6 : 1;
  for (let c = 0; c < 8; c++) {
    next.board[backRow][c] = makePiece(`${color}-${backRow}-${c}-${back[c]}`, color, back[c], false);
    next.board[pawnRow][c] = makePiece(`${color}-${pawnRow}-${c}-p`, color, 'p', false);
  }
  return next;
}

export function confirmSetupReady(state: GameState, color: Color): GameState {
  if (state.mode !== 'hidden_setup' || state.phase !== 'SETUP') return state;
  const next = cloneGameState(state);
  next.setupReady[color] = true;

  if (next.setupReady.w && next.setupReady.b) {
    next.phase = 'PLAYING';
    const whiteKing = findKing(next.board, 'w');
    const blackKing = findKing(next.board, 'b');
    if (whiteKing && isSquareAttacked(next.board, whiteKing, 'b', next)) {
      next.inCheck = 'w';
    } else if (blackKing && isSquareAttacked(next.board, blackKing, 'w', next)) {
      next.inCheck = 'b';
    }
    return evaluateEndState(next);
  }
  return next;
}

export function chebyshev(a: Square, b: Square): number {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.c - b.c));
}

export function findKing(board: (Piece | null)[][], color: Color): Square | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'k' && !p.isClone) {
        return { r, c };
      }
    }
  }
  // Fallback if only clone remains
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'k') {
        return { r, c };
      }
    }
  }
  return null;
}

function findPieceById(board: (Piece | null)[][], id: string): Square | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c]?.id === id) return { r, c };
    }
  }
  return null;
}

function inBounds(r: number, c: number): boolean {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function isCommandAllowed(
  mode: GameMode,
  kingPos: Square | null,
  pieceType: PieceType,
  from: Square,
  to: Square
): boolean {
  if (mode !== 'iron_hand') return true;
  if (pieceType === 'k' || pieceType === 'p') return true;
  if (!kingPos) return false;
  return chebyshev(kingPos, from) <= 2 || chebyshev(kingPos, to) <= 2;
}

// Fabian helpers
export function isFabianIsolated(board: (Piece | null)[][], r: number, c: number): boolean {
  const p = board[r][c];
  if (!p || p.color !== 'b' || p.type === 'k' || p.type === 'p') return false;
  if (r < 4) return false; // Must have crossed center onto ranks 1-4 (rows 4..7)
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc)) {
        const ally = board[nr][nc];
        if (ally && ally.color === 'b') return false;
      }
    }
  }
  return true;
}

function isScorchedFor(state: GameState, r: number, c: number, moverColor: Color, type: PieceType): boolean {
  if (state.mode !== 'fabian' || !state.fabian) return false;
  if (moverColor !== 'b') return false;
  if (type === 'p' || type === 'k') return false;
  return state.fabian.scorchedTiles.some((t) => t.r === r && t.c === c && t.turnsLeft > 0);
}

function getDeepestBlackRow(board: (Piece | null)[][]): number {
  let maxRow = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === 'b' && p.type !== 'k') {
        if (r > maxRow) maxRow = r;
      }
    }
  }
  return maxRow;
}

export function isSquareAttacked(
  board: (Piece | null)[][],
  target: Square,
  byColor: Color,
  stateOrMode: GameMode | GameState
): boolean {
  const mode = typeof stateOrMode === 'string' ? stateOrMode : stateOrMode.mode;
  const fullState = typeof stateOrMode === 'string' ? null : stateOrMode;
  const attackerKing = mode === 'iron_hand' ? findKing(board, byColor) : null;

  // Pawn attacks
  const pawnAttackDir = byColor === 'w' ? 1 : -1;
  const pr = target.r + pawnAttackDir;
  if (pr >= 0 && pr < 8) {
    for (const dc of [-1, 1]) {
      const pc = target.c + dc;
      if (pc >= 0 && pc < 8) {
        const p = board[pr][pc];
        const effPType = mode === 'amnesia' && p?.amnesiaType ? p.amnesiaType : p?.type;
        if (
          p &&
          p.color === byColor &&
          !(p.neutralTurns && p.neutralTurns > 0) &&
          effPType === 'p'
        ) {
          if (mode === 'drone_warfare') {
            const tPiece = board[target.r][target.c];
            if (tPiece && (tPiece.type === 'n' || tPiece.type === 'q')) continue;
          }
          if (mode === 'dictatorship' && byColor === 'w' && target.r > pr) continue;
          return true;
        }
      }
    }
  }

  // Fabian guerrilla backward pawn attack
  if (mode === 'fabian' && byColor === 'w') {
    const deepestBlack = getDeepestBlackRow(board);
    const backPawnR = target.r - 1;
    if (backPawnR >= 0 && backPawnR < deepestBlack) {
      for (const dc of [-1, 1]) {
        const pc = target.c + dc;
        if (pc >= 0 && pc < 8) {
          const p = board[backPawnR][pc];
          if (p && p.color === 'w' && p.type === 'p') return true;
        }
      }
    }
  }

  // Knight attacks
  const knightOffsets = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightOffsets) {
    const nr = target.r + dr;
    const nc = target.c + dc;
    if (inBounds(nr, nc)) {
      const p = board[nr][nc];
      const effPType = mode === 'amnesia' && p?.amnesiaType ? p.amnesiaType : p?.type;
      if (
        p &&
        p.color === byColor &&
        !(p.neutralTurns && p.neutralTurns > 0) &&
        effPType === 'n' &&
        isCommandAllowed(mode, attackerKing, 'n', { r: nr, c: nc }, target)
      ) {
        if (
          mode === 'fabian' &&
          byColor === 'b' &&
          fullState?.fabian?.knightCooldownSkip[p.id]
        ) {
          continue;
        }
        return true;
      }
    }
  }

  // Dictatorship Luftwaffe airstrike attacks (distance 2 orthogonally/diagonally)
  if (mode === 'dictatorship' && byColor === 'w') {
    for (let dr = -2; dr <= 2; dr += 2) {
      for (let dc = -2; dc <= 2; dc += 2) {
        if (dr === 0 && dc === 0) continue;
        const nr = target.r + dr;
        const nc = target.c + dc;
        if (inBounds(nr, nc)) {
          const p = board[nr][nc];
          if (p && p.color === 'w' && p.type === 'n') return true;
        }
      }
    }
  }

  // King attacks
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const kr = target.r + dr;
      const kc = target.c + dc;
      if (inBounds(kr, kc)) {
        const p = board[kr][kc];
        if (p && p.color === byColor && !(p.neutralTurns && p.neutralTurns > 0) && p.type === 'k') {
          if (mode === 'drone_warfare') {
            const tPiece = board[target.r][target.c];
            if (tPiece && (tPiece.type === 'n' || tPiece.type === 'q')) continue;
          }
          return true;
        }
      }
    }
  }

  // Sliders (R, B, Q, Stands)
  const allDirs = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [-1, 1], [1, -1], [1, 1],
  ];
  for (const [dr, dc] of allDirs) {
    const isOrtho = dr === 0 || dc === 0;
    let r = target.r + dr;
    let c = target.c + dc;
    let step = 1;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.color === byColor && !(p.neutralTurns && p.neutralTurns > 0)) {
          // Dictatorship no-step-back for White Q/R/B (target cannot be behind attacker)
          if (
            mode === 'dictatorship' &&
            byColor === 'w' &&
            (p.type === 'q' || p.type === 'r' || p.type === 'b') &&
            target.r > r
          ) {
            break;
          }

          // Stand Battle Star Platinum only hits 1 square
          if (
            mode === 'stand_battle' &&
            p.isStand &&
            fullState?.standBattle?.[byColor].standId === 'star_platinum' &&
            step > 1
          ) {
            break;
          }

          // Drone Warfare AA Rook moves/shoots drones up to 3 squares, doesn't hit ground > 2
          if (mode === 'drone_warfare' && p.type === 'r') {
            const tPiece = board[target.r][target.c];
            const isAir = tPiece && (tPiece.type === 'n' || tPiece.type === 'q');
            if (isAir && step <= 3) return true;
            if (!isAir && isOrtho && step <= 2) return true;
            break;
          }

          // Fabian isolated Rook max 2, Queen downgraded; Amnesia uses amnesiaType
          let effType: PieceType = mode === 'amnesia' && p.amnesiaType ? p.amnesiaType : p.type;
          let maxDist = 8;
          if (mode === 'fabian' && byColor === 'b' && isFabianIsolated(board, r, c)) {
            if (p.type === 'r') maxDist = 2;
            if (p.type === 'q') {
              effType = fullState?.fabian?.isolatedQueenAs[p.id] ?? 'b';
            }
          }

          const matchesDir =
            effType === 'q' ||
            (effType === 'r' && isOrtho) ||
            (effType === 'b' && !isOrtho);

          if (
            matchesDir &&
            step <= maxDist &&
            isCommandAllowed(mode, attackerKing, effType, { r, c }, target)
          ) {
            return true;
          }
        }
        // Stand Battle rule: Stand rays pass through non-Stand pieces!
        if (mode === 'stand_battle' && !p.isStand) {
          r += dr;
          c += dc;
          step++;
          continue;
        }
        // Drone Warfare: Shahed Queen flies over Pawns!
        if (mode === 'drone_warfare' && p.type === 'p') {
          r += dr;
          c += dc;
          step++;
          continue;
        }
        break;
      }
      r += dr;
      c += dc;
      step++;
    }
  }

  return false;
}

function addPromotionMoves(moves: Move[], from: Square, to: Square) {
  for (const promotion of ['q', 'r', 'b', 'n'] as PieceType[]) {
    moves.push({ from, to, promotion });
  }
}

export function getMobilizationMoves(state: GameState, color: Color): Move[] {
  const dir = color === 'w' ? -1 : 1;
  const promoRow = color === 'w' ? 0 : 7;
  const moves: Move[] = [];
  const enemy = oppositeColor(color);

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (!p || p.color !== color || p.type !== 'p') continue;
      const nr = r + dir;
      if (!inBounds(nr, c) || state.board[nr][c] !== null) continue;

      const testBoard = cloneBoard(state.board);
      testBoard[nr][c] = { ...p, hasMoved: true, revealed: true };
      testBoard[r][c] = null;
      const kingPos = findKing(testBoard, color);
      if (kingPos && isSquareAttacked(testBoard, kingPos, enemy, state)) {
        continue;
      }

      if (nr === promoRow) {
        for (const promotion of ['q', 'r', 'b', 'n'] as PieceType[]) {
          moves.push({ from: { r, c }, to: { r: nr, c }, promotion, isMobilization: true });
        }
      } else {
        moves.push({ from: { r, c }, to: { r: nr, c }, isMobilization: true });
      }
    }
  }
  return moves;
}

function generatePseudoMovesForSquare(
  state: GameState,
  r: number,
  c: number,
  kingPos: Square | null
): Move[] {
  const piece = state.board[r][c];
  if (!piece) return [];

  // Amnesia: neutral pieces cannot move
  if (piece.neutralTurns && piece.neutralTurns > 0) return [];

  const color = piece.color;
  const enemy = oppositeColor(color);
  const from: Square = { r, c };
  const moves: Move[] = [];

  // Dictatorship: if both Bishops lost, White Pawns desert!
  if (
    state.mode === 'dictatorship' &&
    color === 'w' &&
    piece.type === 'p' &&
    (state.dictatorship?.bishopsLost ?? 0) >= 2
  ) {
    return [];
  }

  // Dictatorship: White Bishops suppress adjacent Black Pawns!
  if (state.mode === 'dictatorship' && color === 'b' && piece.type === 'p') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = r + dr;
        const nc = c + dc;
        if (inBounds(nr, nc)) {
          const adj = state.board[nr][nc];
          if (adj && adj.color === 'w' && adj.type === 'b') return [];
        }
      }
    }
  }

  // Drone Warfare: Operator Pawn is locked in cover while its linked Drone is alive!
  if (state.mode === 'drone_warfare' && piece.type === 'p' && piece.linkedId) {
    if (findPieceById(state.board, piece.linkedId) !== null) {
      return [];
    }
  }

  // Fabian: Isolated Black Knight skips every 2nd turn
  if (
    state.mode === 'fabian' &&
    color === 'b' &&
    piece.type === 'n' &&
    state.fabian?.knightCooldownSkip[piece.id] &&
    isFabianIsolated(state.board, r, c)
  ) {
    return [];
  }

  const canCaptureTarget = (target: Piece | null, to: Square, isEnPassant = false): boolean => {
    if (!target && !isEnPassant) return true;

    // Amnesia: neutral pieces cannot be captured
    if (target?.neutralTurns && target.neutralTurns > 0) {
      return false;
    }

    // Stand Battle: Stands are immortal!
    if (state.mode === 'stand_battle' && target?.isStand) {
      return false;
    }

    // Fabian: White cannot capture first during moves 1..10
    if (
      state.mode === 'fabian' &&
      color === 'w' &&
      state.fullMoveNumber <= 10 &&
      !state.fabian?.blackHasCaptured
    ) {
      return false;
    }

    // Drone Warfare: Pawns and King cannot capture airborne Drones (N, Q)
    if (
      state.mode === 'drone_warfare' &&
      (piece.type === 'p' || piece.type === 'k') &&
      target &&
      (target.type === 'n' || target.type === 'q')
    ) {
      return false;
    }

    // Dictatorship: Queen & Rooks cannot avenge each other on lastBlackCaptureSquare
    if (state.mode === 'dictatorship' && color === 'w' && state.dictatorship?.lastBlackCaptureSquare) {
      const sq = state.dictatorship.lastBlackCaptureSquare;
      if (sq.r === to.r && sq.c === to.c && state.dictatorship.forbiddenRecaptureBy === piece.type) {
        return false;
      }
    }

    return true;
  };

  const canLandOn = (to: Square, target: Piece | null): boolean => {
    if (target && target.color === color) return false;
    if (isScorchedFor(state, to.r, to.c, color, piece.type)) return false;

    // Dictatorship: White Bunker restricts King to rows 6..7
    if (
      state.mode === 'dictatorship' &&
      color === 'w' &&
      piece.type === 'k' &&
      state.dictatorship?.bunkerActive &&
      to.r < 6
    ) {
      return false;
    }

    // Dictatorship: White Q/R/B/P cannot step backward (to.r > from.r)
    if (
      state.mode === 'dictatorship' &&
      color === 'w' &&
      piece.type !== 'k' &&
      piece.type !== 'n' &&
      to.r > r
    ) {
      return false;
    }

    // Dictatorship: Queen and Rook cannot stand adjacent
    if (state.mode === 'dictatorship' && color === 'w' && (piece.type === 'q' || piece.type === 'r')) {
      const rivalType: PieceType = piece.type === 'q' ? 'r' : 'q';
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = to.r + dr;
          const nc = to.c + dc;
          if (inBounds(nr, nc)) {
            const adj = state.board[nr][nc];
            if (adj && adj.color === 'w' && adj.type === rivalType && adj.id !== piece.id) {
              return false;
            }
          }
        }
      }
    }

    // Stand Battle: Stand leash <= 3 unless Requiem
    if (state.mode === 'stand_battle' && piece.isStand && state.standBattle) {
      const isReq = state.standBattle[color].requiem;
      if (!isReq && kingPos && chebyshev(kingPos, to) > 3) {
        return false;
      }
    }

    return true;
  };

  const moveType: PieceType =
    state.mode === 'amnesia' && piece.amnesiaType ? piece.amnesiaType : piece.type;

  // --- PAWN ---
  if (moveType === 'p') {
    const dir = color === 'w' ? -1 : 1;
    const startRow = color === 'w' ? 6 : 1;
    const promoRow = color === 'w' ? 0 : 7;

    const r1 = r + dir;
    if (inBounds(r1, c) && !state.board[r1][c]) {
      const to1 = { r: r1, c };
      if (canLandOn(to1, null)) {
        if (r1 === promoRow && piece.type === 'p') {
          addPromotionMoves(moves, from, to1);
        } else {
          moves.push({ from, to: to1 });
          const r2 = r + dir * 2;
          if (r === startRow && inBounds(r2, c) && !state.board[r2][c] && canLandOn({ r: r2, c }, null)) {
            moves.push({ from, to: { r: r2, c } });
          }
        }
      }
    }

    for (const dc of [-1, 1]) {
      const nc = c + dc;
      if (!inBounds(r1, nc)) continue;
      const target = state.board[r1][nc];
      const to = { r: r1, c: nc };
      if (target && target.color === enemy && canLandOn(to, target) && canCaptureTarget(target, to)) {
        if (r1 === promoRow && piece.type === 'p') {
          addPromotionMoves(moves, from, to);
        } else {
          moves.push({ from, to });
        }
      } else if (
        state.enPassantTarget &&
        state.enPassantTarget.r === r1 &&
        state.enPassantTarget.c === nc &&
        canCaptureTarget(null, to, true)
      ) {
        moves.push({ from, to, isEnPassant: true });
      }
    }

    // Fabian Guerrilla Pawns: White Pawns behind Black's advance line can capture diagonally backward
    if (state.mode === 'fabian' && color === 'w') {
      const deepestBlack = getDeepestBlackRow(state.board);
      if (r < deepestBlack && r + 1 < 8) {
        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (!inBounds(r + 1, nc)) continue;
          const target = state.board[r + 1][nc];
          const to = { r: r + 1, c: nc };
          if (target && target.color === 'b' && canCaptureTarget(target, to)) {
            moves.push({ from, to });
          }
        }
      }
    }

    return moves;
  }

  // --- KNIGHT ---
  if (moveType === 'n') {
    const offsets = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of offsets) {
      const nr = r + dr;
      const nc = c + dc;
      if (!inBounds(nr, nc)) continue;
      const target = state.board[nr][nc];
      const to = { r: nr, c: nc };
      if (
        canLandOn(to, target) &&
        canCaptureTarget(target, to) &&
        isCommandAllowed(state.mode, kingPos, 'n', from, to)
      ) {
        moves.push({ from, to });
      }
    }

    // Dictatorship Luftwaffe Airstrike: capture enemy piece 2 squares away (1 square gap) without moving!
    if (state.mode === 'dictatorship' && color === 'w') {
      for (let dr = -2; dr <= 2; dr += 2) {
        for (let dc = -2; dc <= 2; dc += 2) {
          if (dr === 0 && dc === 0) continue;
          const nr = r + dr;
          const nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          const target = state.board[nr][nc];
          const to = { r: nr, c: nc };
          if (target && target.color === 'b' && canCaptureTarget(target, to)) {
            moves.push({ from, to, isRangedStrike: true });
          }
        }
      }
    }

    // Fabian Accelerated Retreat for attacked White Knight
    if (
      state.mode === 'fabian' &&
      color === 'w' &&
      isSquareAttacked(state.board, from, 'b', state)
    ) {
      const retreatOffsets = [
        [3, -1], [3, 1], [3, -2], [3, 2], [4, -1], [4, 1], [4, -2], [4, 2],
      ];
      for (const [dr, dc] of retreatOffsets) {
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const target = state.board[nr][nc];
        const to = { r: nr, c: nc };
        if (!target && canLandOn(to, null)) {
          moves.push({ from, to });
        }
      }
    }

    return moves;
  }

  // --- KING ---
  if (moveType === 'k') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (!inBounds(nr, nc)) continue;
        const target = state.board[nr][nc];
        const to = { r: nr, c: nc };
        if (canLandOn(to, target) && canCaptureTarget(target, to)) {
          moves.push({ from, to });
        }
      }
    }

    // Fabian Accelerated Retreat for attacked White King (up to 2 squares back)
    if (
      state.mode === 'fabian' &&
      color === 'w' &&
      isSquareAttacked(state.board, from, 'b', state)
    ) {
      for (const dc of [-2, 0, 2]) {
        const nr = r + 2;
        const nc = c + dc;
        if (inBounds(nr, nc) && !state.board[nr][nc] && canLandOn({ r: nr, c: nc }, null)) {
          moves.push({ from, to: { r: nr, c: nc } });
        }
      }
    }

    // Castling (only classic & iron_hand & fabian)
    const homeRow = color === 'w' ? 7 : 0;
    const allowCastle =
      state.mode === 'classic' ||
      state.mode === 'iron_hand' ||
      state.mode === 'fabian' ||
      (state.mode === 'dictatorship' && color === 'b');

    if (
      allowCastle &&
      r === homeRow &&
      c === 4 &&
      !piece.hasMoved &&
      !isSquareAttacked(state.board, from, enemy, state)
    ) {
      const rookK = state.board[homeRow][7];
      if (
        rookK &&
        rookK.color === color &&
        rookK.type === 'r' &&
        !rookK.hasMoved &&
        !state.board[homeRow][5] &&
        !state.board[homeRow][6] &&
        !isSquareAttacked(state.board, { r: homeRow, c: 5 }, enemy, state) &&
        !isSquareAttacked(state.board, { r: homeRow, c: 6 }, enemy, state)
      ) {
        moves.push({ from, to: { r: homeRow, c: 6 }, isCastling: 'K' });
      }
      const rookQ = state.board[homeRow][0];
      if (
        rookQ &&
        rookQ.color === color &&
        rookQ.type === 'r' &&
        !rookQ.hasMoved &&
        !state.board[homeRow][1] &&
        !state.board[homeRow][2] &&
        !state.board[homeRow][3] &&
        !isSquareAttacked(state.board, { r: homeRow, c: 3 }, enemy, state) &&
        !isSquareAttacked(state.board, { r: homeRow, c: 2 }, enemy, state)
      ) {
        moves.push({ from, to: { r: homeRow, c: 2 }, isCastling: 'Q' });
      }
    }
    return moves;
  }

  // --- DRONE WARFARE AA ROOK ---
  if (state.mode === 'drone_warfare' && piece.type === 'r') {
    // Moves 1-2 squares orthogonally (cannot capture drones via normal move, can capture ground)
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      for (let step = 1; step <= 2; step++) {
        const nr = r + dr * step;
        const nc = c + dc * step;
        if (!inBounds(nr, nc)) break;
        const target = state.board[nr][nc];
        if (!target) {
          moves.push({ from, to: { r: nr, c: nc } });
        } else {
          if (target.color === enemy && target.type !== 'n' && target.type !== 'q') {
            moves.push({ from, to: { r: nr, c: nc } });
          }
          break;
        }
      }
    }
    // AA Remote Shot: up to 3 squares orthogonally OR diagonally at enemy Drones (stays in place!)
    for (const [dr, dc] of [
      [-1, 0], [1, 0], [0, -1], [0, 1],
      [-1, -1], [-1, 1], [1, -1], [1, 1],
    ]) {
      for (let step = 1; step <= 3; step++) {
        const nr = r + dr * step;
        const nc = c + dc * step;
        if (!inBounds(nr, nc)) break;
        const target = state.board[nr][nc];
        if (target && target.color === enemy && (target.type === 'n' || target.type === 'q')) {
          moves.push({ from, to: { r: nr, c: nc }, isAAStrike: true });
        }
      }
    }
    return moves;
  }

  // --- SLIDERS (R, B, Q, Stands) ---
  let effType: PieceType = moveType;
  let maxRange = 8;

  if (state.mode === 'fabian' && color === 'b' && isFabianIsolated(state.board, r, c)) {
    if (piece.type === 'r') maxRange = 2;
    if (piece.type === 'q') {
      effType = state.fabian?.isolatedQueenAs[piece.id] ?? 'b';
    }
  }

  // Star Platinum moves/attacks up to 1 square (or 2 on empty squares to reposition)
  const isStarPlat =
    state.mode === 'stand_battle' &&
    piece.isStand &&
    state.standBattle?.[color].standId === 'star_platinum';
  if (isStarPlat) maxRange = 2;

  const dirs: number[][] = [];
  if (effType === 'r' || effType === 'q') {
    dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
  }
  if (effType === 'b' || effType === 'q') {
    dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
  }

  const fabianAttacked =
    state.mode === 'fabian' &&
    color === 'w' &&
    isSquareAttacked(state.board, from, 'b', state);

  for (const [dr, dc] of dirs) {
    let nr = r + dr;
    let nc = c + dc;
    let step = 1;
    let jumpedOwn = 0;

    while (inBounds(nr, nc) && step <= maxRange) {
      const target = state.board[nr][nc];
      const to = { r: nr, c: nc };

      if (!target) {
        if (
          canLandOn(to, null) &&
          isCommandAllowed(state.mode, kingPos, effType, from, to)
        ) {
          moves.push({ from, to });
        }
      } else {
        // Fabian Accelerated Retreat allows jumping over 1 friendly piece when retreating backward (dr > 0)
        if (fabianAttacked && dr > 0 && target.color === 'w' && jumpedOwn === 0) {
          jumpedOwn = 1;
          nr += dr;
          nc += dc;
          step++;
          continue;
        }

        // Star Platinum only attacks at distance 1
        if (isStarPlat && step > 1) {
          break;
        }

        // Drone Warfare: Shahed Queen flies over Pawns, blocked by enemy AA Rooks
        if (state.mode === 'drone_warfare' && piece.type === 'q') {
          if (target.type === 'p') {
            if (target.color === enemy && canLandOn(to, target)) {
              moves.push({ from, to });
            }
            nr += dr;
            nc += dc;
            step++;
            continue;
          }
          if (target.color === enemy && target.type === 'r') {
            // Enemy AA blocks Queen ray!
            break;
          }
        }

        // Stand Battle: Stand attacks pass through non-Stand pieces!
        if (state.mode === 'stand_battle' && piece.isStand && !target.isStand) {
          if (target.color === enemy && canLandOn(to, target) && canCaptureTarget(target, to)) {
            moves.push({ from, to });
          }
          nr += dr;
          nc += dc;
          step++;
          continue;
        }

        if (
          target.color === enemy &&
          canLandOn(to, target) &&
          canCaptureTarget(target, to) &&
          isCommandAllowed(state.mode, kingPos, effType, from, to)
        ) {
          moves.push({ from, to });
        }
        break;
      }
      nr += dr;
      nc += dc;
      step++;
    }
  }

  return moves;
}

function applyRawMoveToBoard(
  state: GameState,
  board: (Piece | null)[][],
  move: Move,
  turn: Color
): { nextBoard: (Piece | null)[][]; capturedPieces: Piece[] } {
  const nextBoard = cloneBoard(board);
  const piece = nextBoard[move.from.r][move.from.c];
  if (!piece) return { nextBoard, capturedPieces: [] };

  const capturedPieces: Piece[] = [];

  // Ranged Strike (Dictatorship Luftwaffe) or AA Strike (Drone Warfare) -> attacker stays on `from`!
  if (move.isRangedStrike || move.isAAStrike) {
    const target = nextBoard[move.to.r][move.to.c];
    if (target) {
      capturedPieces.push(target);
      nextBoard[move.to.r][move.to.c] = null;
      if (state.mode === 'drone_warfare' && target.linkedId) {
        const linkedSq = findPieceById(nextBoard, target.linkedId);
        if (linkedSq) {
          const linkedPiece = nextBoard[linkedSq.r][linkedSq.c];
          if (linkedPiece) capturedPieces.push(linkedPiece);
          nextBoard[linkedSq.r][linkedSq.c] = null;
        }
      }
    }
    return { nextBoard, capturedPieces };
  }

  // Rear Strike (Drone Warfare Shahed detonation target)
  if (move.isRearStrike) {
    const target = nextBoard[move.to.r][move.to.c];
    if (target) {
      capturedPieces.push(target);
      nextBoard[move.to.r][move.to.c] = null;
      if (target.linkedId) {
        const linkedSq = findPieceById(nextBoard, target.linkedId);
        if (linkedSq) {
          const linkedPiece = nextBoard[linkedSq.r][linkedSq.c];
          if (linkedPiece) capturedPieces.push(linkedPiece);
          nextBoard[linkedSq.r][linkedSq.c] = null;
        }
      }
    }
    // Remove the Shahed Queen that completed rear strike
    nextBoard[move.from.r][move.from.c] = null;
    return { nextBoard, capturedPieces };
  }

  let target = nextBoard[move.to.r][move.to.c];

  if (move.isEnPassant) {
    const capRow = turn === 'w' ? move.to.r + 1 : move.to.r - 1;
    target = nextBoard[capRow][move.to.c];
    nextBoard[capRow][move.to.c] = null;
  }

  if (target) {
    capturedPieces.push(target);
    // Drone Warfare: if an Operator Pawn is captured, linked Drone crashes!
    if (state.mode === 'drone_warfare' && target.type === 'p' && target.linkedId) {
      const droneSq = findPieceById(nextBoard, target.linkedId);
      if (droneSq) {
        const dronePiece = nextBoard[droneSq.r][droneSq.c];
        if (dronePiece) capturedPieces.push(dronePiece);
        nextBoard[droneSq.r][droneSq.c] = null;
      }
    }
  }

  if (move.isCastling) {
    const row = move.from.r;
    if (move.isCastling === 'K') {
      const rook = nextBoard[row][7];
      nextBoard[row][5] = rook ? { ...rook, hasMoved: true, revealed: true } : null;
      nextBoard[row][7] = null;
    } else {
      const rook = nextBoard[row][0];
      nextBoard[row][3] = rook ? { ...rook, hasMoved: true, revealed: true } : null;
      nextBoard[row][0] = null;
    }
  }

  nextBoard[move.from.r][move.from.c] = null;

  // Drone Warfare: FPV Knight kamikaze self-destructs upon capturing any piece!
  if (state.mode === 'drone_warfare' && piece.type === 'n' && target) {
    nextBoard[move.to.r][move.to.c] = null;
    return { nextBoard, capturedPieces };
  }

  nextBoard[move.to.r][move.to.c] = {
    ...piece,
    type: move.promotion ?? piece.type,
    hasMoved: true,
    revealed: true,
  };

  if (state.mode === 'stand_battle' && piece.type === 'k' && !state.standBattle?.[turn].requiem) {
    pullStandTowardsKing(nextBoard, turn);
  }

  return { nextBoard, capturedPieces };
}

export function getLegalMoves(state: GameState, forColor?: Color): Move[] {
  if (
    state.phase === 'SETUP' ||
    state.phase === 'STAND_SELECT' ||
    state.phase === 'DECLARE_ORDER' ||
    state.phase === 'GAME_OVER'
  ) {
    return [];
  }

  const activeColor = forColor ?? state.turn;

  if (state.phase === 'MOBILIZATION') {
    if (state.pendingMobilization !== activeColor) return [];
    return getMobilizationMoves(state, activeColor);
  }

  if (state.phase === 'REAR_STRIKE') {
    if (state.droneRearStrikeColor !== activeColor) return [];
    // Shahed Queen on enemy back rank can destroy any 1 non-king enemy piece in rear 2 ranks (or anywhere)
    const shahedSq = findShahedOnBackRank(state.board, activeColor);
    if (!shahedSq) return [];
    const enemy = oppositeColor(activeColor);
    const rearRows = enemy === 'b' ? [0, 1] : [6, 7];
    const rearTargets: Move[] = [];
    const anyTargets: Move[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = state.board[r][c];
        if (p && p.color === enemy && p.type !== 'k') {
          const mv: Move = { from: shahedSq, to: { r, c }, isRearStrike: true };
          anyTargets.push(mv);
          if (rearRows.includes(r)) rearTargets.push(mv);
        }
      }
    }
    return rearTargets.length > 0 ? rearTargets : anyTargets;
  }

  const kingPos = findKing(state.board, activeColor);
  const enemy = oppositeColor(activeColor);
  const legal: Move[] = [];

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (!p || p.color !== activeColor) continue;

      // Dictatorship Blitzkrieg 2nd move: must be DIFFERENT piece and strictly forward
      if (state.phase === 'BLITZ_SECOND' && activeColor === 'w') {
        if (p.id === state.dictatorship?.blitzUsedPieceId) continue;
      }

      // Dictatorship Tank follow-up: must be SAME Rook
      if (state.phase === 'TANK_FOLLOWUP' && activeColor === 'w') {
        if (p.id !== state.dictatorship?.tankPieceId) continue;
      }

      // Dictatorship Bunker pre-declared order
      if (
        state.mode === 'dictatorship' &&
        state.phase === 'PLAYING' &&
        activeColor === 'w' &&
        state.dictatorship?.bunkerActive &&
        state.dictatorship.declaredPieceId &&
        state.inCheck !== 'w'
      ) {
        if (p.id !== state.dictatorship.declaredPieceId) continue;
      }

      // Stand Battle Epitaph banned piece
      if (
        state.mode === 'stand_battle' &&
        state.standBattle?.[activeColor].epitaphBannedPieceId === p.id
      ) {
        continue;
      }

      let pseudo = generatePseudoMovesForSquare(state, r, c, kingPos);

      if (state.phase === 'BLITZ_SECOND' && activeColor === 'w') {
        pseudo = pseudo.filter((m) => m.to.r < m.from.r && !m.isRangedStrike);
      }

      for (const mv of pseudo) {
        // Real-time cooldown mode allows any pseudo-legal move (king capture ends game!)
        if (state.mode === 'realtime_cd') {
          legal.push(mv);
          continue;
        }

        const { nextBoard } = applyRawMoveToBoard(state, state.board, mv, activeColor);
        const newKingPos = findKing(nextBoard, activeColor);
        const standSq =
          state.mode === 'stand_battle' ? findStandSquare(nextBoard, activeColor) : null;

        const kingAttacked =
          newKingPos !== null && isSquareAttacked(nextBoard, newKingPos, enemy, state);
        const standAttacked =
          standSq !== null && isSquareAttacked(nextBoard, standSq, enemy, state);

        if (!kingAttacked && !standAttacked) {
          // Star Platinum Za Warudo: cannot deliver direct checkmate on frozen move
          if (
            state.mode === 'stand_battle' &&
            (state.standBattle?.[activeColor].timeStopCharges ?? 0) > 0
          ) {
            const enemyKing = findKing(nextBoard, enemy);
            if (enemyKing && isSquareAttacked(nextBoard, enemyKing, activeColor, state)) {
              // Check if it would be mate (no escape) - block direct check during time stop for fairness
              continue;
            }
          }
      legal.push(mv);
        }
      }
    }
  }

  // Amnesia Old Monarch: if King is dazed during check and another piece can defend/block, King cannot move itself!
  if (
    state.mode === 'amnesia' &&
    state.amnesia?.kingDazed === activeColor &&
    state.inCheck === activeColor
  ) {
    const nonKingMoves = legal.filter((m) => state.board[m.from.r][m.from.c]?.type !== 'k');
    if (nonKingMoves.length > 0) {
      return nonKingMoves;
    }
  }

  return legal;
}

function findShahedOnBackRank(board: (Piece | null)[][], color: Color): Square | null {
  const targetRow = color === 'w' ? 0 : 7;
  for (let c = 0; c < 8; c++) {
    const p = board[targetRow][c];
    if (p && p.color === color && p.type === 'q') {
      return { r: targetRow, c };
    }
  }
  return null;
}

const SYMBOL_MAP: Record<PieceType, string> = {
  k: 'Кр',
  q: 'Ф',
  r: 'Т',
  b: 'С',
  n: 'К',
  p: '',
};

function formatNotation(
  piece: Piece,
  move: Move,
  captured: boolean,
  givesCheck: boolean,
  isMate: boolean
): string {
  if (move.isCastling === 'K') return isMate ? '0-0#' : givesCheck ? '0-0+' : '0-0';
  if (move.isCastling === 'Q') return isMate ? '0-0-0#' : givesCheck ? '0-0-0+' : '0-0-0';

  const fromStr = squareToAlgebraic(move.from);
  const toStr = squareToAlgebraic(move.to);
  const sep = move.isRangedStrike || move.isAAStrike ? '⌖' : captured ? '×' : '–';
  const prefix = piece.isStand ? '★' : piece.type === 'p' ? '' : SYMBOL_MAP[piece.type];
  const promoStr = move.promotion ? `=${SYMBOL_MAP[move.promotion]}` : '';
  const mobStr = move.isMobilization ? ' ⚔' : move.isRearStrike ? ' ✸' : '';
  const suffix = isMate ? '#' : givesCheck ? '+' : '';
  return `${prefix}${fromStr}${sep}${toStr}${promoStr}${mobStr}${suffix}`;
}

function hasInsufficientMaterial(state: GameState): boolean {
  if (
    state.mode === 'realtime_cd' ||
    state.mode === 'stand_battle' ||
    state.mode === 'drone_warfare' ||
    state.mode === 'amnesia'
  ) {
    return false;
  }
  const pieces: { color: Color; type: PieceType; sq: Square }[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (p && p.type !== 'k') {
        pieces.push({ color: p.color, type: p.type, sq: { r, c } });
      }
    }
  }
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && (pieces[0].type === 'n' || pieces[0].type === 'b')) return true;
  return false;
}

function evaluateEndState(state: GameState): GameState {
  if (
    state.phase === 'MOBILIZATION' ||
    state.phase === 'BLITZ_SECOND' ||
    state.phase === 'TANK_FOLLOWUP' ||
    state.phase === 'DECLARE_ORDER' ||
    state.phase === 'REAR_STRIKE'
  ) {
    return state;
  }

  // Dictatorship 25-move Bishop collapse
  if (
    state.mode === 'dictatorship' &&
    state.dictatorship &&
    state.dictatorship.bishopsLost >= 2 &&
    state.fullMoveNumber >= 25
  ) {
    state.phase = 'GAME_OVER';
    state.result = {
      winner: 'b',
      reason: 'regime_collapse',
      message: 'Крах режиму! Обидва Слони знищені, на 25-му ході Король капітулював.',
    };
    return state;
  }

  const legal = getLegalMoves(state, state.turn);
  const kingPos = findKing(state.board, state.turn);
  const standSq =
    state.mode === 'stand_battle' ? findStandSquare(state.board, state.turn) : null;
  const enemy = oppositeColor(state.turn);
  const inCheck =
    (kingPos ? isSquareAttacked(state.board, kingPos, enemy, state) : false) ||
    (standSq ? isSquareAttacked(state.board, standSq, enemy, state) : false);
  state.inCheck = inCheck ? state.turn : null;

  if (legal.length === 0) {
    // D4C Clone absorption if checkmated with a Clone!
    if (state.mode === 'stand_battle' && state.standBattle) {
      const ps = state.standBattle[state.turn];
      if (ps.standId === 'd4c') {
        let cloneSq: Square | null = null;
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const p = state.board[r][c];
            if (p && p.color === state.turn && p.type === 'k' && p.isClone) {
              cloneSq = { r, c };
            }
          }
        }
        if (cloneSq) {
          state.board[cloneSq.r][cloneSq.c] = null;
          state.history.push({
            notation: '★ Клон D4C зник!',
            color: state.turn,
            from: cloneSq,
            to: cloneSq,
            moveNumber: state.fullMoveNumber,
          });
          return evaluateEndState(state);
        }
      }
    }

    state.phase = 'GAME_OVER';
    if (inCheck) {
      const winner = enemy;
      if (state.mode === 'dictatorship' && winner === 'w' && state.fullMoveNumber <= 15) {
        state.result = {
          winner,
          reason: 'blitzkrieg',
          message: 'Успішний Бліцкриг! Диктатура поставила мат до 15-го ходу!',
        };
      } else {
        state.result = {
          winner,
          reason: 'checkmate',
          message: winner === 'w' ? 'Мат! Білі здобули перемогу.' : 'Мат! Чорні здобули перемогу.',
        };
      }
    } else {
      state.result = {
        winner: 'draw',
        reason: 'stalemate',
        message: 'Пат! Партія завершилася нічиєю.',
      };
    }
    return state;
  }

  if (hasInsufficientMaterial(state)) {
    state.phase = 'GAME_OVER';
    state.result = {
      winner: 'draw',
      reason: 'insufficient',
      message: 'Нічия через недостатність матеріалу для мату.',
    };
  }

  return state;
}

// --- REALTIME MODE HELPERS ---
export function getAvailableCharges(clock: RealtimeClock, now: number): number {
  const elapsed = Math.max(0, now - clock.lastTickAt);
  return Math.min(20, clock.charges + Math.floor(elapsed / 1000));
}

export function applyRealtimeMove(
  state: GameState,
  color: Color,
  candidateMove: Move,
  now = Date.now()
): GameState {
  if (state.mode !== 'realtime_cd' || !state.realtime || state.phase === 'GAME_OVER') {
    throw new Error('Режим вільного темпу неактивний');
  }
  const clock = state.realtime[color];
  const elapsed = Math.max(0, now - clock.lastTickAt);
  const gained = Math.floor(elapsed / 1000);
  const avail = Math.min(20, clock.charges + gained);
  if (avail < 1) {
    throw new Error('Перезарядка триває (1с)');
  }

  const legal = getLegalMoves(state, color);
  const matched = legal.find(
    (m) =>
      m.from.r === candidateMove.from.r &&
      m.from.c === candidateMove.from.c &&
      m.to.r === candidateMove.to.r &&
      m.to.c === candidateMove.to.c &&
      (m.promotion ?? undefined) === (candidateMove.promotion ?? undefined)
  );
  if (!matched) throw new Error('Неприпустимий хід');

  const next = cloneGameState(state);
  const mover = next.board[matched.from.r][matched.from.c]!;
  const { nextBoard, capturedPieces } = applyRawMoveToBoard(next, next.board, matched, color);
  next.board = nextBoard;
  next.captured[color].push(...capturedPieces);
  next.lastMove = { from: matched.from, to: matched.to };

  next.realtime![color] = {
    charges: avail - 1,
    lastTickAt: now - (elapsed % 1000),
  };

  const kingCaptured = capturedPieces.some((p) => p.type === 'k');
  const notation = formatNotation(mover, matched, capturedPieces.length > 0, false, kingCaptured);
  next.history.push({
    notation,
    color,
    from: matched.from,
    to: matched.to,
    moveNumber: next.history.length + 1,
  });

  if (kingCaptured) {
    next.phase = 'GAME_OVER';
    next.result = {
      winner: color,
      reason: 'king_captured',
      message: color === 'w' ? 'Короля захоплено! Перемога білих.' : 'Короля захоплено! Перемога чорних.',
    };
  }
  return next;
}

export function applyMove(state: GameState, candidateMove: Move, isSimulation = false): GameState {
  if (state.mode === 'realtime_cd') {
    const piece = state.board[candidateMove.from.r]?.[candidateMove.from.c];
    if (!piece) throw new Error('Фігуру не знайдено');
    return applyRealtimeMove(state, piece.color, candidateMove);
  }

  const legal = getLegalMoves(state, state.turn);
  const matched = legal.find(
    (m) =>
      m.from.r === candidateMove.from.r &&
      m.from.c === candidateMove.from.c &&
      m.to.r === candidateMove.to.r &&
      m.to.c === candidateMove.to.c &&
      (m.promotion ?? undefined) === (candidateMove.promotion ?? undefined) &&
      (!!m.isRangedStrike === !!candidateMove.isRangedStrike ||
        candidateMove.isRangedStrike === undefined) &&
      (!!m.isAAStrike === !!candidateMove.isAAStrike ||
        candidateMove.isAAStrike === undefined)
  );
  if (!matched) {
    throw new Error('Неприпустимий хід');
  }

  let savedAmnesiaSnapshot: string | undefined;
  if (!isSimulation && state.mode === 'amnesia' && state.amnesia) {
    const snap = cloneGameState(state);
    if (snap.amnesia) snap.amnesia.prevSnapshotJson = undefined;
    savedAmnesiaSnapshot = JSON.stringify(snap);
  }

  const next = cloneGameState(state);
  const mover = next.board[matched.from.r][matched.from.c]!;
  const currentTurn = next.turn;
  const enemy = oppositeColor(currentTurn);

  // Stand Battle King Crimson Epitaph intercept!
  if (
    next.mode === 'stand_battle' &&
    next.standBattle &&
    next.standBattle[enemy].epitaphActive &&
    !next.standBattle[currentTurn].epitaphBannedPieceId
  ) {
    next.standBattle[enemy].epitaphActive = false;
    next.standBattle[currentTurn].epitaphBannedPieceId = mover.id;
    // Also check if another legal move exists for currentTurn without this piece
    const altMoves = getLegalMoves(next, currentTurn);
    if (altMoves.length > 0) {
      next.history.push({
        notation: `★ Вирізано (${squareToAlgebraic(matched.from)})`,
        color: enemy,
        from: matched.from,
        to: matched.to,
        moveNumber: next.fullMoveNumber,
      });
      return next;
    }
    next.standBattle[currentTurn].epitaphBannedPieceId = null;
  }

  if (next.mode === 'stand_battle' && next.standBattle) {
    next.standBattle[currentTurn].epitaphBannedPieceId = null;
  }

  // Amnesia Friendly Fire ("Дружній вогонь"): 3+ adjacent allies causes panic!
  if (
    !isSimulation &&
    next.mode === 'amnesia' &&
    next.amnesia &&
    mover.type !== 'k' &&
    !matched.isCastling &&
    countAdjacentAllies(state.board, matched.from.r, matched.from.c, currentTurn) >= 3 &&
    Math.random() < 0.3
  ) {
    const adjAllies: Square[] = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = matched.from.r + dr;
        const nc = matched.from.c + dc;
        if (inBounds(nr, nc)) {
          const adj = next.board[nr][nc];
          if (
            adj &&
            adj.color === currentTurn &&
            adj.type !== 'k' &&
            !(adj.neutralTurns && adj.neutralTurns > 0)
          ) {
            adjAllies.push({ r: nr, c: nc });
          }
        }
      }
    }
    if (adjAllies.length > 0) {
      const victimSq = adjAllies[Math.floor(Math.random() * adjAllies.length)];
      const ffMove: Move = { from: matched.from, to: victimSq };
      const ffResult = applyRawMoveToBoard(next, next.board, ffMove, currentTurn);
      const ffKing = findKing(ffResult.nextBoard, currentTurn);
      if (!ffKing || !isSquareAttacked(ffResult.nextBoard, ffKing, enemy, next)) {
        next.board = ffResult.nextBoard;
        next.captured[enemy].push(...ffResult.capturedPieces);
        const landed = next.board[victimSq.r][victimSq.c];
        if (landed) {
          landed.idleTurns = 0;
          delete landed.amnesiaType;
          landed.posHistory = [...(mover.posHistory ?? [matched.from]), victimSq].slice(-2);
        }
        next.enPassantTarget = null;
        next.lastMove = { from: matched.from, to: victimSq };
        next.amnesia.visitedSquares[`${matched.from.r}-${matched.from.c}`] = Math.min(
          3,
          (next.amnesia.visitedSquares[`${matched.from.r}-${matched.from.c}`] ?? 0) + 1
        );
        next.amnesia.visitedSquares[`${victimSq.r}-${victimSq.c}`] = Math.min(
          3,
          (next.amnesia.visitedSquares[`${victimSq.r}-${victimSq.c}`] ?? 0) + 1
        );
        next.amnesia.prevSnapshotJson = savedAmnesiaSnapshot;
        next.history.push({
          notation: `⚡ Дружній вогонь! ${squareToAlgebraic(matched.from)}×${squareToAlgebraic(victimSq)}`,
          color: currentTurn,
          from: matched.from,
          to: victimSq,
          moveNumber: next.fullMoveNumber,
        });
        return completeTurnAndSwitch(
          next,
          mover,
          ffMove,
          true,
          state.fullMoveNumber,
          isSimulation,
          true
        );
      }
    }
  }

  const { nextBoard, capturedPieces } = applyRawMoveToBoard(next, next.board, matched, currentTurn);
  next.board = nextBoard;
  next.captured[currentTurn].push(...capturedPieces);

  if (next.mode === 'amnesia' && next.amnesia) {
    const landed = next.board[matched.to.r][matched.to.c];
    if (landed) {
      landed.idleTurns = 0;
      delete landed.amnesiaType;
      landed.posHistory = [...(mover.posHistory ?? [matched.from]), matched.to].slice(-2);
    }
    next.amnesia.visitedSquares[`${matched.from.r}-${matched.from.c}`] = Math.min(
      3,
      (next.amnesia.visitedSquares[`${matched.from.r}-${matched.from.c}`] ?? 0) + 1
    );
    next.amnesia.visitedSquares[`${matched.to.r}-${matched.to.c}`] = Math.min(
      3,
      (next.amnesia.visitedSquares[`${matched.to.r}-${matched.to.c}`] ?? 0) + 1
    );
    if (!isSimulation) {
      next.amnesia.prevSnapshotJson = savedAmnesiaSnapshot;
    }
  }

  // Stand Battle: Check Stand Arrow pickup
  if (next.mode === 'stand_battle' && next.standBattle) {
    checkArrowPickup(next, currentTurn, matched.to);
  }

  // En passant target
  if (
    !matched.isMobilization &&
    !matched.isRangedStrike &&
    !matched.isAAStrike &&
    !matched.isRearStrike &&
    mover.type === 'p' &&
    Math.abs(matched.to.r - matched.from.r) === 2
  ) {
    next.enPassantTarget = {
      r: (matched.from.r + matched.to.r) / 2,
      c: matched.from.c,
    };
  } else {
    next.enPassantTarget = null;
  }

  next.lastMove = { from: matched.from, to: matched.to };
  next.halfMoveClock =
    mover.type === 'p' || capturedPieces.length > 0 ? 0 : next.halfMoveClock + 1;

  // Fabian mode updates
  if (next.mode === 'fabian' && next.fabian) {
    if (currentTurn === 'b' && capturedPieces.length > 0) {
      next.fabian.blackHasCaptured = true;
    }
    // Scorched earth: White retreats backward 3+ rows
    if (currentTurn === 'w' && matched.to.r - matched.from.r >= 3) {
      next.fabian.scorchedTiles.push({
        r: matched.from.r,
        c: matched.from.c,
        turnsLeft: 3,
        byColor: 'w',
      });
    }
    // Toggle isolated Black Knight cooldown skip
    if (currentTurn === 'b') {
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = next.board[r][c];
          if (p && p.color === 'b' && p.type === 'n') {
            if (isFabianIsolated(next.board, r, c)) {
              next.fabian.knightCooldownSkip[p.id] = !next.fabian.knightCooldownSkip[p.id];
            } else {
              delete next.fabian.knightCooldownSkip[p.id];
            }
          }
        }
      }
    }
  }

  // Dictatorship mode updates
  if (next.mode === 'dictatorship' && next.dictatorship) {
    if (currentTurn === 'b') {
      next.dictatorship.lastBlackCaptureSquare = null;
      next.dictatorship.forbiddenRecaptureBy = null;
      for (const cap of capturedPieces) {
        if (cap.color === 'w' && cap.type === 'b') {
          next.dictatorship.bishopsLost += 1;
        }
        if (cap.color === 'w' && (cap.type === 'r' || cap.type === 'q')) {
          next.dictatorship.bunkerActive = true;
          next.dictatorship.lastBlackCaptureSquare = { ...matched.to };
          next.dictatorship.forbiddenRecaptureBy = cap.type === 'r' ? 'q' : 'r';
        }
      }
    }
  }

  // Check if enemy is already mated before sub-turn bonuses
  const enemyKing = findKing(next.board, enemy);
  const enemyInCheck = enemyKing ? isSquareAttacked(next.board, enemyKing, currentTurn, next) : false;

  // 1. Iron Hand Mobilization
  if (next.mode === 'iron_hand' && !matched.isMobilization && mover.type === 'k') {
    const probe: GameState = { ...next, phase: 'PLAYING', turn: enemy, pendingMobilization: null };
    if (!(getLegalMoves(probe, enemy).length === 0 && enemyInCheck)) {
      if (getMobilizationMoves(next, currentTurn).length > 0) {
        next.phase = 'MOBILIZATION';
        next.pendingMobilization = currentTurn;
        next.inCheck = enemyInCheck ? enemy : null;
        next.history.push({
          notation: formatNotation(mover, matched, capturedPieces.length > 0, enemyInCheck, false),
          color: currentTurn,
          from: matched.from,
          to: matched.to,
          moveNumber: next.fullMoveNumber,
        });
        return next;
      }
    }
  }

  // 2. Drone Warfare Shahed Back-Rank Rear Strike
  if (
    next.mode === 'drone_warfare' &&
    !matched.isRearStrike &&
    mover.type === 'q' &&
    ((currentTurn === 'w' && matched.to.r === 0) ||
      (currentTurn === 'b' && matched.to.r === 7))
  ) {
    const hasEnemyNonKing = next.board.some((row) =>
      row.some((p) => p && p.color === enemy && p.type !== 'k')
    );
    if (hasEnemyNonKing) {
      next.phase = 'REAR_STRIKE';
      next.droneRearStrikeColor = currentTurn;
      next.inCheck = enemyInCheck ? enemy : null;
      next.history.push({
        notation: formatNotation(mover, matched, capturedPieces.length > 0, enemyInCheck, false),
        color: currentTurn,
        from: matched.from,
        to: matched.to,
        moveNumber: next.fullMoveNumber,
      });
      return next;
    }
  }

  // 3. Dictatorship Tank Follow-Up & Blitzkrieg 2nd Move
  if (next.mode === 'dictatorship' && currentTurn === 'w' && next.dictatorship) {
    if (
      next.phase === 'PLAYING' &&
      mover.type === 'r' &&
      !mover.usedTankDouble
    ) {
      const rookOnBoard = findPieceById(next.board, mover.id);
      if (rookOnBoard) {
        next.board[rookOnBoard.r][rookOnBoard.c]!.usedTankDouble = true;
        next.phase = 'TANK_FOLLOWUP';
        next.dictatorship.tankPieceId = mover.id;
        next.history.push({
          notation: formatNotation(mover, matched, capturedPieces.length > 0, enemyInCheck, false),
          color: currentTurn,
          from: matched.from,
          to: matched.to,
          moveNumber: next.fullMoveNumber,
        });
        if (getLegalMoves(next, 'w').length > 0) {
          return next;
        }
        next.phase = 'PLAYING';
        next.dictatorship.tankPieceId = null;
      }
    }

    if (
      next.phase === 'PLAYING' &&
      next.fullMoveNumber <= 6 &&
      matched.to.r < matched.from.r &&
      !matched.isRangedStrike
    ) {
      next.phase = 'BLITZ_SECOND';
      next.dictatorship.blitzUsedPieceId = mover.id;
      const blitzMoves = getLegalMoves(next, 'w');
      if (blitzMoves.length > 0) {
        next.history.push({
          notation: formatNotation(mover, matched, capturedPieces.length > 0, enemyInCheck, false),
          color: currentTurn,
          from: matched.from,
          to: matched.to,
          moveNumber: next.fullMoveNumber,
        });
        return next;
      }
      next.phase = 'PLAYING';
      next.dictatorship.blitzUsedPieceId = null;
    }

    if (next.phase === 'BLITZ_SECOND' || next.phase === 'TANK_FOLLOWUP') {
      next.phase = 'PLAYING';
      next.dictatorship.blitzUsedPieceId = null;
      next.dictatorship.tankPieceId = null;
    }

    // Bunker mode requires White to declare next piece before Black moves!
    if (next.dictatorship.bunkerActive && !enemyInCheck) {
      next.phase = 'DECLARE_ORDER';
      next.dictatorship.declaredPieceId = null;
      next.history.push({
        notation: formatNotation(mover, matched, capturedPieces.length > 0, enemyInCheck, false),
        color: currentTurn,
        from: matched.from,
        to: matched.to,
        moveNumber: next.fullMoveNumber,
      });
      return next;
    }
  }

  // 4. Stand Battle Star Platinum Za Warudo extra turn
  if (
    next.mode === 'stand_battle' &&
    next.standBattle &&
    next.standBattle[currentTurn].timeStopCharges > 0
  ) {
    next.standBattle[currentTurn].timeStopCharges -= 1;
    next.history.push({
      notation: formatNotation(mover, matched, capturedPieces.length > 0, enemyInCheck, false),
      color: currentTurn,
      from: matched.from,
      to: matched.to,
      moveNumber: next.fullMoveNumber,
    });
    return evaluateEndState(next);
  }

  return completeTurnAndSwitch(
    next,
    mover,
    matched,
    capturedPieces.length > 0,
    state.fullMoveNumber,
    isSimulation,
    false
  );
}

function completeTurnAndSwitch(
  next: GameState,
  mover: Piece,
  matched: Move,
  capturedAny: boolean,
  moveNumAtStart: number,
  isSimulation = false,
  skipMainHistory = false
): GameState {
  const currentTurn = next.turn;
  const enemy = oppositeColor(currentTurn);

  next.phase = 'PLAYING';
  next.pendingMobilization = null;
  next.droneRearStrikeColor = null;
  next.turn = enemy;
  if (currentTurn === 'b') {
    next.fullMoveNumber += 1;
    if (next.mode === 'fabian' && next.fabian) {
      next.fabian.scorchedTiles = next.fabian.scorchedTiles
        .map((t) => ({ ...t, turnsLeft: t.turnsLeft - 1 }))
        .filter((t) => t.turnsLeft > 0);
    }
  }

  if (next.mode === 'stand_battle') {
    tickStandTurnState(next, currentTurn);
  }

  if (next.mode === 'amnesia' && next.amnesia && !isSimulation) {
    tickAmnesiaTurn(next, currentTurn, mover.id);

    // "Де я?" Disorientation rewind: if an upcoming piece sits on an attacked square, 35% chance to drift back 2 steps
    const rewindCandidates: { r: number; c: number; oldSq: Square }[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = next.board[r][c];
        if (
          p &&
          p.color === enemy &&
          p.type !== 'k' &&
          !(p.neutralTurns && p.neutralTurns > 0) &&
          p.posHistory &&
          p.posHistory.length >= 2
        ) {
          const oldSq = p.posHistory[0];
          if (
            (oldSq.r !== r || oldSq.c !== c) &&
            !next.board[oldSq.r][oldSq.c] &&
            isSquareAttacked(next.board, { r, c }, currentTurn, next)
          ) {
            rewindCandidates.push({ r, c, oldSq });
          }
        }
      }
    }
    if (rewindCandidates.length > 0 && Math.random() < 0.35) {
      const pick = rewindCandidates[Math.floor(Math.random() * rewindCandidates.length)];
      const testBoard = cloneBoard(next.board);
      const drifting = testBoard[pick.r][pick.c]!;
      testBoard[pick.oldSq.r][pick.oldSq.c] = {
        ...drifting,
        posHistory: [pick.oldSq],
      };
      testBoard[pick.r][pick.c] = null;
      const enemyKingPos = findKing(testBoard, enemy);
      if (!enemyKingPos || !isSquareAttacked(testBoard, enemyKingPos, currentTurn, next)) {
        next.board = testBoard;
        next.history.push({
          notation: `↺ Де я? (${squareToAlgebraic({ r: pick.r, c: pick.c })}→${squareToAlgebraic(pick.oldSq)})`,
          color: enemy,
          from: { r: pick.r, c: pick.c },
          to: pick.oldSq,
          moveNumber: next.fullMoveNumber,
        });
      }
    }
  }

  const finalized = evaluateEndState(next);

  if (finalized.mode === 'amnesia' && finalized.amnesia && !isSimulation) {
    if (finalized.phase === 'PLAYING' && finalized.inCheck === enemy) {
      finalized.amnesia.kingDazed = Math.random() < 0.5 ? enemy : null;
    } else {
      finalized.amnesia.kingDazed = null;
    }
  }

  // Dictatorship: if it just became White's turn in Bunker mode and declared piece was lost/blocked (and not in check), turn burns!
  if (
    finalized.mode === 'dictatorship' &&
    finalized.phase === 'PLAYING' &&
    finalized.turn === 'w' &&
    finalized.dictatorship?.bunkerActive &&
    finalized.dictatorship.declaredPieceId &&
    finalized.inCheck !== 'w'
  ) {
    const pieceStillThere = findPieceById(finalized.board, finalized.dictatorship.declaredPieceId);
    const legalNow = getLegalMoves(finalized, 'w');
    if (!pieceStillThere || legalNow.length === 0) {
      finalized.history.push({
        notation: formatNotation(mover, matched, capturedAny, finalized.inCheck === enemy, false),
        color: currentTurn,
        from: matched.from,
        to: matched.to,
        moveNumber: moveNumAtStart,
      });
      finalized.history.push({
        notation: '⊘ Наказ бункера згорів',
        color: 'w',
        from: { r: 0, c: 0 },
        to: { r: 0, c: 0 },
        moveNumber: finalized.fullMoveNumber,
      });
      finalized.turn = 'b';
      finalized.dictatorship.declaredPieceId = null;
      return evaluateEndState(finalized);
    }
  }

  if (!skipMainHistory) {
    const isMate =
      finalized.result?.reason === 'checkmate' || finalized.result?.reason === 'blitzkrieg';
    const givesCheck = finalized.inCheck === enemy;

    finalized.history.push({
      notation: formatNotation(mover, matched, capturedAny, givesCheck, isMate),
      color: currentTurn,
      from: matched.from,
      to: matched.to,
      isMobilization: matched.isMobilization,
      moveNumber: moveNumAtStart,
    });
  }

  return finalized;
}

export function finishSubTurn(state: GameState): GameState {
  if (state.phase === 'MOBILIZATION') {
    return skipMobilization(state);
  }
  if (state.phase === 'BLITZ_SECOND' || state.phase === 'TANK_FOLLOWUP') {
    const next = cloneGameState(state);
    if (next.dictatorship) {
      next.dictatorship.blitzUsedPieceId = null;
      next.dictatorship.tankPieceId = null;
      if (next.dictatorship.bunkerActive) {
        next.phase = 'DECLARE_ORDER';
        return next;
      }
    }
    next.phase = 'PLAYING';
    next.turn = oppositeColor(next.turn);
    return evaluateEndState(next);
  }
  return state;
}

export function declareDictatorshipPiece(state: GameState, pieceId: string): GameState {
  if (state.mode !== 'dictatorship' || state.phase !== 'DECLARE_ORDER' || !state.dictatorship) {
    return state;
  }
  const sq = findPieceById(state.board, pieceId);
  if (!sq || state.board[sq.r][sq.c]?.color !== 'w') return state;
  if (state.board[sq.r][sq.c]?.type === 'p' && state.dictatorship.bishopsLost >= 2) return state;

  const next = cloneGameState(state);
  next.dictatorship!.declaredPieceId = pieceId;
  next.phase = 'PLAYING';
  next.turn = 'b';
  return evaluateEndState(next);
}

export function toggleFabianQueenSuppress(state: GameState, queenId: string): GameState {
  if (state.mode !== 'fabian' || !state.fabian) return state;
  const next = cloneGameState(state);
  const curr = next.fabian!.isolatedQueenAs[queenId] ?? 'b';
  next.fabian!.isolatedQueenAs[queenId] = curr === 'b' ? 'r' : 'b';
  return evaluateEndState(next);
}

export function skipMobilization(state: GameState): GameState {
  if (state.phase !== 'MOBILIZATION' || !state.pendingMobilization) return state;
  const currentTurn = state.pendingMobilization;
  const next = cloneGameState(state);
  next.phase = 'PLAYING';
  next.pendingMobilization = null;
  next.turn = oppositeColor(currentTurn);
  if (currentTurn === 'b') {
    next.fullMoveNumber += 1;
  }
  return evaluateEndState(next);
}

export function resignGame(state: GameState, resigningColor: Color): GameState {
  if (state.phase === 'GAME_OVER') return state;
  const next = cloneGameState(state);
  const winner = oppositeColor(resigningColor);
  next.phase = 'GAME_OVER';
  next.pendingMobilization = null;
  next.result = {
    winner,
    reason: 'resign',
    message:
      resigningColor === 'w'
        ? 'Білі здалися. Перемога чорних.'
        : 'Чорні здалися. Перемога білих.',
  };
  return next;
}

export function sanitizeStateForPlayer(
  state: GameState,
  viewerColor: Color | 'spectator'
): ClientGameState {
  const redactPiece = (p: Piece | null, r: number, c: number): ClientPiece | null => {
    if (!p) return null;
    if (
      state.mode === 'hidden_setup' &&
      state.phase !== 'GAME_OVER' &&
      !p.revealed &&
      p.color !== viewerColor
    ) {
      return {
        id: p.id,
        color: p.color,
        type: 'hidden',
        hasMoved: p.hasMoved,
        revealed: false,
      };
    }

    // Amnesia Fog of War: hide enemy pieces outside radius 2 (unless neutral or game over)
    if (
      state.mode === 'amnesia' &&
      state.phase !== 'GAME_OVER' &&
      viewerColor !== 'spectator' &&
      p.color !== viewerColor &&
      !(p.neutralTurns && p.neutralTurns > 0) &&
      !isVisibleInAmnesia(state.board, viewerColor, r, c)
    ) {
      return null;
    }

    const { posHistory: _posHist, ...rest } = p;
    const copy: ClientPiece = { ...rest };

    if (
      state.mode === 'amnesia' &&
      p.color === viewerColor &&
      p.type !== 'k' &&
      !(p.neutralTurns && p.neutralTurns > 0)
    ) {
      copy.isPanicked = countAdjacentAllies(state.board, r, c, p.color) >= 3;
    }

    // Redact D4C secret clone identity from opponent until game over
    if (state.mode === 'stand_battle' && state.phase !== 'GAME_OVER' && p.color !== viewerColor) {
      delete copy.isClone;
    }
    return copy;
  };

  let sanitizedStand: ClientGameState['standBattle'] = undefined;
  if (state.standBattle) {
    const sanitizeSide = (side: Color) => {
      const s = state.standBattle![side];
      const isOwner = viewerColor === side || state.phase === 'GAME_OVER';
      return {
        standId:
          state.phase === 'STAND_SELECT' && !isOwner ? null : s.standId,
        ready: s.ready,
        cooldown: s.cooldown,
        requiem: s.requiem,
        timeStopCharges: s.timeStopCharges,
        epitaphActive: s.epitaphActive,
        epitaphBannedPieceId: s.epitaphBannedPieceId,
        bombSquares: isOwner ? s.bombSquares : [],
        bombCount: s.bombSquares.length,
        trueKingId: isOwner ? s.trueKingId : null,
      };
    };
    sanitizedStand = {
      w: sanitizeSide('w'),
      b: sanitizeSide('b'),
      arrowSquare: state.standBattle.arrowSquare,
    };
  }

  let sanitizedAmnesia: ClientGameState['amnesia'] = undefined;
  if (state.amnesia) {
    const { prevSnapshotJson, ...amnesiaRest } = state.amnesia;
    sanitizedAmnesia = {
      ...amnesiaRest,
      canUndo: Boolean(prevSnapshotJson),
    };
  }

  const { amnesia: _amnesia, ...stateWithoutAmnesia } = state;

  return {
    ...stateWithoutAmnesia,
    board: state.board.map((row, r) => row.map((p, c) => redactPiece(p, r, c))),
    captured: {
      w: state.captured.w.map(({ posHistory: _ph, ...p }) => ({ ...p })),
      b: state.captured.b.map(({ posHistory: _ph, ...p }) => ({ ...p })),
    },
    standBattle: sanitizedStand,
    amnesia: sanitizedAmnesia,
  };
}

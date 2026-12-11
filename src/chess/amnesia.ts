import {
  type Color,
  type GameState,
  type Piece,
  type PieceType,
  type Square,
  oppositeColor,
} from './types.ts';

export function createInitialAmnesiaState(): GameState {
  const board: (Piece | null)[][] = Array.from({ length: 8 }, () =>
    Array<Piece | null>(8).fill(null)
  );
  const back: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];

  for (let c = 0; c < 8; c++) {
    board[0][c] = {
      id: `b-0-${c}-${back[c]}`,
      color: 'b',
      type: back[c],
      hasMoved: false,
      revealed: true,
      idleTurns: 0,
      posHistory: [{ r: 0, c }],
    };
    board[1][c] = {
      id: `b-1-${c}-p`,
      color: 'b',
      type: 'p',
      hasMoved: false,
      revealed: true,
      idleTurns: 0,
      posHistory: [{ r: 1, c }],
    };
    board[6][c] = {
      id: `w-6-${c}-p`,
      color: 'w',
      type: 'p',
      hasMoved: false,
      revealed: true,
      idleTurns: 0,
      posHistory: [{ r: 6, c }],
    };
    board[7][c] = {
      id: `w-7-${c}-${back[c]}`,
      color: 'w',
      type: back[c],
      hasMoved: false,
      revealed: true,
      idleTurns: 0,
      posHistory: [{ r: 7, c }],
    };
  }

  return {
    mode: 'amnesia',
    phase: 'PLAYING',
    board,
    turn: 'w',
    enPassantTarget: null,
    halfMoveClock: 0,
    fullMoveNumber: 1,
    pendingMobilization: null,
    setupReady: { w: true, b: true },
    history: [],
    captured: { w: [], b: [] },
    lastMove: null,
    inCheck: null,
    result: null,
    amnesia: {
      forgottenOrderUsed: { w: false, b: false },
      pawnSwapCooldown: { w: 0, b: 0 },
      kingDazed: null,
      visitedSquares: {},
    },
  };
}

export function countAdjacentAllies(
  board: (Piece | null)[][],
  r: number,
  c: number,
  color: Color
): number {
  let count = 0;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = r + dr;
      const nc = c + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr][nc];
        if (p && p.color === color && !(p.neutralTurns && p.neutralTurns > 0)) {
          count++;
        }
      }
    }
  }
  return count;
}

const AMNESIA_CONFUSION_MAP: Record<PieceType, PieceType> = {
  q: 'p',
  r: 'p',
  n: 'b',
  b: 'n',
  p: 'n',
  k: 'k',
};

export function findOwnKingPos(board: (Piece | null)[][], color: Color): Square | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'k') return { r, c };
    }
  }
  return null;
}

export function tickAmnesiaTurn(state: GameState, finishedColor: Color, movedPieceId: string) {
  if (state.mode !== 'amnesia' || !state.amnesia) return;

  const myKing = findOwnKingPos(state.board, finishedColor);
  const nextTurn = oppositeColor(finishedColor);

  // Cooldown tick
  if (state.amnesia.pawnSwapCooldown[finishedColor] > 0) {
    state.amnesia.pawnSwapCooldown[finishedColor] -= 1;
  }

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (!p) continue;

      // Neutral turns tick
      if (p.neutralTurns && p.neutralTurns > 0) {
        p.neutralTurns -= 1;
        if (p.neutralTurns === 0) delete p.neutralTurns;
      }

      if (p.color === finishedColor && p.type !== 'k') {
        const nearKing =
          myKing !== null &&
          Math.max(Math.abs(myKing.r - r), Math.abs(myKing.c - c)) <= 1;

        if (p.id === movedPieceId || nearKing) {
          p.idleTurns = 0;
          delete p.amnesiaType;
        } else {
          p.idleTurns = (p.idleTurns ?? 0) + 1;
          if (p.idleTurns >= 3 && !p.amnesiaType) {
            p.amnesiaType = AMNESIA_CONFUSION_MAP[p.type];
          }
        }
      }
    }
  }

  // Every 5 full moves (when Black finishes turn), 1 random non-King piece forgets its side!
  if (finishedColor === 'b' && state.fullMoveNumber % 5 === 0) {
    const candidates: Square[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = state.board[r][c];
        if (p && p.type !== 'k' && !(p.neutralTurns && p.neutralTurns > 0)) {
          candidates.push({ r, c });
        }
      }
    }
    if (candidates.length > 0) {
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      const chosen = state.board[pick.r][pick.c]!;
      chosen.neutralTurns = 2;
      state.history.push({
        notation: `✦ Плутанина (${String.fromCharCode(97 + pick.c)}${8 - pick.r})`,
        color: nextTurn,
        from: pick,
        to: pick,
        moveNumber: state.fullMoveNumber,
      });
    }
  }
}

export function isVisibleInAmnesia(
  board: (Piece | null)[][],
  viewerColor: Color | 'spectator',
  r: number,
  c: number
): boolean {
  if (viewerColor === 'spectator') return true;
  for (let pr = 0; pr < 8; pr++) {
    for (let pc = 0; pc < 8; pc++) {
      const p = board[pr][pc];
      if (p && p.color === viewerColor && !(p.neutralTurns && p.neutralTurns > 0)) {
        if (Math.max(Math.abs(pr - r), Math.abs(pc - c)) <= 2) {
          return true;
        }
      }
    }
  }
  return false;
}

export function performAmnesiaAction(
  state: GameState,
  color: Color,
  action: { kind: 'forgotten_order' } | { kind: 'swap_pawns' }
): GameState {
  if (state.mode !== 'amnesia' || !state.amnesia || state.phase !== 'PLAYING') return state;
  if (state.turn !== color) return state;

  if (action.kind === 'forgotten_order') {
    if (state.amnesia.forgottenOrderUsed[color] || !state.amnesia.prevSnapshotJson) {
      return state;
    }
    const restored: GameState = JSON.parse(state.amnesia.prevSnapshotJson);
    if (!restored.amnesia) return state;
    restored.amnesia.forgottenOrderUsed[color] = true;
    // Preserve opponent's usage flag too so it stays accurate
    restored.amnesia.forgottenOrderUsed[oppositeColor(color)] =
      state.amnesia.forgottenOrderUsed[oppositeColor(color)];
    restored.amnesia.prevSnapshotJson = undefined;
    restored.turn = color;
    restored.history.push({
      notation: '♔ Забутий наказ (відкат)!',
      color,
      from: { r: 0, c: 0 },
      to: { r: 0, c: 0 },
      moveNumber: restored.fullMoveNumber,
    });
    return restored;
  }

  if (action.kind === 'swap_pawns') {
    if (state.amnesia.pawnSwapCooldown[color] > 0) return state;
    const enemy = oppositeColor(color);
    const enemyPawns: Square[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = state.board[r][c];
        if (p && p.color === enemy && p.type === 'p' && !(p.neutralTurns && p.neutralTurns > 0)) {
          enemyPawns.push({ r, c });
        }
      }
    }
    if (enemyPawns.length < 2) return state;

    const next: GameState = JSON.parse(JSON.stringify(state));
    const idx1 = Math.floor(Math.random() * enemyPawns.length);
    let idx2 = Math.floor(Math.random() * enemyPawns.length);
    while (idx2 === idx1) {
      idx2 = Math.floor(Math.random() * enemyPawns.length);
    }
    const sq1 = enemyPawns[idx1];
    const sq2 = enemyPawns[idx2];
    const tmp = next.board[sq1.r][sq1.c];
    next.board[sq1.r][sq1.c] = next.board[sq2.r][sq2.c];
    next.board[sq2.r][sq2.c] = tmp;
    next.amnesia!.pawnSwapCooldown[color] = 4;
    next.history.push({
      notation: '⇄ Блукання пішаків',
      color,
      from: sq1,
      to: sq2,
      moveNumber: next.fullMoveNumber,
    });
    return next;
  }

  return state;
}

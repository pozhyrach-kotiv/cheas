import {
  type Color,
  type GameState,
  type Move,
  type Piece,
  type PieceType,
  type Square,
  type StandId,
  oppositeColor,
} from './types.ts';

export function createInitialStandBattleState(
  standW: StandId | null = null,
  standB: StandId | null = null
): GameState {
  const board: (Piece | null)[][] = Array.from({ length: 8 }, () =>
    Array<Piece | null>(8).fill(null)
  );

  // White: King e1(7,4), Stand d1(7,3), Bishop c1(7,2), Knight f1(7,5), Pawns d2(6,3), e2(6,4)
  board[7][4] = { id: 'w-king-main', color: 'w', type: 'k', hasMoved: false, revealed: true };
  board[7][3] = { id: 'w-stand', color: 'w', type: 'q', hasMoved: false, revealed: true, isStand: true };
  board[7][2] = { id: 'w-ally-b', color: 'w', type: 'b', hasMoved: false, revealed: true };
  board[7][5] = { id: 'w-ally-n', color: 'w', type: 'n', hasMoved: false, revealed: true };
  board[6][3] = { id: 'w-pawn-d', color: 'w', type: 'p', hasMoved: false, revealed: true };
  board[6][4] = { id: 'w-pawn-e', color: 'w', type: 'p', hasMoved: false, revealed: true };

  // Black: King d8(0,3), Stand e8(0,4), Bishop c8(0,2), Knight f8(0,5), Pawns d7(1,3), e7(1,4)
  board[0][3] = { id: 'b-king-main', color: 'b', type: 'k', hasMoved: false, revealed: true };
  board[0][4] = { id: 'b-stand', color: 'b', type: 'q', hasMoved: false, revealed: true, isStand: true };
  board[0][2] = { id: 'b-ally-b', color: 'b', type: 'b', hasMoved: false, revealed: true };
  board[0][5] = { id: 'b-ally-n', color: 'b', type: 'n', hasMoved: false, revealed: true };
  board[1][3] = { id: 'b-pawn-d', color: 'b', type: 'p', hasMoved: false, revealed: true };
  board[1][4] = { id: 'b-pawn-e', color: 'b', type: 'p', hasMoved: false, revealed: true };

  const bothReady = standW !== null && standB !== null;

  const state: GameState = {
    mode: 'stand_battle',
    phase: bothReady ? 'PLAYING' : 'STAND_SELECT',
    board,
    turn: 'w',
    enPassantTarget: null,
    halfMoveClock: 0,
    fullMoveNumber: 1,
    pendingMobilization: null,
    setupReady: { w: standW !== null, b: standB !== null },
    history: [],
    captured: { w: [], b: [] },
    lastMove: null,
    inCheck: null,
    result: null,
    standBattle: {
      w: {
        standId: standW,
        ready: standW !== null,
        cooldown: 0,
        requiem: false,
        timeStopCharges: 0,
        epitaphActive: false,
        epitaphBannedPieceId: null,
        bombSquares: [],
        trueKingId: standW === 'd4c' ? 'w-king-main' : null,
      },
      b: {
        standId: standB,
        ready: standB !== null,
        cooldown: 0,
        requiem: false,
        timeStopCharges: 0,
        epitaphActive: false,
        epitaphBannedPieceId: null,
        bombSquares: [],
        trueKingId: standB === 'd4c' ? 'b-king-main' : null,
      },
      arrowSquare: null,
    },
  };

  if (standW === 'd4c') spawnD4CClone(state, 'w');
  if (standB === 'd4c') spawnD4CClone(state, 'b');

  return state;
}

export function spawnD4CClone(state: GameState, color: Color): boolean {
  const candidates: Square[] =
    color === 'w'
      ? [{ r: 7, c: 1 }, { r: 7, c: 6 }, { r: 6, c: 2 }, { r: 6, c: 5 }]
      : [{ r: 0, c: 6 }, { r: 0, c: 1 }, { r: 1, c: 2 }, { r: 1, c: 5 }];

  for (const sq of candidates) {
    if (!state.board[sq.r][sq.c]) {
      state.board[sq.r][sq.c] = {
        id: `${color}-king-clone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        color,
        type: 'k',
        hasMoved: false,
        revealed: true,
        isClone: true,
      };
      return true;
    }
  }
  return false;
}

export function selectPlayerStand(
  state: GameState,
  color: Color,
  standId: StandId,
  cloneSquareChoice?: 'main' | 'clone'
): GameState {
  if (state.mode !== 'stand_battle' || state.phase !== 'STAND_SELECT' || !state.standBattle) {
    return state;
  }
  const next: GameState = JSON.parse(JSON.stringify(state));
  const sb = next.standBattle!;
  sb[color].standId = standId;
  sb[color].ready = true;
  next.setupReady[color] = true;

  // Remove any previous clone for this color
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = next.board[r][c];
      if (p && p.color === color && p.isClone) {
        next.board[r][c] = null;
      }
    }
  }

  if (standId === 'd4c') {
    spawnD4CClone(next, color);
    // Find both kings and set trueKingId
    const kings: Piece[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = next.board[r][c];
        if (p && p.color === color && p.type === 'k') kings.push(p);
      }
    }
    if (kings.length >= 2) {
      const pickCloneAsReal = cloneSquareChoice === 'clone';
      const trueKing = pickCloneAsReal ? kings[1] : kings[0];
      const fakeKing = pickCloneAsReal ? kings[0] : kings[1];
      trueKing.isClone = false;
      fakeKing.isClone = true;
      sb[color].trueKingId = trueKing.id;
    } else if (kings.length === 1) {
      sb[color].trueKingId = kings[0].id;
    }
  }

  if (sb.w.ready && sb.b.ready) {
    next.phase = 'PLAYING';
  }
  return next;
}

export function pullStandTowardsKing(board: (Piece | null)[][], color: Color) {
  let kingPos: Square | null = null;
  let standPos: Square | null = null;

  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (!p || p.color !== color) continue;
      if (p.type === 'k' && !p.isClone) kingPos = { r, c };
      if (p.isStand) standPos = { r, c };
    }
  }

  if (!kingPos) {
    // Fallback to any king
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p && p.color === color && p.type === 'k') kingPos = { r, c };
      }
    }
  }

  if (!kingPos || !standPos) return;
  const dist = Math.max(Math.abs(kingPos.r - standPos.r), Math.abs(kingPos.c - standPos.c));
  if (dist <= 3) return;

  // Find closest empty square within radius 3 of King
  let bestSq: Square | null = null;
  let bestScore = Infinity;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] !== null) continue;
      const dKing = Math.max(Math.abs(kingPos.r - r), Math.abs(kingPos.c - c));
      if (dKing > 3 || dKing === 0) continue;
      const dStand = Math.abs(standPos.r - r) + Math.abs(standPos.c - c);
      const score = dStand * 10 + dKing;
      if (score < bestScore) {
        bestScore = score;
        bestSq = { r, c };
      }
    }
  }

  if (bestSq) {
    board[bestSq.r][bestSq.c] = board[standPos.r][standPos.c];
    board[standPos.r][standPos.c] = null;
  }
}

export function findStandSquare(board: (Piece | null)[][], color: Color): Square | null {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.color === color && p.isStand) return { r, c };
    }
  }
  return null;
}

export function performStandAbility(
  state: GameState,
  color: Color,
  ability:
    | { kind: 'za_warudo' }
    | { kind: 'epitaph' }
    | { kind: 'arm_bomb'; square: Square }
    | { kind: 'detonate' }
    | { kind: 'gold_transform'; square: Square; toType: 'n' | 'b' }
    | { kind: 'gold_revive'; pieceId: string }
    | { kind: 'd4c_clone' }
    | { kind: 'teleport_king'; to: Square }
): GameState {
  if (state.mode !== 'stand_battle' || !state.standBattle) return state;
  if (state.phase === 'GAME_OVER' || state.phase === 'STAND_SELECT') return state;
  if (state.turn !== color) return state;

  const next: GameState = JSON.parse(JSON.stringify(state));
  const sb = next.standBattle!;
  const ps = sb[color];
  const reqFactor = ps.requiem ? 0.5 : 1;
  const cd = (base: number) => Math.max(1, Math.floor(base * reqFactor));

  if (ability.kind === 'za_warudo') {
    if (ps.standId !== 'star_platinum' || ps.cooldown > 0) return state;
    ps.timeStopCharges = 1; // Next move won't flip turn!
    ps.cooldown = cd(5);
    next.history.push({
      notation: '★ Za Warudo!',
      color,
      from: { r: 0, c: 0 },
      to: { r: 0, c: 0 },
      moveNumber: next.fullMoveNumber,
    });
    return next;
  }

  if (ability.kind === 'epitaph') {
    if (ps.standId !== 'king_crimson' || ps.cooldown > 0) return state;
    ps.epitaphActive = true;
    ps.cooldown = cd(4);
    next.history.push({
      notation: '★ Епітафія!',
      color,
      from: { r: 0, c: 0 },
      to: { r: 0, c: 0 },
      moveNumber: next.fullMoveNumber,
    });
    return next;
  }

  if (ability.kind === 'teleport_king') {
    if (ps.standId !== 'king_crimson') return state;
    const { to } = ability;
    if (to.r < 0 || to.r > 7 || to.c < 0 || to.c > 7) return state;
    if (next.board[to.r][to.c] !== null) return state;
    let kingSq: Square | null = null;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = next.board[r][c];
        if (p && p.color === color && p.type === 'k') kingSq = { r, c };
      }
    }
    if (!kingSq) return state;
    const dist = Math.max(Math.abs(kingSq.r - to.r), Math.abs(kingSq.c - to.c));
    if (dist === 0 || dist > 2) return state;
    next.board[to.r][to.c] = next.board[kingSq.r][kingSq.c];
    next.board[kingSq.r][kingSq.c] = null;
    pullStandTowardsKing(next.board, color);
    next.lastMove = { from: kingSq, to };
    return next;
  }

  if (ability.kind === 'arm_bomb') {
    if (ps.standId !== 'killer_queen' || ps.cooldown > 0) return state;
    const standSq = findStandSquare(next.board, color);
    if (!standSq) return state;
    const { square } = ability;
    const dist = Math.max(Math.abs(standSq.r - square.r), Math.abs(standSq.c - square.c));
    if (dist > 1) return state;
    const targetPiece = next.board[square.r][square.c];
    if (targetPiece && targetPiece.color !== color) return state;
    const exists = ps.bombSquares.some((b) => b.r === square.r && b.c === square.c);
    if (!exists) {
      ps.bombSquares.push({ r: square.r, c: square.c });
      ps.cooldown = cd(2);
    }
    return next;
  }

  if (ability.kind === 'detonate') {
    if (ps.standId !== 'killer_queen' || ps.bombSquares.length === 0) return state;
    const enemy = oppositeColor(color);
    let detonated = false;
    let kingBlown = false;
    let cloneBlown = false;
    const remainingBombs: Square[] = [];

    // Count enemy kings before detonation to properly handle D4C clones
    let enemyKingCount = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = next.board[r][c];
        if (p && p.color === enemy && p.type === 'k') enemyKingCount++;
      }
    }

    for (const bSq of ps.bombSquares) {
      const occupant = next.board[bSq.r][bSq.c];
      if (occupant && occupant.color === enemy && !occupant.isStand) {
        if (occupant.type === 'k') {
          if (occupant.isClone && enemyKingCount > 1) {
            next.board[bSq.r][bSq.c] = null;
            next.captured[color].push(occupant);
            enemyKingCount--;
            cloneBlown = true;
            detonated = true;
          } else {
            next.board[bSq.r][bSq.c] = null;
            next.captured[color].push(occupant);
            kingBlown = true;
            detonated = true;
          }
        } else {
          next.board[bSq.r][bSq.c] = null;
          next.captured[color].push(occupant);
          detonated = true;
        }
      } else {
        remainingBombs.push(bSq);
      }
    }
    if (!detonated) return state;
    ps.bombSquares = remainingBombs;
    next.history.push({
      notation: kingBlown
        ? '★ Killer Queen: Вибух Короля!'
        : cloneBlown
        ? '★ Killer Queen: Клон підірвано!'
        : '★ Killer Queen: Вибух!',
      color,
      from: { r: 0, c: 0 },
      to: { r: 0, c: 0 },
      moveNumber: next.fullMoveNumber,
    });

    if (kingBlown) {
      next.phase = 'GAME_OVER';
      next.inCheck = null;
      next.result = {
        winner: color,
        reason: 'king_captured',
        message:
          color === 'w'
            ? 'Killer Queen підірвав ворожого Короля! Перемога білих.'
            : 'Killer Queen підірвав ворожого Короля! Перемога чорних.',
      };
    }
    return next;
  }

  if (ability.kind === 'gold_transform') {
    if (ps.standId !== 'gold_experience' || ps.cooldown > 0) return state;
    const p = next.board[ability.square.r]?.[ability.square.c];
    if (!p || p.color !== color || p.type !== 'p') return state;
    p.originalType = 'p';
    p.type = ability.toType;
    p.transformedTurns = 2;
    ps.cooldown = cd(3);
    next.history.push({
      notation: `★ Життя (${ability.toType === 'n' ? 'К' : 'С'})`,
      color,
      from: ability.square,
      to: ability.square,
      moveNumber: next.fullMoveNumber,
    });
    return next;
  }

  if (ability.kind === 'gold_revive') {
    if (ps.standId !== 'gold_experience' || ps.cooldown > 0) return state;
    const enemy = oppositeColor(color);
    const idx = next.captured[enemy].findIndex(
      (p) => p.id === ability.pieceId && (p.type === 'n' || p.type === 'b')
    );
    if (idx === -1) return state;
    const revived = next.captured[enemy][idx];
    const homeRow = color === 'w' ? 7 : 0;
    const targetCol = revived.type === 'b' ? 2 : 5;
    const fallbackCols = [targetCol, 1, 6, 0, 7];
    let placedSq: Square | null = null;
    for (const c of fallbackCols) {
      if (!next.board[homeRow][c]) {
        placedSq = { r: homeRow, c };
        break;
      }
    }
    if (!placedSq) return state;
    next.captured[enemy].splice(idx, 1);
    next.board[placedSq.r][placedSq.c] = { ...revived };
    ps.cooldown = cd(3);
    next.history.push({
      notation: `★ Відродження (${revived.type === 'n' ? 'К' : 'С'})`,
      color,
      from: placedSq,
      to: placedSq,
      moveNumber: next.fullMoveNumber,
    });
    return next;
  }

  if (ability.kind === 'd4c_clone') {
    if (ps.standId !== 'd4c' || ps.cooldown > 0) return state;
    let hasClone = false;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = next.board[r][c];
        if (p && p.color === color && p.type === 'k' && p.isClone) hasClone = true;
      }
    }
    if (hasClone) return state;
    if (spawnD4CClone(next, color)) {
      ps.cooldown = cd(4);
      next.history.push({
        notation: '★ D4C: Клон!',
        color,
        from: { r: 0, c: 0 },
        to: { r: 0, c: 0 },
        moveNumber: next.fullMoveNumber,
      });
    }
    return next;
  }

  return state;
}

export function tickStandTurnState(state: GameState, finishedColor: Color) {
  const sb = state.standBattle;
  if (!sb) return;

  const ps = sb[finishedColor];
  if (ps.cooldown > 0) ps.cooldown -= 1;

  // Tick Gold Experience transformed pawns
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = state.board[r][c];
      if (p && p.color === finishedColor && p.transformedTurns && p.transformedTurns > 0) {
        p.transformedTurns -= 1;
        if (p.transformedTurns === 0 && p.originalType) {
          p.type = p.originalType;
          delete p.originalType;
          delete p.transformedTurns;
        }
      }
    }
  }

  // Spawn Stand Arrow on Move 20 if not yet Requiem
  if (
    state.fullMoveNumber >= 20 &&
    !sb.w.requiem &&
    !sb.b.requiem &&
    sb.arrowSquare === null
  ) {
    const candidates: Square[] = [
      { r: 4, c: 3 }, // d4
      { r: 3, c: 4 }, // e5
      { r: 4, c: 4 }, // e4
      { r: 3, c: 3 }, // d5
    ];
    for (const sq of candidates) {
      if (!state.board[sq.r][sq.c]) {
        sb.arrowSquare = sq;
        break;
      }
    }
  }
}

export function checkArrowPickup(state: GameState, color: Color, sq: Square) {
  const sb = state.standBattle;
  if (!sb || !sb.arrowSquare) return;
  if (sb.arrowSquare.r === sq.r && sb.arrowSquare.c === sq.c) {
    const p = state.board[sq.r][sq.c];
    if (p && p.color === color && (p.type === 'k' || p.isStand)) {
      sb[color].requiem = true;
      sb[color].cooldown = Math.floor(sb[color].cooldown / 2);
      sb.arrowSquare = null;
      state.history.push({
        notation: '★ REQUIEM!',
        color,
        from: sq,
        to: sq,
        moveNumber: state.fullMoveNumber,
      });
    }
  }
}

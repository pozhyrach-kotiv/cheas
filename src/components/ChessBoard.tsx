import React, { useEffect, useMemo, useState } from 'react';
import { Bomb, Brain, Crosshair, Crown, EyeOff, Flame, Sparkles, Star } from 'lucide-react';
import { chebyshev } from '../chess/engine.ts';
import {
  ClientGameState,
  Color,
  Move,
  PIECE_NAMES_UK,
  PieceType,
  Square,
} from '../chess/types.ts';
import { ChessPiece } from './ChessPiece.tsx';

export type BoardPickMode =
  | 'arm_bomb'
  | 'gold_transform'
  | 'teleport_king'
  | null;

interface ChessBoardProps {
  state: ClientGameState;
  playerSide: Color | 'both' | 'spectator';
  flipped: boolean;
  legalMoves: Move[];
  canInteract: boolean;
  boardPickMode?: BoardPickMode;
  onBoardPickSquare?: (sq: Square) => void;
  onDeclarePiece?: (pieceId: string) => void;
  onMove: (move: Move) => void;
  onSetupSwap?: (from: Square, to: Square) => void;
}

export const ChessBoard: React.FC<ChessBoardProps> = ({
  state,
  playerSide,
  flipped,
  legalMoves,
  canInteract,
  boardPickMode = null,
  onBoardPickSquare,
  onDeclarePiece,
  onMove,
  onSetupSwap,
}) => {
  const [selected, setSelected] = useState<Square | null>(null);
  const [pendingPromo, setPendingPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [flickerMap, setFlickerMap] = useState<Record<string, PieceType>>({});

  useEffect(() => {
    setSelected(null);
    setPendingPromo(null);
  }, [state.turn, state.phase, state.mode]);

  useEffect(() => {
    if (state.mode !== 'amnesia' || state.phase !== 'PLAYING') {
      setFlickerMap({});
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    let timeoutId: number | null = null;
    const pool: PieceType[] = ['p', 'n', 'b', 'r', 'q'];
    const intervalId = window.setInterval(() => {
      const candidates: { id: string; type: PieceType }[] = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = state.board[r][c];
          if (p && p.type !== 'hidden' && p.type !== 'k') {
            candidates.push({ id: p.id, type: p.type });
          }
        }
      }
      if (candidates.length === 0) return;
      const pick = candidates[Math.floor(Math.random() * candidates.length)];
      const others = pool.filter((t) => t !== pick.type);
      const fake = others[Math.floor(Math.random() * others.length)];
      setFlickerMap({ [pick.id]: fake });
      timeoutId = window.setTimeout(() => setFlickerMap({}), 600);
    }, 1900);

    return () => {
      window.clearInterval(intervalId);
      if (timeoutId !== null) window.clearTimeout(timeoutId);
    };
  }, [state.board, state.mode, state.phase]);

  const rowOrder = useMemo(
    () => (flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7]),
    [flipped]
  );
  const colOrder = useMemo(
    () => (flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7]),
    [flipped]
  );

  const activeKingPos = useMemo(() => {
    if (state.mode !== 'iron_hand' && state.mode !== 'stand_battle') return null;
    const targetColor = state.phase === 'MOBILIZATION' ? state.pendingMobilization : state.turn;
    if (!targetColor) return null;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = state.board[r][c];
        if (p && p.color === targetColor && p.type === 'k' && !p.isClone) {
          return { r, c };
        }
      }
    }
    return null;
  }, [state.board, state.mode, state.phase, state.pendingMobilization, state.turn]);

  const movesFromSelected = useMemo(() => {
    if (!selected) return [];
    return legalMoves.filter((m) => m.from.r === selected.r && m.from.c === selected.c);
  }, [legalMoves, selected]);

  const mobilizationSourceSet = useMemo(() => {
    const s = new Set<string>();
    if (state.phase !== 'MOBILIZATION') return s;
    for (const m of legalMoves) {
      s.add(`${m.from.r}-${m.from.c}`);
    }
    return s;
  }, [legalMoves, state.phase]);

  const setupColor: Color | null = useMemo(() => {
    if (state.phase !== 'SETUP') return null;
    if (playerSide === 'w' || playerSide === 'b') return playerSide;
    if (playerSide === 'both') {
      return !state.setupReady.w ? 'w' : !state.setupReady.b ? 'b' : null;
    }
    return null;
  }, [playerSide, state.phase, state.setupReady]);

  const scorchedMap = useMemo(() => {
    const m = new Map<string, number>();
    if (state.mode === 'fabian' && state.fabian) {
      for (const t of state.fabian.scorchedTiles) {
        if (t.turnsLeft > 0) m.set(`${t.r}-${t.c}`, t.turnsLeft);
      }
    }
    return m;
  }, [state.fabian, state.mode]);

  const visibleBombsSet = useMemo(() => {
    const s = new Set<string>();
    if (state.mode === 'stand_battle' && state.standBattle) {
      for (const side of ['w', 'b'] as Color[]) {
        if (playerSide === side || playerSide === 'both' || state.phase === 'GAME_OVER') {
          for (const b of state.standBattle[side].bombSquares) {
            s.add(`${b.r}-${b.c}`);
          }
        }
      }
    }
    return s;
  }, [playerSide, state.mode, state.phase, state.standBattle]);

  const amnesiaVisibleSet = useMemo(() => {
    const s = new Set<string>();
    if (state.mode !== 'amnesia' || state.phase === 'GAME_OVER' || playerSide === 'spectator') {
      return s;
    }
    const viewer: Color = playerSide === 'both' ? state.turn : playerSide;
    const sources: Square[] = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = state.board[r][c];
        if (p && p.color === viewer && !(p.neutralTurns && p.neutralTurns > 0)) {
          sources.push({ r, c });
        }
      }
    }
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (sources.some((src) => chebyshev(src, { r, c }) <= 2)) {
          s.add(`${r}-${c}`);
        }
      }
    }
    return s;
  }, [playerSide, state.board, state.mode, state.phase, state.turn]);

  const handleSquareClick = (r: number, c: number) => {
    if (!canInteract || pendingPromo) return;

    // Stand Battle interactive ability target picking
    if (boardPickMode && onBoardPickSquare) {
      onBoardPickSquare({ r, c });
      return;
    }

    // Dictatorship Bunker DECLARE_ORDER: click any living White piece
    if (state.phase === 'DECLARE_ORDER' && onDeclarePiece) {
      const p = state.board[r][c];
      if (p && p.color === 'w') {
        if (p.type === 'p' && (state.dictatorship?.bishopsLost ?? 0) >= 2) return;
        onDeclarePiece(p.id);
      }
      return;
    }

    // Drone Warfare Shahed REAR_STRIKE: click directly on highlighted enemy target
    if (state.phase === 'REAR_STRIKE') {
      const strikeMove = legalMoves.find((m) => m.to.r === r && m.to.c === c);
      if (strikeMove) {
        onMove(strikeMove);
        setSelected(null);
      }
      return;
    }

    // Hidden Setup piece swapping
    if (state.phase === 'SETUP' && setupColor && onSetupSwap) {
      const isHome = setupColor === 'w' ? r >= 6 : r <= 1;
      if (!isHome) {
        setSelected(null);
        return;
      }
      if (!selected) {
        setSelected({ r, c });
        return;
      }
      if (selected.r === r && selected.c === c) {
        setSelected(null);
        return;
      }
      onSetupSwap(selected, { r, c });
      setSelected(null);
      return;
    }

    // Execute legal move from selected piece
    const matchingMoves = movesFromSelected.filter((m) => m.to.r === r && m.to.c === c);
    if (matchingMoves.length > 0) {
      if (matchingMoves.some((m) => m.promotion)) {
        setPendingPromo({ from: selected!, to: { r, c } });
        return;
      }
      onMove(matchingMoves[0]);
      setSelected(null);
      return;
    }

    const clickedPiece = state.board[r][c];
    const activeColor =
      state.mode === 'realtime_cd'
        ? clickedPiece?.color ?? null
        : state.phase === 'MOBILIZATION'
        ? state.pendingMobilization
        : state.turn;

    const canSelectPiece =
      clickedPiece &&
      activeColor !== null &&
      clickedPiece.color === activeColor &&
      (playerSide === 'both' || playerSide === activeColor);

    if (canSelectPiece) {
      if (selected && selected.r === r && selected.c === c) {
        setSelected(null);
      } else {
        setSelected({ r, c });
      }
    } else {
      setSelected(null);
    }
  };

  const files = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];

  return (
    <div className="relative w-full max-w-[min(72vh,640px)] mx-auto select-none">
      <div className="p-2 sm:p-3 rounded-xl bg-[#1C232D] border border-white/10 shadow-2xl">
        <div className="relative grid grid-cols-8 aspect-square w-full overflow-hidden rounded-lg border border-black/40">
          {rowOrder.map((r, visualRowIdx) =>
            colOrder.map((c, visualColIdx) => {
              const isLight = (r + c) % 2 === 0;
              const piece = state.board[r][c];
              const isSelected = selected?.r === r && selected?.c === c;
              const isLastMove =
                (state.lastMove?.from.r === r && state.lastMove?.from.c === c) ||
                (state.lastMove?.to.r === r && state.lastMove?.to.c === c);

              const targetMove = movesFromSelected.find((m) => m.to.r === r && m.to.c === c);
              const rearStrikeTarget =
                state.phase === 'REAR_STRIKE'
                  ? legalMoves.find((m) => m.to.r === r && m.to.c === c)
                  : undefined;

              const isLegalTarget = Boolean(targetMove) || Boolean(rearStrikeTarget);
              const isRemoteStrike = Boolean(
                targetMove?.isRangedStrike || targetMove?.isAAStrike || rearStrikeTarget
              );
              const isCaptureTarget =
                isLegalTarget &&
                (Boolean(piece) || Boolean(targetMove?.isEnPassant)) &&
                !isRemoteStrike;

              const isKingInCheck =
                piece && piece.type === 'k' && state.inCheck === piece.color;

              const isIronCommandZone =
                state.mode === 'iron_hand' &&
                state.phase !== 'GAME_OVER' &&
                activeKingPos !== null &&
                chebyshev(activeKingPos, { r, c }) <= 2;

              const isStandLeashZone =
                state.mode === 'stand_battle' &&
                state.phase !== 'GAME_OVER' &&
                state.phase !== 'STAND_SELECT' &&
                activeKingPos !== null &&
                !state.standBattle?.[state.turn]?.requiem &&
                chebyshev(activeKingPos, { r, c }) <= 3;

              const isMobilizablePawn =
                state.phase === 'MOBILIZATION' && mobilizationSourceSet.has(`${r}-${c}`);

              const isDeclaredBunkerPiece =
                state.mode === 'dictatorship' &&
                state.dictatorship?.bunkerActive &&
                state.dictatorship.declaredPieceId &&
                piece?.id === state.dictatorship.declaredPieceId;

              const isDeclareCandidate =
                state.phase === 'DECLARE_ORDER' &&
                piece?.color === 'w' &&
                !(piece.type === 'p' && (state.dictatorship?.bishopsLost ?? 0) >= 2);

              const isSetupZone =
                state.phase === 'SETUP' &&
                setupColor !== null &&
                (setupColor === 'w' ? r >= 6 : r <= 1);

              const scorchedTurns = scorchedMap.get(`${r}-${c}`);
              const isBombSquare = visibleBombsSet.has(`${r}-${c}`);
              const isArrowSquare =
                state.mode === 'stand_battle' &&
                state.standBattle?.arrowSquare?.r === r &&
                state.standBattle?.arrowSquare?.c === c;

              const isAmnesiaFogged =
                state.mode === 'amnesia' &&
                state.phase !== 'GAME_OVER' &&
                playerSide !== 'spectator' &&
                !amnesiaVisibleSet.has(`${r}-${c}`);
              const amnesiaVisitDepth =
                state.mode === 'amnesia' ? state.amnesia?.visitedSquares[`${r}-${c}`] ?? 0 : 0;

              let bgClass = isLight ? 'bg-[#E9DEC9]' : 'bg-[#866549]';
              if (isSelected) {
                bgClass = 'bg-[#D9A74A]';
              } else if (isLastMove) {
                bgClass = isLight ? 'bg-[#DFCA94]' : 'bg-[#9E7E46]';
              }

              const labelColor = isLight ? 'text-[#6B4E35]' : 'text-[#E9DEC9]/80';

              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  onClick={() => handleSquareClick(r, c)}
                  aria-label={`Клітинка ${files[c]}${8 - r}${
                    piece
                      ? `, ${piece.color === 'w' ? 'білий' : 'чорний'} ${
                          piece.type === 'hidden'
                            ? 'прихована фігура'
                            : piece.isStand
                            ? 'Стенд'
                            : PIECE_NAMES_UK[piece.type]
                        }`
                      : ''
                  }`}
                  className={`relative flex items-center justify-center aspect-square touch-manipulation transition-colors duration-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:z-10 ${bgClass} ${
                    canInteract ? 'cursor-pointer' : 'cursor-default'
                  }`}
                >
                  {isIronCommandZone && !isSelected && (
                    <span
                      className="pointer-events-none absolute inset-0 bg-amber-400/15 ring-1 ring-inset ring-amber-400/30"
                      aria-hidden="true"
                    />
                  )}

                  {isStandLeashZone && !isSelected && (
                    <span
                      className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-violet-400/20"
                      aria-hidden="true"
                    />
                  )}

                  {isSetupZone && !isSelected && (
                    <span
                      className="pointer-events-none absolute inset-0 ring-1 ring-inset ring-emerald-400/35 bg-emerald-400/5"
                      aria-hidden="true"
                    />
                  )}

                  {scorchedTurns && (
                    <span
                      title={`Випалена земля (${scorchedTurns} х.)`}
                      className="pointer-events-none absolute inset-0 bg-orange-950/65 ring-1 ring-inset ring-orange-500/60 flex items-end justify-start p-0.5"
                    >
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-mono-tabular font-bold text-orange-300">
                        <Flame className="w-2.5 h-2.5" />
                        {scorchedTurns}
                      </span>
                    </span>
                  )}

                  {isKingInCheck && (
                    <span
                      className="pointer-events-none absolute inset-0 bg-red-600/60 ring-2 ring-inset ring-red-400"
                      aria-hidden="true"
                    />
                  )}

                  {(isMobilizablePawn || isDeclareCandidate || isDeclaredBunkerPiece) && (
                    <span
                      className="pointer-events-none absolute inset-1 rounded-full ring-2 ring-amber-400 bg-amber-400/20"
                      aria-hidden="true"
                    />
                  )}

                  {isBombSquare && (
                    <span
                      title="Заміновано (Killer Queen)"
                      className="pointer-events-none absolute top-0.5 right-0.5 z-20 w-4 h-4 rounded-full bg-fuchsia-900/90 border border-fuchsia-300/70 flex items-center justify-center"
                    >
                      <Bomb className="w-2.5 h-2.5 text-fuchsia-200" />
                    </span>
                  )}

                  {isArrowSquare && (
                    <span
                      title="Стріла Стенду (Реквієм)"
                      className="pointer-events-none absolute inset-1 z-10 rounded-full bg-amber-400/30 border-2 border-amber-300 flex items-center justify-center"
                    >
                      <Sparkles className="w-5 h-5 text-amber-200" />
                    </span>
                  )}

                  {visualColIdx === 0 && (
                    <span
                      className={`pointer-events-none absolute top-0.5 left-1 text-[10px] sm:text-[11px] font-mono-tabular font-semibold leading-none ${labelColor}`}
                    >
                      {8 - r}
                    </span>
                  )}

                  {visualRowIdx === 7 && (
                    <span
                      className={`pointer-events-none absolute bottom-0.5 right-1 text-[10px] sm:text-[11px] font-mono-tabular font-semibold leading-none ${labelColor}`}
                    >
                      {files[c]}
                    </span>
                  )}

                  {amnesiaVisitDepth > 0 && !isSelected && (
                    <span
                      className={`pointer-events-none absolute inset-0 ${
                        amnesiaVisitDepth >= 3
                          ? 'bg-slate-950/50'
                          : amnesiaVisitDepth === 2
                          ? 'bg-slate-950/35'
                          : 'bg-slate-950/20'
                      }`}
                      aria-hidden="true"
                    />
                  )}

                  {isAmnesiaFogged && !isSelected && (
                    <span
                      className="pointer-events-none absolute inset-0 z-10 bg-[#090D12]/80 backdrop-blur-[1px]"
                      aria-hidden="true"
                    />
                  )}

                  {piece && (
                    <div
                      className={`relative z-10 w-[82%] h-[82%] transition-transform duration-150 ${
                        isSelected ? 'scale-105 -translate-y-0.5' : ''
                      } ${piece.neutralTurns && piece.neutralTurns > 0 ? 'opacity-80 grayscale' : ''}`}
                    >
                      <ChessPiece
                        type={
                          piece.type !== 'hidden' && flickerMap[piece.id]
                            ? flickerMap[piece.id]
                            : piece.type
                        }
                        color={piece.color}
                        isStand={piece.isStand}
                      />

                      {state.mode === 'hidden_setup' &&
                        !piece.revealed &&
                        piece.type !== 'hidden' && (
                          <span
                            title="Прихована від суперника"
                            className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-[#11161D]/90 border border-amber-400/60 flex items-center justify-center"
                          >
                            <EyeOff className="w-2.5 h-2.5 text-amber-300" />
                          </span>
                        )}

                      {state.mode === 'amnesia' && piece.neutralTurns && piece.neutralTurns > 0 && (
                        <span
                          title="Нейтральна фігура — блокує шлях, не можна бити"
                          className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-slate-900/95 border border-slate-300/80 text-[9px] font-mono-tabular font-bold text-slate-200 flex items-center justify-center"
                        >
                          Н
                        </span>
                      )}

                      {state.mode === 'amnesia' && piece.amnesiaType && !(piece.neutralTurns && piece.neutralTurns > 0) && (
                        <span
                          title={`Амнезія ролі: ходить як ${PIECE_NAMES_UK[piece.amnesiaType]}`}
                          className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-indigo-950/95 border border-indigo-400/80 text-[10px] font-mono-tabular font-bold text-indigo-200 flex items-center justify-center"
                        >
                          <Brain className="w-2.5 h-2.5" />
                        </span>
                      )}

                      {state.mode === 'amnesia' && piece.isPanicked && (
                        <span
                          title="Паніка (3+ союзники поруч): ризик дружнього вогню!"
                          className="absolute -bottom-0.5 -left-0.5 w-4 h-4 rounded-full bg-orange-950/95 border border-orange-400/80 text-[9px] font-mono-tabular font-bold text-orange-200 flex items-center justify-center"
                        >
                          !
                        </span>
                      )}

                      {state.mode === 'drone_warfare' && piece.linkNumber && (
                        <span
                          title={
                            piece.type === 'p'
                              ? `Оператор дрона #${piece.linkNumber}`
                              : `Дрон #${piece.linkNumber}`
                          }
                          className={`absolute -bottom-0.5 -left-0.5 w-4 h-4 rounded-full text-[9px] font-mono-tabular font-bold flex items-center justify-center border ${
                            piece.type === 'p'
                              ? 'bg-sky-950/90 text-sky-200 border-sky-400/70'
                              : 'bg-amber-950/90 text-amber-200 border-amber-400/70'
                          }`}
                        >
                          {piece.linkNumber}
                        </span>
                      )}

                      {piece.isStand && (
                        <span
                          title="Стенд"
                          className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-violet-900/95 border border-violet-300/70 flex items-center justify-center"
                        >
                          <Star className="w-2.5 h-2.5 text-violet-200" />
                        </span>
                      )}

                      {state.mode === 'stand_battle' &&
                        piece.type === 'k' &&
                        piece.isClone &&
                        (playerSide === piece.color ||
                          playerSide === 'both' ||
                          state.phase === 'GAME_OVER') && (
                          <span
                            title="Клон D4C"
                            className="absolute -top-0.5 -right-0.5 px-1 rounded bg-slate-900/90 border border-cyan-400/60 text-[8px] font-mono-tabular text-cyan-200"
                          >
                            D4C
                          </span>
                        )}
                    </div>
                  )}

                  {isRemoteStrike && (
                    <span className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-red-500/25 ring-2 ring-inset ring-red-400">
                      <Crosshair className="w-6 h-6 text-red-200 drop-shadow" />
                    </span>
                  )}

                  {isLegalTarget && !isCaptureTarget && !isRemoteStrike && (
                    <span
                      className="pointer-events-none relative z-20 w-[28%] h-[28%] rounded-full bg-black/25 ring-1 ring-white/20"
                      aria-hidden="true"
                    />
                  )}
                  {isLegalTarget && isCaptureTarget && !isRemoteStrike && (
                    <span
                      className="pointer-events-none absolute inset-[6%] z-20 rounded-full border-[4px] border-black/35"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })
          )}

          {pendingPromo && (
            <div className="absolute inset-0 z-30 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4">
              <div className="bg-[#18202A] border border-white/15 rounded-xl p-5 shadow-2xl max-w-xs w-full text-center">
                <div className="flex items-center justify-center gap-2 text-amber-300 mb-1">
                  <Crown className="w-4 h-4" />
                  <span className="text-sm font-semibold">Перетворення пішака</span>
                </div>
                <p className="text-xs text-slate-400 mb-4">
                  Оберіть нову фігуру для завершення ходу
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {(['q', 'r', 'b', 'n'] as PieceType[]).map((promoType) => {
                    const promoColor =
                      state.phase === 'MOBILIZATION'
                        ? state.pendingMobilization || state.turn
                        : state.turn;
                    return (
                      <button
                        key={promoType}
                        type="button"
                        onClick={() => {
                          onMove({
                            from: pendingPromo.from,
                            to: pendingPromo.to,
                            promotion: promoType,
                          });
                          setPendingPromo(null);
                          setSelected(null);
                        }}
                        className="flex flex-col items-center gap-1 p-2 rounded-lg bg-[#232D3B] hover:bg-amber-500/20 border border-white/10 hover:border-amber-400/50 transition-colors cursor-pointer"
                      >
                        <div className="w-10 h-10">
                          <ChessPiece type={promoType} color={promoColor} />
                        </div>
                        <span className="text-[11px] font-medium text-slate-200">
                          {PIECE_NAMES_UK[promoType]}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setPendingPromo(null)}
                  className="mt-4 text-xs text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                >
                  Скасувати
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

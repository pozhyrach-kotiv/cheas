import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bomb,
  Brain,
  Check,
  Copy,
  Cpu,
  Flag,
  RefreshCw,
  RotateCcw,
  Shield,
  Shuffle,
  SkipForward,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { getAvailableCharges, isFabianIsolated } from '../chess/engine.ts';
import type { performStandAbility } from '../chess/standBattle.ts';
import {
  AIDifficulty,
  ClientGameState,
  ClientPiece,
  Color,
  MODE_CATALOG,
  Move,
  OpponentType,
  PIECE_VALUES,
  PieceType,
  STAND_CATALOG,
  Square,
  StandId,
  oppositeColor,
} from '../chess/types.ts';
import { OnlinePlayerInfo } from '../hooks/useMultiplayerRoom.ts';
import { BoardPickMode, ChessBoard } from './ChessBoard.tsx';
import { ChessPiece } from './ChessPiece.tsx';

interface GameArenaProps {
  state: ClientGameState;
  opponentType: OpponentType;
  aiDifficulty: AIDifficulty;
  aiThinking: boolean;
  playerSide: Color | 'both' | 'spectator';
  legalMoves: Move[];
  serverOffsetMs?: number;
  muted: boolean;
  roomCode?: string;
  players?: { w: OnlinePlayerInfo | null; b: OnlinePlayerInfo | null };
  rematchVotes?: { w: boolean; b: boolean };
  errorMessage?: string | null;
  onDismissError?: () => void;
  onToggleMute: () => void;
  onMove: (move: Move) => void;
  onSetupSwap: (from: Square, to: Square) => void;
  onSetupRandomize: () => void;
  onSetupReset: () => void;
  onSetupReady: () => void;
  onSelectStand: (standId: StandId, cloneChoice: 'main' | 'clone') => void;
  onStandAbility: (ability: Parameters<typeof performStandAbility>[2], actorColor?: Color) => void;
  onDeclarePiece: (pieceId: string) => void;
  onFabianSuppress: (queenId: string) => void;
  onAmnesiaAction: (kind: 'forgotten_order' | 'swap_pawns', actorColor?: Color) => void;
  onSkipMobilization: () => void;
  onResign: () => void;
  onRestart: () => void;
  onExitToLobby: () => void;
}

function getMaterialScore(capturedByWhite: ClientPiece[], capturedByBlack: ClientPiece[]) {
  const val = (pieces: ClientPiece[]) =>
    pieces.reduce(
      (sum, p) =>
        sum +
        (p.type === 'hidden' || p.type === 'k' ? 0 : PIECE_VALUES[p.type as PieceType]),
      0
    );
  return Math.round((val(capturedByWhite) - val(capturedByBlack)) / 100);
}

export const GameArena: React.FC<GameArenaProps> = ({
  state,
  opponentType,
  aiDifficulty,
  aiThinking,
  playerSide,
  legalMoves,
  serverOffsetMs = 0,
  muted,
  roomCode,
  players,
  rematchVotes,
  errorMessage,
  onDismissError,
  onToggleMute,
  onMove,
  onSetupSwap,
  onSetupRandomize,
  onSetupReset,
  onSetupReady,
  onSelectStand,
  onStandAbility,
  onDeclarePiece,
  onFabianSuppress,
  onAmnesiaAction,
  onSkipMobilization,
  onResign,
  onRestart,
  onExitToLobby,
}) => {
  const [flipped, setFlipped] = useState(playerSide === 'b');
  const [copiedLink, setCopiedLink] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [boardPickMode, setBoardPickMode] = useState<BoardPickMode>(null);
  const [d4cChoice, setD4cChoice] = useState<'main' | 'clone'>('main');
  const [pendingStandId, setPendingStandId] = useState<StandId>('star_platinum');
  const historyContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setFlipped(playerSide === 'b');
  }, [playerSide]);

  useEffect(() => {
    setBoardPickMode(null);
  }, [state.turn, state.phase, state.mode]);

  useEffect(() => {
    if (historyContainerRef.current) {
      historyContainerRef.current.scrollTop = historyContainerRef.current.scrollHeight;
    }
  }, [state.history.length]);

  // 100ms clock tick for Realtime 1s cooldown mode
  useEffect(() => {
    if (state.mode !== 'realtime_cd' || state.phase === 'GAME_OVER') return;
    const id = window.setInterval(() => setNowTick(Date.now()), 100);
    return () => window.clearInterval(id);
  }, [state.mode, state.phase]);

  const modeInfo = useMemo(
    () => MODE_CATALOG.find((m) => m.id === state.mode) || MODE_CATALOG[0],
    [state.mode]
  );

  const topColor: Color = flipped ? 'w' : 'b';
  const bottomColor: Color = flipped ? 'b' : 'w';

  const materialDiff = useMemo(
    () => getMaterialScore(state.captured.w, state.captured.b),
    [state.captured.w, state.captured.b]
  );

  const canInteract = useMemo(() => {
    if (state.phase === 'GAME_OVER' || state.phase === 'STAND_SELECT') return false;
    if (playerSide === 'spectator') return false;
    if (state.mode === 'realtime_cd') return true;
    if (state.phase === 'SETUP') {
      if (playerSide === 'both') return !state.setupReady.w || !state.setupReady.b;
      return !state.setupReady[playerSide];
    }
    if (state.phase === 'MOBILIZATION') {
      return playerSide === 'both' || state.pendingMobilization === playerSide;
    }
    if (state.phase === 'REAR_STRIKE') {
      return playerSide === 'both' || state.droneRearStrikeColor === playerSide;
    }
    if (state.phase === 'DECLARE_ORDER') {
      return playerSide === 'both' || playerSide === 'w';
    }
    if (opponentType === 'ai' && aiThinking) return false;
    return playerSide === 'both' || state.turn === playerSide;
  }, [
    aiThinking,
    opponentType,
    playerSide,
    state.droneRearStrikeColor,
    state.mode,
    state.pendingMobilization,
    state.phase,
    state.setupReady,
    state.turn,
  ]);

  const activeTurnColor =
    state.phase === 'MOBILIZATION'
      ? state.pendingMobilization
      : state.phase === 'REAR_STRIKE'
      ? state.droneRearStrikeColor
      : state.turn;

  const isMySubTurn =
    (state.phase === 'MOBILIZATION' &&
      (playerSide === 'both' || state.pendingMobilization === playerSide)) ||
    ((state.phase === 'BLITZ_SECOND' || state.phase === 'TANK_FOLLOWUP') &&
      (playerSide === 'both' || state.turn === playerSide));

  const isMySetupPending =
    state.phase === 'SETUP' &&
    playerSide !== 'spectator' &&
    (playerSide === 'both'
      ? !state.setupReady.w || !state.setupReady.b
      : !state.setupReady[playerSide]);

  const isMyStandSelectPending =
    state.phase === 'STAND_SELECT' &&
    playerSide !== 'spectator' &&
    state.standBattle &&
    (playerSide === 'both'
      ? !state.standBattle.w.ready || !state.standBattle.b.ready
      : !state.standBattle[playerSide].ready);

  const standSelectColor: Color =
    playerSide === 'both'
      ? !state.standBattle?.w.ready
        ? 'w'
        : 'b'
      : playerSide === 'b'
      ? 'b'
      : 'w';

  const setupTargetColor: Color | null =
    state.phase === 'SETUP'
      ? playerSide === 'both'
        ? !state.setupReady.w
          ? 'w'
          : 'b'
        : playerSide === 'w' || playerSide === 'b'
        ? playerSide
        : null
      : null;

  // Isolated Black Queens in Fabian mode
  const isolatedBlackQueens = useMemo(() => {
    if (state.mode !== 'fabian') return [];
    const found: { id: string; asType: 'r' | 'b' }[] = [];
    for (let r = 4; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = state.board[r][c];
        if (p && p.color === 'b' && p.type === 'q' && isFabianIsolated(state.board as never, r, c)) {
          found.push({
            id: p.id,
            asType: state.fabian?.isolatedQueenAs[p.id] ?? 'b',
          });
        }
      }
    }
    return found;
  }, [state.board, state.fabian?.isolatedQueenAs, state.mode]);

  const getPlayerLabel = (color: Color) => {
    if (opponentType === 'online' && players) {
      const seat = players[color];
      return seat ? seat.name : 'Очікування гравця…';
    }
    if (opponentType === 'ai') {
      const diffNames: Record<AIDifficulty, string> = {
        novice: 'Новачок',
        tactician: 'Тактик',
        master: 'Гросмейстер',
      };
      if (playerSide === color) return 'Ви';
      return `ШІ · ${diffNames[aiDifficulty]}`;
    }
    return color === 'w' ? 'Гравець 1 (Білі)' : 'Гравець 2 (Чорні)';
  };

  const handleCopyInvite = async () => {
    if (!roomCode) return;
    const url = `${window.location.origin}/?room=${roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const moveRows = useMemo(() => {
    const rows: { num: number; white?: string; black?: string }[] = [];
    for (const entry of state.history) {
      if (entry.color === 'w') {
        const last = rows[rows.length - 1];
        if (last && last.num === entry.moveNumber && entry.isMobilization) {
          last.white = `${last.white} · ${entry.notation}`;
        } else {
          rows.push({ num: entry.moveNumber, white: entry.notation });
        }
      } else {
        const last = rows[rows.length - 1];
        if (last && last.num === entry.moveNumber) {
          if (last.black && entry.isMobilization) {
            last.black = `${last.black} · ${entry.notation}`;
          } else {
            last.black = entry.notation;
          }
        } else {
          rows.push({ num: entry.moveNumber, black: entry.notation });
        }
      }
    }
    return rows;
  }, [state.history]);

  const activeStandSide: Color | null =
    state.mode === 'stand_battle' && state.phase === 'PLAYING'
      ? playerSide === 'both'
        ? state.turn
        : playerSide === 'w' || playerSide === 'b'
        ? playerSide
        : null
      : null;

  const activeStandState =
    activeStandSide && state.standBattle ? state.standBattle[activeStandSide] : null;
  const activeStandInfo = activeStandState?.standId
    ? STAND_CATALOG.find((s) => s.id === activeStandState.standId) ?? null
    : null;

  const handleBoardPickSquare = (sq: Square) => {
    if (!activeStandSide || !boardPickMode) return;
    if (boardPickMode === 'arm_bomb') {
      onStandAbility({ kind: 'arm_bomb', square: sq }, activeStandSide);
    } else if (boardPickMode === 'gold_transform') {
      onStandAbility({ kind: 'gold_transform', square: sq, toType: 'n' }, activeStandSide);
    } else if (boardPickMode === 'teleport_king') {
      onStandAbility({ kind: 'teleport_king', to: sq }, activeStandSide);
    }
    setBoardPickMode(null);
  };

  const renderPlayerBar = (color: Color) => {
    const isActive =
      state.mode !== 'realtime_cd' &&
      state.phase !== 'GAME_OVER' &&
      state.phase !== 'SETUP' &&
      state.phase !== 'STAND_SELECT' &&
      activeTurnColor === color;
    const capturedPieces = state.captured[color];
    const advantage = color === 'w' ? materialDiff : -materialDiff;
    const onlineSeat = opponentType === 'online' && players ? players[color] : null;

    // Realtime cooldown calculation
    let rtCharges = 0;
    let rtProgress = 0;
    if (state.mode === 'realtime_cd' && state.realtime) {
      const clock = state.realtime[color];
      const adjNow = nowTick + serverOffsetMs;
      rtCharges = getAvailableCharges(clock, adjNow);
      const rem = Math.max(0, adjNow - clock.lastTickAt) % 1000;
      rtProgress = rtCharges >= 20 ? 100 : Math.round((rem / 1000) * 100);
    }

    return (
      <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-[#161D26] border border-white/8">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-3.5 h-3.5 rounded-sm shrink-0 border ${
              color === 'w'
                ? 'bg-[#FAF6EE] border-black/30'
                : 'bg-[#1D2229] border-white/30'
            }`}
            aria-hidden="true"
          />
          <span className="text-sm font-medium text-slate-100 truncate">
            {getPlayerLabel(color)}
          </span>
          {onlineSeat && (
            <span className="flex items-center gap-1.5 text-xs text-slate-400 shrink-0">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  onlineSeat.connected ? 'bg-emerald-400' : 'bg-slate-500'
                }`}
              />
              <span>{onlineSeat.connected ? 'в мережі' : 'відключено'}</span>
            </span>
          )}
          {opponentType === 'ai' && playerSide !== color && aiThinking && (
            <span className="text-xs text-amber-400 shrink-0">думає…</span>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {state.mode === 'realtime_cd' && (
            <div className="flex items-center gap-2">
              <div className="w-16 h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-75"
                  style={{ width: `${rtProgress}%` }}
                />
              </div>
              <span className="text-xs font-mono-tabular font-semibold text-amber-300">
                {rtCharges} х.
              </span>
            </div>
          )}

          {capturedPieces.length > 0 && (
            <div className="flex items-center -space-x-1">
              {capturedPieces.slice(0, 10).map((p, idx) => (
                <div key={`${p.id}-${idx}`} className="w-4 h-4 sm:w-5 sm:h-5">
                  <ChessPiece type={p.type} color={p.color} />
                </div>
              ))}
            </div>
          )}
          {advantage > 0 && (
            <span className="text-xs font-mono-tabular font-semibold text-amber-300">
              +{advantage}
            </span>
          )}
          {isActive && (
            <span className="text-xs font-medium text-amber-400 pl-1">
              {state.phase === 'MOBILIZATION' ? 'Мобілізація' : 'Хід'}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 xl:col-span-8 flex flex-col gap-2.5 max-w-[min(72vh,640px)] w-full mx-auto">
        {renderPlayerBar(topColor)}

        <ChessBoard
          state={state}
          playerSide={playerSide}
          flipped={flipped}
          legalMoves={legalMoves}
          canInteract={canInteract}
          boardPickMode={boardPickMode}
          onBoardPickSquare={handleBoardPickSquare}
          onDeclarePiece={onDeclarePiece}
          onMove={onMove}
          onSetupSwap={onSetupSwap}
        />

        {renderPlayerBar(bottomColor)}
      </div>

      <aside className="lg:col-span-5 xl:col-span-4 rounded-xl bg-[#161D26] border border-white/10 divide-y divide-white/8">
        {/* Header */}
        <div className="p-5">
          <div className="flex items-center justify-between gap-2 text-xs text-slate-400 mb-1.5">
            <span className="flex items-center gap-1.5">
              {opponentType === 'ai' ? (
                <Cpu className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Users className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>
                {opponentType === 'ai'
                  ? 'Партія проти ШІ'
                  : opponentType === 'online'
                  ? 'Онлайн-матч'
                  : 'На одному екрані'}
              </span>
            </span>
            <span className="font-mono-tabular">Хід {state.fullMoveNumber}</span>
          </div>

          <h2 className="font-display text-2xl font-bold text-slate-100 leading-tight">
            {modeInfo.title}
          </h2>
          <p className="mt-1 text-xs text-slate-400 leading-relaxed">
            {modeInfo.description}
          </p>

          {/* Dictatorship quick telemetry */}
          {state.mode === 'dictatorship' && state.dictatorship && (
            <div className="mt-3 pt-3 border-t border-white/8 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-300 font-mono-tabular">
              <span>
                {state.fullMoveNumber <= 6
                  ? `Бліцкриг (${state.fullMoveNumber}/6)`
                  : 'Бліцкриг завершено'}
              </span>
              <span>·</span>
              <span>Слони: {2 - state.dictatorship.bishopsLost}/2</span>
              {state.dictatorship.bunkerActive && (
                <>
                  <span>·</span>
                  <span className="text-red-300 font-semibold">Режим Бункер</span>
                </>
              )}
            </div>
          )}

          {/* Fabian quick telemetry */}
          {state.mode === 'fabian' && state.fabian && (
            <div className="mt-3 pt-3 border-t border-white/8 space-y-2">
              <div className="text-xs text-slate-300">
                {state.fullMoveNumber <= 10 && !state.fabian.blackHasCaptured
                  ? `Перемир’я на перший удар (1–10 хід): Білі не б’ють першими`
                  : 'Вільний бій та партизанські засідки активні'}
              </div>
              {isolatedBlackQueens.map((q) => (
                <div
                  key={q.id}
                  className="flex items-center justify-between gap-2 text-xs bg-[#0F1419] p-2 rounded-lg border border-white/10"
                >
                  <span className="text-amber-300">Ізольований Ферзь чорних:</span>
                  {(playerSide === 'w' || playerSide === 'both') && (
                    <button
                      type="button"
                      onClick={() => onFabianSuppress(q.id)}
                      className="px-2.5 py-1 rounded bg-[#232D3B] hover:bg-amber-500/20 text-slate-100 cursor-pointer"
                    >
                      Обмежити як: {q.asType === 'b' ? 'Слон' : 'Тура'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Amnesia tactical controls */}
          {state.mode === 'amnesia' && state.amnesia && state.phase === 'PLAYING' && (() => {
            const actorSide: Color | null =
              playerSide === 'both'
                ? state.turn
                : playerSide === 'w' || playerSide === 'b'
                ? playerSide
                : null;
            const isActorTurn = actorSide !== null && state.turn === actorSide;
            const canUndo =
              isActorTurn &&
              state.amnesia.canUndo &&
              !state.amnesia.forgottenOrderUsed[actorSide];
            const swapCd = actorSide ? state.amnesia.pawnSwapCooldown[actorSide] : 0;

            return (
              <div className="mt-3 pt-3 border-t border-white/8 space-y-2.5">
                <div className="flex items-center justify-between text-xs text-indigo-300 font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <Brain className="w-3.5 h-3.5" />
                    <span>Шахмати з деменцією · Старий монарх</span>
                  </span>
                  <span className="font-mono-tabular text-[11px] text-slate-400">
                    Видимість: 2 кл.
                  </span>
                </div>

                {state.amnesia.kingDazed && (
                  <div className="px-2.5 py-2 rounded-lg bg-amber-500/15 border border-amber-400/35 text-xs text-amber-200">
                    Король забув, що він король — прикрийте його іншою фігурою!
                  </div>
                )}

                {actorSide && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={!canUndo}
                      onClick={() => onAmnesiaAction('forgotten_order', actorSide)}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {state.amnesia.forgottenOrderUsed[actorSide]
                          ? 'Наказ витрачено'
                          : 'Забутий наказ'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!isActorTurn || swapCd > 0}
                      onClick={() => onAmnesiaAction('swap_pawns', actorSide)}
                      className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg bg-[#232D3B] hover:bg-[#2E3947] disabled:opacity-40 text-slate-100 text-xs font-medium border border-white/10 whitespace-nowrap cursor-pointer"
                    >
                      <Shuffle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {swapCd > 0 ? `Блукання (${swapCd} х.)` : 'Блукання пішаків'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {state.inCheck && state.phase !== 'GAME_OVER' && (
            <div className="mt-3 px-3 py-2 rounded-lg bg-red-500/15 border border-red-400/30 text-xs font-medium text-red-200 flex items-center gap-2">
              <Shield className="w-4 h-4 text-red-400 shrink-0" />
              <span>Шах {state.inCheck === 'w' ? 'білому' : 'чорному'} королю!</span>
            </div>
          )}

          {errorMessage && (
            <div className="mt-3 px-3 py-2 rounded-lg bg-amber-500/15 border border-amber-400/30 text-xs text-amber-200 flex items-center justify-between gap-2">
              <span>{errorMessage}</span>
              {onDismissError && (
                <button
                  type="button"
                  onClick={onDismissError}
                  className="text-amber-300 hover:text-white underline shrink-0 cursor-pointer"
                >
                  OK
                </button>
              )}
            </div>
          )}
        </div>

        {/* Online Invite Block */}
        {opponentType === 'online' && roomCode && (!players?.w || !players?.b) && (
          <div className="p-5 bg-amber-500/5">
            <div className="text-xs font-medium text-amber-300 mb-1">
              Запросіть друга до партії
            </div>
            <p className="text-xs text-slate-400 mb-3">
              Надішліть код кімнати або скопіюйте посилання-запрошення.
            </p>
            <div className="flex items-center gap-2">
              <div className="px-3 py-2 rounded-lg bg-[#0F1419] border border-white/10 font-mono-tabular text-base font-semibold tracking-widest text-slate-100">
                {roomCode}
              </div>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="flex-1 inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#11161D] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Скопійовано</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Копіювати посилання</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Stand Selection Phase */}
        {state.phase === 'STAND_SELECT' && (
          <div className="p-5 bg-violet-500/5 space-y-3">
            <div className="text-sm font-semibold text-violet-300">
              Вибір Стенду ({standSelectColor === 'w' ? 'Білі' : 'Чорні'})
            </div>
            {isMyStandSelectPending ? (
              <>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {STAND_CATALOG.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setPendingStandId(st.id)}
                      className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                        pendingStandId === st.id
                          ? 'bg-violet-500/20 border-violet-400 text-slate-100'
                          : 'bg-[#0F1419] border-white/8 text-slate-300 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>{st.name}</span>
                        <span className="text-violet-300 font-mono-tabular">
                          КД {st.cooldown} х.
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{st.description}</div>
                    </button>
                  ))}
                </div>

                {pendingStandId === 'd4c' && (
                  <div className="p-2.5 rounded-lg bg-[#0F1419] border border-cyan-400/30 text-xs space-y-1.5">
                    <div className="text-cyan-300 font-medium">
                      D4C: Який король справжній (таємно)?
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setD4cChoice('main')}
                        className={`py-1.5 rounded text-xs cursor-pointer ${
                          d4cChoice === 'main'
                            ? 'bg-cyan-500/25 text-cyan-100 border border-cyan-400'
                            : 'bg-[#18202A] text-slate-400'
                        }`}
                      >
                        Основний
                      </button>
                      <button
                        type="button"
                        onClick={() => setD4cChoice('clone')}
                        className={`py-1.5 rounded text-xs cursor-pointer ${
                          d4cChoice === 'clone'
                            ? 'bg-cyan-500/25 text-cyan-100 border border-cyan-400'
                            : 'bg-[#18202A] text-slate-400'
                        }`}
                      >
                        Клон на фланзі
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => onSelectStand(pendingStandId, d4cChoice)}
                  className="w-full py-2.5 px-4 rounded-lg bg-violet-500 hover:bg-violet-400 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  Підтвердити Стенд
                </button>
              </>
            ) : (
              <p className="text-xs text-slate-300">
                Ваш Стенд обрано. Очікуємо суперника…
              </p>
            )}
          </div>
        )}

        {/* Active Stand Ability Bar during Stand Battle */}
        {state.mode === 'stand_battle' &&
          state.phase === 'PLAYING' &&
          activeStandState &&
          activeStandInfo &&
          activeStandSide && (
            <div className="p-5 bg-violet-500/5 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-300">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>
                    {activeStandInfo.name}
                    {activeStandState.requiem ? ' · REQUIEM' : ''}
                  </span>
                </div>
                <span className="text-xs font-mono-tabular text-slate-400">
                  {activeStandState.cooldown > 0
                    ? `Перезарядка: ${activeStandState.cooldown} х.`
                    : 'Готово'}
                </span>
              </div>

              {boardPickMode && (
                <div className="p-2 rounded bg-amber-500/15 border border-amber-400/40 text-xs text-amber-200 flex items-center justify-between">
                  <span>
                    {boardPickMode === 'arm_bomb'
                      ? 'Оберіть клітинку поруч зі Стендом'
                      : boardPickMode === 'gold_transform'
                      ? 'Оберіть свого пішака на дошці'
                      : 'Оберіть клітинку в радіусі 2 від Короля'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBoardPickMode(null)}
                    className="underline cursor-pointer"
                  >
                    Скасувати
                  </button>
                </div>
              )}

              {state.turn === activeStandSide && !boardPickMode && (
                <div className="flex flex-wrap gap-2">
                  {activeStandState.standId === 'star_platinum' && (
                    <button
                      type="button"
                      disabled={activeStandState.cooldown > 0}
                      onClick={() => onStandAbility({ kind: 'za_warudo' }, activeStandSide)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Za Warudo! (2 ходи)</span>
                    </button>
                  )}

                  {activeStandState.standId === 'king_crimson' && (
                    <>
                      <button
                        type="button"
                        disabled={activeStandState.cooldown > 0}
                        onClick={() => onStandAbility({ kind: 'epitaph' }, activeStandSide)}
                        className="flex-1 px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                      >
                        Епітафія
                      </button>
                      <button
                        type="button"
                        onClick={() => setBoardPickMode('teleport_king')}
                        className="flex-1 px-3 py-2 rounded-lg bg-[#232D3B] hover:bg-[#2F3D50] text-slate-100 text-xs font-medium cursor-pointer"
                      >
                        Телепорт Короля
                      </button>
                    </>
                  )}

                  {activeStandState.standId === 'killer_queen' && (() => {
                    const enemyColor = oppositeColor(activeStandSide);
                    const targetOnMine = activeStandState.bombSquares.some((b) => {
                      const occ = state.board[b.r]?.[b.c];
                      return occ && occ.color === enemyColor && !occ.isStand;
                    });
                    return (
                      <>
                        <button
                          type="button"
                          disabled={activeStandState.cooldown > 0}
                          onClick={() => setBoardPickMode('arm_bomb')}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-fuchsia-700 hover:bg-fuchsia-600 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                        >
                          <Bomb className="w-3.5 h-3.5" />
                          <span>Замінувати</span>
                        </button>
                        <button
                          type="button"
                          disabled={!targetOnMine}
                          onClick={() => onStandAbility({ kind: 'detonate' }, activeStandSide)}
                          className={`flex-1 px-3 py-2 rounded-lg text-white text-xs font-semibold cursor-pointer transition-colors ${
                            targetOnMine
                              ? 'bg-red-600 hover:bg-red-500 ring-2 ring-amber-300'
                              : 'bg-red-900/50 opacity-45'
                          }`}
                        >
                          {targetOnMine
                            ? 'Детонатор (Ціль на міні!)'
                            : `Детонатор (${activeStandState.bombCount})`}
                        </button>
                      </>
                    );
                  })()}

                  {activeStandState.standId === 'gold_experience' && (
                    <>
                      <button
                        type="button"
                        disabled={activeStandState.cooldown > 0}
                        onClick={() => setBoardPickMode('gold_transform')}
                        className="flex-1 px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#11161D] text-xs font-semibold cursor-pointer"
                      >
                        Пішак → Кінь
                      </button>
                      {(() => {
                        const enemy = oppositeColor(activeStandSide);
                        const deadAlly = state.captured[enemy].find(
                          (p) => p.type === 'n' || p.type === 'b'
                        );
                        return deadAlly ? (
                          <button
                            type="button"
                            disabled={activeStandState.cooldown > 0}
                            onClick={() =>
                              onStandAbility(
                                { kind: 'gold_revive', pieceId: deadAlly.id },
                                activeStandSide
                              )
                            }
                            className="flex-1 px-3 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-[#0C1410] text-xs font-semibold cursor-pointer"
                          >
                            Відродити союзника
                          </button>
                        ) : null;
                      })()}
                    </>
                  )}

                  {activeStandState.standId === 'd4c' && (
                    <button
                      type="button"
                      disabled={activeStandState.cooldown > 0}
                      onClick={() => onStandAbility({ kind: 'd4c_clone' }, activeStandSide)}
                      className="flex-1 px-3 py-2 rounded-lg bg-cyan-600 hover:bg-cyan-500 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                    >
                      Створити Клона D4C
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

        {/* Hidden Setup Phase Controls */}
        {state.phase === 'SETUP' && (
          <div className="p-5 bg-emerald-500/5">
            <div className="text-sm font-semibold text-emerald-300 mb-1">
              Таємна розстановка ({setupTargetColor === 'b' ? 'Чорні' : 'Білі'})
            </div>
            {isMySetupPending ? (
              <>
                <p className="text-xs text-slate-300 leading-relaxed mb-3">
                  Натисніть на дві свої фігури у межах двох перших рядів, щоб поміняти їх місцями.
                </p>
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <button
                    type="button"
                    onClick={onSetupRandomize}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#232C37] hover:bg-[#2C3745] text-slate-200 text-xs font-medium cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Випадково</span>
                  </button>
                  <button
                    type="button"
                    onClick={onSetupReset}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[#232C37] hover:bg-[#2C3745] text-slate-200 text-xs font-medium cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Стандартно</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={onSetupReady}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0C1410] text-xs font-semibold cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Готово до бою</span>
                </button>
              </>
            ) : (
              <p className="text-xs text-slate-300">
                Ваша армія на позиціях. Очікуємо суперника…
              </p>
            )}
          </div>
        )}

        {/* Sub-turns: Mobilization, Blitzkrieg 2nd Move, Tank Follow-up, Bunker Declare, Drone Rear Strike */}
        {(state.phase === 'MOBILIZATION' ||
          state.phase === 'BLITZ_SECOND' ||
          state.phase === 'TANK_FOLLOWUP') && (
          <div className="p-5 bg-amber-500/10">
            <div className="text-sm font-semibold text-amber-300 mb-1">
              {state.phase === 'MOBILIZATION'
                ? 'Примусова мобілізація'
                : state.phase === 'BLITZ_SECOND'
                ? 'Бліцкриг: 2-й хід вперед'
                : 'Танковий прорив: 2-й крок тури'}
            </div>
            {isMySubTurn ? (
              <>
                <p className="text-xs text-slate-200 leading-relaxed mb-3">
                  {state.phase === 'MOBILIZATION'
                    ? 'Оберіть підсвіченого пішака та клітинку попереду для бонусного кроку.'
                    : state.phase === 'BLITZ_SECOND'
                    ? 'Походіть іншою фігурою строго вперед або завершіть хід.'
                    : 'Зробіть другий крок цією ж Турою або завершіть хід.'}
                </p>
                <button
                  type="button"
                  onClick={onSkipMobilization}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#232C37] hover:bg-[#2E3947] text-slate-100 text-xs font-medium border border-white/10 cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  <span>Завершити хід</span>
                </button>
              </>
            ) : (
              <p className="text-xs text-slate-300">Суперник виконує бонусний маневр…</p>
            )}
          </div>
        )}

        {state.phase === 'DECLARE_ORDER' && (
          <div className="p-5 bg-red-500/10">
            <div className="text-sm font-semibold text-red-300 mb-1">
              Наказ із Бункера
            </div>
            <p className="text-xs text-slate-200 leading-relaxed">
              Натисніть на будь-яку свою фігуру на дошці — саме нею ви будете зобов’язані ходити на наступному кроці!
            </p>
          </div>
        )}

        {state.phase === 'REAR_STRIKE' && (
          <div className="p-5 bg-red-500/10">
            <div className="text-sm font-semibold text-red-300 mb-1">
              Удар «Шахеда» по тилу!
            </div>
            <p className="text-xs text-slate-200 leading-relaxed">
              Оберіть підсвічену ворожу фігуру на дошці, щоб миттєво знищити її вибухом.
            </p>
          </div>
        )}

        {/* Game Over Summary */}
        {state.phase === 'GAME_OVER' && state.result && (
          <div className="p-5 bg-amber-500/10">
            <div className="text-xs font-medium text-amber-300 mb-1">
              Партію завершено
            </div>
            <div className="text-lg font-bold text-slate-100 mb-3">
              {state.result.message}
            </div>
            <div className="flex flex-wrap gap-2">
              {playerSide !== 'spectator' && (
                <button
                  type="button"
                  onClick={onRestart}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#11161D] text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>
                    {opponentType === 'online'
                      ? rematchVotes &&
                        (playerSide === 'w' ? rematchVotes.w : rematchVotes.b)
                        ? 'Очікування суперника…'
                        : 'Реванш'
                      : 'Зіграти ще'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={onExitToLobby}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#232C37] hover:bg-[#2E3947] text-slate-100 text-xs font-medium whitespace-nowrap cursor-pointer"
              >
                <span>Змінити режим</span>
              </button>
            </div>
          </div>
        )}

        {/* Move History */}
        <div className="p-5">
          <div className="flex items-center justify-between mb-2.5">
            <h3 className="text-xs font-semibold text-slate-300">Запис партії</h3>
            <span className="text-xs text-slate-500 font-mono-tabular">
              {state.history.length} подій
            </span>
          </div>
          <div
            ref={historyContainerRef}
            className="h-44 sm:h-48 overflow-y-auto rounded-lg bg-[#0F1419] border border-white/8 p-2.5"
          >
            {moveRows.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500 text-center px-4">
                {state.phase === 'SETUP' || state.phase === 'STAND_SELECT'
                  ? 'Партія почнеться після підготовки.'
                  : 'Зробіть перший хід на дошці.'}
              </div>
            ) : (
              <div className="space-y-1 font-mono-tabular text-xs">
                {moveRows.map((row, idx) => (
                  <div
                    key={`${row.num}-${idx}`}
                    className="grid grid-cols-[2.2rem_1fr_1fr] items-center gap-2 py-0.5 px-1.5 rounded hover:bg-white/5"
                  >
                    <span className="text-slate-500">{row.num}.</span>
                    <span className="text-slate-100 truncate">{row.white ?? '…'}</span>
                    <span className="text-slate-300 truncate">{row.black ?? ''}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Utility Controls */}
        <div className="p-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFlipped((f) => !f)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#202935] hover:bg-[#2A3544] text-slate-200 text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Дошка</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#202935] hover:bg-[#2A3544] text-slate-200 text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>{muted ? 'Тиша' : 'Звук'}</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            {state.phase !== 'GAME_OVER' &&
              state.phase !== 'SETUP' &&
              state.phase !== 'STAND_SELECT' &&
              playerSide !== 'spectator' && (
                <button
                  type="button"
                  onClick={onResign}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-200 text-xs font-medium whitespace-nowrap cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span>Здатися</span>
                </button>
              )}
            <button
              type="button"
              onClick={onExitToLobby}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#202935] hover:bg-[#2A3544] text-slate-200 text-xs font-medium whitespace-nowrap cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Меню</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};

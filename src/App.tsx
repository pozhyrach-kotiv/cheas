import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  Cpu,
  Crown,
  EyeOff,
  Flame,
  Play,
  Plane,
  ShieldAlert,
  Sparkles,
  Swords,
  Timer,
  Users,
} from 'lucide-react';
import {
  chooseAIDeclarePiece,
  chooseAIMove,
  chooseAIStand,
  maybeTriggerAIAmnesiaAction,
  maybeTriggerAIStandAbility,
} from './chess/ai.ts';
import {
  applyMove,
  applyRealtimeMove,
  confirmSetupReady,
  createInitialState,
  declareDictatorshipPiece,
  finishSubTurn,
  getAvailableCharges,
  getLegalMoves,
  performAmnesiaAction,
  performStandAbility,
  randomizeSetup,
  resetSetup,
  resignGame,
  sanitizeStateForPlayer,
  selectPlayerStand,
  skipMobilization,
  swapSetupPieces,
  toggleFabianQueenSuppress,
} from './chess/engine.ts';
import {
  AIDifficulty,
  ClientGameState,
  Color,
  GameMode,
  GameState,
  MODE_CATALOG,
  Move,
  OpponentType,
  Square,
  StandId,
  oppositeColor,
} from './chess/types.ts';
import { GameArena } from './components/GameArena.tsx';
import { RulesSection } from './components/RulesSection.tsx';
import { useMultiplayerRoom } from './hooks/useMultiplayerRoom.ts';
import { soundEngine } from './utils/sound.ts';

type AppScreen = 'LOBBY' | 'PLAYING';

const MODE_ICONS: Record<GameMode, React.ReactNode> = {
  classic: <Crown className="w-4 h-4" />,
  mongol: <Swords className="w-4 h-4" />,
  pawn_horde: <Users className="w-4 h-4" />,
  hidden_setup: <EyeOff className="w-4 h-4" />,
  iron_hand: <ShieldAlert className="w-4 h-4" />,
  realtime_cd: <Timer className="w-4 h-4" />,
  dictatorship: <ShieldAlert className="w-4 h-4" />,
  fabian: <Flame className="w-4 h-4" />,
  drone_warfare: <Plane className="w-4 h-4" />,
  stand_battle: <Sparkles className="w-4 h-4" />,
  amnesia: <Brain className="w-4 h-4" />,
};

export default function App() {
  const [screen, setScreen] = useState<AppScreen>('LOBBY');
  const [selectedMode, setSelectedMode] = useState<GameMode>('classic');
  const [opponentType, setOpponentType] = useState<OpponentType>('ai');
  const [aiDifficulty, setAiDifficulty] = useState<AIDifficulty>('tactician');
  const [preferredSide, setPreferredSide] = useState<Color | 'random'>('w');
  const [playerName, setPlayerName] = useState('Командир');
  const [joinCode, setJoinCode] = useState('');
  const [joinPreview, setJoinPreview] = useState<{
    code: string;
    mode: GameMode;
  } | null>(null);
  const [muted, setMuted] = useState(false);

  const [localState, setLocalState] = useState<GameState>(() =>
    createInitialState('classic')
  );
  const [humanSide, setHumanSide] = useState<Color>('w');
  const [aiThinking, setAiThinking] = useState(false);

  const mp = useMultiplayerRoom();
  const prevHistoryLenRef = useRef(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
      const clean = roomParam.toUpperCase().trim();
      setOpponentType('online');
      setJoinCode(clean);
      fetch(`/api/rooms/${encodeURIComponent(clean)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && data.mode) {
            setJoinPreview({ code: data.code, mode: data.mode });
            setSelectedMode(data.mode);
          }
        })
        .catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (mp.room && opponentType === 'online') {
      setScreen('PLAYING');
    }
  }, [mp.room, opponentType]);

  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [screen]);

  const activeClientState: ClientGameState = useMemo(() => {
    if (opponentType === 'online' && mp.room) {
      return mp.room.state;
    }
    if (opponentType === 'ai') {
      return sanitizeStateForPlayer(localState, humanSide);
    }
    if (localState.mode === 'hidden_setup' && localState.phase === 'SETUP') {
      const activeSetup = !localState.setupReady.w ? 'w' : 'b';
      return sanitizeStateForPlayer(localState, activeSetup);
    }
    if (localState.mode === 'hidden_setup') {
      return sanitizeStateForPlayer(localState, localState.turn);
    }
    if (localState.mode === 'stand_battle' && localState.phase === 'STAND_SELECT') {
      const activeStandSetup = !localState.standBattle?.w.ready ? 'w' : 'b';
      return sanitizeStateForPlayer(localState, activeStandSetup);
    }
    if (localState.mode === 'stand_battle' || localState.mode === 'amnesia') {
      return sanitizeStateForPlayer(localState, localState.turn);
    }
    return sanitizeStateForPlayer(localState, 'w');
  }, [humanSide, localState, mp.room, opponentType]);

  const activePlayerSide: Color | 'both' | 'spectator' = useMemo(() => {
    if (opponentType === 'online' && mp.room) {
      return mp.room.role;
    }
    if (opponentType === 'ai') return humanSide;
    return 'both';
  }, [humanSide, mp.room, opponentType]);

  const activeLegalMoves: Move[] = useMemo(() => {
    if (opponentType === 'online' && mp.room) {
      return mp.room.legalMoves;
    }
    if (localState.mode === 'realtime_cd') {
      if (opponentType === 'ai') return getLegalMoves(localState, humanSide);
      return [...getLegalMoves(localState, 'w'), ...getLegalMoves(localState, 'b')];
    }
    return getLegalMoves(localState);
  }, [humanSide, localState, mp.room, opponentType]);

  // Audio feedback
  useEffect(() => {
    if (screen !== 'PLAYING') {
      prevHistoryLenRef.current = 0;
      return;
    }
    const len = activeClientState.history.length;
    if (len > prevHistoryLenRef.current) {
      const latest = activeClientState.history[len - 1];
      if (activeClientState.phase === 'GAME_OVER' && activeClientState.result) {
        const iWon =
          activePlayerSide !== 'spectator' &&
          activePlayerSide !== 'both' &&
          activeClientState.result.winner === activePlayerSide;
        soundEngine.playGameOver(iWon || activeClientState.result.winner === 'w');
      } else if (activeClientState.inCheck) {
        soundEngine.playCheck();
      } else if (latest?.isMobilization || latest?.notation.startsWith('★')) {
        soundEngine.playMobilize();
      } else if (latest?.notation.includes('×') || latest?.notation.includes('⌖')) {
        soundEngine.playCapture();
      } else {
        soundEngine.playMove();
      }
    }
    prevHistoryLenRef.current = len;
  }, [
    activeClientState.history,
    activeClientState.inCheck,
    activeClientState.phase,
    activeClientState.result,
    activePlayerSide,
    screen,
  ]);

  // Turn-based AI loop
  const aiColor = oppositeColor(humanSide);
  useEffect(() => {
    if (screen !== 'PLAYING' || opponentType !== 'ai') return;
    if (localState.mode === 'realtime_cd') return;

    const isAiTurn =
      (localState.phase === 'PLAYING' && localState.turn === aiColor) ||
      (localState.phase === 'MOBILIZATION' && localState.pendingMobilization === aiColor) ||
      (localState.phase === 'REAR_STRIKE' && localState.droneRearStrikeColor === aiColor) ||
      ((localState.phase === 'BLITZ_SECOND' || localState.phase === 'TANK_FOLLOWUP') &&
        localState.turn === aiColor) ||
      (localState.phase === 'DECLARE_ORDER' && aiColor === 'w');

    if (!isAiTurn) {
      setAiThinking(false);
      return;
    }

    setAiThinking(true);
    const timer = window.setTimeout(() => {
      setLocalState((prev) => {
        if (prev.phase === 'DECLARE_ORDER' && aiColor === 'w') {
          const pieceId = chooseAIDeclarePiece(prev, 'w');
          return pieceId ? declareDictatorshipPiece(prev, pieceId) : prev;
        }
        let working = maybeTriggerAIStandAbility(prev, aiColor);
        working = maybeTriggerAIAmnesiaAction(working, aiColor);
        const decision = chooseAIMove(working, aiColor, aiDifficulty);
        if (!decision) return working;
        if (decision === 'skip_mobilization') return skipMobilization(working);
        if (decision === 'finish_subturn') return finishSubTurn(working);
        return applyMove(working, decision);
      });
      setAiThinking(false);
    }, 360);

    return () => window.clearTimeout(timer);
  }, [
    aiColor,
    aiDifficulty,
    localState.droneRearStrikeColor,
    localState.fullMoveNumber,
    localState.history.length,
    localState.mode,
    localState.pendingMobilization,
    localState.phase,
    localState.turn,
    opponentType,
    screen,
  ]);

  // Realtime 1s AI interval loop
  useEffect(() => {
    if (
      screen !== 'PLAYING' ||
      opponentType !== 'ai' ||
      localState.mode !== 'realtime_cd' ||
      localState.phase !== 'PLAYING'
    ) {
      return;
    }
    const paceMs = aiDifficulty === 'novice' ? 1600 : aiDifficulty === 'tactician' ? 1150 : 950;
    const interval = window.setInterval(() => {
      setLocalState((prev) => {
        if (prev.mode !== 'realtime_cd' || prev.phase !== 'PLAYING' || !prev.realtime) return prev;
        const now = Date.now();
        if (getAvailableCharges(prev.realtime[aiColor], now) < 1) return prev;
        const mv = chooseAIMove(prev, aiColor, aiDifficulty);
        if (!mv || typeof mv === 'string') return prev;
        try {
          return applyRealtimeMove(prev, aiColor, mv, now);
        } catch {
          return prev;
        }
      });
    }, paceMs);
    return () => window.clearInterval(interval);
  }, [aiColor, aiDifficulty, localState.mode, localState.phase, opponentType, screen]);

  const startLocalOrAiMatch = useCallback(() => {
    const resolvedSide: Color =
      preferredSide === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : preferredSide;
    setHumanSide(resolvedSide);
    setLocalState(createInitialState(selectedMode));
    setAiThinking(false);
    prevHistoryLenRef.current = 0;
    setScreen('PLAYING');
  }, [preferredSide, selectedMode]);

  const handleCreateOnlineRoom = () => {
    const resolvedSide: Color =
      preferredSide === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : preferredSide;
    mp.createRoom(selectedMode, playerName.trim() || 'Командир', resolvedSide);
  };

  const handleJoinOnlineRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim()) return;
    mp.joinRoom(joinCode, playerName.trim() || 'Гравець 2');
  };

  const handleMove = (move: Move) => {
    if (opponentType === 'online') {
      mp.sendMove(move);
      return;
    }
    setLocalState((prev) => {
      try {
        if (prev.mode === 'realtime_cd') {
          const piece = prev.board[move.from.r]?.[move.from.c];
          if (!piece) return prev;
          return applyRealtimeMove(prev, piece.color, move);
        }
        return applyMove(prev, move);
      } catch {
        return prev;
      }
    });
  };

  const handleSetupSwap = (from: Square, to: Square) => {
    if (opponentType === 'online') {
      mp.sendSetupSwap(from, to);
      return;
    }
    const targetColor: Color =
      opponentType === 'ai' ? humanSide : !localState.setupReady.w ? 'w' : 'b';
    setLocalState((prev) => swapSetupPieces(prev, targetColor, from, to));
  };

  const handleSetupRandomize = () => {
    if (opponentType === 'online') {
      mp.sendSetupRandomize();
      return;
    }
    const targetColor: Color =
      opponentType === 'ai' ? humanSide : !localState.setupReady.w ? 'w' : 'b';
    setLocalState((prev) => randomizeSetup(prev, targetColor));
  };

  const handleSetupReset = () => {
    if (opponentType === 'online') {
      mp.sendSetupReset();
      return;
    }
    const targetColor: Color =
      opponentType === 'ai' ? humanSide : !localState.setupReady.w ? 'w' : 'b';
    setLocalState((prev) => resetSetup(prev, targetColor));
  };

  const handleSetupReady = () => {
    if (opponentType === 'online') {
      mp.sendSetupReady();
      return;
    }
    setLocalState((prev) => {
      if (opponentType === 'ai') {
        let next = confirmSetupReady(prev, humanSide);
        next = randomizeSetup(next, aiColor);
        return confirmSetupReady(next, aiColor);
      }
      const targetColor: Color = !prev.setupReady.w ? 'w' : 'b';
      return confirmSetupReady(prev, targetColor);
    });
  };

  const handleSelectStand = (standId: StandId, cloneChoice: 'main' | 'clone') => {
    if (opponentType === 'online') {
      mp.sendSelectStand(standId, cloneChoice);
      return;
    }
    setLocalState((prev) => {
      if (opponentType === 'ai') {
        let next = selectPlayerStand(prev, humanSide, standId, cloneChoice);
        return selectPlayerStand(next, aiColor, chooseAIStand(), 'main');
      }
      const targetColor: Color = !prev.standBattle?.w.ready ? 'w' : 'b';
      return selectPlayerStand(prev, targetColor, standId, cloneChoice);
    });
  };

  const handleStandAbility = (
    ability: Parameters<typeof performStandAbility>[2],
    actorColor?: Color
  ) => {
    if (opponentType === 'online') {
      mp.sendStandAbility(ability);
      return;
    }
    const color = actorColor ?? (opponentType === 'ai' ? humanSide : localState.turn);
    setLocalState((prev) => performStandAbility(prev, color, ability));
  };

  const handleDeclarePiece = (pieceId: string) => {
    if (opponentType === 'online') {
      mp.sendDeclarePiece(pieceId);
      return;
    }
    setLocalState((prev) => declareDictatorshipPiece(prev, pieceId));
  };

  const handleFabianSuppress = (queenId: string) => {
    if (opponentType === 'online') {
      mp.sendFabianSuppress(queenId);
      return;
    }
    setLocalState((prev) => toggleFabianQueenSuppress(prev, queenId));
  };

  const handleAmnesiaAction = (
    kind: 'forgotten_order' | 'swap_pawns',
    actorColor?: Color
  ) => {
    if (opponentType === 'online') {
      mp.sendAmnesiaAction(kind);
      return;
    }
    const color = actorColor ?? (opponentType === 'ai' ? humanSide : localState.turn);
    setLocalState((prev) => performAmnesiaAction(prev, color, { kind }));
  };

  const handleSkipMobilization = () => {
    if (opponentType === 'online') {
      mp.sendSkipMobilization();
      return;
    }
    setLocalState((prev) =>
      prev.phase === 'MOBILIZATION' ? skipMobilization(prev) : finishSubTurn(prev)
    );
  };

  const handleResign = () => {
    if (opponentType === 'online') {
      mp.sendResign();
      return;
    }
    const resignColor = opponentType === 'ai' ? humanSide : localState.turn;
    setLocalState((prev) => resignGame(prev, resignColor));
  };

  const handleRestart = () => {
    if (opponentType === 'online') {
      mp.sendRematch();
      return;
    }
    prevHistoryLenRef.current = 0;
    setLocalState(createInitialState(localState.mode));
  };

  const handleExitToLobby = () => {
    if (opponentType === 'online') {
      mp.leaveRoom();
      if (window.location.search.includes('room=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    }
    setScreen('LOBBY');
  };

  const toggleMute = () => {
    soundEngine.muted = !muted;
    setMuted(!muted);
  };

  const scrollToSection = (id: string) => {
    if (screen !== 'LOBBY') {
      handleExitToLobby();
      window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="min-h-screen bg-[#0F1419] text-[#F1F5F9] flex flex-col">
      <header className="border-b border-white/10 bg-[#121820]/95 backdrop-blur-sm sticky top-0 z-40">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={handleExitToLobby}
            className="font-display text-2xl font-bold tracking-tight text-slate-100 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Королівський Гамбіт
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400">
            <button
              type="button"
              onClick={() => scrollToSection('lobby-modes')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Режими
            </button>
            <button
              type="button"
              onClick={() => {
                setOpponentType('online');
                scrollToSection('lobby-config');
              }}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Онлайн-гра
            </button>
            <button
              type="button"
              onClick={() => {
                setOpponentType('ai');
                scrollToSection('lobby-config');
              }}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Проти ШІ
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('rules-section')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Правила
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => {
                if (screen === 'PLAYING') {
                  handleExitToLobby();
                } else if (opponentType !== 'online') {
                  startLocalOrAiMatch();
                } else {
                  scrollToSection('lobby-config');
                }
              }}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#11161D] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {screen === 'PLAYING' ? 'Нова партія' : 'Почати гру'}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-10">
        {screen === 'PLAYING' ? (
          <GameArena
            state={activeClientState}
            opponentType={opponentType}
            aiDifficulty={aiDifficulty}
            aiThinking={aiThinking}
            playerSide={activePlayerSide}
            legalMoves={activeLegalMoves}
            serverOffsetMs={mp.room?.serverOffsetMs ?? 0}
            muted={muted}
            roomCode={mp.room?.code}
            players={mp.room?.players}
            rematchVotes={mp.room?.rematchVotes}
            errorMessage={mp.error}
            onDismissError={mp.clearError}
            onToggleMute={toggleMute}
            onMove={handleMove}
            onSetupSwap={handleSetupSwap}
            onSetupRandomize={handleSetupRandomize}
            onSetupReset={handleSetupReset}
            onSetupReady={handleSetupReady}
            onSelectStand={handleSelectStand}
            onStandAbility={handleStandAbility}
            onDeclarePiece={handleDeclarePiece}
            onFabianSuppress={handleFabianSuppress}
            onAmnesiaAction={handleAmnesiaAction}
            onSkipMobilization={handleSkipMobilization}
            onResign={handleResign}
            onRestart={handleRestart}
            onExitToLobby={handleExitToLobby}
          />
        ) : (
          <>
            <div className="mb-8">
              <div className="flex items-center gap-2 text-xs text-amber-400/90 font-medium mb-2">
                <span>Тактичний шаховий клуб</span>
                <span aria-hidden="true">·</span>
                <span>11 бойових режимів</span>
                <span aria-hidden="true">·</span>
                <span>ШІ та онлайн-кімнати</span>
              </div>
              <h1 className="font-display text-4xl sm:text-5xl font-bold text-slate-100 tracking-tight max-w-3xl [text-wrap:balance]">
                Класичні та нестандартні шахи для гри з другом або ШІ
              </h1>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div id="lobby-modes" className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between mb-1">
                  <h2 className="text-sm font-semibold text-slate-200">
                    1. Оберіть режим партії
                  </h2>
                  <span className="text-xs text-slate-500">
                    Обрано: {MODE_CATALOG.find((m) => m.id === selectedMode)?.title}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {MODE_CATALOG.map((mode) => {
                    const isSelected = selectedMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setSelectedMode(mode.id)}
                        className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                          isSelected
                            ? 'bg-[#1D2633] border-amber-400/70 shadow-lg'
                            : 'bg-[#161D26] border-white/8 hover:border-white/20 hover:bg-[#19222D]'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div
                            className={`mt-0.5 p-2 rounded-lg shrink-0 ${
                              isSelected
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-[#202935] text-slate-400'
                            }`}
                          >
                            {MODE_ICONS[mode.id]}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-0.5 truncate">
                              <span className={isSelected ? 'text-amber-300 font-medium' : ''}>
                                {mode.badge}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{mode.subtitle}</span>
                            </div>
                            <div className="text-sm font-semibold text-slate-100">
                              {mode.title}
                            </div>
                            <p className="mt-1 text-xs text-slate-400 leading-relaxed line-clamp-3">
                              {mode.description}
                            </p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                id="lobby-config"
                className="lg:col-span-5 lg:sticky lg:top-24 rounded-xl bg-[#161D26] border border-white/10 p-6 space-y-6"
              >
                <div>
                  <h2 className="text-sm font-semibold text-slate-200 mb-3">
                    2. Формат суперника
                  </h2>
                  <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#0F1419] border border-white/8">
                    <button
                      type="button"
                      onClick={() => setOpponentType('ai')}
                      className={`px-2.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        opponentType === 'ai'
                          ? 'bg-[#232D3B] text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Проти ШІ
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpponentType('online')}
                      className={`px-2.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        opponentType === 'online'
                          ? 'bg-[#232D3B] text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Онлайн з другом
                    </button>
                    <button
                      type="button"
                      onClick={() => setOpponentType('local')}
                      className={`px-2.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        opponentType === 'local'
                          ? 'bg-[#232D3B] text-amber-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Удвох
                    </button>
                  </div>
                </div>

                {opponentType === 'ai' && (
                  <div className="space-y-5">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-2">
                        Складність штучного інтелекту
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'novice', label: 'Новачок' },
                            { id: 'tactician', label: 'Тактик' },
                            { id: 'master', label: 'Гросмейстер' },
                          ] as { id: AIDifficulty; label: string }[]
                        ).map((lvl) => (
                          <button
                            key={lvl.id}
                            type="button"
                            onClick={() => setAiDifficulty(lvl.id)}
                            className={`py-2 px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                              aiDifficulty === lvl.id
                                ? 'bg-amber-500/15 border-amber-400/60 text-amber-200'
                                : 'bg-[#0F1419] border-white/8 text-slate-300 hover:border-white/20'
                            }`}
                          >
                            {lvl.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-2">
                        Колір ваших фігур
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'w', label: 'Білі' },
                            { id: 'b', label: 'Чорні' },
                            { id: 'random', label: 'Випадково' },
                          ] as { id: Color | 'random'; label: string }[]
                        ).map((side) => (
                          <button
                            key={side.id}
                            type="button"
                            onClick={() => setPreferredSide(side.id)}
                            className={`py-2 px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                              preferredSide === side.id
                                ? 'bg-amber-500/15 border-amber-400/60 text-amber-200'
                                : 'bg-[#0F1419] border-white/8 text-slate-300 hover:border-white/20'
                            }`}
                          >
                            {side.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={startLocalOrAiMatch}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#11161D] text-sm font-semibold transition-colors cursor-pointer"
                    >
                      <Cpu className="w-4 h-4" />
                      <span>Розпочати партію проти ШІ</span>
                    </button>
                  </div>
                )}

                {opponentType === 'online' && (
                  <div className="space-y-5">
                    <div>
                      <label
                        htmlFor="player-name-input"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Ваше ім’я в партії
                      </label>
                      <input
                        id="player-name-input"
                        type="text"
                        maxLength={24}
                        value={playerName}
                        onChange={(e) => setPlayerName(e.target.value)}
                        placeholder="Командир"
                        className="w-full px-3.5 py-2.5 rounded-lg bg-[#0F1419] border border-white/10 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    {mp.error && (
                      <div className="p-3 rounded-lg bg-red-500/15 border border-red-400/30 text-xs text-red-200">
                        {mp.error}
                      </div>
                    )}

                    <div className="pt-3 border-t border-white/8 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-slate-300">
                          Створити нову кімнату
                        </span>
                        <span className="text-xs text-slate-500">
                          {MODE_CATALOG.find((m) => m.id === selectedMode)?.title}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {(
                          [
                            { id: 'w', label: 'За білих' },
                            { id: 'b', label: 'За чорних' },
                            { id: 'random', label: 'Випадково' },
                          ] as { id: Color | 'random'; label: string }[]
                        ).map((side) => (
                          <button
                            key={side.id}
                            type="button"
                            onClick={() => setPreferredSide(side.id)}
                            className={`py-2 px-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                              preferredSide === side.id
                                ? 'bg-amber-500/15 border-amber-400/60 text-amber-200'
                                : 'bg-[#0F1419] border-white/8 text-slate-300 hover:border-white/20'
                            }`}
                          >
                            {side.label}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={handleCreateOnlineRoom}
                        disabled={mp.status === 'connecting'}
                        className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-[#11161D] text-sm font-semibold transition-colors cursor-pointer"
                      >
                        <Users className="w-4 h-4" />
                        <span>
                          {mp.status === 'connecting'
                            ? 'Створення кімнати…'
                            : 'Створити онлайн-кімнату'}
                        </span>
                      </button>
                    </div>

                    <form
                      onSubmit={handleJoinOnlineRoom}
                      className="pt-4 border-t border-white/8 space-y-2.5"
                    >
                      <label
                        htmlFor="join-code-input"
                        className="block text-xs font-medium text-slate-300"
                      >
                        Або приєднайтеся за кодом друга
                      </label>
                      {joinPreview && joinPreview.code === joinCode.toUpperCase() && (
                        <div className="text-xs text-emerald-300">
                          Кімната знайдена · Режим:{' '}
                          {MODE_CATALOG.find((m) => m.id === joinPreview.mode)?.title}
                        </div>
                      )}
                      <div className="flex gap-2">
                        <input
                          id="join-code-input"
                          type="text"
                          maxLength={8}
                          value={joinCode}
                          onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                          placeholder="Напр. K7P9QM"
                          className="flex-1 px-3.5 py-2.5 rounded-lg bg-[#0F1419] border border-white/10 font-mono-tabular uppercase tracking-widest text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-amber-400"
                        />
                        <button
                          type="submit"
                          disabled={!joinCode.trim() || mp.status === 'connecting'}
                          className="px-4 py-2.5 rounded-lg bg-[#232D3B] hover:bg-[#2F3D50] disabled:opacity-50 text-slate-100 text-xs font-semibold border border-white/10 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Увійти
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {opponentType === 'local' && (
                  <div className="space-y-4">
                    <p className="text-xs text-slate-400 leading-relaxed">
                      Гравці ходять по черзі (або одночасно у вільному темпі 1с) на одному пристрої.
                    </p>
                    <button
                      type="button"
                      onClick={startLocalOrAiMatch}
                      className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#11161D] text-sm font-semibold transition-colors cursor-pointer"
                    >
                      <Play className="w-4 h-4" />
                      <span>Грати удвох на одному екрані</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <RulesSection />
          </>
        )}
      </main>
    </div>
  );
}

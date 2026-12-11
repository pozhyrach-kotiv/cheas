import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClientGameState,
  Color,
  GameMode,
  Move,
  Square,
  StandId,
} from '../chess/types.ts';
import type { performStandAbility } from '../chess/standBattle.ts';

export interface OnlinePlayerInfo {
  name: string;
  connected: boolean;
}

export interface OnlineRoomSnapshot {
  code: string;
  role: Color | 'spectator';
  state: ClientGameState;
  legalMoves: Move[];
  serverOffsetMs: number;
  players: {
    w: OnlinePlayerInfo | null;
    b: OnlinePlayerInfo | null;
  };
  rematchVotes: { w: boolean; b: boolean };
}

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';

export function useMultiplayerRoom() {
  const wsRef = useRef<WebSocket | null>(null);
  const tokenRef = useRef<string | null>(null);
  const roomCodeRef = useRef<string | null>(null);
  const playerNameRef = useRef<string>('Гравець');
  const reconnectTimerRef = useRef<number | null>(null);
  const intentionalCloseRef = useRef(false);

  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [room, setRoom] = useState<OnlineRoomSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);

  const clearReconnect = () => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  };

  const openSocket = useCallback((onOpenAction: (ws: WebSocket) => void) => {
    clearReconnect();
    intentionalCloseRef.current = false;

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      onOpenAction(wsRef.current);
      return;
    }
    if (wsRef.current) {
      intentionalCloseRef.current = true;
      wsRef.current.close();
      intentionalCloseRef.current = false;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws`;
    setStatus('connecting');
    setError(null);

    const ws = new WebSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      setStatus('connected');
      onOpenAction(ws);
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (data.type === 'room:joined') {
          tokenRef.current = data.token;
          roomCodeRef.current = data.code;
        } else if (data.type === 'room:state') {
          const offset =
            typeof data.serverNow === 'number' ? data.serverNow - Date.now() : 0;
          setRoom({
            code: data.code,
            role: data.role,
            state: data.state,
            legalMoves: Array.isArray(data.legalMoves) ? data.legalMoves : [],
            serverOffsetMs: offset,
            players: data.players,
            rematchVotes: data.rematchVotes,
          });
          setError(null);
        } else if (data.type === 'room:error') {
          setError(data.message || 'Помилка з’єднання');
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      setStatus('disconnected');
      if (!intentionalCloseRef.current && roomCodeRef.current && tokenRef.current) {
        reconnectTimerRef.current = window.setTimeout(() => {
          const code = roomCodeRef.current;
          const token = tokenRef.current;
          if (!code || !token) return;
          openSocket((reconnectedWs) => {
            reconnectedWs.send(
              JSON.stringify({
                type: 'room:join',
                code,
                token,
                playerName: playerNameRef.current,
              })
            );
          });
        }, 1500);
      }
    };

    ws.onerror = () => {
      setError('Не вдалося встановити WebSocket-з’єднання');
    };
  }, []);

  const createRoom = useCallback(
    (mode: GameMode, playerName: string, preferredSide: Color) => {
      playerNameRef.current = playerName;
      openSocket((ws) => {
        ws.send(
          JSON.stringify({
            type: 'room:create',
            mode,
            playerName,
            preferredSide,
          })
        );
      });
    },
    [openSocket]
  );

  const joinRoom = useCallback(
    (code: string, playerName: string) => {
      playerNameRef.current = playerName;
      const cleanCode = code.toUpperCase().trim();
      openSocket((ws) => {
        ws.send(
          JSON.stringify({
            type: 'room:join',
            code: cleanCode,
            playerName,
            token: roomCodeRef.current === cleanCode ? tokenRef.current : null,
          })
        );
      });
    },
    [openSocket]
  );

  const leaveRoom = useCallback(() => {
    clearReconnect();
    intentionalCloseRef.current = true;
    roomCodeRef.current = null;
    tokenRef.current = null;
    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
      }
      wsRef.current.close();
      wsRef.current = null;
    }
    setRoom(null);
    setStatus('disconnected');
    setError(null);
  }, []);

  const sendAction = useCallback((payload: Record<string, unknown>) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  }, []);

  const sendMove = useCallback(
    (move: Move) => {
      sendAction({
        type: 'game:move',
        from: move.from,
        to: move.to,
        promotion: move.promotion,
        isRangedStrike: move.isRangedStrike,
        isAAStrike: move.isAAStrike,
        isRearStrike: move.isRearStrike,
      });
    },
    [sendAction]
  );

  const sendSetupSwap = useCallback(
    (from: Square, to: Square) => {
      sendAction({ type: 'game:setup_swap', from, to });
    },
    [sendAction]
  );

  const sendSetupRandomize = useCallback(() => {
    sendAction({ type: 'game:setup_randomize' });
  }, [sendAction]);

  const sendSetupReset = useCallback(() => {
    sendAction({ type: 'game:setup_reset' });
  }, [sendAction]);

  const sendSetupReady = useCallback(() => {
    sendAction({ type: 'game:setup_ready' });
  }, [sendAction]);

  const sendSelectStand = useCallback(
    (standId: StandId, cloneChoice: 'main' | 'clone' = 'main') => {
      sendAction({ type: 'game:select_stand', standId, cloneChoice });
    },
    [sendAction]
  );

  const sendStandAbility = useCallback(
    (ability: Parameters<typeof performStandAbility>[2]) => {
      sendAction({ type: 'game:stand_ability', ability });
    },
    [sendAction]
  );

  const sendDeclarePiece = useCallback(
    (pieceId: string) => {
      sendAction({ type: 'game:declare_piece', pieceId });
    },
    [sendAction]
  );

  const sendFabianSuppress = useCallback(
    (queenId: string) => {
      sendAction({ type: 'game:fabian_suppress', queenId });
    },
    [sendAction]
  );

  const sendAmnesiaAction = useCallback(
    (kind: 'forgotten_order' | 'swap_pawns') => {
      sendAction({ type: 'game:amnesia_action', kind });
    },
    [sendAction]
  );

  const sendSkipMobilization = useCallback(() => {
    sendAction({ type: 'game:skip_mobilization' });
  }, [sendAction]);

  const sendResign = useCallback(() => {
    sendAction({ type: 'game:resign' });
  }, [sendAction]);

  const sendRematch = useCallback(() => {
    sendAction({ type: 'game:rematch' });
  }, [sendAction]);

  useEffect(() => {
    return () => {
      clearReconnect();
      intentionalCloseRef.current = true;
      wsRef.current?.close();
    };
  }, []);

  return {
    status,
    room,
    error,
    clearError: () => setError(null),
    createRoom,
    joinRoom,
    leaveRoom,
    sendMove,
    sendSetupSwap,
    sendSetupRandomize,
    sendSetupReset,
    sendSetupReady,
    sendSelectStand,
    sendStandAbility,
    sendDeclarePiece,
    sendFabianSuppress,
    sendAmnesiaAction,
    sendSkipMobilization,
    sendResign,
    sendRematch,
  };
}

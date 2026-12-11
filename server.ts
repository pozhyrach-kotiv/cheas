import express from 'express';
import http from 'http';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  applyMove,
  applyRealtimeMove,
  confirmSetupReady,
  createInitialState,
  declareDictatorshipPiece,
  finishSubTurn,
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
} from './src/chess/engine.ts';
import type { Color, GameMode, GameState, PieceType, Square, StandId } from './src/chess/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const VALID_MODES = new Set<GameMode>([
  'classic',
  'mongol',
  'pawn_horde',
  'hidden_setup',
  'iron_hand',
  'realtime_cd',
  'dictatorship',
  'fabian',
  'drone_warfare',
  'stand_battle',
  'amnesia',
]);
const VALID_PROMOS = new Set<PieceType>(['q', 'r', 'b', 'n']);
const VALID_STANDS = new Set<StandId>([
  'star_platinum',
  'king_crimson',
  'killer_queen',
  'gold_experience',
  'd4c',
]);

interface PlayerSeat {
  token: string;
  name: string;
  connected: boolean;
  ws: WebSocket | null;
}

interface Room {
  code: string;
  mode: GameMode;
  state: GameState;
  seats: {
    w: PlayerSeat | null;
    b: PlayerSeat | null;
  };
  spectators: Set<WebSocket>;
  rematchVotes: { w: boolean; b: boolean };
  createdAt: number;
  updatedAt: number;
}

interface ClientMeta {
  roomCode: string | null;
  role: Color | 'spectator' | null;
  token: string | null;
  isAlive: boolean;
}

const rooms = new Map<string, Room>();
const clientMeta = new WeakMap<WebSocket, ClientMeta>();

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += alphabet[crypto.randomInt(0, alphabet.length)];
    }
    if (!rooms.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function generateToken(): string {
  return crypto.randomBytes(18).toString('hex');
}

function sanitizePlayerName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 24);
  return trimmed.length > 0 ? trimmed : fallback;
}

function isValidSquare(sq: unknown): sq is Square {
  if (!sq || typeof sq !== 'object') return false;
  const { r, c } = sq as { r?: unknown; c?: unknown };
  return (
    typeof r === 'number' &&
    typeof c === 'number' &&
    Number.isInteger(r) &&
    Number.isInteger(c) &&
    r >= 0 &&
    r <= 7 &&
    c >= 0 &&
    c <= 7
  );
}

function sendJson(ws: WebSocket | null, payload: unknown) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

function buildRoomSnapshot(room: Room, viewerRole: Color | 'spectator') {
  let legalMoves: ReturnType<typeof getLegalMoves> = [];
  if (viewerRole !== 'spectator') {
    if (room.state.mode === 'realtime_cd') {
      legalMoves = getLegalMoves(room.state, viewerRole);
    } else {
      const activeSeat =
        room.state.phase === 'MOBILIZATION'
          ? room.state.pendingMobilization
          : room.state.phase === 'REAR_STRIKE'
          ? room.state.droneRearStrikeColor
          : room.state.phase === 'PLAYING' ||
            room.state.phase === 'BLITZ_SECOND' ||
            room.state.phase === 'TANK_FOLLOWUP'
          ? room.state.turn
          : null;
      if (activeSeat === viewerRole) {
        legalMoves = getLegalMoves(room.state, viewerRole);
      }
    }
  }

  return {
    type: 'room:state',
    code: room.code,
    role: viewerRole,
    serverNow: Date.now(),
    state: sanitizeStateForPlayer(room.state, viewerRole),
    legalMoves,
    players: {
      w: room.seats.w
        ? { name: room.seats.w.name, connected: room.seats.w.connected }
        : null,
      b: room.seats.b
        ? { name: room.seats.b.name, connected: room.seats.b.connected }
        : null,
    },
    rematchVotes: room.rematchVotes,
  };
}

function broadcastRoom(room: Room) {
  room.updatedAt = Date.now();
  if (room.seats.w?.ws) {
    sendJson(room.seats.w.ws, buildRoomSnapshot(room, 'w'));
  }
  if (room.seats.b?.ws) {
    sendJson(room.seats.b.ws, buildRoomSnapshot(room, 'b'));
  }
  for (const spec of room.spectators) {
    sendJson(spec, buildRoomSnapshot(room, 'spectator'));
  }
}

function detachClient(ws: WebSocket) {
  const meta = clientMeta.get(ws);
  if (!meta || !meta.roomCode) return;

  const room = rooms.get(meta.roomCode);
  if (!room) return;

  if (meta.role === 'w' && room.seats.w && room.seats.w.ws === ws) {
    room.seats.w.connected = false;
    room.seats.w.ws = null;
  } else if (meta.role === 'b' && room.seats.b && room.seats.b.ws === ws) {
    room.seats.b.connected = false;
    room.seats.b.ws = null;
  } else if (meta.role === 'spectator') {
    room.spectators.delete(ws);
  }

  meta.roomCode = null;
  meta.role = null;
  broadcastRoom(room);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const rawCode = String(req.params.code || '').toUpperCase().trim();
    if (!/^[A-Z0-9]{4,10}$/.test(rawCode)) {
      res.status(400).json({ error: 'Некоректний код кімнати' });
      return;
    }
    const room = rooms.get(rawCode);
    if (!room) {
      res.status(404).json({ error: 'Кімнату не знайдено' });
      return;
    }
    res.json({
      code: room.code,
      mode: room.mode,
      phase: room.state.phase,
      hasWhite: Boolean(room.seats.w),
      hasBlack: Boolean(room.seats.b),
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 64 * 1024,
  });

  wss.on('connection', (ws) => {
    clientMeta.set(ws, {
      roomCode: null,
      role: null,
      token: null,
      isAlive: true,
    });

    ws.on('pong', () => {
      const meta = clientMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'room:error', message: 'Невалідний формат повідомлення' });
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;
      const meta = clientMeta.get(ws);
      if (!meta) return;

      try {
        if (msg.type === 'room:create') {
          detachClient(ws);
          const mode =
            typeof msg.mode === 'string' && VALID_MODES.has(msg.mode as GameMode)
              ? (msg.mode as GameMode)
              : 'classic';
          const preferredSide = msg.preferredSide === 'b' ? 'b' : 'w';
          const playerName = sanitizePlayerName(msg.playerName, 'Гравець 1');
          const code = generateRoomCode();
          const token = generateToken();

          const room: Room = {
            code,
            mode,
            state: createInitialState(mode),
            seats: {
              w: preferredSide === 'w' ? { token, name: playerName, connected: true, ws } : null,
              b: preferredSide === 'b' ? { token, name: playerName, connected: true, ws } : null,
            },
            spectators: new Set(),
            rematchVotes: { w: false, b: false },
            createdAt: Date.now(),
            updatedAt: Date.now(),
          };
          rooms.set(code, room);

          meta.roomCode = code;
          meta.role = preferredSide;
          meta.token = token;

          sendJson(ws, {
            type: 'room:joined',
            code,
            role: preferredSide,
            token,
          });
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'room:join') {
          detachClient(ws);
          const code = typeof msg.code === 'string' ? msg.code.toUpperCase().trim() : '';
          const room = rooms.get(code);
          if (!room) {
            sendJson(ws, { type: 'room:error', message: 'Кімнату з таким кодом не знайдено' });
            return;
          }

          const providedToken = typeof msg.token === 'string' ? msg.token : null;
          const playerName = sanitizePlayerName(msg.playerName, 'Гравець 2');

          let assignedRole: Color | 'spectator' = 'spectator';
          let assignedToken = providedToken || generateToken();

          if (providedToken && room.seats.w?.token === providedToken) {
            assignedRole = 'w';
            room.seats.w.connected = true;
            room.seats.w.ws = ws;
          } else if (providedToken && room.seats.b?.token === providedToken) {
            assignedRole = 'b';
            room.seats.b.connected = true;
            room.seats.b.ws = ws;
          } else if (!room.seats.w) {
            assignedRole = 'w';
            assignedToken = generateToken();
            room.seats.w = { token: assignedToken, name: playerName, connected: true, ws };
          } else if (!room.seats.b) {
            assignedRole = 'b';
            assignedToken = generateToken();
            room.seats.b = { token: assignedToken, name: playerName, connected: true, ws };
          } else {
            assignedRole = 'spectator';
            room.spectators.add(ws);
          }

          meta.roomCode = code;
          meta.role = assignedRole;
          meta.token = assignedToken;

          sendJson(ws, {
            type: 'room:joined',
            code,
            role: assignedRole,
            token: assignedToken,
          });
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'room:leave') {
          detachClient(ws);
          return;
        }

        if (!meta.roomCode) {
          sendJson(ws, { type: 'room:error', message: 'Ви не перебуваєте в кімнаті' });
          return;
        }
        const room = rooms.get(meta.roomCode);
        if (!room) {
          sendJson(ws, { type: 'room:error', message: 'Кімната більше не існує' });
          return;
        }
        if (meta.role !== 'w' && meta.role !== 'b') {
          sendJson(ws, { type: 'room:error', message: 'Спостерігачі не можуть робити ходи' });
          return;
        }
        const playerColor: Color = meta.role;

        if (msg.type === 'game:setup_swap') {
          if (!isValidSquare(msg.from) || !isValidSquare(msg.to)) return;
          room.state = swapSetupPieces(room.state, playerColor, msg.from, msg.to);
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:setup_randomize') {
          room.state = randomizeSetup(room.state, playerColor);
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:setup_reset') {
          room.state = resetSetup(room.state, playerColor);
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:setup_ready') {
          room.state = confirmSetupReady(room.state, playerColor);
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:select_stand') {
          if (typeof msg.standId !== 'string' || !VALID_STANDS.has(msg.standId as StandId)) {
            return;
          }
          const cloneChoice = msg.cloneChoice === 'clone' ? 'clone' : 'main';
          room.state = selectPlayerStand(room.state, playerColor, msg.standId as StandId, cloneChoice);
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:stand_ability') {
          if (!msg.ability || typeof msg.ability !== 'object') return;
          room.state = performStandAbility(
            room.state,
            playerColor,
            msg.ability as Parameters<typeof performStandAbility>[2]
          );
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:declare_piece') {
          if (typeof msg.pieceId !== 'string') return;
          if (playerColor !== 'w') return;
          room.state = declareDictatorshipPiece(room.state, msg.pieceId);
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:fabian_suppress') {
          if (typeof msg.queenId !== 'string' || playerColor !== 'w') return;
          room.state = toggleFabianQueenSuppress(room.state, msg.queenId);
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:amnesia_action') {
          if (msg.kind !== 'forgotten_order' && msg.kind !== 'swap_pawns') return;
          if (room.state.turn !== playerColor) {
            sendJson(ws, { type: 'room:error', message: 'Зараз хід суперника' });
            return;
          }
          room.state = performAmnesiaAction(room.state, playerColor, { kind: msg.kind });
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:move') {
          if (!isValidSquare(msg.from) || !isValidSquare(msg.to)) {
            sendJson(ws, { type: 'room:error', message: 'Некоректні координати ходу' });
            return;
          }
          const promotion =
            typeof msg.promotion === 'string' && VALID_PROMOS.has(msg.promotion as PieceType)
              ? (msg.promotion as PieceType)
              : undefined;

          if (room.state.mode === 'realtime_cd') {
            room.state = applyRealtimeMove(room.state, playerColor, {
              from: msg.from,
              to: msg.to,
              promotion,
            });
            broadcastRoom(room);
            return;
          }

          const allowedTurn =
            (room.state.phase === 'MOBILIZATION' && room.state.pendingMobilization === playerColor) ||
            (room.state.phase === 'REAR_STRIKE' && room.state.droneRearStrikeColor === playerColor) ||
            ((room.state.phase === 'PLAYING' ||
              room.state.phase === 'BLITZ_SECOND' ||
              room.state.phase === 'TANK_FOLLOWUP') &&
              room.state.turn === playerColor);

          if (!allowedTurn) {
            sendJson(ws, { type: 'room:error', message: 'Зараз хід суперника' });
            return;
          }

          room.state = applyMove(room.state, {
            from: msg.from,
            to: msg.to,
            promotion,
            isRangedStrike: msg.isRangedStrike === true ? true : undefined,
            isAAStrike: msg.isAAStrike === true ? true : undefined,
            isRearStrike: msg.isRearStrike === true ? true : undefined,
          });
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:skip_mobilization') {
          if (
            room.state.phase === 'MOBILIZATION' &&
            room.state.pendingMobilization === playerColor
          ) {
            room.state = skipMobilization(room.state);
            broadcastRoom(room);
          } else if (
            (room.state.phase === 'BLITZ_SECOND' || room.state.phase === 'TANK_FOLLOWUP') &&
            room.state.turn === playerColor
          ) {
            room.state = finishSubTurn(room.state);
            broadcastRoom(room);
          }
          return;
        }

        if (msg.type === 'game:resign') {
          room.state = resignGame(room.state, playerColor);
          broadcastRoom(room);
          return;
        }

        if (msg.type === 'game:rematch') {
          if (room.state.phase !== 'GAME_OVER') return;
          room.rematchVotes[playerColor] = true;
          if (room.rematchVotes.w && room.rematchVotes.b) {
            const prevW = room.seats.w;
            const prevB = room.seats.b;
            room.seats.w = prevB;
            room.seats.b = prevW;
            if (room.seats.w?.ws) {
              const m = clientMeta.get(room.seats.w.ws);
              if (m) m.role = 'w';
            }
            if (room.seats.b?.ws) {
              const m = clientMeta.get(room.seats.b.ws);
              if (m) m.role = 'b';
            }
            room.state = createInitialState(room.mode);
            room.rematchVotes = { w: false, b: false };
          }
          broadcastRoom(room);
          return;
        }
      } catch (err) {
        sendJson(ws, {
          type: 'room:error',
          message: err instanceof Error ? err.message : 'Помилка виконання дії',
        });
      }
    });

    ws.on('close', () => {
      detachClient(ws);
    });
  });

  const interval = setInterval(() => {
    wss.clients.forEach((ws) => {
      const meta = clientMeta.get(ws);
      if (!meta) return;
      if (!meta.isAlive) {
        detachClient(ws);
        ws.terminate();
        return;
      }
      meta.isAlive = false;
      ws.ping();
    });

    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      const noClients =
        !room.seats.w?.connected &&
        !room.seats.b?.connected &&
        room.spectators.size === 0;
      if (noClients && now - room.updatedAt > 2 * 60 * 60 * 1000) {
        rooms.delete(code);
      }
    }
  }, 25000);

  wss.on('close', () => clearInterval(interval));

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();

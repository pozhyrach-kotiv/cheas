export type Color = 'w' | 'b';
export type PieceType = 'k' | 'q' | 'r' | 'b' | 'n' | 'p';
export type VisiblePieceType = PieceType | 'hidden';

export type GameMode =
  | 'classic'
  | 'mongol'
  | 'pawn_horde'
  | 'hidden_setup'
  | 'iron_hand'
  | 'realtime_cd'
  | 'dictatorship'
  | 'fabian'
  | 'drone_warfare'
  | 'stand_battle'
  | 'amnesia';

export type StandId =
  | 'star_platinum'
  | 'king_crimson'
  | 'killer_queen'
  | 'gold_experience'
  | 'd4c';

export type OpponentType = 'ai' | 'online' | 'local';
export type AIDifficulty = 'novice' | 'tactician' | 'master';

export interface Square {
  r: number; // 0 = rank 8 (top), 7 = rank 1 (bottom)
  c: number; // 0 = file a (left), 7 = file h (right)
}

export interface Piece {
  id: string;
  color: Color;
  type: PieceType;
  hasMoved: boolean;
  revealed: boolean;
  // Mode-specific optional metadata
  linkedId?: string;        // Drone Warfare: pairs drone <-> operator pawn
  linkNumber?: number;      // Drone Warfare: visible #1..#6 badge
  isStand?: boolean;        // Stand Battle: the immortal Stand unit
  isClone?: boolean;        // Stand Battle (D4C): true/clone king flag (secret on server)
  transformedTurns?: number;// Stand Battle (Gold Experience): remaining turns as N/B
  originalType?: PieceType; // Stand Battle (Gold Experience): restore to 'p' after turns expire
  usedTankDouble?: boolean; // Dictatorship: Rook already used initial double-move
  // Amnesia mode fields
  idleTurns?: number;       // Consecutive turns without moving
  amnesiaType?: PieceType;  // Temporary forgotten movement role
  neutralTurns?: number;    // Temporarily neutral (cannot move or be captured)
  posHistory?: Square[];    // Last 2 squares for "Де я?" rewind
}

export interface ClientPiece {
  id: string;
  color: Color;
  type: VisiblePieceType;
  hasMoved: boolean;
  revealed: boolean;
  linkedId?: string;
  linkNumber?: number;
  isStand?: boolean;
  isClone?: boolean;
  transformedTurns?: number;
  originalType?: PieceType;
  usedTankDouble?: boolean;
  idleTurns?: number;
  amnesiaType?: PieceType;
  neutralTurns?: number;
  isPanicked?: boolean;
}

export interface Move {
  from: Square;
  to: Square;
  promotion?: PieceType;
  isCastling?: 'K' | 'Q';
  isEnPassant?: boolean;
  isMobilization?: boolean;
  isRangedStrike?: boolean;   // Dictatorship Luftwaffe airstrike (stays in place)
  isAAStrike?: boolean;       // Drone Warfare AA Rook remote shot (stays in place)
  isTankFollowUp?: boolean;   // Dictatorship Tank Rook 2nd move
  isBlitzSecond?: boolean;    // Dictatorship Blitzkrieg 2nd forward move
  isRearStrike?: boolean;     // Drone Warfare Shahed back-rank detonation target
  isStandTeleport?: boolean;  // Stand Battle King Crimson teleport
}

export interface HistoryEntry {
  notation: string;
  color: Color;
  from: Square;
  to: Square;
  isMobilization?: boolean;
  moveNumber: number;
}

export type GamePhase =
  | 'SETUP'
  | 'STAND_SELECT'
  | 'PLAYING'
  | 'MOBILIZATION'
  | 'BLITZ_SECOND'
  | 'TANK_FOLLOWUP'
  | 'DECLARE_ORDER'
  | 'REAR_STRIKE'
  | 'EPITAPH_REDO'
  | 'GAME_OVER';

export interface GameResult {
  winner: Color | 'draw';
  reason:
    | 'checkmate'
    | 'stalemate'
    | 'resign'
    | 'insufficient'
    | 'disconnect'
    | 'king_captured'
    | 'blitzkrieg'
    | 'regime_collapse';
  message: string;
}

export interface ScorchedTile {
  r: number;
  c: number;
  turnsLeft: number;
  byColor: Color;
}

export interface RealtimeClock {
  charges: number;
  lastTickAt: number;
}

export interface DictatorshipState {
  blitzMovesLeft: number; // 2 -> 1 during first 6 turns
  blitzUsedPieceId: string | null;
  tankPieceId: string | null;
  bishopsLost: number;
  bunkerActive: boolean;
  declaredPieceId: string | null;
  lastBlackCaptureSquare: Square | null;
  forbiddenRecaptureBy: 'q' | 'r' | null;
}

export interface FabianState {
  blackHasCaptured: boolean;
  scorchedTiles: ScorchedTile[];
  isolatedQueenAs: Record<string, 'r' | 'b'>; // pieceId -> Rook or Bishop downgrade
  knightCooldownSkip: Record<string, boolean>; // isolated knights skip every 2nd turn
}

export interface StandPlayerState {
  standId: StandId | null;
  ready: boolean;
  cooldown: number;
  requiem: boolean;
  timeStopCharges: number; // Star Platinum > 0 means extra turn active
  epitaphActive: boolean;  // King Crimson waiting to intercept enemy move
  epitaphBannedPieceId: string | null; // piece forced to NOT move after rewind
  epitaphSnapshotJson?: string;
  bombSquares: Square[];   // Killer Queen secret mines
  trueKingId: string | null; // D4C secret true king ID
}

export interface StandBattleState {
  w: StandPlayerState;
  b: StandPlayerState;
  arrowSquare: Square | null; // spawns on move 20
}

export interface AmnesiaState {
  forgottenOrderUsed: { w: boolean; b: boolean };
  pawnSwapCooldown: { w: number; b: number };
  kingDazed: Color | null;
  visitedSquares: Record<string, number>; // "r-c" -> fade count (darkness trail)
  prevSnapshotJson?: string;
}

export interface GameState {
  mode: GameMode;
  phase: GamePhase;
  board: (Piece | null)[][];
  turn: Color;
  enPassantTarget: Square | null;
  halfMoveClock: number;
  fullMoveNumber: number;
  pendingMobilization: Color | null;
  setupReady: { w: boolean; b: boolean };
  history: HistoryEntry[];
  captured: { w: Piece[]; b: Piece[] };
  lastMove: { from: Square; to: Square } | null;
  inCheck: Color | null;
  result: GameResult | null;
  // Extended mode states
  realtime?: { w: RealtimeClock; b: RealtimeClock };
  dictatorship?: DictatorshipState;
  fabian?: FabianState;
  droneRearStrikeColor?: Color | null;
  standBattle?: StandBattleState;
  amnesia?: AmnesiaState;
}

export interface ClientGameState extends Omit<GameState, 'board' | 'captured' | 'standBattle' | 'amnesia'> {
  board: (ClientPiece | null)[][];
  captured: { w: ClientPiece[]; b: ClientPiece[] };
  standBattle?: {
    w: Omit<StandPlayerState, 'epitaphSnapshotJson' | 'bombSquares' | 'trueKingId'> & {
      bombSquares: Square[];
      bombCount: number;
      trueKingId: string | null;
    };
    b: Omit<StandPlayerState, 'epitaphSnapshotJson' | 'bombSquares' | 'trueKingId'> & {
      bombSquares: Square[];
      bombCount: number;
      trueKingId: string | null;
    };
    arrowSquare: Square | null;
  };
  amnesia?: Omit<AmnesiaState, 'prevSnapshotJson'> & {
    canUndo: boolean;
  };
}

export interface ModeInfo {
  id: GameMode;
  title: string;
  subtitle: string;
  description: string;
  rules: string[];
  badge: string;
}

export interface StandInfo {
  id: StandId;
  name: string;
  user: string;
  abilityName: string;
  cooldown: number;
  description: string;
}

export const STAND_CATALOG: StandInfo[] = [
  {
    id: 'star_platinum',
    name: 'Star Platinum',
    user: 'Джотаро Куджо',
    abilityName: 'Za Warudo (Зупинка часу)',
    cooldown: 5,
    description:
      'Раз на 5 ходів зупиняє час і дає 2 ходи поспіль (під час зупинки не можна ставити прямий мат).',
  },
  {
    id: 'king_crimson',
    name: 'King Crimson',
    user: 'Діаволо',
    abilityName: 'Епітафія (Вирізання часу)',
    cooldown: 4,
    description:
      'Скасовує наступний хід суперника (змушує ходити іншою фігурою) і телепортує вашого Короля на 2 клітинки.',
  },
  {
    id: 'killer_queen',
    name: 'Killer Queen',
    user: 'Йошикаге Кіра',
    abilityName: 'Перша бомба + Детонатор',
    cooldown: 2,
    description:
      'Стенд таємно мінує сусідню клітинку чи фігуру. У будь-який свій хід підірвіть ворога на міні!',
  },
  {
    id: 'gold_experience',
    name: 'Gold Experience',
    user: 'Джорно Джованна',
    abilityName: 'Створення життя',
    cooldown: 3,
    description:
      'Перетворює вашого пішака на Коня/Слона на 2 ходи або повертає на дошку збитого союзника.',
  },
  {
    id: 'd4c',
    name: 'D4C',
    user: 'Фанні Валентайн',
    abilityName: 'Паралельні світи',
    cooldown: 4,
    description:
      'Ви маєте двох Королів — справжнього й таємного клона. Загибель клона не завершує партію!',
  },
];

export const MODE_CATALOG: ModeInfo[] = [
  {
    id: 'classic',
    title: 'Класичні шахи',
    subtitle: 'Традиційні правила 8×8',
    badge: 'Стандарт',
    description:
      'Повний класичний набір фігур із рокіруванням, взяттям на проході та перетворенням пішаків.',
    rules: [
      'Стандартна початкова розстановка 16 на 16.',
      'Доступні коротка та довга рокіровки.',
      'Взяття на проході та перетворення пішака на останній лінії.',
    ],
  },
  {
    id: 'mongol',
    title: 'Монгольська навала',
    subtitle: 'Передова кавалерійська орда',
    badge: 'Режим 1',
    description:
      'Увесь передній ряд заповнений бойовими кіньми, пішаки прикривають тил на першій лінії, а замість ферзя — тура.',
    rules: [
      '2-й та 7-й ряди: суцільна лава з 8 бойових коней.',
      '1-й та 8-й ряди: 6 пішаків, тура на місці ферзя (d1/d8) та король (e1/e8).',
      'Миттєвий тиск кавалерії на центр уже з першого ходу.',
    ],
  },
  {
    id: 'pawn_horde',
    title: 'Армія пішаків',
    subtitle: 'Народне ополчення',
    badge: 'Режим 2',
    description:
      'Жодних офіцерів чи ферзів на старті — лише 15 пішаків та один король на кожну сторону.',
    rules: [
      'Замість усіх фігур на першому ряду стоять пішаки й король на e1/e8.',
      'Позиційна боротьба пішакових фаланг і прориви до перетворення.',
      'Пішак, що дійшов до краю дошки, стає будь-якою обраною фігурою.',
    ],
  },
  {
    id: 'hidden_setup',
    title: 'Туман війни',
    subtitle: 'Вільна розстановка та приховані фігури',
    badge: 'Режим 3',
    description:
      'Розставте армію на перших двох лініях як забажаєте. Суперник бачить лише силуети, доки фігура не зробить хід.',
    rules: [
      'Перед боєм вільно переставляйте всі 16 фігур у межах своїх 2 перших рядів.',
      'Усі неходжені фігури приховані від суперника під маскою.',
      'Фігура розкривається назавжди одразу після свого першого ходу.',
    ],
  },
  {
    id: 'iron_hand',
    title: 'Залізна рука',
    subtitle: 'Авторитарний стиль командування',
    badge: 'Режим 4',
    description:
      'Уся ініціатива належить монарху. Фігури діють лише в зоні прямого наказу, але крок короля мобілізує піхоту.',
    rules: [
      'Фігури (крім пішаків) ходять лише якщо старт або фініш у радіусі 2 клітинок від свого короля.',
      'Після кожного ходу короля ви отримуєте бонус — просунути 1 пішака на 1 клітинку вперед.',
      'Король мусить іти попереду війська, поєднуючи агресію та смертельний ризик.',
    ],
  },
  {
    id: 'realtime_cd',
    title: 'Вільний темп 1с',
    subtitle: 'Гра без черги з накопиченням ходів',
    badge: 'Режим 5',
    description:
      'Кожен гравець може ходити будь-коли без очікування черги! Щосекунди накопичується 1 заряд ходу — простої сумуються.',
    rules: [
      'Перезарядка кожного ходу триває рівно 1 секунду.',
      'Якщо ви чекаєте — невитрачені заряди накопичуються для серії миттєвих атак.',
      'Партія триває до прямого захоплення ворожого короля.',
    ],
  },
  {
    id: 'dictatorship',
    title: 'Диктатура: Бліцкриг',
    subtitle: 'Асиметрична армія · Бліцкриг та Бункер',
    badge: 'Режим 6',
    description:
      '17 фігур атаки проти класичної армії: подвійні ходи перші 6 кроків, авіаудари коней, заборона відступу та режим «Бункер».',
    rules: [
      'Бліцкриг (1–6 хід): Диктатура (Білі) рухає 2 різні фігури вперед за один хід; тури мають 1 подвійний прорив.',
      'Люфтваффе (Коні) б’ють через 1 клітинку дистанційно; Слони паралізують сусідні пішаки; заборонено відступати назад.',
      'Конкуренція Ферзя й Тур (не захищають одна одну та не стоять поруч); втрата Тури/Ферзя вмикає жорсткий наказ із Бункера.',
      'Мат до 15-го ходу — перемога Бліцкригу. Втрата обох Слонів — дезертирство пішаків і капітуляція на 25-му ході.',
    ],
  },
  {
    id: 'fabian',
    title: 'Фабіанська стратегія',
    subtitle: 'Ухиляння, випалена земля та партизани',
    badge: 'Режим 7',
    description:
      'Білі не завдають першого удару 10 ходів, натомість відступають подвійним кроком, палять клітинки й відрізають постачання ворогу.',
    rules: [
      'Перші 10 ходів Білі не б’ють першими (лише у відповідь); атаковані фігури відступають на 2× далі або перестрибують союзника.',
      'Відступ на 3+ лінії назад випалює стартову клітинку на 3 ходи (ворожі офіцери не можуть туди стати).',
      'Ізольовані ворожі фігури на половині Білих втрачають силу (Тура — 2 клітинки, Кінь — через хід, Ферзь слабшає); тилові пішаки б’ють назад по діагоналі.',
    ],
  },
  {
    id: 'drone_warfare',
    title: 'Небо під контролем',
    subtitle: 'Оператори дронів, «Шахеди» та ППО',
    badge: 'Режим 8',
    description:
      'Сучасна війна в повітрі: 4 FPV-дрони, 2 крилаті «Шахеди», 3 ЗРК ППО та пішаки-оператори в укритті.',
    rules: [
      '6 дронів (4 Коні + 2 Дами) прив’язані до 6 пішаків-операторів: загибель оператора миттєво збиває його дрон.',
      'Дрони невразливі для піхоти й короля. ППО (Тури) рухається на 1–2 клітинки або дистанційно збиває дрони в радіусі 3.',
      'FPV-коні б’ють як камікадзе (зникають самі); «Шахеди» не перелітають ППО, а досягнувши тилу ворога, підривають 1 фігуру.',
    ],
  },
  {
    id: 'stand_battle',
    title: 'Bizarre Chess: Stand Battle',
    subtitle: 'Битва Стендів та Стріла Реквієму',
    badge: 'Режим 9',
    description:
      'Оберіть культовий Стенд перед боєм! Безсмертний Стенд прикриває Короля в радіусі 3 клітинок, а на 20-му ході падає Стріла Реквієму.',
    rules: [
      'Стенд прив’язаний до Короля (радіус 3), безсмертний, але удари по ньому передаються як Шах Королю.',
      '5 унікальних Стендів: Star Platinum, King Crimson, Killer Queen, Gold Experience та D4C.',
      'На 20-му ході на d4/e5 з’являється Стріла Стенду — перший, хто її візьме, отримує Requiem!',
    ],
  },
  {
    id: 'amnesia',
    title: 'Шахмати з деменцією',
    subtitle: 'Амнезія ролей, плутанина та Старий монарх',
    badge: 'Режим 10',
    description:
      'Цифровий хардкор із туманом у радіусі 2 клітинок, мерехтінням фігур, втратою ролі при простої, нейтральними збоями, дружнім вогнем і примхами Старого монарха.',
    rules: [
      'Амнезія та Сліпа зона: після 3 ходів простою фігура забуває свою роль (поки не походить або не стане поруч Король); бачення лише на 2 клітинки, пройдений шлях темніє, а силуети мерехтять.',
      'Свій–Чужий: кожні 5 ходів випадкова фігура стає нейтральною блокуючою перешкодою; в оточенні 3+ своїх фігура панікує і може вдарити союзника.',
      'Дезорієнтація та Старий монарх: атакована фігура може відкотитися на позицію 2 ходи тому; раз на 4 ходи можна перемішати 2 ворожі пішаки; Король має 50% шанс «забути» про шах і 1× «Забутий наказ» для скасування ходу ворога.',
    ],
  },
];

export const PIECE_NAMES_UK: Record<PieceType, string> = {
  k: 'Король',
  q: 'Ферзь',
  r: 'Тура',
  b: 'Слон',
  n: 'Кінь',
  p: 'Пішак',
};

export const PIECE_VALUES: Record<PieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

export function oppositeColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

export function squareToAlgebraic(sq: Square): string {
  const files = 'abcdefgh';
  return `${files[sq.c]}${8 - sq.r}`;
}

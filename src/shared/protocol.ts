export type Team = 'red' | 'blue';

export type AnimState =
  | 'idle'
  | 'run'
  | 'jump'
  | 'dash'
  | 'attack'
  | 'burst'
  | 'nova'
  | 'hit'
  | 'ko';

export type MatchPhase = 'lobby' | 'playing' | 'ended';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface PlayerSnapshot {
  id: string;
  name: string;
  team: Team;
  isBot: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  ult: number; // 0..100
  anim: AnimState;
  alive: boolean;
  respawnTimer: number;
  kills: number;
  deaths: number;
  crystals: number;
  dashTimer: number;
}

export interface ProjectileSnapshot {
  id: string;
  ownerId: string;
  team: Team;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  radius: number;
  kind: 'bolt' | 'nova';
  age: number;
  maxAge: number;
}

export interface CrystalSnapshot {
  id: string;
  x: number;
  y: number;
  z: number;
  kind: 'gold' | 'cyan' | 'ruby';
  points: number;
  ultGain: number;
  active: boolean;
  respawnAt: number;
}

export interface FeedEntry {
  id: string;
  text: string;
  team: Team | 'neutral';
  timestamp: number;
}

export interface RoomSummary {
  code: string;
  phase: MatchPhase;
  playerCount: number;
  hostId: string;
  botsEnabled: boolean;
  targetScore: number;
  durationSec: number;
  timeRemaining: number;
  redScore: number;
  blueScore: number;
  winner: Team | 'draw' | null;
}

export interface RoomStatePayload {
  room: RoomSummary;
  players: PlayerSnapshot[];
  projectiles: ProjectileSnapshot[];
  crystals: CrystalSnapshot[];
  feed: FeedEntry[];
}

export interface AbilityEventPayload {
  id: string;
  ownerId: string;
  team: Team;
  kind: 'attack' | 'burst' | 'nova' | 'dash' | 'hit' | 'ko' | 'crystal' | 'respawn';
  x: number;
  y: number;
  z: number;
  targetId?: string;
  value?: number;
  crystalKind?: 'gold' | 'cyan' | 'ruby';
  yaw?: number;
}

// Client -> Server messages
export type ClientMessage =
  | { type: 'room:create'; name: string; team: Team; botsEnabled: boolean }
  | { type: 'room:join'; code: string; name: string; team?: Team }
  | { type: 'room:leave' }
  | { type: 'room:team'; team: Team }
  | { type: 'room:bots'; enabled: boolean }
  | { type: 'room:start' }
  | { type: 'room:rematch' }
  | {
      type: 'player:move';
      x: number;
      y: number;
      z: number;
      yaw: number;
      anim: AnimState;
      dashTimer: number;
    }
  | {
      type: 'player:action';
      kind: 'attack' | 'burst' | 'nova' | 'dash';
      x: number;
      y: number;
      z: number;
      yaw: number;
      dirX: number;
      dirY: number;
      dirZ: number;
    };

// Server -> Client messages
export type ServerMessage =
  | { type: 'welcome'; playerId: string }
  | { type: 'room:joined'; code: string; state: RoomStatePayload }
  | { type: 'room:error'; message: string }
  | { type: 'room:left' }
  | { type: 'state:sync'; state: RoomStatePayload }
  | { type: 'fx:event'; event: AbilityEventPayload };

// =============================================================================
// World Constants (shared single source of truth for server & Three.js world)
// =============================================================================
export const ISLAND_RADIUS = 62;
export const WATER_LEVEL = -1.6;
export const TARGET_SCORE = 25;
export const MATCH_DURATION_SEC = 180;
export const MAX_HP = 100;
export const RESPAWN_SECONDS = 3.5;

export const PLAYER_SPEED = 11.2;
export const PLAYER_DASH_SPEED = 27.5;
export const PLAYER_DASH_DURATION = 0.24;
export const PLAYER_JUMP_SPEED = 13.8;
export const GRAVITY = 31.0;

export const COOLDOWNS = {
  attack: 0.34,
  burst: 4.5,
  dash: 1.8,
  nova: 0, // governed by ult === 100
} as const;

export const ABILITY_DAMAGE = {
  attack: 18,
  burst: 34,
  nova: 65,
} as const;

export const ABILITY_RADIUS = {
  burst: 7.2,
  nova: 10.5,
} as const;

export const TEAM_SPAWNS: Record<Team, Vec3[]> = {
  red: [
    { x: -34, y: 0, z: 0 },
    { x: -37, y: 0, z: -6 },
    { x: -37, y: 0, z: 6 },
    { x: -31, y: 0, z: -8 },
    { x: -31, y: 0, z: 8 },
  ],
  blue: [
    { x: 34, y: 0, z: 0 },
    { x: 37, y: 0, z: 6 },
    { x: 37, y: 0, z: -6 },
    { x: 31, y: 0, z: 8 },
    { x: 31, y: 0, z: -8 },
  ],
};

export interface ArenaObstacle {
  x: number;
  z: number;
  r: number;
  h: number;
  kind: 'pillar' | 'rock' | 'shrine';
}

// Central temple pillars arranged in an octagonal ring
const TEMPLE_PILLAR_RADIUS = 13.6;
export const ARENA_OBSTACLES: ArenaObstacle[] = [
  ...Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2 + Math.PI / 8;
    return {
      x: Math.cos(angle) * TEMPLE_PILLAR_RADIUS,
      z: Math.sin(angle) * TEMPLE_PILLAR_RADIUS,
      r: 1.15,
      h: 8.5,
      kind: 'pillar' as const,
    };
  }),
  // Decorative flank rocks for tactical cover
  { x: -20, z: -18, r: 2.3, h: 3.4, kind: 'rock' },
  { x: -18, z: 21, r: 2.6, h: 3.9, kind: 'rock' },
  { x: 20, z: 18, r: 2.3, h: 3.4, kind: 'rock' },
  { x: 18, z: -21, r: 2.6, h: 3.9, kind: 'rock' },
  { x: 0, z: -31, r: 3.0, h: 4.5, kind: 'rock' },
  { x: 0, z: 31, r: 3.0, h: 4.5, kind: 'rock' },
  // Shrine gate posts
  { x: -39.5, z: -5.2, r: 1.1, h: 7.5, kind: 'shrine' },
  { x: -39.5, z: 5.2, r: 1.1, h: 7.5, kind: 'shrine' },
  { x: 39.5, z: -5.2, r: 1.1, h: 7.5, kind: 'shrine' },
  { x: 39.5, z: 5.2, r: 1.1, h: 7.5, kind: 'shrine' },
];

export interface CrystalAnchor {
  x: number;
  z: number;
  kind: 'gold' | 'cyan' | 'ruby';
}

export const CRYSTAL_ANCHORS: CrystalAnchor[] = [
  // Center shrine crown crystal (high value!)
  { x: 0, z: 0, kind: 'gold' },
  // Inner temple ring
  { x: 0, z: -9.5, kind: 'cyan' },
  { x: 0, z: 9.5, kind: 'cyan' },
  { x: -9.5, z: 0, kind: 'ruby' },
  { x: 9.5, z: 0, kind: 'cyan' },
  // Mid meadow lanes
  { x: -20, z: -10, kind: 'cyan' },
  { x: -20, z: 10, kind: 'cyan' },
  { x: 20, z: -10, kind: 'ruby' },
  { x: 20, z: 10, kind: 'ruby' },
  // North & South overlooks
  { x: 0, z: -24, kind: 'gold' },
  { x: 0, z: 24, kind: 'gold' },
  // Outer coastal gems
  { x: -26, z: -26, kind: 'cyan' },
  { x: 26, z: 26, kind: 'cyan' },
  { x: -26, z: 26, kind: 'ruby' },
  { x: 26, z: -26, kind: 'ruby' },
];

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Deterministic heightfield for Aether Isle, shared by server hit validation,
 * AI pathing, Three.js terrain mesh generation, tree grounding, and player physics.
 */
export function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);

  // Soft natural shoreline drop beyond r=46
  const shoreDrop = smoothstep(46, ISLAND_RADIUS + 4, dist) * 5.2;

  // Rolling meadow hills
  const meadow =
    Math.sin(x * 0.065) * Math.cos(z * 0.058) * 0.85 +
    Math.sin((x + z) * 0.042) * 0.55;

  // Central elevated Aether Temple dais (flat top within r=14.6)
  const templeBlend = 1 - smoothstep(14.5, 19.5, dist);
  const templeHeight = 1.65;

  // North & South scenic overlook ridges
  const northRidge =
    Math.exp(-((x * x) / 360 + ((z + 30) * (z + 30)) / 180)) * 2.4;
  const southRidge =
    Math.exp(-((x * x) / 360 + ((z - 30) * (z - 30)) / 180)) * 2.4;

  // Red & Blue team shrine flat terraces
  const redDist = Math.hypot(x + 34.5, z);
  const redBlend = 1 - smoothstep(8.2, 12.6, redDist);
  const blueDist = Math.hypot(x - 34.5, z);
  const blueBlend = 1 - smoothstep(8.2, 12.6, blueDist);

  // Combine terrain layers
  let h = meadow + northRidge + southRidge;
  // Blend temple plateau smoothly so stairs connect nicely
  h = h * (1 - templeBlend) + templeHeight * templeBlend;
  // Flatten team shrine plateaus at y = 1.15
  h = h * (1 - redBlend) + 1.15 * redBlend;
  h = h * (1 - blueBlend) + 1.15 * blueBlend;

  // Apply gentle coastal beach slope
  h -= shoreDrop;

  return h;
}

export function resolveObstacleCollision(
  x: number,
  z: number,
  radius: number
): { x: number; z: number } {
  let outX = x;
  let outZ = z;

  for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
    const obs = ARENA_OBSTACLES[i];
    const dx = outX - obs.x;
    const dz = outZ - obs.z;
    const minDist = obs.r + radius;
    const distSq = dx * dx + dz * dz;
    if (distSq < minDist * minDist) {
      const dist = Math.sqrt(distSq) || 0.0001;
      const push = minDist - dist;
      outX += (dx / dist) * push;
      outZ += (dz / dist) * push;
    }
  }

  // Soft natural shoreline boundary inside playable island
  const maxR = ISLAND_RADIUS - 10.5;
  const d = Math.hypot(outX, outZ);
  if (d > maxR) {
    outX = (outX / d) * maxR;
    outZ = (outZ / d) * maxR;
  }

  return { x: outX, z: outZ };
}

export function getSpawnPosition(team: Team, index: number): Vec3 {
  const list = TEAM_SPAWNS[team];
  const base = list[Math.abs(index) % list.length];
  return {
    x: base.x,
    y: groundHeightAt(base.x, base.z),
    z: base.z,
  };
}

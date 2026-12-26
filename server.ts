import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ABILITY_DAMAGE,
  ABILITY_RADIUS,
  ARENA_OBSTACLES,
  CRYSTAL_ANCHORS,
  MATCH_DURATION_SEC,
  MAX_HP,
  PLAYER_SPEED,
  RESPAWN_SECONDS,
  TARGET_SCORE,
  type AbilityEventPayload,
  type AnimState,
  type ClientMessage,
  type CrystalSnapshot,
  type FeedEntry,
  type MatchPhase,
  type PlayerSnapshot,
  type ProjectileSnapshot,
  type RoomStatePayload,
  type ServerMessage,
  type Team,
  getSpawnPosition,
  groundHeightAt,
  resolveObstacleCollision,
} from './src/shared/protocol.ts';

interface ServerPlayer extends PlayerSnapshot {
  socket: WebSocket | null;
  roomCode: string | null;
  lastAttackAt: number;
  lastBurstAt: number;
  lastDashAt: number;
  aiGoalX: number;
  aiGoalZ: number;
  aiDecisionAt: number;
  aiStrafeDir: number;
}

interface Room {
  code: string;
  hostId: string;
  phase: MatchPhase;
  botsEnabled: boolean;
  redScore: number;
  blueScore: number;
  targetScore: number;
  durationSec: number;
  timeRemaining: number;
  winner: Team | 'draw' | null;
  players: Map<string, ServerPlayer>;
  projectiles: ProjectileSnapshot[];
  crystals: CrystalSnapshot[];
  feed: FeedEntry[];
  lastTickMs: number;
  lastBroadcastMs: number;
  seq: number;
}

const PORT = Number(process.env.PORT || 3000);
const rooms = new Map<string, Room>();
const clients = new Map<WebSocket, ServerPlayer>();

const BOT_NAMES_RED = ['Akira (Bot)', 'Rina (Bot)'];
const BOT_NAMES_BLUE = ['Sora (Bot)', 'Yuki (Bot)'];

function makeId(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}

function makeRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? makeRoomCode() : code;
}

function sanitizeName(raw: string): string {
  const trimmed = String(raw || '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .slice(0, 18);
  return trimmed || 'Warrior';
}

function send(ws: WebSocket | null, msg: ServerMessage): void {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(room: Room, msg: ServerMessage): void {
  const raw = JSON.stringify(msg);
  for (const player of room.players.values()) {
    if (player.socket && player.socket.readyState === WebSocket.OPEN) {
      player.socket.send(raw);
    }
  }
}

function pushFeed(room: Room, text: string, team: Team | 'neutral'): void {
  room.feed.unshift({
    id: makeId('fd'),
    text,
    team,
    timestamp: Date.now(),
  });
  if (room.feed.length > 5) {
    room.feed.length = 5;
  }
}

function createInitialCrystals(): CrystalSnapshot[] {
  return CRYSTAL_ANCHORS.map((anchor, idx) => {
    const h = groundHeightAt(anchor.x, anchor.z);
    const points = anchor.kind === 'gold' ? 2 : 1;
    const ultGain = anchor.kind === 'gold' ? 22 : anchor.kind === 'ruby' ? 18 : 14;
    return {
      id: `cry_${idx}`,
      x: anchor.x,
      y: h + 1.35,
      z: anchor.z,
      kind: anchor.kind,
      points,
      ultGain,
      active: true,
      respawnAt: 0,
    };
  });
}

function serializeRoom(room: Room): RoomStatePayload {
  const players: PlayerSnapshot[] = [];
  for (const p of room.players.values()) {
    players.push({
      id: p.id,
      name: p.name,
      team: p.team,
      isBot: p.isBot,
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: p.yaw,
      hp: p.hp,
      maxHp: p.maxHp,
      ult: p.ult,
      anim: p.anim,
      alive: p.alive,
      respawnTimer: p.respawnTimer,
      kills: p.kills,
      deaths: p.deaths,
      crystals: p.crystals,
      dashTimer: p.dashTimer,
    });
  }
  return {
    room: {
      code: room.code,
      phase: room.phase,
      playerCount: room.players.size,
      hostId: room.hostId,
      botsEnabled: room.botsEnabled,
      targetScore: room.targetScore,
      durationSec: room.durationSec,
      timeRemaining: Math.max(0, Math.ceil(room.timeRemaining)),
      redScore: room.redScore,
      blueScore: room.blueScore,
      winner: room.winner,
    },
    players,
    projectiles: room.projectiles,
    crystals: room.crystals,
    feed: room.feed,
  };
}

function spawnBot(room: Room, team: Team, index: number, name: string): ServerPlayer {
  const pos = getSpawnPosition(team, index + 1);
  return {
    id: makeId('bot'),
    name,
    team,
    isBot: true,
    socket: null,
    roomCode: room.code,
    x: pos.x,
    y: pos.y,
    z: pos.z,
    yaw: team === 'red' ? Math.PI / 2 : -Math.PI / 2,
    hp: MAX_HP,
    maxHp: MAX_HP,
    ult: 20,
    anim: 'idle',
    alive: true,
    respawnTimer: 0,
    kills: 0,
    deaths: 0,
    crystals: 0,
    dashTimer: 0,
    lastAttackAt: 0,
    lastBurstAt: 0,
    lastDashAt: 0,
    aiGoalX: 0,
    aiGoalZ: 0,
    aiDecisionAt: 0,
    aiStrafeDir: Math.random() > 0.5 ? 1 : -1,
  };
}

function syncPracticeBots(room: Room): void {
  // Remove existing bots first if disabled
  if (!room.botsEnabled) {
    for (const [id, p] of room.players) {
      if (p.isBot) room.players.delete(id);
    }
    return;
  }

  let humanRed = 0;
  let humanBlue = 0;
  let botRed = 0;
  let botBlue = 0;
  for (const p of room.players.values()) {
    if (p.isBot) {
      if (p.team === 'red') botRed++;
      else botBlue++;
    } else {
      if (p.team === 'red') humanRed++;
      else humanBlue++;
    }
  }

  // Target 3v3 balanced teams when practice bots are enabled
  const targetPerTeam = 3;
  const needRed = Math.max(0, targetPerTeam - humanRed);
  const needBlue = Math.max(0, targetPerTeam - humanBlue);

  while (botRed > needRed) {
    for (const [id, p] of room.players) {
      if (p.isBot && p.team === 'red') {
        room.players.delete(id);
        botRed--;
        break;
      }
    }
  }
  while (botBlue > needBlue) {
    for (const [id, p] of room.players) {
      if (p.isBot && p.team === 'blue') {
        room.players.delete(id);
        botBlue--;
        break;
      }
    }
  }

  let redIdx = 0;
  while (botRed < needRed) {
    const name = BOT_NAMES_RED[redIdx % BOT_NAMES_RED.length] || `Red Bot ${redIdx + 1}`;
    const b = spawnBot(room, 'red', redIdx + humanRed, name);
    room.players.set(b.id, b);
    botRed++;
    redIdx++;
  }
  let blueIdx = 0;
  while (botBlue < needBlue) {
    const name = BOT_NAMES_BLUE[blueIdx % BOT_NAMES_BLUE.length] || `Blue Bot ${blueIdx + 1}`;
    const b = spawnBot(room, 'blue', blueIdx + humanBlue, name);
    room.players.set(b.id, b);
    botBlue++;
    blueIdx++;
  }
}

function resetPlayerToSpawn(room: Room, player: ServerPlayer): void {
  let teamCount = 0;
  for (const p of room.players.values()) {
    if (p.id === player.id) break;
    if (p.team === player.team) teamCount++;
  }
  const pos = getSpawnPosition(player.team, teamCount);
  player.x = pos.x;
  player.y = pos.y;
  player.z = pos.z;
  player.yaw = player.team === 'red' ? Math.PI / 2 : -Math.PI / 2;
  player.hp = MAX_HP;
  player.alive = true;
  player.respawnTimer = 0;
  player.anim = 'idle';
  player.dashTimer = 0;
}

function startMatch(room: Room): void {
  syncPracticeBots(room);
  room.phase = 'playing';
  room.redScore = 0;
  room.blueScore = 0;
  room.timeRemaining = room.durationSec;
  room.winner = null;
  room.projectiles = [];
  room.crystals = createInitialCrystals();
  room.feed = [];
  for (const p of room.players.values()) {
    p.kills = 0;
    p.deaths = 0;
    p.crystals = 0;
    p.ult = 25;
    p.lastAttackAt = 0;
    p.lastBurstAt = 0;
    p.lastDashAt = 0;
    resetPlayerToSpawn(room, p);
  }
  pushFeed(room, 'Match started — First to 25 wins!', 'neutral');
  broadcast(room, { type: 'state:sync', state: serializeRoom(room) });
}

function finishMatch(room: Room): void {
  if (room.phase === 'ended') return;
  room.phase = 'ended';
  if (room.redScore > room.blueScore) room.winner = 'red';
  else if (room.blueScore > room.redScore) room.winner = 'blue';
  else room.winner = 'draw';
  const label =
    room.winner === 'draw'
      ? 'Match ended in a draw!'
      : `${room.winner === 'red' ? 'Red' : 'Blue'} Team wins the arena!`;
  pushFeed(room, label, room.winner === 'draw' ? 'neutral' : room.winner);
  broadcast(room, { type: 'state:sync', state: serializeRoom(room) });
}

function addScore(room: Room, team: Team, amount: number): void {
  if (room.phase !== 'playing') return;
  if (team === 'red') room.redScore += amount;
  else room.blueScore += amount;
  if (room.redScore >= room.targetScore || room.blueScore >= room.targetScore) {
    finishMatch(room);
  }
}

function emitFx(room: Room, event: AbilityEventPayload): void {
  broadcast(room, { type: 'fx:event', event });
}

function applyDamage(
  room: Room,
  attacker: ServerPlayer,
  target: ServerPlayer,
  amount: number
): void {
  if (room.phase !== 'playing') return;
  if (!target.alive || target.team === attacker.team) return;

  target.hp = Math.max(0, target.hp - amount);
  attacker.ult = Math.min(100, attacker.ult + amount * 0.45);
  target.ult = Math.min(100, target.ult + amount * 0.25);

  emitFx(room, {
    id: makeId('fx'),
    ownerId: attacker.id,
    team: attacker.team,
    kind: 'hit',
    x: target.x,
    y: target.y + 1.3,
    z: target.z,
    targetId: target.id,
    value: amount,
  });

  if (target.hp <= 0) {
    target.alive = false;
    target.deaths += 1;
    target.respawnTimer = RESPAWN_SECONDS;
    target.anim = 'ko';
    attacker.kills += 1;
    attacker.ult = Math.min(100, attacker.ult + 16);

    emitFx(room, {
      id: makeId('fx'),
      ownerId: attacker.id,
      team: attacker.team,
      kind: 'ko',
      x: target.x,
      y: target.y + 1.2,
      z: target.z,
      targetId: target.id,
      value: 3,
    });
    pushFeed(room, `${attacker.name} defeated ${target.name} (+3)`, attacker.team);
    addScore(room, attacker.team, 3);
  }
}

function executeAction(
  room: Room,
  player: ServerPlayer,
  kind: 'attack' | 'burst' | 'nova' | 'dash',
  originX: number,
  originY: number,
  originZ: number,
  yaw: number,
  dirX: number,
  dirY: number,
  dirZ: number
): void {
  if (!player.alive) return;
  const now = Date.now();

  if (kind === 'dash') {
    if (now - player.lastDashAt < 1400) return;
    player.lastDashAt = now;
    player.dashTimer = 0.24;
    emitFx(room, {
      id: makeId('fx'),
      ownerId: player.id,
      team: player.team,
      kind: 'dash',
      x: originX,
      y: originY,
      z: originZ,
      yaw,
    });
    return;
  }

  if (kind === 'attack') {
    if (now - player.lastAttackAt < 260) return;
    player.lastAttackAt = now;
    const len = Math.hypot(dirX, dirY, dirZ) || 1;
    const nx = dirX / len;
    const ny = Math.max(-0.35, Math.min(0.35, dirY / len));
    const nz = dirZ / len;
    const speed = 34;

    room.projectiles.push({
      id: makeId('prj'),
      ownerId: player.id,
      team: player.team,
      x: originX + nx * 1.15,
      y: originY + 1.25 + ny * 0.6,
      z: originZ + nz * 1.15,
      vx: nx * speed,
      vy: ny * speed,
      vz: nz * speed,
      radius: 0.9,
      kind: 'bolt',
      age: 0,
      maxAge: 1.45,
    });

    emitFx(room, {
      id: makeId('fx'),
      ownerId: player.id,
      team: player.team,
      kind: 'attack',
      x: originX,
      y: originY + 1.1,
      z: originZ,
      yaw,
    });
    return;
  }

  if (kind === 'burst') {
    if (now - player.lastBurstAt < 4000) return;
    player.lastBurstAt = now;
    emitFx(room, {
      id: makeId('fx'),
      ownerId: player.id,
      team: player.team,
      kind: 'burst',
      x: originX,
      y: originY,
      z: originZ,
      yaw,
    });
    for (const target of room.players.values()) {
      if (target.team === player.team || !target.alive) continue;
      const dist = Math.hypot(target.x - originX, target.z - originZ);
      if (dist <= ABILITY_RADIUS.burst && Math.abs(target.y - originY) < 4.5) {
        applyDamage(room, player, target, ABILITY_DAMAGE.burst);
      }
    }
    return;
  }

  if (kind === 'nova') {
    if (player.ult < 100) return;
    player.ult = 0;
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    // Target point slightly forward along aim direction
    const strikeX = originX + nx * 7.5;
    const strikeZ = originZ + nz * 7.5;
    const strikeY = groundHeightAt(strikeX, strikeZ);

    emitFx(room, {
      id: makeId('fx'),
      ownerId: player.id,
      team: player.team,
      kind: 'nova',
      x: strikeX,
      y: strikeY,
      z: strikeZ,
      yaw,
    });

    for (const target of room.players.values()) {
      if (target.team === player.team || !target.alive) continue;
      const dist = Math.hypot(target.x - strikeX, target.z - strikeZ);
      if (dist <= ABILITY_RADIUS.nova) {
        applyDamage(room, player, target, ABILITY_DAMAGE.nova);
      }
    }
  }
}

function leaveCurrentRoom(player: ServerPlayer): void {
  if (!player.roomCode) return;
  const room = rooms.get(player.roomCode);
  player.roomCode = null;
  if (!room) return;
  room.players.delete(player.id);

  // Check if any human players remain
  let nextHost: ServerPlayer | null = null;
  for (const p of room.players.values()) {
    if (!p.isBot) {
      nextHost = p;
      break;
    }
  }
  if (!nextHost) {
    rooms.delete(room.code);
    return;
  }
  if (room.hostId === player.id) {
    room.hostId = nextHost.id;
  }
  syncPracticeBots(room);
  pushFeed(room, `${player.name} left the arena`, 'neutral');
  broadcast(room, { type: 'state:sync', state: serializeRoom(room) });
}

function updateBotAI(room: Room, bot: ServerPlayer, dt: number, now: number): void {
  if (!bot.alive) return;

  // Pick nearest active enemy and crystal
  let nearestEnemy: ServerPlayer | null = null;
  let enemyDist = Infinity;
  for (const p of room.players.values()) {
    if (p.team === bot.team || !p.alive) continue;
    const d = Math.hypot(p.x - bot.x, p.z - bot.z);
    if (d < enemyDist) {
      enemyDist = d;
      nearestEnemy = p;
    }
  }

  let nearestCrystal: CrystalSnapshot | null = null;
  let crystalDist = Infinity;
  for (const c of room.crystals) {
    if (!c.active) continue;
    const d = Math.hypot(c.x - bot.x, c.z - bot.z);
    if (d < crystalDist) {
      crystalDist = d;
      nearestCrystal = c;
    }
  }

  if (now > bot.aiDecisionAt) {
    bot.aiDecisionAt = now + 900 + Math.random() * 800;
    bot.aiStrafeDir = Math.random() > 0.5 ? 1 : -1;
    if (nearestCrystal && (crystalDist < 14 || !nearestEnemy || crystalDist < enemyDist * 0.8)) {
      bot.aiGoalX = nearestCrystal.x;
      bot.aiGoalZ = nearestCrystal.z;
    } else if (nearestEnemy) {
      const ang = Math.atan2(nearestEnemy.z - bot.z, nearestEnemy.x - bot.x);
      const orbit = ang + bot.aiStrafeDir * 0.85;
      const desired = Math.min(12, Math.max(7, enemyDist * 0.6));
      bot.aiGoalX = nearestEnemy.x - Math.cos(orbit) * desired;
      bot.aiGoalZ = nearestEnemy.z - Math.sin(orbit) * desired;
    } else {
      bot.aiGoalX = (Math.random() - 0.5) * 24;
      bot.aiGoalZ = (Math.random() - 0.5) * 24;
    }
  }

  const dx = bot.aiGoalX - bot.x;
  const dz = bot.aiGoalZ - bot.z;
  const distGoal = Math.hypot(dx, dz);
  const speed = PLAYER_SPEED * 0.72;
  let nextAnim: AnimState = 'idle';

  if (distGoal > 0.8) {
    const nx = dx / distGoal;
    const nz = dz / distGoal;
    const moved = resolveObstacleCollision(
      bot.x + nx * speed * dt,
      bot.z + nz * speed * dt,
      0.65
    );
    bot.x = moved.x;
    bot.z = moved.z;
    bot.y = groundHeightAt(bot.x, bot.z);
    bot.yaw = Math.atan2(nx, nz);
    nextAnim = 'run';
  }

  if (nearestEnemy) {
    const ex = nearestEnemy.x - bot.x;
    const ez = nearestEnemy.z - bot.z;
    const aimYaw = Math.atan2(ex, ez);
    if (enemyDist < 22) {
      bot.yaw = aimYaw;
      if (bot.ult >= 100 && enemyDist < 12) {
        executeAction(
          room,
          bot,
          'nova',
          bot.x,
          bot.y,
          bot.z,
          aimYaw,
          Math.sin(aimYaw),
          0,
          Math.cos(aimYaw)
        );
        nextAnim = 'nova';
      } else if (enemyDist < 6.4 && now - bot.lastBurstAt > 5600) {
        executeAction(
          room,
          bot,
          'burst',
          bot.x,
          bot.y,
          bot.z,
          aimYaw,
          Math.sin(aimYaw),
          0,
          Math.cos(aimYaw)
        );
        nextAnim = 'burst';
      } else if (now - bot.lastAttackAt > 1150 + Math.random() * 500) {
        const spread = (Math.random() - 0.5) * 0.14;
        const shotYaw = aimYaw + spread;
        executeAction(
          room,
          bot,
          'attack',
          bot.x,
          bot.y,
          bot.z,
          shotYaw,
          Math.sin(shotYaw),
          0,
          Math.cos(shotYaw)
        );
        nextAnim = 'attack';
      }
    }
  }

  bot.anim = nextAnim;
}

function tickRoom(room: Room, now: number): void {
  const dt = Math.min(0.08, (now - room.lastTickMs) / 1000);
  room.lastTickMs = now;
  room.seq++;

  if (room.phase === 'playing') {
    room.timeRemaining -= dt;
    if (room.timeRemaining <= 0) {
      room.timeRemaining = 0;
      finishMatch(room);
    }
  }

  // Update respawns, bots, and crystal collection
  for (const p of room.players.values()) {
    if (p.dashTimer > 0) p.dashTimer = Math.max(0, p.dashTimer - dt);

    if (!p.alive) {
      p.respawnTimer -= dt;
      if (p.respawnTimer <= 0) {
        resetPlayerToSpawn(room, p);
        emitFx(room, {
          id: makeId('fx'),
          ownerId: p.id,
          team: p.team,
          kind: 'respawn',
          x: p.x,
          y: p.y,
          z: p.z,
        });
      }
      continue;
    }

    if (p.isBot && room.phase === 'playing') {
      updateBotAI(room, p, dt, now);
    }

    // Crystal pickup check (works in playing mode, and also lets players explore & grab in lobby? Better only score in playing!)
    if (room.phase === 'playing') {
      for (const c of room.crystals) {
        if (!c.active) continue;
        const dx = p.x - c.x;
        const dz = p.z - c.z;
        const dy = Math.abs(p.y + 1.0 - c.y);
        if (dx * dx + dz * dz < 2.25 * 2.25 && dy < 3.0) {
          c.active = false;
          c.respawnAt = now + (c.kind === 'gold' ? 16000 : 12000);
          p.crystals += 1;
          p.ult = Math.min(100, p.ult + c.ultGain);
          emitFx(room, {
            id: makeId('fx'),
            ownerId: p.id,
            team: p.team,
            kind: 'crystal',
            x: c.x,
            y: c.y,
            z: c.z,
            value: c.points,
            crystalKind: c.kind,
          });
          if (c.kind === 'gold') {
            pushFeed(room, `${p.name} captured a Gold Star Crystal (+${c.points})`, p.team);
          }
          addScore(room, p.team, c.points);
        }
      }
    }
  }

  // Respawn collected crystals
  for (const c of room.crystals) {
    if (!c.active && now >= c.respawnAt) {
      c.active = true;
    }
  }

  // Update projectiles & server-side hit validation
  const survivors: ProjectileSnapshot[] = [];
  for (const prj of room.projectiles) {
    prj.age += dt;
    if (prj.age >= prj.maxAge) continue;

    prj.x += prj.vx * dt;
    prj.y += prj.vy * dt;
    prj.z += prj.vz * dt;

    // Ground hit
    const gh = groundHeightAt(prj.x, prj.z);
    if (prj.y <= gh + 0.15) continue;

    // Obstacle hit
    let hitWall = false;
    for (let i = 0; i < ARENA_OBSTACLES.length; i++) {
      const obs = ARENA_OBSTACLES[i];
      if (prj.y < groundHeightAt(obs.x, obs.z) + obs.h) {
        const dx = prj.x - obs.x;
        const dz = prj.z - obs.z;
        const rr = obs.r + prj.radius * 0.6;
        if (dx * dx + dz * dz < rr * rr) {
          hitWall = true;
          break;
        }
      }
    }
    if (hitWall) continue;

    // Enemy hit
    let hitEnemy = false;
    const owner = room.players.get(prj.ownerId);
    for (const target of room.players.values()) {
      if (target.team === prj.team || !target.alive) continue;
      const dx = prj.x - target.x;
      const dz = prj.z - target.z;
      const dy = prj.y - (target.y + 1.15);
      if (dx * dx + dz * dz < (prj.radius + 0.9) ** 2 && Math.abs(dy) < 1.65) {
        if (owner) {
          applyDamage(room, owner, target, ABILITY_DAMAGE.attack);
        }
        hitEnemy = true;
        break;
      }
    }
    if (!hitEnemy) {
      survivors.push(prj);
    }
  }
  room.projectiles = survivors;

  // Broadcast state at ~20Hz
  if (now - room.lastBroadcastMs >= 50) {
    room.lastBroadcastMs = now;
    broadcast(room, { type: 'state:sync', state: serializeRoom(room) });
  }
}

async function startServer(): Promise<void> {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  wss.on('connection', (ws: WebSocket) => {
    const id = makeId('p');
    const player: ServerPlayer = {
      id,
      name: 'Warrior',
      team: 'blue',
      isBot: false,
      socket: ws,
      roomCode: null,
      x: 0,
      y: groundHeightAt(0, 0),
      z: 0,
      yaw: 0,
      hp: MAX_HP,
      maxHp: MAX_HP,
      ult: 25,
      anim: 'idle',
      alive: true,
      respawnTimer: 0,
      kills: 0,
      deaths: 0,
      crystals: 0,
      dashTimer: 0,
      lastAttackAt: 0,
      lastBurstAt: 0,
      lastDashAt: 0,
      aiGoalX: 0,
      aiGoalZ: 0,
      aiDecisionAt: 0,
      aiStrafeDir: 1,
    };
    clients.set(ws, player);
    send(ws, { type: 'welcome', playerId: id });

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }

      if (msg.type === 'room:create') {
        leaveCurrentRoom(player);
        const code = makeRoomCode();
        const team: Team = msg.team === 'red' ? 'red' : 'blue';
        player.name = sanitizeName(msg.name);
        player.team = team;
        player.roomCode = code;

        const room: Room = {
          code,
          hostId: player.id,
          phase: 'lobby',
          botsEnabled: Boolean(msg.botsEnabled),
          redScore: 0,
          blueScore: 0,
          targetScore: TARGET_SCORE,
          durationSec: MATCH_DURATION_SEC,
          timeRemaining: MATCH_DURATION_SEC,
          winner: null,
          players: new Map([[player.id, player]]),
          projectiles: [],
          crystals: createInitialCrystals(),
          feed: [],
          lastTickMs: Date.now(),
          lastBroadcastMs: 0,
          seq: 0,
        };
        rooms.set(code, room);
        resetPlayerToSpawn(room, player);
        syncPracticeBots(room);
        pushFeed(room, `${player.name} created room ${code}`, team);
        send(ws, { type: 'room:joined', code, state: serializeRoom(room) });
        return;
      }

      if (msg.type === 'room:join') {
        const code = String(msg.code || '').toUpperCase().trim();
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: 'room:error', message: `Room "${code}" was not found.` });
          return;
        }
        leaveCurrentRoom(player);
        player.name = sanitizeName(msg.name);
        if (msg.team === 'red' || msg.team === 'blue') {
          player.team = msg.team;
        } else {
          let redCount = 0;
          let blueCount = 0;
          for (const p of room.players.values()) {
            if (p.isBot) continue;
            if (p.team === 'red') redCount++;
            else blueCount++;
          }
          player.team = redCount <= blueCount ? 'red' : 'blue';
        }
        player.roomCode = code;
        room.players.set(player.id, player);
        syncPracticeBots(room);
        resetPlayerToSpawn(room, player);
        pushFeed(room, `${player.name} joined ${player.team === 'red' ? 'Red' : 'Blue'} Team`, player.team);
        send(ws, { type: 'room:joined', code, state: serializeRoom(room) });
        broadcast(room, { type: 'state:sync', state: serializeRoom(room) });
        return;
      }

      if (msg.type === 'room:leave') {
        leaveCurrentRoom(player);
        send(ws, { type: 'room:left' });
        return;
      }

      if (!player.roomCode) return;
      const room = rooms.get(player.roomCode);
      if (!room) return;

      if (msg.type === 'room:team') {
        const nextTeam: Team = msg.team === 'red' ? 'red' : 'blue';
        player.team = nextTeam;
        syncPracticeBots(room);
        resetPlayerToSpawn(room, player);
        broadcast(room, { type: 'state:sync', state: serializeRoom(room) });
        return;
      }

      if (msg.type === 'room:bots') {
        if (room.hostId !== player.id) return;
        room.botsEnabled = Boolean(msg.enabled);
        syncPracticeBots(room);
        broadcast(room, { type: 'state:sync', state: serializeRoom(room) });
        return;
      }

      if (msg.type === 'room:start' || msg.type === 'room:rematch') {
        if (room.hostId !== player.id && room.phase === 'lobby') return;
        startMatch(room);
        return;
      }

      if (msg.type === 'player:move') {
        if (!player.alive) return;
        const clamped = resolveObstacleCollision(
          Number.isFinite(msg.x) ? msg.x : player.x,
          Number.isFinite(msg.z) ? msg.z : player.z,
          0.55
        );
        const minY = groundHeightAt(clamped.x, clamped.z);
        player.x = clamped.x;
        player.z = clamped.z;
        player.y = Math.max(minY, Math.min(minY + 14, Number.isFinite(msg.y) ? msg.y : minY));
        player.yaw = Number.isFinite(msg.yaw) ? msg.yaw : player.yaw;
        player.anim = msg.anim;
        return;
      }

      if (msg.type === 'player:action') {
        executeAction(
          room,
          player,
          msg.kind,
          Number.isFinite(msg.x) ? msg.x : player.x,
          Number.isFinite(msg.y) ? msg.y : player.y,
          Number.isFinite(msg.z) ? msg.z : player.z,
          Number.isFinite(msg.yaw) ? msg.yaw : player.yaw,
          Number.isFinite(msg.dirX) ? msg.dirX : 0,
          Number.isFinite(msg.dirY) ? msg.dirY : 0,
          Number.isFinite(msg.dirZ) ? msg.dirZ : 1
        );
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(player);
      clients.delete(ws);
    });
  });

  // Authoritative simulation tick (20Hz)
  setInterval(() => {
    const now = Date.now();
    for (const room of rooms.values()) {
      tickRoom(room, now);
    }
  }, 50);

  const isProd = process.env.NODE_ENV === 'production';
  const distPath = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Ultimate Anime Warriors server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

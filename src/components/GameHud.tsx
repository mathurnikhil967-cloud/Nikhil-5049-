import React from 'react';
import {
  Camera,
  Gem,
  LogOut,
  RotateCcw,
  Volume2,
  VolumeX,
  Trophy,
} from 'lucide-react';
import { ISLAND_RADIUS, type RoomStatePayload } from '../shared/protocol';
import type { LocalHudSnapshot } from '../game/engine';

interface GameHudProps {
  roomState: RoomStatePayload;
  hud: LocalHudSnapshot;
  muted: boolean;
  onToggleMute: () => void;
  onResetCamera: () => void;
  onLeave: () => void;
  onRematch: () => void;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export const GameHud: React.FC<GameHudProps> = ({
  roomState,
  hud,
  muted,
  onToggleMute,
  onResetCamera,
  onLeave,
  onRematch,
}) => {
  const { room, feed } = roomState;
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const ultPct = Math.max(0, Math.min(100, hud.ult));
  const radarScale = 44 / ISLAND_RADIUS;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {/* Floating Projected Damage / Crystal Popups */}
      {hud.floatingTexts.map((ft) => (
        <div
          key={ft.id}
          className="font-mono-num pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-sm font-extrabold drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
          style={{
            left: ft.sx,
            top: ft.sy,
            color: ft.color,
            opacity: Math.max(0, 1 - ft.age),
          }}
        >
          {ft.text}
        </div>
      ))}

      {/* Top Row: Left Radar/Stats — Center Scoreboard — Right Utility Icons */}
      <div className="flex items-start justify-between gap-2 px-3 pt-safe sm:px-5">
        {/* Top-Left: Compact Island Radar & Crystal Counter */}
        <div className="hidden items-start gap-2.5 sm:flex">
          <svg
            width="96"
            height="96"
            viewBox="-48 -48 96 96"
            className="rounded-full border border-white/25 bg-slate-950/70 shadow-lg"
            aria-label="Island radar"
          >
            {/* Island outline */}
            <circle cx="0" cy="0" r="40" fill="rgba(45,145,85,0.45)" stroke="rgba(255,255,255,0.22)" strokeWidth="1" />
            <circle cx="0" cy="0" r="11" fill="rgba(241,235,220,0.35)" />
            {/* Shrine anchors */}
            <circle cx={-34.5 * radarScale} cy="0" r="3" fill="rgba(225,29,72,0.75)" />
            <circle cx={34.5 * radarScale} cy="0" r="3" fill="rgba(37,99,235,0.75)" />
            {/* Active crystals */}
            {hud.minimapCrystals.map((c, idx) => (
              <rect
                key={idx}
                x={c.x * radarScale - 1.5}
                y={c.z * radarScale - 1.5}
                width="3"
                height="3"
                transform={`rotate(45 ${c.x * radarScale} ${c.z * radarScale})`}
                fill={c.kind === 'gold' ? '#fbbf24' : c.kind === 'ruby' ? '#fb7185' : '#38bdf8'}
              />
            ))}
            {/* Warriors */}
            {hud.minimapPlayers.map((p, idx) => (
              <circle
                key={idx}
                cx={p.x * radarScale}
                cy={p.z * radarScale}
                r={p.isLocal ? 3.4 : 2.5}
                fill={p.isLocal ? '#ffffff' : p.team === 'red' ? '#f43f5e' : '#38bdf8'}
                stroke={p.isLocal ? '#0f172a' : 'none'}
                strokeWidth="1"
              />
            ))}
          </svg>

          <div className="rounded-xl border border-white/15 bg-slate-950/75 px-3 py-2 text-xs text-slate-200 shadow-lg">
            <div className="flex items-center gap-1.5 font-mono-num font-bold text-amber-300">
              <Gem className="h-3.5 w-3.5" />
              <span>{hud.crystals}</span>
            </div>
            <div className="mt-1 font-mono-num text-[11px] text-slate-300">
              {hud.kills} KO · {hud.deaths} D
            </div>
            <div className="mt-0.5 font-mono-num text-[10px] text-slate-400">
              Room {room.code}
            </div>
          </div>
        </div>

        {/* Top-Center: Red vs Blue Scoreboard */}
        <div className="mx-auto flex items-center gap-3 rounded-2xl border border-white/20 bg-slate-950/82 px-4 py-2 shadow-xl sm:gap-5 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-rose-300">Red</span>
            <span className="font-mono-num text-xl font-extrabold text-white sm:text-2xl">
              {room.redScore}
            </span>
          </div>

          <div className="flex flex-col items-center border-x border-white/15 px-3 sm:px-4">
            <span className="font-mono-num text-sm font-bold text-amber-300 sm:text-base">
              {formatClock(room.timeRemaining)}
            </span>
            <span className="font-mono-num text-[10px] text-slate-300 leading-none">
              Goal {room.targetScore}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono-num text-xl font-extrabold text-white sm:text-2xl">
              {room.blueScore}
            </span>
            <span className="text-[11px] font-bold uppercase tracking-wide text-sky-300">Blue</span>
          </div>
        </div>

        {/* Top-Right: Utility Actions */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            onClick={onResetCamera}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-slate-950/75 text-white transition-colors hover:bg-slate-800"
            aria-label="Center camera"
          >
            <Camera className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-slate-950/75 text-white transition-colors hover:bg-slate-800"
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          >
            {muted ? <VolumeX className="h-4 w-4 text-rose-300" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-slate-950/75 text-white transition-colors hover:bg-slate-800"
            aria-label="Leave match"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Compact Event Feed (top-right below buttons, desktop/tablet) */}
      {feed.length > 0 && room.phase === 'playing' && (
        <div className="pointer-events-none absolute right-4 top-20 hidden max-w-[260px] flex-col items-end gap-1 sm:flex">
          {feed.slice(0, 3).map((entry) => (
            <div
              key={entry.id}
              className="truncate rounded-lg bg-slate-950/65 px-2.5 py-1 text-[11px] font-medium text-slate-100"
            >
              <span
                className={
                  entry.team === 'red'
                    ? 'text-rose-300'
                    : entry.team === 'blue'
                      ? 'text-sky-300'
                      : 'text-amber-200'
                }
              >
                {entry.text}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Bottom-Center: HP & Ultimate Energy Gauges + Subtle Key Hints */}
      {room.phase === 'playing' && (
        <div className="pointer-events-none fixed inset-x-0 bottom-3 flex flex-col items-center gap-1.5 px-4 pb-safe">
          <div className="w-48 rounded-xl border border-white/20 bg-slate-950/80 p-2 shadow-lg sm:w-64">
            <div className="flex items-center justify-between text-[10px] font-bold text-slate-200">
              <span>HP</span>
              <span className="font-mono-num">
                {Math.ceil(hud.hp)}/{hud.maxHp}
              </span>
            </div>
            <div className="mt-0.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className={`h-full transition-[width] duration-150 ${
                  hud.team === 'red' ? 'bg-rose-500' : 'bg-sky-500'
                }`}
                style={{ width: `${hpPct}%` }}
              />
            </div>

            <div className="mt-1.5 flex items-center justify-between text-[10px] font-bold text-amber-200">
              <span>Nova</span>
              <span className="font-mono-num">{Math.floor(ultPct)}%</span>
            </div>
            <div className="mt-0.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full bg-amber-400 transition-[width] duration-150"
                style={{ width: `${ultPct}%` }}
              />
            </div>
          </div>

          <div className="hidden text-[11px] font-medium text-white/80 drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] md:block">
            WASD Move · Drag Look · Space Jump · Shift Dash · J Attack · K Burst · Q Nova
          </div>
        </div>
      )}

      {/* Respawn Overlay */}
      {room.phase === 'playing' && !hud.alive && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center">
          <div className="rounded-2xl border border-white/20 bg-slate-950/82 px-6 py-4 text-center shadow-2xl">
            <div className="font-display text-lg font-bold text-rose-300">Defeated</div>
            <div className="font-mono-num mt-1 text-2xl font-extrabold text-white">
              Respawning in {Math.max(0.1, hud.respawnTimer).toFixed(1)}s
            </div>
          </div>
        </div>
      )}

      {/* End-of-Match Victory / Results Card */}
      {room.phase === 'ended' && (
        <div className="pointer-events-auto fixed inset-0 z-30 flex items-center justify-center bg-slate-950/45 p-4">
          <div className="w-full max-w-md rounded-2xl border border-white/20 bg-slate-950/90 p-6 text-center text-white shadow-2xl">
            <Trophy
              className={`mx-auto h-10 w-10 ${
                room.winner === 'red'
                  ? 'text-rose-400'
                  : room.winner === 'blue'
                    ? 'text-sky-400'
                    : 'text-amber-300'
              }`}
            />
            <h2 className="font-display mt-2 text-2xl font-extrabold">
              {room.winner === 'draw'
                ? 'Draw Match!'
                : room.winner === 'red'
                  ? 'Red Team Wins!'
                  : 'Blue Team Wins!'}
            </h2>
            <div className="font-mono-num mt-3 flex items-center justify-center gap-6 text-3xl font-extrabold">
              <span className="text-rose-400">{room.redScore}</span>
              <span className="text-base text-slate-400">–</span>
              <span className="text-sky-400">{room.blueScore}</span>
            </div>

            <div className="mt-4 max-h-48 overflow-y-auto rounded-xl border border-white/10 bg-slate-900/70 p-2.5 text-left text-xs">
              {roomState.players
                .slice()
                .sort((a, b) => b.kills * 3 + b.crystals - (a.kills * 3 + a.crystals))
                .map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between border-b border-white/5 py-1.5 last:border-b-0"
                  >
                    <span
                      className={`truncate font-semibold ${
                        p.team === 'red' ? 'text-rose-300' : 'text-sky-300'
                      }`}
                    >
                      {p.name}
                    </span>
                    <span className="font-mono-num text-slate-300">
                      {p.kills} KO · {p.crystals} ★
                    </span>
                  </div>
                ))}
            </div>

            <div className="mt-5 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={onRematch}
                className="flex h-11 items-center gap-2 rounded-xl bg-amber-400 px-5 text-sm font-bold text-slate-950 transition-colors hover:bg-amber-300"
              >
                <RotateCcw className="h-4 w-4" />
                Rematch
              </button>
              <button
                type="button"
                onClick={onLeave}
                className="flex h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/20"
              >
                Lobby
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

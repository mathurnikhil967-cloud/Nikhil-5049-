import React, { useState } from 'react';
import { Copy, Check, LogOut, Play, Users, Plus } from 'lucide-react';
import type { RoomStatePayload, Team } from '../shared/protocol';

interface LobbyOverlayProps {
  connected: boolean;
  playerId: string | null;
  roomState: RoomStatePayload | null;
  error: string | null;
  selectedTeam: Team;
  playerName: string;
  onNameChange: (name: string) => void;
  onTeamSelect: (team: Team) => void;
  onCreateRoom: (botsEnabled: boolean) => void;
  onJoinRoom: (code: string) => void;
  onLeaveRoom: () => void;
  onToggleBots: (enabled: boolean) => void;
  onStartMatch: () => void;
}

export const LobbyOverlay: React.FC<LobbyOverlayProps> = ({
  connected,
  playerId,
  roomState,
  error,
  selectedTeam,
  playerName,
  onNameChange,
  onTeamSelect,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onToggleBots,
  onStartMatch,
}) => {
  const [joinCode, setJoinCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase();
  });
  const [copied, setCopied] = useState(false);

  const isHost = roomState ? roomState.room.hostId === playerId : false;

  const copyInviteLink = async () => {
    if (!roomState) return;
    const url = `${window.location.origin}${window.location.pathname}?room=${roomState.room.code}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore clipboard fallback
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  // In-room Waiting Lobby
  if (roomState) {
    const redTeam = roomState.players.filter((p) => p.team === 'red');
    const blueTeam = roomState.players.filter((p) => p.team === 'blue');

    return (
      <div className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center p-4">
        <div className="pointer-events-auto w-full max-w-2xl rounded-2xl border border-white/15 bg-slate-950/84 p-5 text-white shadow-2xl sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-white">
                Aether Isle Lobby
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span>Room Code</span>
                <span className="font-mono-num font-bold text-amber-300 tracking-wider text-sm">
                  {roomState.room.code}
                </span>
                <span aria-hidden="true">·</span>
                <span>Team Deathmatch</span>
                <span aria-hidden="true">·</span>
                <span>First to {roomState.room.targetScore}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={copyInviteLink}
                className="flex h-10 items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
              >
                {copied ? <Check className="h-4 w-4 text-emerald-300" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Link Copied' : 'Invite Friends'}
              </button>
              <button
                type="button"
                onClick={onLeaveRoom}
                className="flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-slate-900 px-3 text-xs font-semibold text-slate-200 transition-colors hover:bg-slate-800 whitespace-nowrap"
                aria-label="Leave room"
              >
                <LogOut className="h-4 w-4" />
                Leave
              </button>
            </div>
          </div>

          {/* Red vs Blue Teams */}
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Red Team */}
            <div className="rounded-xl border border-rose-500/35 bg-rose-950/35 p-3.5">
              <div className="flex items-center justify-between border-b border-rose-400/20 pb-2">
                <span className="font-display text-sm font-bold text-rose-300">Red Team</span>
                <button
                  type="button"
                  onClick={() => onTeamSelect('red')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    selectedTeam === 'red'
                      ? 'bg-rose-600 text-white'
                      : 'bg-rose-900/50 text-rose-200 hover:bg-rose-800/70'
                  }`}
                >
                  {selectedTeam === 'red' ? 'Joined' : 'Switch'}
                </button>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-sm">
                {redTeam.length === 0 ? (
                  <li className="text-xs text-slate-400">Open slot</li>
                ) : (
                  redTeam.map((p) => (
                    <li key={p.id} className="flex items-center justify-between text-slate-100">
                      <span className="truncate font-medium">
                        {p.name}
                        {p.id === playerId ? ' (You)' : ''}
                      </span>
                      {p.id === roomState.room.hostId && (
                        <span className="text-xs text-amber-300">Host</span>
                      )}
                    </li>
                  ))
                )}
              </ul>
            </div>

            {/* Blue Team */}
            <div className="rounded-xl border border-sky-500/35 bg-sky-950/35 p-3.5">
              <div className="flex items-center justify-between border-b border-sky-400/20 pb-2">
                <span className="font-display text-sm font-bold text-sky-300">Blue Team</span>
                <button
                  type="button"
                  onClick={() => onTeamSelect('blue')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    selectedTeam === 'blue'
                      ? 'bg-blue-600 text-white'
                      : 'bg-blue-900/50 text-sky-200 hover:bg-blue-800/70'
                  }`}
                >
                  {selectedTeam === 'blue' ? 'Joined' : 'Switch'}
                </button>
              </div>
              <ul className="mt-2.5 space-y-1.5 text-sm">
                {blueTeam.length === 0 ? (
                  <li className="text-xs text-slate-400">Open slot</li>
                ) : (
                  blueTeam.map((p) => (
                    <li key={p.id} className="flex items-center justify-between text-slate-100">
                      <span className="truncate font-medium">
                        {p.name}
                        {p.id === playerId ? ' (You)' : ''}
                      </span>
                      {p.id === roomState.room.hostId && (
                        <span className="text-xs text-amber-300">Host</span>
                      )}
                    </li>
                  ))
                )}
              </ul>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-200">
              <input
                type="checkbox"
                checked={roomState.room.botsEnabled}
                disabled={!isHost}
                onChange={(e) => onToggleBots(e.target.checked)}
                className="h-4 w-4 accent-amber-400"
              />
              <span>Fill open slots with practice bots (3v3)</span>
            </label>

            {isHost ? (
              <button
                type="button"
                onClick={onStartMatch}
                className="flex h-11 items-center gap-2 rounded-xl bg-amber-400 px-6 text-sm font-bold text-slate-950 shadow-lg transition-transform hover:bg-amber-300 active:scale-95 whitespace-nowrap"
              >
                <Play className="h-4 w-4 fill-current" />
                Start Match
              </button>
            ) : (
              <span className="text-xs text-slate-300">Waiting for host to start the match</span>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Title / Entry Screen — floats cleanly at lower center so the live 3D anime warrior shines above!
  return (
    <div className="pointer-events-none fixed inset-0 z-30 flex flex-col justify-between p-4 sm:p-8">
      {/* Top Hero Title */}
      <div className="pt-safe text-center">
        <h1 className="font-display text-3xl font-extrabold tracking-tight text-white drop-shadow-[0_3px_14px_rgba(0,0,0,0.55)] sm:text-5xl">
          Ultimate Anime Warriors
        </h1>
        <p className="mt-1.5 text-xs font-medium text-sky-50 drop-shadow-[0_2px_8px_rgba(0,0,0,0.65)] sm:text-sm">
          Aether Isle · Red vs Blue Arena · Crystal Rush
        </p>
      </div>

      {/* Bottom Compact Entry Panel */}
      <div className="pointer-events-auto mx-auto mb-2 w-full max-w-lg rounded-2xl border border-white/15 bg-slate-950/82 p-4 text-white shadow-2xl sm:p-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
          <input
            type="text"
            value={playerName}
            onChange={(e) => onNameChange(e.target.value)}
            maxLength={18}
            placeholder="Your warrior name"
            className="h-11 rounded-xl border border-white/20 bg-slate-900/90 px-3.5 text-sm font-medium text-white placeholder-slate-400 outline-none focus:border-sky-400"
            aria-label="Warrior name"
          />

          <div className="flex h-11 items-center gap-1 rounded-xl border border-white/15 bg-slate-900/80 p-1">
            <button
              type="button"
              onClick={() => onTeamSelect('red')}
              className={`h-full rounded-lg px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
                selectedTeam === 'red'
                  ? 'bg-rose-600 text-white'
                  : 'text-rose-200 hover:text-white'
              }`}
            >
              Red
            </button>
            <button
              type="button"
              onClick={() => onTeamSelect('blue')}
              className={`h-full rounded-lg px-3.5 text-xs font-bold transition-colors whitespace-nowrap ${
                selectedTeam === 'blue'
                  ? 'bg-blue-600 text-white'
                  : 'text-sky-200 hover:text-white'
              }`}
            >
              Blue
            </button>
          </div>
        </div>

        {/* Primary Play Actions */}
        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            disabled={!connected}
            onClick={() => onCreateRoom(true)}
            className="flex h-12 items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-extrabold text-slate-950 shadow-lg transition-transform hover:bg-amber-300 active:scale-95 disabled:opacity-50 whitespace-nowrap"
          >
            <Play className="h-4 w-4 fill-current" />
            Play Arena
          </button>

          <button
            type="button"
            disabled={!connected}
            onClick={() => onCreateRoom(false)}
            className="flex h-12 items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 text-sm font-bold text-white transition-colors hover:bg-white/18 active:scale-95 disabled:opacity-50 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            Create Friend Room
          </button>
        </div>

        {/* Join Room with Code */}
        <div className="mt-3 flex items-center gap-2 border-t border-white/10 pt-3">
          <input
            type="text"
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            placeholder="Room code"
            className="font-mono-num h-10 flex-1 rounded-lg border border-white/15 bg-slate-900/90 px-3 text-sm font-semibold tracking-wider text-white placeholder-slate-400 outline-none focus:border-sky-400"
            aria-label="Room code"
          />
          <button
            type="button"
            disabled={!connected || joinCode.length < 4}
            onClick={() => onJoinRoom(joinCode)}
            className="flex h-10 items-center gap-1.5 rounded-lg bg-sky-500 px-4 text-xs font-bold text-slate-950 transition-colors hover:bg-sky-400 disabled:opacity-40 whitespace-nowrap"
          >
            <Users className="h-4 w-4" />
            Join Room
          </button>
        </div>

        {error && (
          <p className="mt-2.5 text-center text-xs font-medium text-rose-300">{error}</p>
        )}
        {!connected && (
          <p className="mt-2 text-center text-xs text-slate-300">Connecting to game server...</p>
        )}
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import type { RoomStatePayload, Team } from './shared/protocol';
import { soundEngine } from './game/audio';
import { GameEngine, type LocalHudSnapshot } from './game/engine';
import { NetworkClient } from './game/network';
import { LobbyOverlay } from './components/LobbyOverlay';
import { GameHud } from './components/GameHud';
import { MobileControls } from './components/MobileControls';

const INITIAL_HUD: LocalHudSnapshot = {
  hp: 100,
  maxHp: 100,
  ult: 25,
  alive: true,
  respawnTimer: 0,
  cdAttack: 0,
  cdBurst: 0,
  cdDash: 0,
  kills: 0,
  deaths: 0,
  crystals: 0,
  team: 'blue',
  floatingTexts: [],
  minimapPlayers: [],
  minimapCrystals: [],
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const netRef = useRef<NetworkClient | null>(null);

  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [roomState, setRoomState] = useState<RoomStatePayload | null>(null);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string>(() => {
    try {
      return localStorage.getItem('uaw_name') || 'Kairo';
    } catch {
      return 'Kairo';
    }
  });
  const [selectedTeam, setSelectedTeam] = useState<Team>('blue');
  const [hud, setHud] = useState<LocalHudSnapshot>(INITIAL_HUD);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new GameEngine(container, {
      onSendMove: (x, y, z, yaw, anim, dashTimer) => {
        netRef.current?.sendMove(x, y, z, yaw, anim, dashTimer);
      },
      onSendAction: (kind, x, y, z, yaw, dirX, dirY, dirZ) => {
        netRef.current?.sendAction(kind, x, y, z, yaw, dirX, dirY, dirZ);
      },
      onHudUpdate: (snapshot) => {
        setHud(snapshot);
      },
    });
    engineRef.current = engine;

    const net = new NetworkClient({
      onConnectionChange: (isConn) => setConnected(isConn),
      onWelcome: (id) => {
        setPlayerId(id);
        engine.setLocalPlayerId(id);
      },
      onRoomJoined: (code, state) => {
        setRoomError(null);
        setRoomState(state);
        engine.applyServerState(state);
        const url = new URL(window.location.href);
        url.searchParams.set('room', code);
        window.history.replaceState({}, '', url.toString());
      },
      onRoomLeft: () => {
        setRoomState(null);
        const url = new URL(window.location.href);
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.toString());
      },
      onRoomError: (message) => {
        setRoomError(message);
      },
      onStateSync: (state) => {
        setRoomState(state);
        engine.applyServerState(state);
      },
      onFxEvent: (event) => {
        engine.handleFxEvent(event);
      },
    });
    netRef.current = net;

    return () => {
      net.dispose();
      engine.dispose();
      netRef.current = null;
      engineRef.current = null;
    };
  }, []);

  const handleNameChange = (name: string) => {
    setPlayerName(name);
    try {
      localStorage.setItem('uaw_name', name);
    } catch {
      // ignore storage errors
    }
  };

  const handleTeamSelect = (team: Team) => {
    soundEngine.unlock();
    setSelectedTeam(team);
    engineRef.current?.setPreviewTeam(team);
    if (roomState) {
      netRef.current?.setTeam(team);
    }
  };

  const handleCreateRoom = (botsEnabled: boolean) => {
    soundEngine.unlock();
    setRoomError(null);
    netRef.current?.createRoom(playerName, selectedTeam, botsEnabled);
  };

  const handleJoinRoom = (code: string) => {
    soundEngine.unlock();
    setRoomError(null);
    netRef.current?.joinRoom(code, playerName, selectedTeam);
  };

  const handleLeaveRoom = () => {
    netRef.current?.leaveRoom();
    setRoomState(null);
    setRoomError(null);
  };

  const handleToggleBots = (enabled: boolean) => {
    netRef.current?.setBots(enabled);
  };

  const handleStartMatch = () => {
    soundEngine.unlock();
    netRef.current?.startMatch();
  };

  const handleRematch = () => {
    soundEngine.unlock();
    netRef.current?.rematch();
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    soundEngine.setMuted(next);
  };

  const inMatch = roomState && roomState.room.phase === 'playing';

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950">
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full touch-none-strict" />

      {/* Title & Real-Time Multiplayer Room Lobby */}
      {(!roomState || roomState.room.phase === 'lobby') && (
        <LobbyOverlay
          connected={connected}
          playerId={playerId}
          roomState={roomState}
          error={roomError}
          selectedTeam={selectedTeam}
          playerName={playerName}
          onNameChange={handleNameChange}
          onTeamSelect={handleTeamSelect}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onLeaveRoom={handleLeaveRoom}
          onToggleBots={handleToggleBots}
          onStartMatch={handleStartMatch}
        />
      )}

      {/* Active Match HUD & End-of-Match Results */}
      {roomState && roomState.room.phase !== 'lobby' && (
        <GameHud
          roomState={roomState}
          hud={hud}
          muted={muted}
          onToggleMute={handleToggleMute}
          onResetCamera={() => engineRef.current?.resetCameraBehindPlayer()}
          onLeave={handleLeaveRoom}
          onRematch={handleRematch}
        />
      )}

      {/* Mobile Touch Joystick & Ability Controls */}
      {inMatch && hud.alive && (
        <MobileControls
          cdAttack={hud.cdAttack}
          cdBurst={hud.cdBurst}
          cdDash={hud.cdDash}
          ult={hud.ult}
          onJoystick={(x, y) => engineRef.current?.setJoystick(x, y)}
          onAttack={() => engineRef.current?.triggerAttack()}
          onBurst={() => engineRef.current?.triggerBurst()}
          onNova={() => engineRef.current?.triggerNova()}
          onJump={() => engineRef.current?.triggerJump()}
          onDash={() => engineRef.current?.triggerDash()}
        />
      )}
    </div>
  );
}

import type {
  AbilityEventPayload,
  AnimState,
  ClientMessage,
  RoomStatePayload,
  ServerMessage,
  Team,
} from '../shared/protocol';

export interface NetworkCallbacks {
  onWelcome: (playerId: string) => void;
  onRoomJoined: (code: string, state: RoomStatePayload) => void;
  onRoomLeft: () => void;
  onRoomError: (message: string) => void;
  onStateSync: (state: RoomStatePayload) => void;
  onFxEvent: (event: AbilityEventPayload) => void;
  onConnectionChange: (connected: boolean) => void;
}

export class NetworkClient {
  private ws: WebSocket | null = null;
  private callbacks: NetworkCallbacks;
  private reconnectTimer = 0;
  private destroyed = false;
  private pending: ClientMessage[] = [];
  public playerId: string | null = null;
  public connected = false;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
    this.connect();
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/ws`;
  }

  private connect(): void {
    if (this.destroyed) return;
    try {
      const ws = new WebSocket(this.getWsUrl());
      this.ws = ws;

      ws.onopen = () => {
        this.connected = true;
        this.callbacks.onConnectionChange(true);
        while (this.pending.length > 0 && ws.readyState === WebSocket.OPEN) {
          const msg = this.pending.shift()!;
          ws.send(JSON.stringify(msg));
        }
      };

      ws.onmessage = (ev) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        switch (msg.type) {
          case 'welcome':
            this.playerId = msg.playerId;
            this.callbacks.onWelcome(msg.playerId);
            break;
          case 'room:joined':
            this.callbacks.onRoomJoined(msg.code, msg.state);
            break;
          case 'room:left':
            this.callbacks.onRoomLeft();
            break;
          case 'room:error':
            this.callbacks.onRoomError(msg.message);
            break;
          case 'state:sync':
            this.callbacks.onStateSync(msg.state);
            break;
          case 'fx:event':
            this.callbacks.onFxEvent(msg.event);
            break;
        }
      };

      ws.onclose = () => {
        this.connected = false;
        this.callbacks.onConnectionChange(false);
        if (!this.destroyed) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 1800);
        }
      };

      ws.onerror = () => {
        // Close event handles reconnect cleanly
      };
    } catch {
      this.connected = false;
      this.callbacks.onConnectionChange(false);
      if (!this.destroyed) {
        this.reconnectTimer = window.setTimeout(() => this.connect(), 2000);
      }
    }
  }

  public send(msg: ClientMessage, queueIfClosed = true): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (queueIfClosed && this.pending.length < 20) {
      this.pending.push(msg);
    }
  }

  public createRoom(name: string, team: Team, botsEnabled: boolean): void {
    this.send({ type: 'room:create', name, team, botsEnabled });
  }

  public joinRoom(code: string, name: string, team?: Team): void {
    this.send({ type: 'room:join', code: code.toUpperCase().trim(), name, team });
  }

  public leaveRoom(): void {
    this.send({ type: 'room:leave' }, false);
  }

  public setTeam(team: Team): void {
    this.send({ type: 'room:team', team });
  }

  public setBots(enabled: boolean): void {
    this.send({ type: 'room:bots', enabled });
  }

  public startMatch(): void {
    this.send({ type: 'room:start' });
  }

  public rematch(): void {
    this.send({ type: 'room:rematch' });
  }

  public sendMove(
    x: number,
    y: number,
    z: number,
    yaw: number,
    anim: AnimState,
    dashTimer: number
  ): void {
    this.send({ type: 'player:move', x, y, z, yaw, anim, dashTimer }, false);
  }

  public sendAction(
    kind: 'attack' | 'burst' | 'nova' | 'dash',
    x: number,
    y: number,
    z: number,
    yaw: number,
    dirX: number,
    dirY: number,
    dirZ: number
  ): void {
    this.send({ type: 'player:action', kind, x, y, z, yaw, dirX, dirY, dirZ }, false);
  }

  public dispose(): void {
    this.destroyed = true;
    window.clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

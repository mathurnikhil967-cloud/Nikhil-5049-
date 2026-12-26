import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  COOLDOWNS,
  GRAVITY,
  PLAYER_DASH_DURATION,
  PLAYER_DASH_SPEED,
  PLAYER_JUMP_SPEED,
  PLAYER_SPEED,
  type AbilityEventPayload,
  type AnimState,
  type CrystalSnapshot,
  type MatchPhase,
  type PlayerSnapshot,
  type ProjectileSnapshot,
  type RoomStatePayload,
  type Team,
  groundHeightAt,
  resolveObstacleCollision,
} from '../shared/protocol';
import { soundEngine } from './audio';
import { createAnimeWarrior, type CharacterRig } from './character';
import { createProceduralTextures } from './textures';
import { buildWorld } from './world';

export interface FloatingText {
  id: number;
  text: string;
  color: string;
  sx: number;
  sy: number;
  age: number;
}

export interface LocalHudSnapshot {
  hp: number;
  maxHp: number;
  ult: number;
  alive: boolean;
  respawnTimer: number;
  cdAttack: number; // remaining seconds
  cdBurst: number;
  cdDash: number;
  kills: number;
  deaths: number;
  crystals: number;
  team: Team;
  floatingTexts: FloatingText[];
  minimapPlayers: Array<{ x: number; z: number; team: Team; isLocal: boolean }>;
  minimapCrystals: Array<{ x: number; z: number; kind: 'gold' | 'cyan' | 'ruby' }>;
}

interface ActiveFx {
  mesh: THREE.Object3D;
  kind: 'ring' | 'beam' | 'spark' | 'slash';
  age: number;
  maxAge: number;
  vx?: number;
  vy?: number;
  vz?: number;
  baseScale?: number;
  targetScale?: number;
}

interface ProjectileVisual {
  group: THREE.Group;
  team: Team;
}

export interface EngineCallbacks {
  onSendMove: (x: number, y: number, z: number, yaw: number, anim: AnimState, dashTimer: number) => void;
  onSendAction: (
    kind: 'attack' | 'burst' | 'nova' | 'dash',
    x: number,
    y: number,
    z: number,
    yaw: number,
    dirX: number,
    dirY: number,
    dirZ: number
  ) => void;
  onHudUpdate: (hud: LocalHudSnapshot) => void;
}

// Pre-allocated math helpers for zero GC inside render loop
const _camDesired = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _projVec = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class GameEngine {
  private container: HTMLDivElement;
  private callbacks: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private textures: ReturnType<typeof createProceduralTextures>;
  private world: ReturnType<typeof buildWorld>;

  private localRig: CharacterRig;
  private remoteRigs = new Map<string, CharacterRig>();
  private projectileMeshes = new Map<string, ProjectileVisual>();
  private activeFx: ActiveFx[] = [];
  private fxGroup = new THREE.Group();

  // Shared VFX geometries & materials
  private sparkGeo = new THREE.OctahedronGeometry(0.18, 0);
  private ringGeo = new THREE.RingGeometry(0.75, 1.0, 32);
  private beamGeo = new THREE.CylinderGeometry(1.1, 2.2, 42, 20, 1, true);
  private slashGeo = new THREE.TorusGeometry(1.6, 0.14, 8, 24, Math.PI * 0.9);
  private boltCoreGeo = new THREE.SphereGeometry(0.45, 12, 10);
  private boltRingGeo = new THREE.TorusGeometry(0.68, 0.08, 6, 16);

  // Lifecycle
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = performance.now();
  private elapsed = 0;
  private lastNetMoveMs = 0;
  private lastHudPushMs = 0;

  // Game & Network state mirrors
  private phase: MatchPhase = 'lobby';
  private localPlayerId: string | null = null;
  private localTeam: Team = 'blue';
  private latestState: RoomStatePayload | null = null;

  // Local player physics
  private px = 0;
  private py = 1.65;
  private pz = 0;
  private vx = 0;
  private vy = 0;
  private vz = 0;
  private yaw = Math.PI;
  private grounded = true;
  private jumpsUsed = 0;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;
  private dashTimer = 0;
  private dashDirX = 0;
  private dashDirZ = 1;
  private anim: AnimState = 'idle';
  private actionAnimTimer = 0;

  // Ability cooldowns
  private cdAttack = 0;
  private cdBurst = 0;
  private cdDash = 0;

  // Camera orbit state
  private camYaw = 0;
  private camPitch = 0.42;
  private camDist = 11.5;
  private shakeAmp = 0;
  private fovTarget = 58;
  private draggingCamera = false;
  private dragPointerId: number | null = null;
  private dragLastX = 0;
  private dragLastY = 0;

  // Input state
  private keys = new Set<string>();
  private joyX = 0;
  private joyY = 0;

  // Floating 2D damage/crystal popups
  private floatTexts: Array<{
    id: number;
    text: string;
    color: string;
    wx: number;
    wy: number;
    wz: number;
    age: number;
  }> = [];
  private nextFloatId = 1;

  // Context loss guard
  private onContextLost: (e: Event) => void;
  private onResizeBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: (e: PointerEvent) => void;
  private onWheelBound: (e: WheelEvent) => void;

  constructor(container: HTMLDivElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9bd7f8);
    this.scene.fog = new THREE.FogExp2(0x9bd7f8, 0.0046);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.25, 360);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // Zero-dependency PMREM studio environment reflection
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Balanced warm sun key + cool sky hemisphere + subtle rim light
    const hemi = new THREE.HemisphereLight(0xbbe8ff, 0x3b6e3f, 0.85);
    hemi.position.set(0, 60, 0);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
    sun.position.set(42, 56, -34);
    sun.castShadow = !this.isSoftwareGl;
    if (sun.castShadow) {
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.near = 5;
      sun.shadow.camera.far = 160;
      const d = 56;
      sun.shadow.camera.left = -d;
      sun.shadow.camera.right = d;
      sun.shadow.camera.top = d;
      sun.shadow.camera.bottom = -d;
      sun.shadow.bias = -0.0005;
      sun.shadow.normalBias = 0.03;
    }
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.65);
    rim.position.set(-40, 22, 42);
    this.scene.add(rim);

    // Procedural textures & Aether Isle world
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.world = buildWorld(this.scene, this.textures, this.isSoftwareGl);
    this.scene.add(this.fxGroup);

    // Local warrior showcase positioned on center temple terrace
    this.localRig = createAnimeWarrior(this.localTeam, this.textures, this.isSoftwareGl);
    this.py = groundHeightAt(0, 0);
    this.localRig.root.position.set(this.px, this.py, this.pz);
    this.scene.add(this.localRig.root);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Event listeners
    this.onContextLost = (e) => {
      e.preventDefault();
    };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost);

    this.onResizeBound = this.handleResize.bind(this);
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onPointerDownBound = this.handlePointerDown.bind(this);
    this.onPointerMoveBound = this.handlePointerMove.bind(this);
    this.onPointerUpBound = this.handlePointerUp.bind(this);
    this.onWheelBound = this.handleWheel.bind(this);

    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('pointercancel', this.onPointerUpBound);
    this.renderer.domElement.addEventListener('wheel', this.onWheelBound, { passive: true });

    this.startLoop();
  }

  public setLocalPlayerId(id: string): void {
    this.localPlayerId = id;
  }

  public setPreviewTeam(team: Team): void {
    if (this.localTeam !== team) {
      this.localTeam = team;
      this.localRig.setTeam(team, this.textures);
    }
  }

  public applyServerState(state: RoomStatePayload): void {
    const prevPhase = this.phase;
    this.latestState = state;
    this.phase = state.room.phase;

    const me = state.players.find((p) => p.id === this.localPlayerId);
    if (me) {
      if (this.localTeam !== me.team) {
        this.localTeam = me.team;
        this.localRig.setTeam(me.team, this.textures);
      }
      // Snap local position when match starts or player respawns
      if (prevPhase !== 'playing' && this.phase === 'playing') {
        this.px = me.x;
        this.py = me.y;
        this.pz = me.z;
        this.yaw = me.yaw;
        this.camYaw = me.yaw;
        this.vy = 0;
        this.grounded = true;
      }
      if (!me.alive) {
        this.anim = 'ko';
      }
    }

    // Sync remote players & practice bots
    const seen = new Set<string>();
    for (const p of state.players) {
      if (p.id === this.localPlayerId) continue;
      seen.add(p.id);
      let rig = this.remoteRigs.get(p.id);
      if (!rig) {
        rig = createAnimeWarrior(p.team, this.textures, this.isSoftwareGl);
        rig.root.position.set(p.x, p.y, p.z);
        rig.root.rotation.y = p.yaw;
        this.scene.add(rig.root);
        this.remoteRigs.set(p.id, rig);
      } else if (rig.team !== p.team) {
        rig.setTeam(p.team, this.textures);
      }
    }
    for (const [id, rig] of this.remoteRigs) {
      if (!seen.has(id)) {
        this.scene.remove(rig.root);
        rig.dispose();
        this.remoteRigs.delete(id);
      }
    }

    // Sync projectile visuals
    const prjSeen = new Set<string>();
    for (const prj of state.projectiles) {
      prjSeen.add(prj.id);
      let pv = this.projectileMeshes.get(prj.id);
      if (!pv) {
        const g = new THREE.Group();
        const col = prj.team === 'red' ? 0xf43f5e : 0x38bdf8;
        const core = new THREE.Mesh(
          this.boltCoreGeo,
          new THREE.MeshBasicMaterial({ color: 0xffffff })
        );
        const halo = new THREE.Mesh(
          this.boltRingGeo,
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9 })
        );
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.textures.glowMap,
            color: col,
            transparent: true,
            opacity: 0.85,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          })
        );
        sprite.scale.set(2.4, 2.4, 1);
        g.add(core, halo, sprite);
        g.position.set(prj.x, prj.y, prj.z);
        this.fxGroup.add(g);
        pv = { group: g, team: prj.team };
        this.projectileMeshes.set(prj.id, pv);
      } else {
        pv.group.position.lerp(new THREE.Vector3(prj.x, prj.y, prj.z), 0.55);
      }
    }
    for (const [id, pv] of this.projectileMeshes) {
      if (!prjSeen.has(id)) {
        this.fxGroup.remove(pv.group);
        this.projectileMeshes.delete(id);
      }
    }
  }

  public handleFxEvent(ev: AbilityEventPayload): void {
    const color =
      ev.kind === 'crystal'
        ? ev.crystalKind === 'gold'
          ? 0xfbbf24
          : ev.crystalKind === 'ruby'
            ? 0xfb7185
            : 0x38bdf8
        : ev.team === 'red'
          ? 0xf43f5e
          : 0x38bdf8;

    if (ev.kind === 'attack') {
      this.spawnSlashArc(ev.x, ev.y, ev.z, ev.yaw ?? 0, color);
      if (ev.ownerId === this.localPlayerId) soundEngine.playAttack();
    } else if (ev.kind === 'burst') {
      this.spawnRing(ev.x, ev.y + 0.25, ev.z, color, 0.8, 7.6, 0.45);
      this.spawnSparks(ev.x, ev.y + 1.0, ev.z, color, 14, 9);
      if (ev.ownerId === this.localPlayerId) {
        soundEngine.playBurst();
        this.shakeAmp = Math.max(this.shakeAmp, 0.36);
      }
    } else if (ev.kind === 'nova') {
      this.spawnBeam(ev.x, ev.y, ev.z, color, 0.95);
      this.spawnRing(ev.x, ev.y + 0.28, ev.z, color, 1.0, 11.2, 0.68);
      this.spawnRing(ev.x, ev.y + 0.35, ev.z, 0xffffff, 0.5, 8.8, 0.46);
      this.spawnSparks(ev.x, ev.y + 1.8, ev.z, color, 20, 13);
      soundEngine.playNova();
      this.shakeAmp = Math.max(this.shakeAmp, 0.65);
      this.fovTarget = 64;
    } else if (ev.kind === 'dash') {
      this.spawnRing(ev.x, ev.y + 0.8, ev.z, color, 0.4, 2.2, 0.28);
      if (ev.ownerId === this.localPlayerId) soundEngine.playDash();
    } else if (ev.kind === 'hit') {
      this.spawnSparks(ev.x, ev.y, ev.z, color, 7, 6);
      if (ev.ownerId === this.localPlayerId || ev.targetId === this.localPlayerId) {
        soundEngine.playHit();
        this.shakeAmp = Math.max(this.shakeAmp, 0.16);
      }
      if (ev.value) {
        this.addFloatText(
          `-${ev.value}`,
          ev.team === 'red' ? '#fda4af' : '#7dd3fc',
          ev.x,
          ev.y + 0.8,
          ev.z
        );
      }
    } else if (ev.kind === 'ko') {
      this.spawnRing(ev.x, ev.y, ev.z, color, 0.6, 5.4, 0.55);
      this.spawnSparks(ev.x, ev.y, ev.z, 0xffffff, 16, 10);
      soundEngine.playKO();
      this.addFloatText('KO +3', '#fde047', ev.x, ev.y + 1.4, ev.z);
    } else if (ev.kind === 'crystal') {
      this.spawnRing(ev.x, ev.y - 0.5, ev.z, color, 0.4, 3.2, 0.38);
      this.spawnSparks(ev.x, ev.y, ev.z, color, 10, 6);
      if (ev.ownerId === this.localPlayerId) {
        soundEngine.playCrystal(ev.crystalKind === 'gold');
      }
      this.addFloatText(
        `+${ev.value ?? 1}`,
        ev.crystalKind === 'gold' ? '#fde047' : '#bae6fd',
        ev.x,
        ev.y + 0.8,
        ev.z
      );
    } else if (ev.kind === 'respawn') {
      this.spawnRing(ev.x, ev.y + 0.2, ev.z, color, 0.4, 3.6, 0.48);
      if (ev.ownerId === this.localPlayerId) {
        this.px = ev.x;
        this.py = ev.y;
        this.pz = ev.z;
        this.vy = 0;
        this.grounded = true;
      }
    }
  }

  private addFloatText(text: string, color: string, wx: number, wy: number, wz: number): void {
    this.floatTexts.push({ id: this.nextFloatId++, text, color, wx, wy, wz, age: 0 });
    if (this.floatTexts.length > 10) this.floatTexts.shift();
  }

  private spawnRing(
    x: number,
    y: number,
    z: number,
    color: number,
    startScale: number,
    endScale: number,
    maxAge: number
  ): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(this.ringGeo, mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, y, z);
    m.scale.setScalar(startScale);
    this.fxGroup.add(m);
    this.activeFx.push({ mesh: m, kind: 'ring', age: 0, maxAge, baseScale: startScale, targetScale: endScale });
  }

  private spawnSlashArc(x: number, y: number, z: number, yaw: number, color: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(this.slashGeo, mat);
    m.position.set(x + Math.sin(yaw) * 0.9, y, z + Math.cos(yaw) * 0.9);
    m.rotation.set(Math.PI / 2 + 0.25, yaw - Math.PI * 0.45, 0);
    this.fxGroup.add(m);
    this.activeFx.push({ mesh: m, kind: 'slash', age: 0, maxAge: 0.2 });
  }

  private spawnBeam(x: number, y: number, z: number, color: number, maxAge: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(this.beamGeo, mat);
    m.position.set(x, y + 20, z);
    this.fxGroup.add(m);
    this.activeFx.push({ mesh: m, kind: 'beam', age: 0, maxAge });
  }

  private spawnSparks(
    x: number,
    y: number,
    z: number,
    color: number,
    count: number,
    speed: number
  ): void {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const m = new THREE.Mesh(this.sparkGeo, mat);
      m.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.65);
      this.fxGroup.add(m);
      this.activeFx.push({
        mesh: m,
        kind: 'spark',
        age: 0,
        maxAge: 0.35 + Math.random() * 0.25,
        vx: Math.cos(a) * spd,
        vy: 2.5 + Math.random() * 6,
        vz: Math.sin(a) * spd,
      });
    }
  }

  // Public input hooks for MobileControls.tsx
  public setJoystick(x: number, y: number): void {
    this.joyX = Math.max(-1, Math.min(1, x));
    this.joyY = Math.max(-1, Math.min(1, y));
  }

  public triggerJump(): void {
    soundEngine.unlock();
    this.jumpBufferTimer = 0.14;
  }

  public triggerDash(): void {
    soundEngine.unlock();
    if (this.phase !== 'playing' || !this.isLocalAlive() || this.cdDash > 0) return;
    this.cdDash = COOLDOWNS.dash;
    this.dashTimer = PLAYER_DASH_DURATION;
    this.dashDirX = Math.sin(this.yaw);
    this.dashDirZ = Math.cos(this.yaw);
    this.fovTarget = 66;
    this.callbacks.onSendAction(
      'dash',
      this.px,
      this.py,
      this.pz,
      this.yaw,
      this.dashDirX,
      0,
      this.dashDirZ
    );
  }

  public triggerAttack(): void {
    soundEngine.unlock();
    if (this.phase !== 'playing' || !this.isLocalAlive() || this.cdAttack > 0) return;
    this.cdAttack = COOLDOWNS.attack;
    this.actionAnimTimer = 0.24;
    this.anim = 'attack';

    // Aim cleanly in character facing or forward camera direction
    const aimYaw = this.yaw;
    const dirX = Math.sin(aimYaw);
    const dirZ = Math.cos(aimYaw);
    this.callbacks.onSendAction('attack', this.px, this.py, this.pz, aimYaw, dirX, 0, dirZ);
  }

  public triggerBurst(): void {
    soundEngine.unlock();
    if (this.phase !== 'playing' || !this.isLocalAlive() || this.cdBurst > 0) return;
    this.cdBurst = COOLDOWNS.burst;
    this.actionAnimTimer = 0.36;
    this.anim = 'burst';
    this.callbacks.onSendAction(
      'burst',
      this.px,
      this.py,
      this.pz,
      this.yaw,
      Math.sin(this.yaw),
      0,
      Math.cos(this.yaw)
    );
  }

  public triggerNova(): void {
    soundEngine.unlock();
    const me = this.getLocalSnapshot();
    if (this.phase !== 'playing' || !me || !me.alive || me.ult < 100) return;
    this.actionAnimTimer = 0.55;
    this.anim = 'nova';
    this.callbacks.onSendAction(
      'nova',
      this.px,
      this.py,
      this.pz,
      this.yaw,
      Math.sin(this.yaw),
      0,
      Math.cos(this.yaw)
    );
  }

  public resetCameraBehindPlayer(): void {
    this.camYaw = this.yaw;
    this.camPitch = 0.42;
  }

  private getLocalSnapshot(): PlayerSnapshot | undefined {
    return this.latestState?.players.find((p) => p.id === this.localPlayerId);
  }

  private isLocalAlive(): boolean {
    const me = this.getLocalSnapshot();
    return me ? me.alive : true;
  }

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    soundEngine.unlock();
    const k = e.key.toLowerCase();
    this.keys.add(k);

    if (k === ' ') {
      e.preventDefault();
      this.triggerJump();
    } else if (k === 'shift') {
      this.triggerDash();
    } else if (k === 'j') {
      this.triggerAttack();
    } else if (k === 'k' || k === 'e') {
      this.triggerBurst();
    } else if (k === 'q' || k === 'r') {
      this.triggerNova();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.key.toLowerCase());
  }

  private handlePointerDown(e: PointerEvent): void {
    soundEngine.unlock();
    if (this.phase !== 'playing') return;
    this.draggingCamera = true;
    this.dragPointerId = e.pointerId;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.draggingCamera || e.pointerId !== this.dragPointerId) return;
    const dx = e.clientX - this.dragLastX;
    const dy = e.clientY - this.dragLastY;
    this.dragLastX = e.clientX;
    this.dragLastY = e.clientY;

    this.camYaw -= dx * 0.0065;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.005, 0.16, 1.08);
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.pointerId === this.dragPointerId) {
      this.draggingCamera = false;
      this.dragPointerId = null;
    }
  }

  private handleWheel(e: WheelEvent): void {
    this.camDist = THREE.MathUtils.clamp(this.camDist + e.deltaY * 0.01, 6.5, 19);
  }

  private startLoop(): void {
    const afterDraw = (cb: () => void) => {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
      this.lastTimeMs = now;
      this.elapsed += dt;

      this.update(dt, now);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    this.frameId = requestAnimationFrame(tick);
  }

  private update(dt: number, nowMs: number): void {
    // Cooldowns & timers
    this.cdAttack = Math.max(0, this.cdAttack - dt);
    this.cdBurst = Math.max(0, this.cdBurst - dt);
    this.cdDash = Math.max(0, this.cdDash - dt);
    this.actionAnimTimer = Math.max(0, this.actionAnimTimer - dt);
    this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
    this.shakeAmp = THREE.MathUtils.damp(this.shakeAmp, 0, 10, dt);
    this.fovTarget = THREE.MathUtils.damp(this.fovTarget, 58, 6, dt);

    if (Math.abs(this.camera.fov - this.fovTarget) > 0.05) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.fovTarget, 8, dt);
      this.camera.updateProjectionMatrix();
    }

    const me = this.getLocalSnapshot();
    const alive = me ? me.alive : true;

    // 1. Update local warrior physics during active match
    if (this.phase === 'playing' && alive) {
      let inX = this.joyX;
      let inY = this.joyY;
      if (this.keys.has('w') || this.keys.has('arrowup')) inY -= 1;
      if (this.keys.has('s') || this.keys.has('arrowdown')) inY += 1;
      if (this.keys.has('a') || this.keys.has('arrowleft')) inX -= 1;
      if (this.keys.has('d') || this.keys.has('arrowright')) inX += 1;

      const mag = Math.hypot(inX, inY);
      if (mag > 1) {
        inX /= mag;
        inY /= mag;
      }

      // Camera-relative movement direction
      const sinC = Math.sin(this.camYaw);
      const cosC = Math.cos(this.camYaw);
      const forwardX = -sinC;
      const forwardZ = -cosC;
      const rightX = cosC;
      const rightZ = -sinC;

      let moveX = rightX * inX - forwardX * inY;
      let moveZ = rightZ * inX - forwardZ * inY;

      if (this.dashTimer > 0) {
        this.dashTimer = Math.max(0, this.dashTimer - dt);
        this.vx = this.dashDirX * PLAYER_DASH_SPEED;
        this.vz = this.dashDirZ * PLAYER_DASH_SPEED;
      } else {
        const targetVx = moveX * PLAYER_SPEED;
        const targetVz = moveZ * PLAYER_SPEED;
        this.vx = THREE.MathUtils.damp(this.vx, targetVx, 14, dt);
        this.vz = THREE.MathUtils.damp(this.vz, targetVz, 14, dt);

        if (mag > 0.1) {
          const targetYaw = Math.atan2(moveX, moveZ);
          // Shortest angle damping
          let diff = targetYaw - this.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          this.yaw += diff * (1 - Math.exp(-15 * dt));
        }
      }

      // Coyote time + Jump buffer + Double jump
      if (this.grounded) {
        this.coyoteTimer = 0.12;
        this.jumpsUsed = 0;
      } else {
        this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);
      }

      if (this.jumpBufferTimer > 0) {
        if (this.coyoteTimer > 0) {
          this.vy = PLAYER_JUMP_SPEED;
          this.grounded = false;
          this.coyoteTimer = 0;
          this.jumpsUsed = 1;
          this.jumpBufferTimer = 0;
          soundEngine.playJump(false);
        } else if (this.jumpsUsed < 2) {
          this.vy = PLAYER_JUMP_SPEED * 0.92;
          this.jumpsUsed = 2;
          this.jumpBufferTimer = 0;
          soundEngine.playJump(true);
          this.spawnRing(
            this.px,
            this.py + 0.15,
            this.pz,
            this.localTeam === 'red' ? 0xfb7185 : 0x38bdf8,
            0.3,
            2.1,
            0.28
          );
        }
      }

      this.vy -= GRAVITY * dt;
      const nextPos = resolveObstacleCollision(
        this.px + this.vx * dt,
        this.pz + this.vz * dt,
        0.55
      );
      this.px = nextPos.x;
      this.pz = nextPos.z;
      this.py += this.vy * dt;

      const gh = groundHeightAt(this.px, this.pz);
      if (this.py <= gh) {
        this.py = gh;
        this.vy = 0;
        this.grounded = true;
      } else {
        this.grounded = false;
      }

      const speed = Math.hypot(this.vx, this.vz);
      if (this.dashTimer > 0) this.anim = 'dash';
      else if (this.actionAnimTimer > 0) {
        // retain attack/burst/nova pose
      } else if (!this.grounded) this.anim = 'jump';
      else if (speed > 0.75) this.anim = 'run';
      else this.anim = 'idle';

      // Send local move snapshot to authoritative server at 20Hz
      if (nowMs - this.lastNetMoveMs >= 50) {
        this.lastNetMoveMs = nowMs;
        this.callbacks.onSendMove(this.px, this.py, this.pz, this.yaw, this.anim, this.dashTimer);
      }
    } else if (this.phase !== 'playing') {
      // Hero stands heroically on central temple dais during lobby/title preview
      this.px = THREE.MathUtils.damp(this.px, 0, 4, dt);
      this.pz = THREE.MathUtils.damp(this.pz, 0, 4, dt);
      this.py = groundHeightAt(this.px, this.pz);
      this.yaw = Math.sin(this.elapsed * 0.25) * 0.35;
      this.anim = 'idle';
    }

    // Update local rig
    this.localRig.root.position.set(this.px, this.py, this.pz);
    this.localRig.root.rotation.y = this.yaw;
    this.localRig.updateAnimation(
      dt,
      this.elapsed,
      this.anim,
      Math.min(1, Math.hypot(this.vx, this.vz) / PLAYER_SPEED),
      alive,
      me?.hp ?? 100,
      me?.maxHp ?? 100,
      me?.name ?? 'Warrior',
      true
    );

    // 2. Smoothly interpolate remote players & practice bots
    if (this.latestState) {
      for (const p of this.latestState.players) {
        if (p.id === this.localPlayerId) continue;
        const rig = this.remoteRigs.get(p.id);
        if (!rig) continue;
        rig.root.position.x = THREE.MathUtils.damp(rig.root.position.x, p.x, 12, dt);
        rig.root.position.y = THREE.MathUtils.damp(rig.root.position.y, p.y, 12, dt);
        rig.root.position.z = THREE.MathUtils.damp(rig.root.position.z, p.z, 12, dt);
        let yd = p.yaw - rig.root.rotation.y;
        while (yd > Math.PI) yd -= Math.PI * 2;
        while (yd < -Math.PI) yd += Math.PI * 2;
        rig.root.rotation.y += yd * (1 - Math.exp(-12 * dt));
        rig.updateAnimation(dt, this.elapsed, p.anim, 1, p.alive, p.hp, p.maxHp, p.name, false);
      }
    }

    // 3. Animate world (ocean waves, clouds, sky islets, crystals)
    this.world.update(this.elapsed, this.latestState?.crystals ?? []);

    // 4. Update VFX pool
    for (let i = this.activeFx.length - 1; i >= 0; i--) {
      const fx = this.activeFx[i];
      fx.age += dt;
      const t = fx.age / fx.maxAge;
      if (t >= 1) {
        this.fxGroup.remove(fx.mesh);
        if (fx.mesh instanceof THREE.Mesh) {
          (fx.mesh.material as THREE.Material).dispose();
        }
        this.activeFx.splice(i, 1);
        continue;
      }
      if (fx.kind === 'ring') {
        const sc = THREE.MathUtils.lerp(fx.baseScale ?? 1, fx.targetScale ?? 5, 1 - (1 - t) * (1 - t));
        fx.mesh.scale.setScalar(sc);
        ((fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
      } else if (fx.kind === 'beam') {
        const s = 1 - t * 0.55;
        fx.mesh.scale.set(s, 1, s);
        ((fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.82;
      } else if (fx.kind === 'slash') {
        fx.mesh.scale.setScalar(1 + t * 0.45);
        ((fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - t;
      } else if (fx.kind === 'spark') {
        fx.mesh.position.x += (fx.vx ?? 0) * dt;
        fx.mesh.position.y += (fx.vy ?? 0) * dt;
        fx.mesh.position.z += (fx.vz ?? 0) * dt;
        fx.vy = (fx.vy ?? 0) - 18 * dt;
        fx.mesh.rotation.x += dt * 7;
        fx.mesh.rotation.y += dt * 5;
        ((fx.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 1 - t;
      }
    }

    // Rotate projectile rings
    for (const pv of this.projectileMeshes.values()) {
      pv.group.rotation.z += dt * 11;
    }

    // 5. Camera choreography
    if (this.phase === 'playing') {
      const horiz = Math.cos(this.camPitch) * this.camDist;
      const vert = Math.sin(this.camPitch) * this.camDist + 1.8;
      _camDesired.set(
        this.px + Math.sin(this.camYaw) * horiz,
        this.py + vert,
        this.pz + Math.cos(this.camYaw) * horiz
      );
      const minCamY = groundHeightAt(_camDesired.x, _camDesired.z) + 1.4;
      if (_camDesired.y < minCamY) _camDesired.y = minCamY;

      this.camera.position.lerp(_camDesired, 1 - Math.exp(-10 * dt));
      if (this.shakeAmp > 0.01) {
        this.camera.position.x += (Math.random() - 0.5) * this.shakeAmp;
        this.camera.position.y += (Math.random() - 0.5) * this.shakeAmp;
      }
      _camLookTarget.set(this.px, this.py + 1.55, this.pz);
      this.camera.lookAt(_camLookTarget);
    } else {
      // Sweeping scenic showcase orbit overlooking Aether Isle & our hero warrior
      const orbitA = this.elapsed * 0.16;
      const rad = 11.2;
      _camDesired.set(Math.sin(orbitA) * rad, 5.2 + Math.sin(this.elapsed * 0.3) * 0.6, Math.cos(orbitA) * rad);
      this.camera.position.lerp(_camDesired, 1 - Math.exp(-3 * dt));
      _camLookTarget.set(0, 2.2, 0);
      this.camera.lookAt(_camLookTarget);
    }

    // 6. Push lightweight HUD snapshot (~12Hz)
    if (nowMs - this.lastHudPushMs >= 80) {
      this.lastHudPushMs = nowMs;
      const w = this.container.clientWidth || 1;
      const h = this.container.clientHeight || 1;

      const projected: FloatingText[] = [];
      for (let i = this.floatTexts.length - 1; i >= 0; i--) {
        const ft = this.floatTexts[i];
        ft.age += 0.08;
        if (ft.age > 1.0) {
          this.floatTexts.splice(i, 1);
          continue;
        }
        _projVec.set(ft.wx, ft.wy + ft.age * 1.9, ft.wz);
        _projVec.project(this.camera);
        if (_projVec.z < 1) {
          projected.push({
            id: ft.id,
            text: ft.text,
            color: ft.color,
            sx: (_projVec.x * 0.5 + 0.5) * w,
            sy: (-_projVec.y * 0.5 + 0.5) * h,
            age: ft.age,
          });
        }
      }

      const players = this.latestState?.players ?? [];
      const crystals = this.latestState?.crystals ?? [];

      this.callbacks.onHudUpdate({
        hp: me?.hp ?? 100,
        maxHp: me?.maxHp ?? 100,
        ult: me?.ult ?? 25,
        alive,
        respawnTimer: me?.respawnTimer ?? 0,
        cdAttack: this.cdAttack,
        cdBurst: this.cdBurst,
        cdDash: this.cdDash,
        kills: me?.kills ?? 0,
        deaths: me?.deaths ?? 0,
        crystals: me?.crystals ?? 0,
        team: this.localTeam,
        floatingTexts: projected,
        minimapPlayers: players
          .filter((p) => p.alive)
          .map((p) => ({
            x: p.id === this.localPlayerId ? this.px : p.x,
            z: p.id === this.localPlayerId ? this.pz : p.z,
            team: p.team,
            isLocal: p.id === this.localPlayerId,
          })),
        minimapCrystals: crystals
          .filter((c) => c.active)
          .map((c) => ({ x: c.x, z: c.z, kind: c.kind })),
      });
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDownBound);
    this.renderer.domElement.removeEventListener('wheel', this.onWheelBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);

    this.localRig.dispose();
    for (const r of this.remoteRigs.values()) r.dispose();
    this.remoteRigs.clear();
    this.world.dispose();
    this.textures.dispose();
    this.sparkGeo.dispose();
    this.ringGeo.dispose();
    this.beamGeo.dispose();
    this.slashGeo.dispose();
    this.boltCoreGeo.dispose();
    this.boltRingGeo.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

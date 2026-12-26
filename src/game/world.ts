import * as THREE from 'three';
import {
  ARENA_OBSTACLES,
  CRYSTAL_ANCHORS,
  ISLAND_RADIUS,
  WATER_LEVEL,
  type CrystalSnapshot,
  groundHeightAt,
} from '../shared/protocol';
import type { ProceduralTextures } from './textures';

export interface CrystalVisual {
  id: string;
  group: THREE.Group;
  gem: THREE.Mesh;
  ring: THREE.Mesh;
  beam: THREE.Mesh;
  baseY: number;
  phase: number;
}

export interface WorldHandles {
  root: THREE.Group;
  crystals: Map<string, CrystalVisual>;
  update: (elapsed: number, crystalSnapshots: CrystalSnapshot[]) => void;
  dispose: () => void;
}

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

export function buildWorld(
  scene: THREE.Scene,
  textures: ProceduralTextures,
  isSoftwareGl: boolean
): WorldHandles {
  const root = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // =========================================================================
  // 1. Anime Fantasy Sky Dome Shader
  // =========================================================================
  const skyGeo = track(new THREE.SphereGeometry(280, 32, 20));
  const skyUniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.55, 0.58, -0.6).normalize() },
  };
  const skyMat = track(
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vWorldDir;
        uniform vec3 uSunDir;
        void main() {
          float h = clamp(vWorldDir.y, 0.0, 1.0);
          vec3 horizon = vec3(0.72, 0.90, 0.99);
          vec3 midSky = vec3(0.26, 0.65, 0.96);
          vec3 zenith = vec3(0.11, 0.36, 0.80);
          vec3 col = mix(horizon, midSky, smoothstep(0.0, 0.28, h));
          col = mix(col, zenith, smoothstep(0.28, 0.85, h));

          float sunDot = max(dot(normalize(vWorldDir), uSunDir), 0.0);
          col += vec3(1.0, 0.92, 0.72) * pow(sunDot, 12.0) * 0.42;
          col += vec3(1.0, 0.98, 0.88) * smoothstep(0.996, 0.9992, sunDot) * 1.4;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  root.add(new THREE.Mesh(skyGeo, skyMat));

  // Stylized drifting puffy cloud clusters
  const cloudGroup = new THREE.Group();
  const cloudMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.0,
    })
  );
  const puffGeo = track(new THREE.DodecahedronGeometry(1, 1));
  const cloudClusters: Array<{ group: THREE.Group; speed: number; baseX: number }> = [];
  for (let i = 0; i < 14; i++) {
    const cg = new THREE.Group();
    const angle = (i / 14) * Math.PI * 2 + (i % 3) * 0.17;
    const dist = 95 + (i % 4) * 28;
    const baseX = Math.cos(angle) * dist;
    cg.position.set(baseX, 34 + (i % 3) * 9, Math.sin(angle) * dist);
    const puffCount = 3 + (i % 3);
    for (let p = 0; p < puffCount; p++) {
      const m = new THREE.Mesh(puffGeo, cloudMat);
      const sx = 5.5 + (p === 1 ? 3.5 : 0) + Math.random() * 2;
      const sy = 2.6 + Math.random() * 1.8;
      const sz = 4.2 + Math.random() * 2;
      m.scale.set(sx, sy, sz);
      m.position.set((p - 1.2) * 5.2, (p === 1 ? 1.4 : 0), (p % 2) * 1.8 - 0.9);
      cg.add(m);
    }
    cloudGroup.add(cg);
    cloudClusters.push({ group: cg, speed: 0.15 + (i % 4) * 0.06, baseX });
  }
  root.add(cloudGroup);

  // =========================================================================
  // 2. Sculpted Island Terrain Mesh (matches shared groundHeightAt exactly!)
  // =========================================================================
  const segs = isSoftwareGl ? 76 : 96;
  const terrainSize = ISLAND_RADIUS * 2.22;
  const terrainGeo = track(new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs));
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);

  const cSand = new THREE.Color('#f0d8a8');
  const cGrassLow = new THREE.Color('#53c159');
  const cGrassMid = new THREE.Color('#3ca34d');
  const cGrassHigh = new THREE.Color('#6fd160');
  const cStone = new THREE.Color('#c8c2b3');
  const cTemp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const y = groundHeightAt(x, z);
    posAttr.setY(i, y);

    const dist = Math.hypot(x, z);
    if (y < -0.35) {
      cTemp.copy(cSand);
    } else if (y < 0.2) {
      cTemp.copy(cSand).lerp(cGrassLow, (y + 0.35) / 0.55);
    } else if (dist < 15.2) {
      cTemp.copy(cStone);
    } else if (y > 1.7) {
      cTemp.copy(cGrassMid).lerp(cGrassHigh, Math.min(1, (y - 1.7) / 1.5));
    } else {
      cTemp.copy(cGrassLow).lerp(cGrassMid, Math.min(1, Math.max(0, y / 1.7)));
    }

    // Subtle meadow shade variation
    const n = (Math.sin(x * 0.22) * Math.cos(z * 0.19)) * 0.04;
    cTemp.offsetHSL(0, 0, n);

    colors[i * 3] = cTemp.r;
    colors[i * 3 + 1] = cTemp.g;
    colors[i * 3 + 2] = cTemp.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMat = track(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.grassMap,
      roughness: 0.9,
      metalness: 0.0,
    })
  );
  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  root.add(terrainMesh);

  // Sandy seabed disc beneath transparent turquoise water
  const seabedGeo = track(new THREE.CircleGeometry(260, 48));
  seabedGeo.rotateX(-Math.PI / 2);
  const seabedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0b5e7a,
      roughness: 1.0,
      metalness: 0.0,
    })
  );
  const seabed = new THREE.Mesh(seabedGeo, seabedMat);
  seabed.position.y = WATER_LEVEL - 4.2;
  root.add(seabed);

  // Animated shimmering ocean surface
  const waterGeo = track(new THREE.PlaneGeometry(540, 540, 48, 48));
  waterGeo.rotateX(-Math.PI / 2);
  const waterUniforms = {
    uTime: { value: 0 },
  };
  const waterMat = track(
    new THREE.ShaderMaterial({
      transparent: true,
      uniforms: waterUniforms,
      vertexShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        void main() {
          vec3 p = position;
          p.y += sin(p.x * 0.09 + uTime * 1.6) * 0.22 + cos(p.z * 0.11 + uTime * 1.3) * 0.2;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec3 vWorldPos;
        void main() {
          float dist = length(vWorldPos.xz);
          vec3 shallow = vec3(0.18, 0.80, 0.89);
          vec3 deep = vec3(0.06, 0.44, 0.72);
          float depthMix = smoothstep(42.0, 95.0, dist);
          vec3 col = mix(shallow, deep, depthMix);

          // Shimmering anime wave lines
          float wave = sin(vWorldPos.x * 0.35 + uTime * 1.4) * cos(vWorldPos.z * 0.32 - uTime * 1.1);
          float sparkle = smoothstep(0.72, 0.96, wave) * 0.22;
          col += vec3(sparkle);

          // Shoreline foam ring
          float foamBand = smoothstep(50.0, 53.5, dist) * (1.0 - smoothstep(54.5, 58.2, dist));
          float foamNoise = 0.55 + 0.45 * sin(atan(vWorldPos.z, vWorldPos.x) * 20.0 + uTime * 2.1);
          col = mix(col, vec3(0.96, 0.99, 1.0), foamBand * foamNoise * 0.78);

          // Distance fade into sky horizon
          float fogFactor = smoothstep(105.0, 235.0, dist);
          col = mix(col, vec3(0.72, 0.90, 0.99), fogFactor);

          gl_FragColor = vec4(col, 0.86);
        }
      `,
    })
  );
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.y = WATER_LEVEL;
  root.add(waterMesh);

  // =========================================================================
  // 3. Central Aether Temple Arena
  // =========================================================================
  const marbleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfbf8f1,
      map: textures.stoneMap,
      roughness: 0.48,
      metalness: 0.08,
    })
  );
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe3b14d,
      roughness: 0.22,
      metalness: 0.88,
    })
  );
  const templeFloorMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.marbleMap,
      roughness: 0.38,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );

  const arenaDaisY = 1.67;
  // Base stone plinth
  const plinthGeo = track(new THREE.CylinderGeometry(15.6, 16.8, 1.2, 48));
  const plinth = new THREE.Mesh(plinthGeo, marbleMat);
  plinth.position.y = arenaDaisY - 0.6;
  plinth.receiveShadow = true;
  root.add(plinth);

  // Inlaid rune top disc
  const topDiscGeo = track(new THREE.CircleGeometry(14.8, 48));
  topDiscGeo.rotateX(-Math.PI / 2);
  const topDisc = new THREE.Mesh(topDiscGeo, templeFloorMat);
  topDisc.position.y = arenaDaisY + 0.02;
  topDisc.receiveShadow = true;
  root.add(topDisc);

  // Outer gilded ring trim
  const rimGeo = track(new THREE.TorusGeometry(14.95, 0.22, 10, 48));
  rimGeo.rotateX(Math.PI / 2);
  const rimMesh = new THREE.Mesh(rimGeo, goldMat);
  rimMesh.position.y = arenaDaisY + 0.08;
  root.add(rimMesh);

  // Four cardinal stone stairs leading smoothly down to meadow
  const stepGeo = track(new THREE.BoxGeometry(5.6, 0.32, 1.2));
  for (let d = 0; d < 4; d++) {
    const stairGroup = new THREE.Group();
    stairGroup.rotation.y = (d / 4) * Math.PI * 2;
    for (let s = 0; s < 5; s++) {
      const step = new THREE.Mesh(stepGeo, marbleMat);
      step.position.set(0, arenaDaisY - 0.18 - s * 0.28, 15.2 + s * 0.9);
      step.receiveShadow = true;
      step.castShadow = !isSoftwareGl;
      stairGroup.add(step);
    }
    root.add(stairGroup);
  }

  // 8 Fluted marble arena pillars matching ARENA_OBSTACLES
  const pillarBaseGeo = track(new THREE.CylinderGeometry(1.22, 1.38, 0.7, 12));
  const pillarShaftGeo = track(new THREE.CylinderGeometry(0.86, 1.0, 6.2, 12));
  const pillarCapGeo = track(new THREE.CylinderGeometry(1.28, 0.92, 0.6, 12));
  const finialGeo = track(new THREE.OctahedronGeometry(0.58, 0));
  const finialRedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      emissive: 0xe11d48,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.4,
    })
  );
  const finialBlueMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x2563eb,
      emissiveIntensity: 0.9,
      roughness: 0.2,
      metalness: 0.4,
    })
  );
  const floatingFinials: THREE.Mesh[] = [];

  for (const obs of ARENA_OBSTACLES) {
    if (obs.kind !== 'pillar') continue;
    const pg = new THREE.Group();
    const gy = groundHeightAt(obs.x, obs.z);
    pg.position.set(obs.x, gy, obs.z);

    const b = new THREE.Mesh(pillarBaseGeo, marbleMat);
    b.position.y = 0.35;
    b.castShadow = !isSoftwareGl;
    b.receiveShadow = true;
    pg.add(b);

    const shaft = new THREE.Mesh(pillarShaftGeo, marbleMat);
    shaft.position.y = 3.8;
    shaft.castShadow = !isSoftwareGl;
    shaft.receiveShadow = true;
    pg.add(shaft);

    const band = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.98, 0.08, 8, 16)),
      goldMat
    );
    band.rotation.x = Math.PI / 2;
    band.position.y = 6.2;
    pg.add(band);

    const cap = new THREE.Mesh(pillarCapGeo, goldMat);
    cap.position.y = 7.2;
    cap.castShadow = !isSoftwareGl;
    pg.add(cap);

    const finMat = obs.x < 0 ? finialRedMat : finialBlueMat;
    const fin = new THREE.Mesh(finialGeo, finMat);
    fin.position.y = 8.45;
    pg.add(fin);
    floatingFinials.push(fin);

    root.add(pg);
  }

  // =========================================================================
  // 4. Red & Blue Team Sanctuary Shrines (West & East)
  // =========================================================================
  const buildShrine = (team: 'red' | 'blue', centerX: number) => {
    const sg = new THREE.Group();
    const sy = groundHeightAt(centerX, 0);
    sg.position.set(centerX, sy, 0);
    const isRed = team === 'red';
    const primary = isRed ? 0xe11d48 : 0x2563eb;
    const accent = isRed ? 0xfb7185 : 0x38bdf8;
    const teamMat = track(
      new THREE.MeshStandardMaterial({
        color: primary,
        roughness: 0.42,
        metalness: 0.25,
      })
    );
    const glowMat = track(
      new THREE.MeshStandardMaterial({
        color: accent,
        emissive: primary,
        emissiveIntensity: 1.4,
        roughness: 0.15,
        metalness: 0.35,
      })
    );

    // Circular terrace pad
    const pad = new THREE.Mesh(
      track(new THREE.CylinderGeometry(8.0, 8.8, 0.5, 32)),
      marbleMat
    );
    pad.position.y = -0.15;
    pad.receiveShadow = true;
    sg.add(pad);

    const padRing = new THREE.Mesh(
      track(new THREE.TorusGeometry(6.8, 0.18, 10, 32)),
      teamMat
    );
    padRing.rotation.x = Math.PI / 2;
    padRing.position.y = 0.14;
    sg.add(padRing);

    // Torii-inspired anime gate framing the back edge
    const gx = isRed ? -5.0 : 5.0;
    const postGeo = track(new THREE.CylinderGeometry(0.62, 0.78, 7.6, 12));
    const postL = new THREE.Mesh(postGeo, teamMat);
    postL.position.set(gx, 3.8, -5.2);
    postL.castShadow = !isSoftwareGl;
    sg.add(postL);

    const postR = new THREE.Mesh(postGeo, teamMat);
    postR.position.set(gx, 3.8, 5.2);
    postR.castShadow = !isSoftwareGl;
    sg.add(postR);

    const crossTop = new THREE.Mesh(
      track(new THREE.BoxGeometry(1.5, 0.9, 13.8)),
      teamMat
    );
    crossTop.position.set(gx, 7.75, 0);
    crossTop.castShadow = !isSoftwareGl;
    sg.add(crossTop);

    const crossSub = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.95, 0.55, 11.4)),
      goldMat
    );
    crossSub.position.set(gx, 6.25, 0);
    sg.add(crossSub);

    // Floating team guardian crystal
    const beacon = new THREE.Mesh(
      track(new THREE.OctahedronGeometry(1.15, 0)),
      glowMat
    );
    beacon.scale.set(0.85, 1.5, 0.85);
    beacon.position.set(gx, 9.75, 0);
    sg.add(beacon);
    floatingFinials.push(beacon);

    root.add(sg);
  };
  buildShrine('red', -34.5);
  buildShrine('blue', 34.5);

  // =========================================================================
  // 5. Instanced Stylized Rocks & Natural Cliffs (Composite Variation)
  // =========================================================================
  const rockGeo = track(new THREE.DodecahedronGeometry(1, 1));
  const rockMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.92,
      metalness: 0.04,
    })
  );

  // Arena cover boulders matching ARENA_OBSTACLES
  const coverRocks = ARENA_OBSTACLES.filter((o) => o.kind === 'rock');
  const rockCount = coverRocks.length + 34;
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rockInst.castShadow = !isSoftwareGl;
  rockInst.receiveShadow = true;

  let rIdx = 0;
  for (const r of coverRocks) {
    const gy = groundHeightAt(r.x, r.z);
    _dummy.position.set(r.x, gy + r.h * 0.25, r.z);
    _dummy.rotation.set(0.2, r.x * 0.7, 0.1);
    _dummy.scale.set(r.r * 1.05, r.h * 0.55, r.r * 0.95);
    _dummy.updateMatrix();
    rockInst.setMatrixAt(rIdx, _dummy.matrix);
    _color.set('#94a3b8').offsetHSL(0, -0.04, (rIdx % 3) * 0.04 - 0.04);
    rockInst.setColorAt(rIdx, _color);
    rIdx++;
  }

  // Coastal cliff ring boulders framing the island naturally
  for (let i = 0; i < 34; i++) {
    const angle = (i / 34) * Math.PI * 2 + (i % 2) * 0.08;
    const rad = 49 + (i % 5) * 2.2;
    const x = Math.cos(angle) * rad;
    const z = Math.sin(angle) * rad;
    const gy = groundHeightAt(x, z);
    _dummy.position.set(x, gy + 0.3, z);
    _dummy.rotation.set(i * 0.4, i * 1.2, i * 0.25);
    const sx = 2.4 + (i % 4) * 1.1;
    const sy = 1.6 + (i % 3) * 1.2;
    _dummy.scale.set(sx, sy, sx * 0.85);
    _dummy.updateMatrix();
    rockInst.setMatrixAt(rIdx, _dummy.matrix);
    _color.set(i % 2 === 0 ? '#8c96a4' : '#7b8794').offsetHSL(0, 0, (i % 3) * 0.05 - 0.04);
    rockInst.setColorAt(rIdx, _color);
    rIdx++;
  }
  rockInst.instanceMatrix.needsUpdate = true;
  if (rockInst.instanceColor) rockInst.instanceColor.needsUpdate = true;
  rockInst.computeBoundingSphere();
  root.add(rockInst);

  // =========================================================================
  // 6. Instanced Anime Sakura Blossom & Emerald Pine Trees
  // =========================================================================
  const treeCoords: Array<{ x: number; z: number; scale: number; kind: 'sakura' | 'pine' }> = [];
  for (let i = 0; i < 42; i++) {
    const ring = i < 20 ? 33 : 42.5;
    const angle = (i / (i < 20 ? 20 : 22)) * Math.PI * 2 + (i % 3) * 0.14;
    const x = Math.cos(angle) * (ring + (i % 4) * 2.1);
    const z = Math.sin(angle) * (ring + (i % 3) * 1.9);
    // Keep shrine lanes & spawns unobstructed
    if (Math.abs(z) < 9.5 && Math.abs(x) > 22) continue;
    if (Math.hypot(x, z) < 20.5) continue;
    treeCoords.push({
      x,
      z,
      scale: 0.88 + (i % 5) * 0.12,
      kind: i % 3 === 0 ? 'sakura' : 'pine',
    });
  }

  const trunkGeo = track(new THREE.CylinderGeometry(0.26, 0.44, 2.8, 7));
  const trunkMat = track(
    new THREE.MeshStandardMaterial({ color: 0x6b4b38, roughness: 0.94, metalness: 0.0 })
  );
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCoords.length);
  trunks.castShadow = !isSoftwareGl;
  trunks.receiveShadow = true;

  const pineList = treeCoords.filter((t) => t.kind === 'pine');
  const sakuraList = treeCoords.filter((t) => t.kind === 'sakura');

  const coneGeo = track(new THREE.ConeGeometry(2.2, 3.6, 8));
  const pineMat = track(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0.0 })
  );
  const pineCrowns = new THREE.InstancedMesh(coneGeo, pineMat, pineList.length * 2);
  pineCrowns.castShadow = !isSoftwareGl;

  const blossomGeo = track(new THREE.DodecahedronGeometry(2.2, 1));
  const sakuraMat = track(
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0.0 })
  );
  const sakuraCrowns = new THREE.InstancedMesh(blossomGeo, sakuraMat, sakuraList.length * 2);
  sakuraCrowns.castShadow = !isSoftwareGl;

  let tIdx = 0;
  let pIdx = 0;
  let sIdx = 0;

  for (const t of treeCoords) {
    const gy = groundHeightAt(t.x, t.z);
    _dummy.position.set(t.x, gy + 1.3 * t.scale, t.z);
    _dummy.rotation.set(0, t.x * 0.5, 0);
    _dummy.scale.set(t.scale, t.scale, t.scale);
    _dummy.updateMatrix();
    trunks.setMatrixAt(tIdx++, _dummy.matrix);

    if (t.kind === 'pine') {
      // Lower tier
      _dummy.position.set(t.x, gy + 3.1 * t.scale, t.z);
      _dummy.scale.set(t.scale * 1.08, t.scale * 0.98, t.scale * 1.08);
      _dummy.updateMatrix();
      pineCrowns.setMatrixAt(pIdx, _dummy.matrix);
      _color.set('#1f8a4c').offsetHSL(0, 0, (pIdx % 3) * 0.04 - 0.03);
      pineCrowns.setColorAt(pIdx++, _color);

      // Upper tier
      _dummy.position.set(t.x, gy + 4.9 * t.scale, t.z);
      _dummy.scale.set(t.scale * 0.76, t.scale * 0.88, t.scale * 0.76);
      _dummy.updateMatrix();
      pineCrowns.setMatrixAt(pIdx, _dummy.matrix);
      _color.set('#2eb860').offsetHSL(0, 0, (pIdx % 3) * 0.04 - 0.02);
      pineCrowns.setColorAt(pIdx++, _color);
    } else {
      // Stylized anime sakura blossom canopy
      _dummy.position.set(t.x, gy + 3.7 * t.scale, t.z);
      _dummy.scale.set(t.scale * 1.15, t.scale * 0.78, t.scale * 1.08);
      _dummy.updateMatrix();
      sakuraCrowns.setMatrixAt(sIdx, _dummy.matrix);
      _color.set('#ff99c2').offsetHSL(0, 0, (sIdx % 3) * 0.03 - 0.02);
      sakuraCrowns.setColorAt(sIdx++, _color);

      _dummy.position.set(t.x + 0.65 * t.scale, gy + 4.4 * t.scale, t.z - 0.4 * t.scale);
      _dummy.scale.set(t.scale * 0.76, t.scale * 0.65, t.scale * 0.78);
      _dummy.updateMatrix();
      sakuraCrowns.setMatrixAt(sIdx, _dummy.matrix);
      _color.set('#ffc4dd').offsetHSL(0, 0, (sIdx % 3) * 0.03 - 0.02);
      sakuraCrowns.setColorAt(sIdx++, _color);
    }
  }
  trunks.instanceMatrix.needsUpdate = true;
  trunks.computeBoundingSphere();
  pineCrowns.instanceMatrix.needsUpdate = true;
  if (pineCrowns.instanceColor) pineCrowns.instanceColor.needsUpdate = true;
  pineCrowns.computeBoundingSphere();
  sakuraCrowns.instanceMatrix.needsUpdate = true;
  if (sakuraCrowns.instanceColor) sakuraCrowns.instanceColor.needsUpdate = true;
  sakuraCrowns.computeBoundingSphere();

  root.add(trunks, pineCrowns, sakuraCrowns);

  // =========================================================================
  // 7. Distant Floating Sky Islets (Fantasy anime backdrop!)
  // =========================================================================
  const isletTopMat = track(
    new THREE.MeshStandardMaterial({ color: 0x4bbf5c, roughness: 0.85 })
  );
  const isletRockMat = track(
    new THREE.MeshStandardMaterial({ color: 0x7b8597, roughness: 0.94 })
  );
  const skyIslets: Array<{ group: THREE.Group; baseY: number; phase: number }> = [];
  const isletCoords = [
    { x: -78, y: 24, z: -62, s: 1.3 },
    { x: 82, y: 29, z: -56, s: 1.5 },
    { x: 64, y: 20, z: 74, s: 1.05 },
    { x: -74, y: 22, z: 68, s: 1.15 },
  ];
  for (let i = 0; i < isletCoords.length; i++) {
    const ic = isletCoords[i];
    const ig = new THREE.Group();
    ig.position.set(ic.x, ic.y, ic.z);
    const top = new THREE.Mesh(
      track(new THREE.CylinderGeometry(8.5 * ic.s, 7.8 * ic.s, 2.2 * ic.s, 9)),
      isletTopMat
    );
    const under = new THREE.Mesh(
      track(new THREE.ConeGeometry(7.8 * ic.s, 14 * ic.s, 9)),
      isletRockMat
    );
    under.rotation.x = Math.PI;
    under.position.y = -8 * ic.s;
    ig.add(top, under);

    const tinyCrystal = new THREE.Mesh(
      track(new THREE.OctahedronGeometry(2.2 * ic.s, 0)),
      i % 2 === 0 ? finialBlueMat : finialRedMat
    );
    tinyCrystal.scale.set(0.7, 1.5, 0.7);
    tinyCrystal.position.y = 4.2 * ic.s;
    ig.add(tinyCrystal);

    root.add(ig);
    skyIslets.push({ group: ig, baseY: ic.y, phase: i * 1.4 });
  }

  // =========================================================================
  // 8. Collectible Star Crystals (Gold / Cyan / Ruby)
  // =========================================================================
  const crystals = new Map<string, CrystalVisual>();
  const gemGeo = track(new THREE.OctahedronGeometry(0.62, 0));
  const coreGeo = track(new THREE.OctahedronGeometry(0.32, 0));
  const ringGeo = track(new THREE.TorusGeometry(0.95, 0.055, 8, 24));
  const beamGeo = track(new THREE.CylinderGeometry(0.18, 0.72, 3.2, 12, 1, true));

  const cryColors = {
    gold: { main: 0xfbbf24, em: 0xf59e0b },
    cyan: { main: 0x38bdf8, em: 0x0ea5e9 },
    ruby: { main: 0xfb7185, em: 0xe11d48 },
  };

  CRYSTAL_ANCHORS.forEach((anchor, idx) => {
    const id = `cry_${idx}`;
    const cDef = cryColors[anchor.kind];
    const g = new THREE.Group();
    const gy = groundHeightAt(anchor.x, anchor.z);
    const baseY = gy + 1.38;
    g.position.set(anchor.x, baseY, anchor.z);

    const gemMat = track(
      new THREE.MeshPhysicalMaterial({
        color: cDef.main,
        emissive: cDef.em,
        emissiveIntensity: 0.75,
        roughness: 0.1,
        metalness: 0.2,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.92,
      })
    );
    const gem = new THREE.Mesh(gemGeo, gemMat);
    gem.scale.set(0.88, 1.42, 0.88);
    g.add(gem);

    const coreMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      })
    );
    const core = new THREE.Mesh(coreGeo, coreMat);
    core.scale.set(0.7, 1.1, 0.7);
    g.add(core);

    const ringMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xfde68a,
        emissive: cDef.em,
        emissiveIntensity: 0.6,
        roughness: 0.2,
        metalness: 0.85,
      })
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);

    const beamMat = track(
      new THREE.MeshBasicMaterial({
        color: cDef.main,
        transparent: true,
        opacity: 0.18,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      })
    );
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = -0.25;
    g.add(beam);

    root.add(g);
    crystals.set(id, { id, group: g, gem, ring, beam, baseY, phase: idx * 0.7 });
  });

  scene.add(root);

  const update = (elapsed: number, crystalSnapshots: CrystalSnapshot[]) => {
    waterUniforms.uTime.value = elapsed;
    skyUniforms.uTime.value = elapsed;

    // Gentle cloud drift
    for (let i = 0; i < cloudClusters.length; i++) {
      const c = cloudClusters[i];
      c.group.position.x = c.baseX + Math.sin(elapsed * 0.05 * c.speed + i) * 14;
    }

    // Floating sky islets bob gently
    for (const isle of skyIslets) {
      isle.group.position.y = isle.baseY + Math.sin(elapsed * 0.35 + isle.phase) * 1.4;
    }

    // Rotate temple pillar finials & shrine guardian crystals
    for (let i = 0; i < floatingFinials.length; i++) {
      const f = floatingFinials[i];
      f.rotation.y = elapsed * 1.2 + i;
      f.position.y += Math.sin(elapsed * 2.1 + i) * 0.0025;
    }

    // Update collectible crystal visibility & spin
    const snapMap = new Map<string, CrystalSnapshot>();
    for (const s of crystalSnapshots) snapMap.set(s.id, s);

    for (const cv of crystals.values()) {
      const snap = snapMap.get(cv.id);
      const active = snap ? snap.active : true;
      cv.group.visible = active;
      if (!active) continue;
      cv.group.position.y = cv.baseY + Math.sin(elapsed * 2.6 + cv.phase) * 0.28;
      cv.gem.rotation.y = elapsed * 1.9 + cv.phase;
      cv.ring.rotation.z = elapsed * 1.4 + cv.phase;
      cv.ring.rotation.x = Math.PI / 2 + Math.sin(elapsed * 1.5 + cv.phase) * 0.22;
    }
  };

  return {
    root,
    crystals,
    update,
    dispose: () => {
      scene.remove(root);
      for (const d of disposables) d.dispose();
    },
  };
}

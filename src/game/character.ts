import * as THREE from 'three';
import type { AnimState, Team } from '../shared/protocol';
import type { ProceduralTextures } from './textures';

export interface CharacterRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  scarfLeft: THREE.Mesh;
  scarfRight: THREE.Mesh;
  bladeGroup: THREE.Group;
  auraRing: THREE.Mesh;
  shadow: THREE.Mesh;
  nameSprite: THREE.Sprite;
  hpCanvas: HTMLCanvasElement;
  hpCtx: CanvasRenderingContext2D;
  hpTexture: THREE.CanvasTexture;
  team: Team;
  lastHpDrawn: number;
  lastNameDrawn: string;
  updateAnimation: (
    dt: number,
    elapsed: number,
    anim: AnimState,
    speedRatio: number,
    alive: boolean,
    hp: number,
    maxHp: number,
    name: string,
    isLocal: boolean
  ) => void;
  setTeam: (team: Team, textures: ProceduralTextures) => void;
  dispose: () => void;
}

export function createAnimeWarrior(
  team: Team,
  textures: ProceduralTextures,
  isSoftwareGl: boolean
): CharacterRig {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const getPalette = (t: Team) =>
    t === 'red'
      ? {
          primary: 0xe11d48,
          secondary: 0x881337,
          emissive: 0xf43f5e,
          hair: 0x1f1928,
          blade: 0xfb7185,
          face: textures.faceRed,
        }
      : {
          primary: 0x2563eb,
          secondary: 0x1e3a8a,
          emissive: 0x38bdf8,
          hair: 0x1c2540,
          blade: 0x38bdf8,
          face: textures.faceBlue,
        };

  const pal = getPalette(team);

  const matPrimary = track(
    new THREE.MeshStandardMaterial({ color: pal.primary, roughness: 0.42, metalness: 0.25 })
  );
  const matSecondary = track(
    new THREE.MeshStandardMaterial({ color: pal.secondary, roughness: 0.58, metalness: 0.15 })
  );
  const matCloth = track(
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.78, metalness: 0.0 })
  );
  const matArmorDark = track(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.65 })
  );
  const matGold = track(
    new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.24, metalness: 0.9 })
  );
  const matSkin = track(
    new THREE.MeshStandardMaterial({ color: 0xffe5cf, roughness: 0.72, metalness: 0.0 })
  );
  const matFace = track(
    new THREE.MeshStandardMaterial({ map: pal.face, roughness: 0.68, metalness: 0.0 })
  );
  const matHair = track(
    new THREE.MeshStandardMaterial({ color: pal.hair, roughness: 0.52, metalness: 0.18 })
  );
  const matBlade = track(
    new THREE.MeshStandardMaterial({
      color: pal.blade,
      emissive: pal.emissive,
      emissiveIntensity: 1.5,
      roughness: 0.12,
      metalness: 0.35,
    })
  );

  // Soft contact shadow directly under warrior feet (y = 0.03)
  const shadow = new THREE.Mesh(
    track(new THREE.PlaneGeometry(2.1, 2.1)),
    track(
      new THREE.MeshBasicMaterial({
        map: textures.shadowMap,
        transparent: true,
        depthWrite: false,
        opacity: 0.6,
      })
    )
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  // Crisp glowing team ring around base
  const auraRing = new THREE.Mesh(
    track(new THREE.RingGeometry(0.68, 0.88, 28)),
    track(
      new THREE.MeshBasicMaterial({
        color: pal.emissive,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    )
  );
  auraRing.rotation.x = -Math.PI / 2;
  auraRing.position.y = 0.05;
  root.add(auraRing);

  // Torso (layered tunic + armored chestplate + gold belt sash)
  const torso = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.32, 0.25, 0.72, 10)),
    matCloth
  );
  torso.position.y = 1.05;
  torso.castShadow = !isSoftwareGl;
  bodyPivot.add(torso);

  const chestPlate = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.56, 0.42, 0.36)),
    matPrimary
  );
  chestPlate.position.set(0, 1.16, 0.02);
  chestPlate.castShadow = !isSoftwareGl;
  bodyPivot.add(chestPlate);

  const chestCrest = new THREE.Mesh(
    track(new THREE.OctahedronGeometry(0.095, 0)),
    matGold
  );
  chestCrest.position.set(0, 1.18, 0.21);
  bodyPivot.add(chestCrest);

  // Belt & flared battle coat flaps
  const belt = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.28, 0.3, 0.14, 12)),
    matGold
  );
  belt.position.y = 0.72;
  bodyPivot.add(belt);

  const coatGeo = track(new THREE.BoxGeometry(0.28, 0.42, 0.06));
  const coatBack = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.56, 0.48, 0.07)),
    matSecondary
  );
  coatBack.position.set(0, 0.56, -0.2);
  coatBack.rotation.x = 0.22;
  bodyPivot.add(coatBack);

  const coatL = new THREE.Mesh(coatGeo, matPrimary);
  coatL.position.set(-0.26, 0.56, 0.02);
  coatL.rotation.z = 0.22;
  coatL.rotation.y = Math.PI / 2;
  bodyPivot.add(coatL);

  const coatR = new THREE.Mesh(coatGeo, matPrimary);
  coatR.position.set(0.26, 0.56, 0.02);
  coatR.rotation.z = -0.22;
  coatR.rotation.y = Math.PI / 2;
  bodyPivot.add(coatR);

  // Head + spiky multi-layered anime hair + headband twin tails
  const head = new THREE.Group();
  head.position.set(0, 1.56, 0);
  bodyPivot.add(head);

  const neck = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.095, 0.11, 0.14, 8)),
    matSkin
  );
  neck.position.y = -0.1;
  head.add(neck);

  // Main head sphere
  const headSphere = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.29, 18, 16)),
    matSkin
  );
  headSphere.position.y = 0.14;
  headSphere.castShadow = !isSoftwareGl;
  head.add(headSphere);

  // Expressive anime face plane slightly proud of front sphere
  const facePlane = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.42, 0.36)),
    matFace
  );
  facePlane.position.set(0, 0.13, 0.265);
  head.add(facePlane);

  // Hair cap
  const hairCap = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.315, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62)),
    matHair
  );
  hairCap.position.set(0, 0.16, -0.02);
  head.add(hairCap);

  // Iconic spiky layered anime hair spikes
  const spikeGeo = track(new THREE.ConeGeometry(0.11, 0.36, 5));
  const spikeConfigs = [
    { pos: [0, 0.44, 0.05], rot: [0.35, 0, 0], sc: [1.1, 1.25, 1.0] },
    { pos: [-0.18, 0.39, 0.02], rot: [0.25, 0, 0.55], sc: [1.0, 1.15, 0.9] },
    { pos: [0.18, 0.39, 0.02], rot: [0.25, 0, -0.55], sc: [1.0, 1.15, 0.9] },
    { pos: [-0.24, 0.25, -0.12], rot: [-0.6, 0.3, 0.85], sc: [0.95, 1.15, 0.9] },
    { pos: [0.24, 0.25, -0.12], rot: [-0.6, -0.3, -0.85], sc: [0.95, 1.15, 0.9] },
    { pos: [0, 0.34, -0.26], rot: [-1.15, 0, 0], sc: [1.25, 1.35, 1.0] },
    { pos: [-0.14, 0.16, -0.28], rot: [-1.45, 0, 0.28], sc: [1.0, 1.2, 0.9] },
    { pos: [0.14, 0.16, -0.28], rot: [-1.45, 0, -0.28], sc: [1.0, 1.2, 0.9] },
    // Forehead bangs framing eyes
    { pos: [-0.13, 0.27, 0.25], rot: [2.75, 0, 0.22], sc: [0.7, 0.72, 0.65] },
    { pos: [0.13, 0.27, 0.25], rot: [2.75, 0, -0.22], sc: [0.7, 0.72, 0.65] },
  ];
  for (const s of spikeConfigs) {
    const sp = new THREE.Mesh(spikeGeo, matHair);
    sp.position.set(s.pos[0], s.pos[1], s.pos[2]);
    sp.rotation.set(s.rot[0], s.rot[1], s.rot[2]);
    sp.scale.set(s.sc[0], s.sc[1], s.sc[2]);
    sp.castShadow = !isSoftwareGl;
    head.add(sp);
  }

  // Headband + trailing flowing twin tails
  const headband = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.3, 0.042, 8, 24)),
    matPrimary
  );
  headband.rotation.x = Math.PI / 2 - 0.18;
  headband.position.set(0, 0.27, 0.01);
  head.add(headband);

  const headbandPlate = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.16, 0.075, 0.03)),
    matGold
  );
  headbandPlate.position.set(0, 0.29, 0.3);
  head.add(headbandPlate);

  const scarfGeo = track(new THREE.BoxGeometry(0.08, 0.62, 0.025));
  scarfGeo.translate(0, -0.31, 0);
  const scarfLeft = new THREE.Mesh(scarfGeo, matPrimary);
  scarfLeft.position.set(-0.08, 0.21, -0.31);
  scarfLeft.rotation.x = 0.85;
  scarfLeft.rotation.z = -0.18;
  head.add(scarfLeft);

  const scarfRight = new THREE.Mesh(scarfGeo, matPrimary);
  scarfRight.position.set(0.08, 0.21, -0.31);
  scarfRight.rotation.x = 0.95;
  scarfRight.rotation.z = 0.22;
  head.add(scarfRight);

  // Arms + Pauldrons + Gauntlets + Aether Blade
  const buildArm = (side: -1 | 1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.4, 1.32, 0);

    const pauldron = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.175, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.6)),
      matArmorDark
    );
    pauldron.position.set(side * 0.02, 0.06, 0);
    pauldron.rotation.z = -side * 0.45;
    arm.add(pauldron);

    const pauldronTrim = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.155, 0.02, 6, 12)),
      matGold
    );
    pauldronTrim.rotation.x = Math.PI / 2;
    pauldronTrim.rotation.y = side * 0.45;
    pauldronTrim.position.set(side * 0.02, 0.01, 0);
    arm.add(pauldronTrim);

    const upper = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.08, 0.07, 0.34, 8)),
      matCloth
    );
    upper.position.y = -0.17;
    arm.add(upper);

    const gauntlet = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.09, 0.075, 0.3, 8)),
      matPrimary
    );
    gauntlet.position.y = -0.45;
    gauntlet.castShadow = !isSoftwareGl;
    arm.add(gauntlet);

    const hand = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.075, 8, 8)),
      matSkin
    );
    hand.position.y = -0.62;
    arm.add(hand);

    bodyPivot.add(arm);
    return arm;
  };

  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // Iconic Aether Blade held in right hand
  const bladeGroup = new THREE.Group();
  bladeGroup.position.set(0, -0.62, 0.08);
  bladeGroup.rotation.x = Math.PI / 2 - 0.18;

  const hilt = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.032, 0.038, 0.34, 8)),
    matArmorDark
  );
  hilt.position.y = -0.05;
  bladeGroup.add(hilt);

  const guard = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.28, 0.055, 0.09)),
    matGold
  );
  guard.position.y = 0.14;
  bladeGroup.add(guard);

  const bladeCore = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.095, 1.52, 0.028)),
    matBlade
  );
  bladeCore.position.y = 0.92;
  bladeGroup.add(bladeCore);

  const bladeTip = new THREE.Mesh(
    track(new THREE.ConeGeometry(0.068, 0.32, 4)),
    matBlade
  );
  bladeTip.position.y = 1.82;
  bladeTip.rotation.y = Math.PI / 4;
  bladeGroup.add(bladeTip);

  rightArm.add(bladeGroup);

  // Legs + Armored Boots
  const buildLeg = (side: -1 | 1) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.14, 0.68, 0);

    const thigh = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.1, 0.085, 0.36, 8)),
      matArmorDark
    );
    thigh.position.y = -0.18;
    leg.add(thigh);

    const boot = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.095, 0.105, 0.36, 8)),
      matPrimary
    );
    boot.position.y = -0.49;
    boot.castShadow = !isSoftwareGl;
    leg.add(boot);

    const shoe = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.18, 0.11, 0.3)),
      matArmorDark
    );
    shoe.position.set(0, -0.62, 0.07);
    leg.add(shoe);

    bodyPivot.add(leg);
    return leg;
  };
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // Floating Nameplate + Health Bar Sprite
  const hpCanvas = document.createElement('canvas');
  hpCanvas.width = 256;
  hpCanvas.height = 64;
  const hpCtx = hpCanvas.getContext('2d')!;
  const hpTexture = track(new THREE.CanvasTexture(hpCanvas));
  hpTexture.colorSpace = THREE.SRGBColorSpace;
  const nameSprite = new THREE.Sprite(
    track(
      new THREE.SpriteMaterial({
        map: hpTexture,
        transparent: true,
        depthWrite: false,
      })
    )
  );
  nameSprite.position.set(0, 2.58, 0);
  nameSprite.scale.set(2.3, 0.58, 1);
  root.add(nameSprite);

  const rig: CharacterRig = {
    root,
    bodyPivot,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    scarfLeft,
    scarfRight,
    bladeGroup,
    auraRing,
    shadow,
    nameSprite,
    hpCanvas,
    hpCtx,
    hpTexture,
    team,
    lastHpDrawn: -1,
    lastNameDrawn: '',
    setTeam(nextTeam: Team, tex: ProceduralTextures) {
      rig.team = nextTeam;
      const p = getPalette(nextTeam);
      matPrimary.color.setHex(p.primary);
      matSecondary.color.setHex(p.secondary);
      matHair.color.setHex(p.hair);
      matBlade.color.setHex(p.blade);
      matBlade.emissive.setHex(p.emissive);
      matFace.map = p.face;
      matFace.needsUpdate = true;
      (auraRing.material as THREE.MeshBasicMaterial).color.setHex(p.emissive);
      rig.lastNameDrawn = '';
    },
    updateAnimation(
      dt: number,
      elapsed: number,
      anim: AnimState,
      speedRatio: number,
      alive: boolean,
      hp: number,
      maxHp: number,
      name: string,
      isLocal: boolean
    ) {
      // Nameplate sprite hidden for local player to keep viewport spotless
      nameSprite.visible = !isLocal && alive;
      if (!isLocal && alive && (Math.round(hp) !== rig.lastHpDrawn || name !== rig.lastNameDrawn)) {
        rig.lastHpDrawn = Math.round(hp);
        rig.lastNameDrawn = name;
        hpCtx.clearRect(0, 0, 256, 64);

        hpCtx.font = '700 22px "Plus Jakarta Sans", sans-serif';
        hpCtx.textAlign = 'center';
        hpCtx.textBaseline = 'middle';
        hpCtx.fillStyle = 'rgba(0,0,0,0.65)';
        hpCtx.fillText(name, 129, 20);
        hpCtx.fillStyle = '#ffffff';
        hpCtx.fillText(name, 128, 19);

        // Clean bar background
        hpCtx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        hpCtx.fillRect(36, 36, 184, 14);
        const pct = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
        hpCtx.fillStyle = rig.team === 'red' ? '#f43f5e' : '#38bdf8';
        hpCtx.fillRect(38, 38, 180 * pct, 10);
        hpTexture.needsUpdate = true;
      }

      if (!alive) {
        bodyPivot.rotation.x = THREE.MathUtils.damp(bodyPivot.rotation.x, -Math.PI / 2.1, 8, dt);
        bodyPivot.position.y = THREE.MathUtils.damp(bodyPivot.position.y, 0.25, 8, dt);
        auraRing.visible = false;
        return;
      }
      auraRing.visible = true;

      let targetBodyTilt = 0;
      let targetBodyY = 0;
      let lLegX = 0;
      let rLegX = 0;
      let lArmX = 0;
      let rArmX = 0;
      let rArmZ = -0.15;
      let scarfPitch = 0.85;

      if (anim === 'run') {
        const w = elapsed * 13.5;
        const amp = 0.78 * Math.max(0.4, speedRatio);
        lLegX = Math.sin(w) * amp;
        rLegX = -Math.sin(w) * amp;
        lArmX = -Math.sin(w) * amp * 0.75;
        rArmX = Math.sin(w) * amp * 0.55 - 0.3;
        targetBodyTilt = 0.24 * Math.max(0.4, speedRatio);
        targetBodyY = Math.abs(Math.cos(w)) * 0.14;
        scarfPitch = 1.4 + Math.sin(elapsed * 18) * 0.22;
      } else if (anim === 'jump') {
        lLegX = 0.48;
        rLegX = -0.58;
        lArmX = -0.85;
        rArmX = -0.65;
        targetBodyTilt = 0.12;
        scarfPitch = 1.65 + Math.sin(elapsed * 16) * 0.15;
      } else if (anim === 'dash') {
        targetBodyTilt = 0.52;
        lLegX = -0.6;
        rLegX = 0.35;
        lArmX = 0.95;
        rArmX = 1.05;
        scarfPitch = 1.85;
      } else if (anim === 'attack') {
        const s = Math.sin(elapsed * 32);
        rArmX = -1.65 + s * 0.55;
        rArmZ = -0.55 + Math.cos(elapsed * 32) * 0.65;
        lArmX = 0.4;
        targetBodyTilt = 0.2;
        scarfPitch = 1.3;
      } else if (anim === 'burst') {
        rArmX = -2.2;
        lArmX = -2.2;
        targetBodyY = 0.25;
        scarfPitch = 1.7;
      } else if (anim === 'nova') {
        rArmX = -2.8;
        lArmX = -1.8;
        targetBodyY = 0.45;
        scarfPitch = 1.9;
      } else if (anim === 'hit') {
        targetBodyTilt = -0.35;
        lArmX = -0.6;
        rArmX = -0.6;
      } else {
        // Heroic idle breathing pose
        targetBodyY = Math.sin(elapsed * 2.4) * 0.045;
        lArmX = Math.sin(elapsed * 2.4) * 0.06;
        rArmX = -0.32 + Math.sin(elapsed * 2.4) * 0.06;
        rArmZ = -0.22;
        scarfPitch = 0.8 + Math.sin(elapsed * 4.2) * 0.16;
      }

      const damp = 14;
      bodyPivot.rotation.x = THREE.MathUtils.damp(bodyPivot.rotation.x, targetBodyTilt, damp, dt);
      bodyPivot.position.y = THREE.MathUtils.damp(bodyPivot.position.y, targetBodyY, damp, dt);
      leftLeg.rotation.x = THREE.MathUtils.damp(leftLeg.rotation.x, lLegX, damp, dt);
      rightLeg.rotation.x = THREE.MathUtils.damp(rightLeg.rotation.x, rLegX, damp, dt);
      leftArm.rotation.x = THREE.MathUtils.damp(leftArm.rotation.x, lArmX, damp, dt);
      rightArm.rotation.x = THREE.MathUtils.damp(rightArm.rotation.x, rArmX, damp, dt);
      rightArm.rotation.z = THREE.MathUtils.damp(rightArm.rotation.z, rArmZ, damp, dt);
      scarfLeft.rotation.x = THREE.MathUtils.damp(scarfLeft.rotation.x, scarfPitch, 10, dt);
      scarfRight.rotation.x = THREE.MathUtils.damp(scarfRight.rotation.x, scarfPitch + 0.12, 10, dt);
      scarfLeft.rotation.z = -0.18 + Math.sin(elapsed * 7) * 0.08;
      scarfRight.rotation.z = 0.22 + Math.cos(elapsed * 6.5) * 0.08;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };

  return rig;
}

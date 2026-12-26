import * as THREE from 'three';

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export interface ProceduralTextures {
  grassMap: THREE.CanvasTexture;
  marbleMap: THREE.CanvasTexture;
  stoneMap: THREE.CanvasTexture;
  shadowMap: THREE.CanvasTexture;
  glowMap: THREE.CanvasTexture;
  faceRed: THREE.CanvasTexture;
  faceBlue: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  // 1. Stylized painted anime grass turf (multiplied gently against terrain vertex colors)
  const [gc, gctx] = makeCanvas(512);
  gctx.fillStyle = '#e8f5e9';
  gctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const w = 4 + Math.random() * 14;
    const h = 3 + Math.random() * 8;
    const shade = Math.random() > 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(40,95,55,0.14)';
    gctx.fillStyle = shade;
    gctx.beginPath();
    gctx.ellipse(x, y, w, h, Math.random() * Math.PI, 0, Math.PI * 2);
    gctx.fill();
  }
  // Tiny subtle painted wildflowers & grass strokes
  for (let i = 0; i < 420; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    gctx.strokeStyle = 'rgba(255,255,255,0.22)';
    gctx.lineWidth = 1.5;
    gctx.beginPath();
    gctx.moveTo(x, y);
    gctx.lineTo(x + (Math.random() - 0.5) * 6, y - 6 - Math.random() * 6);
    gctx.stroke();
  }
  for (let i = 0; i < 65; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    gctx.fillStyle = Math.random() > 0.4 ? 'rgba(255, 248, 200, 0.45)' : 'rgba(255, 196, 224, 0.45)';
    gctx.beginPath();
    gctx.arc(x, y, 2 + Math.random() * 2, 0, Math.PI * 2);
    gctx.fill();
  }
  const grassMap = new THREE.CanvasTexture(gc);
  grassMap.wrapS = THREE.RepeatWrapping;
  grassMap.wrapT = THREE.RepeatWrapping;
  grassMap.repeat.set(14, 14);
  grassMap.colorSpace = THREE.SRGBColorSpace;
  grassMap.anisotropy = maxAnisotropy;

  // 2. Central marble temple floor with gold inlaid compass rune circle
  const [mc, mctx] = makeCanvas(1024);
  mctx.fillStyle = '#f3efe6';
  mctx.fillRect(0, 0, 1024, 1024);
  // Subtle marble veining
  for (let i = 0; i < 45; i++) {
    mctx.strokeStyle = `rgba(182, 174, 158, ${0.12 + Math.random() * 0.14})`;
    mctx.lineWidth = 1 + Math.random() * 3;
    mctx.beginPath();
    let vx = Math.random() * 1024;
    let vy = Math.random() * 1024;
    mctx.moveTo(vx, vy);
    for (let s = 0; s < 5; s++) {
      vx += (Math.random() - 0.5) * 180;
      vy += (Math.random() - 0.5) * 180;
      mctx.lineTo(vx, vy);
    }
    mctx.stroke();
  }
  const cx = 512;
  const cy = 512;
  // Concentric inlaid stone rings
  mctx.strokeStyle = '#d4cbb8';
  mctx.lineWidth = 6;
  [485, 420, 320, 195].forEach((r) => {
    mctx.beginPath();
    mctx.arc(cx, cy, r, 0, Math.PI * 2);
    mctx.stroke();
  });
  // Gold inlay compass rings
  mctx.strokeStyle = '#d6a548';
  mctx.lineWidth = 10;
  mctx.beginPath();
  mctx.arc(cx, cy, 452, 0, Math.PI * 2);
  mctx.stroke();
  mctx.lineWidth = 8;
  mctx.beginPath();
  mctx.arc(cx, cy, 248, 0, Math.PI * 2);
  mctx.stroke();

  // Radial tile divisions & team-tinted West (Red) / East (Blue) arcs
  mctx.lineWidth = 14;
  mctx.strokeStyle = 'rgba(225, 29, 72, 0.55)';
  mctx.beginPath();
  mctx.arc(cx, cy, 370, Math.PI * 0.62, Math.PI * 1.38);
  mctx.stroke();

  mctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
  mctx.beginPath();
  mctx.arc(cx, cy, 370, -Math.PI * 0.38, Math.PI * 0.38);
  mctx.stroke();

  // 8-pointed fantasy star
  mctx.strokeStyle = '#c89535';
  mctx.lineWidth = 6;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    mctx.beginPath();
    mctx.moveTo(cx + Math.cos(a) * 65, cy + Math.sin(a) * 65);
    mctx.lineTo(cx + Math.cos(a) * 452, cy + Math.sin(a) * 452);
    mctx.stroke();
  }
  // Center medallion
  const med = mctx.createRadialGradient(cx, cy, 10, cx, cy, 90);
  med.addColorStop(0, '#fff7dc');
  med.addColorStop(0.65, '#f0d896');
  med.addColorStop(1, '#c89535');
  mctx.fillStyle = med;
  mctx.beginPath();
  mctx.arc(cx, cy, 78, 0, Math.PI * 2);
  mctx.fill();

  const marbleMap = new THREE.CanvasTexture(mc);
  marbleMap.colorSpace = THREE.SRGBColorSpace;
  marbleMap.anisotropy = maxAnisotropy;

  // 3. Carved stone block texture for pillars / stairs
  const [sc, sctx] = makeCanvas(256);
  sctx.fillStyle = '#ece8df';
  sctx.fillRect(0, 0, 256, 256);
  sctx.strokeStyle = 'rgba(140, 132, 118, 0.25)';
  sctx.lineWidth = 2;
  for (let x = 0; x < 256; x += 32) {
    sctx.beginPath();
    sctx.moveTo(x, 0);
    sctx.lineTo(x, 256);
    sctx.stroke();
  }
  for (let y = 0; y < 256; y += 64) {
    sctx.beginPath();
    sctx.moveTo(0, y);
    sctx.lineTo(256, y);
    sctx.stroke();
  }
  const stoneMap = new THREE.CanvasTexture(sc);
  stoneMap.wrapS = THREE.RepeatWrapping;
  stoneMap.wrapT = THREE.RepeatWrapping;
  stoneMap.colorSpace = THREE.SRGBColorSpace;
  stoneMap.anisotropy = maxAnisotropy;

  // 4. Soft radial contact shadow
  const [shc, shctx] = makeCanvas(128);
  const shGrad = shctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  shGrad.addColorStop(0, 'rgba(10, 20, 35, 0.55)');
  shGrad.addColorStop(0.55, 'rgba(10, 20, 35, 0.22)');
  shGrad.addColorStop(1, 'rgba(10, 20, 35, 0)');
  shctx.fillStyle = shGrad;
  shctx.fillRect(0, 0, 128, 128);
  const shadowMap = new THREE.CanvasTexture(shc);

  // 5. Soft glow flare sprite for projectiles & crystals
  const [glc, glctx] = makeCanvas(128);
  const glGrad = glctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  glGrad.addColorStop(0, 'rgba(255,255,255,1)');
  glGrad.addColorStop(0.3, 'rgba(255,255,255,0.75)');
  glGrad.addColorStop(0.65, 'rgba(255,255,255,0.2)');
  glGrad.addColorStop(1, 'rgba(255,255,255,0)');
  glctx.fillStyle = glGrad;
  glctx.fillRect(0, 0, 128, 128);
  const glowMap = new THREE.CanvasTexture(glc);
  glowMap.colorSpace = THREE.SRGBColorSpace;

  // 6. Stylized anime faces for Red and Blue team tint eyes
  const makeFace = (irisMain: string, irisLight: string) => {
    const [fc, fctx] = makeCanvas(256);
    // Warm fair anime skin base
    fctx.fillStyle = '#ffe5cf';
    fctx.fillRect(0, 0, 256, 256);

    // Subtle cheek blush
    fctx.fillStyle = 'rgba(244, 130, 120, 0.28)';
    fctx.beginPath();
    fctx.ellipse(66, 162, 18, 8, 0, 0, Math.PI * 2);
    fctx.ellipse(190, 162, 18, 8, 0, 0, Math.PI * 2);
    fctx.fill();

    // Eyes positioned on front (+Z face of sphere UV centers horizontally at 0.5)
    const drawEye = (ex: number, ey: number, dir: number) => {
      // Sclera
      fctx.fillStyle = '#ffffff';
      fctx.beginPath();
      fctx.ellipse(ex, ey, 26, 29, 0, 0, Math.PI * 2);
      fctx.fill();

      // Upper lash line (bold anime style)
      fctx.strokeStyle = '#1e1b2e';
      fctx.lineWidth = 7;
      fctx.lineCap = 'round';
      fctx.beginPath();
      fctx.arc(ex, ey + 2, 27, Math.PI * 1.12, Math.PI * 1.88);
      fctx.stroke();

      // Iris gradient
      const ig = fctx.createLinearGradient(ex, ey - 20, ex, ey + 22);
      ig.addColorStop(0, '#0f172a');
      ig.addColorStop(0.35, irisMain);
      ig.addColorStop(1, irisLight);
      fctx.fillStyle = ig;
      fctx.beginPath();
      fctx.ellipse(ex + dir * 1.5, ey + 3, 16, 21, 0, 0, Math.PI * 2);
      fctx.fill();

      // Pupil
      fctx.fillStyle = '#090d16';
      fctx.beginPath();
      fctx.ellipse(ex + dir * 1.5, ey + 2, 7.5, 11, 0, 0, Math.PI * 2);
      fctx.fill();

      // Crisp anime highlights
      fctx.fillStyle = '#ffffff';
      fctx.beginPath();
      fctx.arc(ex - 5, ey - 7, 6.5, 0, Math.PI * 2);
      fctx.fill();
      fctx.beginPath();
      fctx.arc(ex + 7, ey + 9, 3.4, 0, Math.PI * 2);
      fctx.fill();

      // Determined eyebrow
      fctx.strokeStyle = '#232030';
      fctx.lineWidth = 5;
      fctx.beginPath();
      fctx.moveTo(ex - 24 * dir, ey - 38);
      fctx.quadraticCurveTo(ex, ey - 42, ex + 26 * dir, ey - 31);
      fctx.stroke();
    };

    drawEye(84, 134, 1);
    drawEye(172, 134, -1);

    // Subtle nose dot
    fctx.fillStyle = 'rgba(180, 110, 88, 0.55)';
    fctx.beginPath();
    fctx.arc(128, 168, 2.5, 0, Math.PI * 2);
    fctx.fill();

    // Confident anime grin
    fctx.strokeStyle = '#7c4335';
    fctx.lineWidth = 4;
    fctx.lineCap = 'round';
    fctx.beginPath();
    fctx.moveTo(106, 198);
    fctx.quadraticCurveTo(128, 208, 152, 195);
    fctx.stroke();

    const tex = new THREE.CanvasTexture(fc);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = maxAnisotropy;
    return tex;
  };

  const faceRed = makeFace('#e11d48', '#fb923c');
  const faceBlue = makeFace('#2563eb', '#38bdf8');

  return {
    grassMap,
    marbleMap,
    stoneMap,
    shadowMap,
    glowMap,
    faceRed,
    faceBlue,
    dispose: () => {
      grassMap.dispose();
      marbleMap.dispose();
      stoneMap.dispose();
      shadowMap.dispose();
      glowMap.dispose();
      faceRed.dispose();
      faceBlue.dispose();
    },
  };
}

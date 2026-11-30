import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type {
  BarnabyEmoteId,
  BarnabyExpression,
  BarnabyFelineBehavior,
} from '../types/barnaby';
import type { BarnabyMouthShapeIndex } from '../hooks/useBarnabyLipSync';

export interface BarnabyGazeRefValue {
  rotDeg: number;
  x: number;
  y: number;
}

export interface Barnaby3DCanvasProps {
  activity:
    | 'idle'
    | 'walking'
    | 'energetic'
    | 'paw-licking'
    | 'bored'
    | 'sleeping'
    | 'thinking'
    | 'speaking';
  activeEmote?: BarnabyEmoteId | null;
  emoteSignal?: number;
  expression?: BarnabyExpression;
  felineBehavior?: BarnabyFelineBehavior;
  facingDirection?: 'left' | 'right';
  walkSpeedFactor?: number;
  isSpeaking?: boolean;
  speechRms?: number;
  mouthShapeIndex?: BarnabyMouthShapeIndex;
  syllableStress?: number;
  isDragging?: boolean;
  dragVelocity?: { vx: number; vy: number };
  gazeRotationDeg?: number;
  gazeOffset?: { x: number; y: number };
  /** High-frequency cursor gaze ref read directly inside the 3D loop (zero React re-renders) */
  gazeRef?: React.MutableRefObject<BarnabyGazeRefValue>;
  hopSignal?: number;
  affectionSignal?: number;
  isCelebratingSpin?: boolean;
  isEncouragingIdle?: boolean;
  isPurring?: boolean;
  showCelestialStars?: boolean;
  className?: string;
  onWebGLUnavailable?: () => void;
}

// Pre-allocated scratch helpers (zero GC inside animation loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _colorA = new THREE.Color();

let cachedIsSoftwareGl: boolean | null = null;
function detectSoftwareWebGL(): boolean {
  if (cachedIsSoftwareGl !== null) return cachedIsSoftwareGl;
  if (typeof document === 'undefined') {
    cachedIsSoftwareGl = true;
    return true;
  }
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) {
      cachedIsSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedIsSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return cachedIsSoftwareGl;
  } catch {
    cachedIsSoftwareGl = true;
    return true;
  }
}

function createSoftContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      size * 0.06,
      size / 2,
      size / 2,
      size * 0.48
    );
    grad.addColorStop(0, 'rgba(13, 38, 34, 0.44)');
    grad.addColorStop(0.55, 'rgba(13, 38, 34, 0.16)');
    grad.addColorStop(1, 'rgba(13, 38, 34, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFourPointStarGeometry(outerR = 0.085, innerR = 0.032, depth = 0.022): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const points = 4;
  for (let i = 0; i < points * 2; i++) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.35,
    bevelSize: innerR * 0.18,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

function createTunicLatheGeometry(): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.01, -0.34),
    new THREE.Vector2(0.41, -0.34),
    new THREE.Vector2(0.44, -0.26),
    new THREE.Vector2(0.39, -0.02),
    new THREE.Vector2(0.35, 0.22),
    new THREE.Vector2(0.28, 0.34),
    new THREE.Vector2(0.24, 0.43),
    new THREE.Vector2(0.18, 0.44),
  ];
  return new THREE.LatheGeometry(pts, 28);
}

interface BarnabyRigHandles {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftEarGroup: THREE.Group;
  rightEarGroup: THREE.Group;
  leftEyePupil: THREE.Group;
  rightEyePupil: THREE.Group;
  leftEyelid: THREE.Mesh;
  rightEyelid: THREE.Mesh;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  mouthOpenMesh: THREE.Mesh;
  mouthSmileMesh: THREE.Mesh;
  blushMat: THREE.MeshStandardMaterial;
  leftArmGroup: THREE.Group;
  rightArmGroup: THREE.Group;
  leftLegGroup: THREE.Group;
  rightLegGroup: THREE.Group;
  tailBase: THREE.Group;
  tailMid: THREE.Group;
  tailTip: THREE.Group;
  orbitStarsGroup: THREE.Group;
  orbitStars: THREE.Mesh[];
  sleepZGroup: THREE.Group;
  sleepZs: THREE.Mesh[];
  thoughtGroup: THREE.Group;
  thoughtOrbs: THREE.Mesh[];
  contactShadow: THREE.Mesh;
  goldMat: THREE.MeshPhysicalMaterial;
}

function buildBarnaby3DModel(isSoftwareGl: boolean): BarnabyRigHandles {
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // ── PBR Materials (varied roughness >= 0.25 across plush fur, fabric, brushed gold, glass) ──
  const mintFurMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: 0x7ee2d0,
        roughness: 0.78,
        metalness: 0.02,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0x7ee2d0,
        roughness: 0.78,
        metalness: 0.02,
        sheen: 0.45,
        sheenRoughness: 0.72,
        sheenColor: new THREE.Color(0xcffaf2),
      });
  const creamFurMat = new THREE.MeshStandardMaterial({
    color: 0xf4fcfa,
    roughness: 0.84,
    metalness: 0.0,
  });
  const lavenderFurMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: 0xb282e8,
        roughness: 0.74,
        metalness: 0.04,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0xb282e8,
        roughness: 0.74,
        metalness: 0.04,
        sheen: 0.42,
        sheenRoughness: 0.68,
        sheenColor: new THREE.Color(0xefe2ff),
      });
  const lavenderTipMat = new THREE.MeshStandardMaterial({
    color: 0xebd7ff,
    roughness: 0.72,
    metalness: 0.05,
    emissive: 0x6b21a8,
    emissiveIntensity: 0.08,
  });
  const darkEarTipMat = new THREE.MeshStandardMaterial({
    color: 0x2d1f3d,
    roughness: 0.82,
    metalness: 0.04,
  });
  const innerEarMat = new THREE.MeshStandardMaterial({
    color: 0xd9a4ec,
    roughness: 0.8,
    metalness: 0.0,
  });
  const tunicMat = new THREE.MeshStandardMaterial({
    color: 0x146c4b,
    roughness: 0.56,
    metalness: 0.06,
  });
  const goldMat = new THREE.MeshPhysicalMaterial({
    color: 0xf5c038,
    metalness: 0.92,
    roughness: 0.18,
    clearcoat: 0.6,
    clearcoatRoughness: 0.18,
    emissive: 0xd97706,
    emissiveIntensity: 0.12,
  });
  const starGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfde047,
    metalness: 0.75,
    roughness: 0.2,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.55,
  });
  const lensMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6fff9,
    metalness: 0.0,
    roughness: 0.05,
    transparent: true,
    opacity: isSoftwareGl ? 0.18 : 0.14,
    depthWrite: false,
    clearcoat: 1.0,
  });
  const scleraMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.22,
    metalness: 0.0,
  });
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: 0x6d28d9,
    roughness: 0.1,
    metalness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    emissive: 0x4c1d95,
    emissiveIntensity: 0.22,
  });
  const pupilMat = new THREE.MeshPhysicalMaterial({
    color: 0x160a2b,
    roughness: 0.05,
    metalness: 0.0,
    clearcoat: 1.0,
  });
  const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const noseMat = new THREE.MeshStandardMaterial({
    color: 0xc46ca8,
    roughness: 0.35,
    metalness: 0.05,
  });
  const mouthInsideMat = new THREE.MeshStandardMaterial({
    color: 0x5c1d3d,
    roughness: 0.65,
    metalness: 0.0,
  });
  const tongueMat = new THREE.MeshStandardMaterial({
    color: 0xf472b6,
    roughness: 0.52,
    metalness: 0.0,
  });
  const blushMat = new THREE.MeshStandardMaterial({
    color: 0xf9a8d4,
    roughness: 0.92,
    metalness: 0.0,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const smileLineMat = new THREE.MeshStandardMaterial({
    color: 0x2b193d,
    roughness: 0.45,
    metalness: 0.0,
  });
  const browMat = new THREE.MeshStandardMaterial({
    color: 0x8953c7,
    roughness: 0.72,
    metalness: 0.02,
  });
  const whiskerMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.45,
    metalness: 0.05,
  });

  // ── 1. Grounded Contact Shadow (bottom-center Y = 0) ──
  const shadowTex = createSoftContactShadowTexture();
  const contactShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.55, 1.55),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.6,
    })
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, 0.02, 0);
  root.add(contactShadow);

  // ── 2. Torso & Emerald Academic Tunic (grounded via leg heights) ──
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.86, 0);
  bodyPivot.add(torsoGroup);

  // Lower pelvis / fluffy mint body base
  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 20), mintFurMat);
  pelvis.scale.set(1.06, 0.88, 0.94);
  pelvis.position.set(0, -0.32, 0);
  pelvis.castShadow = !isSoftwareGl;
  torsoGroup.add(pelvis);

  // Soft cream belly patch
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 16), creamFurMat);
  belly.scale.set(0.95, 0.9, 0.55);
  belly.position.set(0, -0.32, 0.24);
  torsoGroup.add(belly);

  // Sculpted Mandarin-style emerald scholar tunic
  const tunic = new THREE.Mesh(createTunicLatheGeometry(), tunicMat);
  tunic.castShadow = !isSoftwareGl;
  tunic.receiveShadow = !isSoftwareGl;
  torsoGroup.add(tunic);

  // Cream chest fur peek under standing collar
  const chestFluff = new THREE.Mesh(new THREE.SphereGeometry(0.18, 16, 14), creamFurMat);
  chestFluff.scale.set(0.95, 1.05, 0.72);
  chestFluff.position.set(0, 0.35, 0.16);
  torsoGroup.add(chestFluff);

  // Standing gold collar trim & bottom tunic gold hem
  const collarGold = new THREE.Mesh(new THREE.TorusGeometry(0.245, 0.022, 12, 28), goldMat);
  collarGold.rotation.x = Math.PI / 2;
  collarGold.position.set(0, 0.42, 0);
  torsoGroup.add(collarGold);

  const hemGold = new THREE.Mesh(new THREE.TorusGeometry(0.422, 0.02, 12, 32), goldMat);
  hemGold.rotation.x = Math.PI / 2;
  hemGold.position.set(0, -0.33, 0);
  torsoGroup.add(hemGold);

  // Center tunic gold placket + 3 ornate gold frog clasps
  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.62, 0.04), goldMat);
  placket.position.set(0, 0.03, 0.38);
  placket.rotation.x = -0.1;
  torsoGroup.add(placket);

  const claspY = [0.21, 0.04, -0.13];
  claspY.forEach((cy, idx) => {
    const zOff = 0.36 + idx * 0.028;
    const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.14, 6, 10), goldMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, cy, zOff);
    torsoGroup.add(bar);

    const knotL = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.011, 8, 14), goldMat);
    knotL.position.set(-0.085, cy, zOff);
    torsoGroup.add(knotL);

    const knotR = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.011, 8, 14), goldMat);
    knotR.position.set(0.085, cy, zOff);
    torsoGroup.add(knotR);
  });

  // Collar star scholar brooch
  const collarStar = new THREE.Mesh(createFourPointStarGeometry(0.058, 0.024, 0.018), starGlowMat);
  collarStar.position.set(0, 0.38, 0.27);
  torsoGroup.add(collarStar);

  // ── 3. Articulated Head Group ──
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.46, 0.02);
  torsoGroup.add(headGroup);

  // Main plush mint-aqua head sphere (oblate cute proportions)
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.56, 32, 26), mintFurMat);
  skull.scale.set(1.12, 0.96, 1.0);
  skull.position.set(0, 0.42, 0);
  skull.castShadow = !isSoftwareGl;
  headGroup.add(skull);

  // Fluffy white-cream lower cheeks (left & right tufts + lower jaw fur)
  const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 16), creamFurMat);
  cheekL.scale.set(1.22, 0.78, 0.92);
  cheekL.position.set(-0.36, 0.24, 0.18);
  headGroup.add(cheekL);

  const cheekR = new THREE.Mesh(new THREE.SphereGeometry(0.28, 20, 16), creamFurMat);
  cheekR.scale.set(1.22, 0.78, 0.92);
  cheekR.position.set(0.36, 0.24, 0.18);
  headGroup.add(cheekR);

  // Pointy cheek side-tufts
  const tuftGeo = new THREE.ConeGeometry(0.11, 0.24, 12);
  const tuftL = new THREE.Mesh(tuftGeo, mintFurMat);
  tuftL.position.set(-0.62, 0.27, 0.05);
  tuftL.rotation.z = Math.PI * 0.58;
  headGroup.add(tuftL);

  const tuftR = new THREE.Mesh(tuftGeo, mintFurMat);
  tuftR.position.set(0.62, 0.27, 0.05);
  tuftR.rotation.z = -Math.PI * 0.58;
  headGroup.add(tuftR);

  // Cream snout / muzzle pads
  const muzzleL = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 14), creamFurMat);
  muzzleL.scale.set(1.1, 0.86, 0.9);
  muzzleL.position.set(-0.1, 0.24, 0.48);
  headGroup.add(muzzleL);

  const muzzleR = new THREE.Mesh(new THREE.SphereGeometry(0.145, 16, 14), creamFurMat);
  muzzleR.scale.set(1.1, 0.86, 0.9);
  muzzleR.position.set(0.1, 0.24, 0.48);
  headGroup.add(muzzleR);

  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 14), creamFurMat);
  chin.scale.set(1.15, 0.72, 0.85);
  chin.position.set(0, 0.13, 0.42);
  headGroup.add(chin);

  // Cute pink-lavender triangular/heart nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 14), noseMat);
  nose.scale.set(1.22, 0.82, 0.75);
  nose.position.set(0, 0.31, 0.59);
  headGroup.add(nose);

  // Rosy warm cheek blush ovals (softly glow during happy/proud/purring moods)
  const blushGeo = new THREE.SphereGeometry(0.085, 14, 12);
  const blushL = new THREE.Mesh(blushGeo, blushMat);
  blushL.scale.set(1.3, 0.72, 0.32);
  blushL.position.set(-0.33, 0.29, 0.48);
  blushL.rotation.y = -0.34;
  headGroup.add(blushL);

  const blushR = new THREE.Mesh(blushGeo, blushMat);
  blushR.scale.set(1.3, 0.72, 0.32);
  blushR.position.set(0.33, 0.29, 0.48);
  blushR.rotation.y = 0.34;
  headGroup.add(blushR);

  // Smile curve (resting — cleanly hidden whenever open speaking/happy mouth appears)
  const smileCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.125, 0.215, 0.565),
    new THREE.Vector3(-0.048, 0.178, 0.602),
    new THREE.Vector3(0, 0.214, 0.608),
    new THREE.Vector3(0.048, 0.178, 0.602),
    new THREE.Vector3(0.125, 0.215, 0.565),
  ]);
  const mouthSmileMesh = new THREE.Mesh(
    new THREE.TubeGeometry(smileCurve, 16, 0.0125, 8, false),
    smileLineMat
  );
  headGroup.add(mouthSmileMesh);

  const mouthOpenMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.095, 16, 14),
    mouthInsideMat
  );
  mouthOpenMesh.position.set(0, 0.185, 0.568);
  mouthOpenMesh.scale.set(0.95, 0.01, 0.45);
  mouthOpenMesh.visible = false;
  const tongueMesh = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 10), tongueMat);
  tongueMesh.scale.set(1.15, 0.55, 0.72);
  tongueMesh.position.set(0, -0.042, 0.042);
  mouthOpenMesh.add(tongueMesh);
  headGroup.add(mouthOpenMesh);

  // Delicate sculpted white whiskers (3 per side)
  [-1, 1].forEach((side) => {
    [-0.04, 0, 0.04].forEach((dy, wi) => {
      const wCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.22, 0.24 + dy, 0.5),
        new THREE.Vector3(side * 0.46, 0.23 + dy * 1.4, 0.44 - wi * 0.02),
        new THREE.Vector3(side * 0.66, 0.19 + dy * 2.1, 0.34),
      ]);
      const whisker = new THREE.Mesh(
        new THREE.TubeGeometry(wCurve, 8, 0.0085, 6, false),
        whiskerMat
      );
      headGroup.add(whisker);
    });
  });

  // Swirled lavender forehead hair tuft (3 layered locks)
  const hairLock1 = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.36, 14), lavenderFurMat);
  hairLock1.position.set(-0.02, 0.96, 0.14);
  hairLock1.rotation.set(0.32, 0.15, 0.42);
  headGroup.add(hairLock1);

  const hairLock2 = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.29, 14), lavenderTipMat);
  hairLock2.position.set(0.11, 0.92, 0.19);
  hairLock2.rotation.set(0.38, -0.2, -0.32);
  headGroup.add(hairLock2);

  const hairLock3 = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 14), lavenderFurMat);
  hairLock3.scale.set(1.25, 0.72, 1.0);
  hairLock3.position.set(0.02, 0.88, 0.18);
  headGroup.add(hairLock3);

  // Expressive arched lavender eyebrows
  const browGeo = new THREE.CapsuleGeometry(0.026, 0.14, 6, 10);
  const leftBrow = new THREE.Mesh(browGeo, browMat);
  leftBrow.position.set(-0.23, 0.67, 0.48);
  leftBrow.rotation.z = Math.PI / 2 - 0.16;
  headGroup.add(leftBrow);

  const rightBrow = new THREE.Mesh(browGeo, browMat);
  rightBrow.position.set(0.23, 0.67, 0.48);
  rightBrow.rotation.z = Math.PI / 2 + 0.16;
  headGroup.add(rightBrow);

  // Pointed Fox-Cat Ears (left & right articulated ear groups)
  const buildEar = (side: -1 | 1): THREE.Group => {
    const earGroup = new THREE.Group();
    earGroup.position.set(side * 0.42, 0.76, -0.02);
    earGroup.rotation.z = -side * 0.28;
    earGroup.rotation.x = 0.08;

    const outerEar = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.56, 16), mintFurMat);
    outerEar.scale.set(1.0, 1.0, 0.68);
    outerEar.position.set(0, 0.22, 0);
    outerEar.castShadow = !isSoftwareGl;
    earGroup.add(outerEar);

    const earTip = new THREE.Mesh(new THREE.ConeGeometry(0.115, 0.27, 16), darkEarTipMat);
    earTip.scale.set(1.0, 1.0, 0.7);
    earTip.position.set(0, 0.38, 0);
    earGroup.add(earTip);

    const innerEar = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.39, 14), innerEarMat);
    innerEar.scale.set(1.0, 1.0, 0.45);
    innerEar.position.set(0, 0.19, 0.075);
    earGroup.add(innerEar);

    return earGroup;
  };
  const leftEarGroup = buildEar(-1);
  const rightEarGroup = buildEar(1);
  headGroup.add(leftEarGroup, rightEarGroup);

  // Large Glossy Violet-Amethyst Eyes + Blinking Eyelids + Cursor-Tracking Pupils
  const buildEye = (side: -1 | 1) => {
    const eyeSocket = new THREE.Group();
    eyeSocket.position.set(side * 0.215, 0.44, 0.44);
    eyeSocket.rotation.y = side * 0.16;

    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 18), scleraMat);
    sclera.scale.set(1.0, 1.08, 0.68);
    eyeSocket.add(sclera);

    const pupilGroup = new THREE.Group();
    eyeSocket.add(pupilGroup);

    const iris = new THREE.Mesh(new THREE.SphereGeometry(0.108, 20, 16), irisMat);
    iris.scale.set(1.0, 1.08, 0.48);
    iris.position.set(0, 0, 0.068);
    pupilGroup.add(iris);

    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.068, 16, 14), pupilMat);
    pupil.scale.set(1.0, 1.06, 0.42);
    pupil.position.set(0, 0, 0.095);
    pupilGroup.add(pupil);

    // Dual crisp white studio catchlights
    const catch1 = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 10), catchlightMat);
    catch1.position.set(-0.032, 0.042, 0.122);
    pupilGroup.add(catch1);

    const catch2 = new THREE.Mesh(new THREE.SphereGeometry(0.013, 8, 8), catchlightMat);
    catch2.position.set(0.034, -0.03, 0.122);
    pupilGroup.add(catch2);

    // Articulated upper eyelid dome (tight to sclera so it never clips glasses)
    const eyelidGeo = new THREE.SphereGeometry(
      0.15,
      20,
      14,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.54
    );
    const eyelid = new THREE.Mesh(eyelidGeo, mintFurMat);
    eyelid.scale.set(1.03, 1.09, 0.72);
    eyelid.rotation.x = -Math.PI * 0.54; // fully open by default
    eyeSocket.add(eyelid);

    headGroup.add(eyeSocket);
    return { pupilGroup, eyelid };
  };
  const leftEye = buildEye(-1);
  const rightEye = buildEye(1);

  // Iconic Round Metallic Gold Scholar Glasses (clean clearance in front of eyelids)
  const glassesGroup = new THREE.Group();
  glassesGroup.position.set(0, 0.44, 0.592);
  headGroup.add(glassesGroup);

  const rimL = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.016, 12, 32), goldMat);
  rimL.position.set(-0.225, 0, 0);
  rimL.rotation.y = -0.14;
  glassesGroup.add(rimL);

  const rimR = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.016, 12, 32), goldMat);
  rimR.position.set(0.225, 0, 0);
  rimR.rotation.y = 0.14;
  glassesGroup.add(rimR);

  const lensGeo = new THREE.CircleGeometry(0.16, 24);
  const lensL = new THREE.Mesh(lensGeo, lensMat);
  lensL.position.set(-0.225, 0, 0.002);
  lensL.rotation.y = -0.14;
  glassesGroup.add(lensL);

  const lensR = new THREE.Mesh(lensGeo, lensMat);
  lensR.position.set(0.225, 0, 0.002);
  lensR.rotation.y = 0.14;
  glassesGroup.add(lensR);

  const bridgeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.062, 0.015, 0.015),
    new THREE.Vector3(0, 0.048, 0.032),
    new THREE.Vector3(0.062, 0.015, 0.015),
  ]);
  const bridge = new THREE.Mesh(new THREE.TubeGeometry(bridgeCurve, 10, 0.014, 8, false), goldMat);
  glassesGroup.add(bridge);

  [-1, 1].forEach((side) => {
    const temple = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.36, 8), goldMat);
    temple.rotation.x = Math.PI / 2;
    temple.position.set(side * 0.4, 0.01, -0.18);
    temple.rotation.z = side * 0.08;
    glassesGroup.add(temple);
  });

  // ── 4. Articulated Sleeved Arms & Lavender Paws ──
  const buildArm = (side: -1 | 1): THREE.Group => {
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.35, 0.25, 0.03);

    const sleeve = new THREE.Mesh(
      new THREE.CylinderGeometry(0.105, 0.138, 0.34, 16),
      tunicMat
    );
    sleeve.position.set(side * 0.08, -0.14, 0.02);
    sleeve.rotation.z = side * 0.42;
    sleeve.castShadow = !isSoftwareGl;
    armGroup.add(sleeve);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.02, 10, 22), goldMat);
    cuff.position.set(side * 0.15, -0.29, 0.03);
    cuff.rotation.x = Math.PI / 2;
    cuff.rotation.y = -side * 0.42;
    armGroup.add(cuff);

    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 14), lavenderFurMat);
    paw.scale.set(0.95, 1.12, 0.85);
    paw.position.set(side * 0.19, -0.39, 0.05);
    paw.castShadow = !isSoftwareGl;
    armGroup.add(paw);

    // Cute lavender paw fingers
    [-0.04, 0, 0.04].forEach((fx) => {
      const toe = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), lavenderTipMat);
      toe.position.set(side * 0.2 + fx, -0.46, 0.08);
      armGroup.add(toe);
    });

    return armGroup;
  };
  const leftArmGroup = buildArm(-1);
  const rightArmGroup = buildArm(1);
  torsoGroup.add(leftArmGroup, rightArmGroup);

  // ── 5. Articulated Legs (Mint Thighs + Lavender Paws, sitting flush at Y = 0) ──
  const buildLeg = (side: -1 | 1): THREE.Group => {
    const legGroup = new THREE.Group();
    legGroup.position.set(side * 0.185, -0.34, 0.02);

    const thigh = new THREE.Mesh(new THREE.SphereGeometry(0.185, 18, 16), mintFurMat);
    thigh.scale.set(0.92, 1.18, 0.94);
    thigh.position.set(0, -0.12, 0);
    thigh.castShadow = !isSoftwareGl;
    legGroup.add(thigh);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.16, 10, 14), lavenderFurMat);
    shin.position.set(0, -0.32, 0.02);
    shin.castShadow = !isSoftwareGl;
    legGroup.add(shin);

    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 12), lavenderFurMat);
    foot.scale.set(0.92, 0.62, 1.32);
    foot.position.set(0, -0.45, 0.08);
    foot.castShadow = !isSoftwareGl;
    legGroup.add(foot);

    return legGroup;
  };
  const leftLegGroup = buildLeg(-1);
  const rightLegGroup = buildLeg(1);
  torsoGroup.add(leftLegGroup, rightLegGroup);

  // ── 6. Multi-Segment Lush Celestial Lavender Tail with Embedded Gold Stars ──
  const starGeoSmall = createFourPointStarGeometry(0.055, 0.022, 0.016);
  const tailBase = new THREE.Group();
  tailBase.position.set(0.16, -0.3, -0.26);
  torsoGroup.add(tailBase);

  const tailSeg1 = new THREE.Mesh(new THREE.SphereGeometry(0.24, 18, 16), lavenderFurMat);
  tailSeg1.scale.set(1.18, 0.96, 1.25);
  tailSeg1.position.set(0.24, 0.08, -0.16);
  tailSeg1.castShadow = !isSoftwareGl;
  tailBase.add(tailSeg1);

  const tailMid = new THREE.Group();
  tailMid.position.set(0.42, 0.16, -0.22);
  tailBase.add(tailMid);

  const tailSeg2 = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 18), lavenderFurMat);
  tailSeg2.scale.set(1.06, 1.35, 1.0);
  tailSeg2.position.set(0.14, 0.28, -0.06);
  tailSeg2.castShadow = !isSoftwareGl;
  tailMid.add(tailSeg2);

  // Embedded celestial golden stars on lush tail
  const tailStarPositions: Array<[number, number, number]> = [
    [0.14, 0.24, 0.27],
    [0.29, 0.44, 0.18],
    [-0.02, 0.45, 0.21],
  ];
  tailStarPositions.forEach(([sx, sy, sz]) => {
    const st = new THREE.Mesh(starGeoSmall, starGlowMat);
    st.position.set(sx, sy, sz);
    tailMid.add(st);
  });

  const tailTip = new THREE.Group();
  tailTip.position.set(0.18, 0.56, -0.04);
  tailMid.add(tailTip);

  const tailSeg3 = new THREE.Mesh(new THREE.SphereGeometry(0.25, 18, 16), lavenderTipMat);
  tailSeg3.scale.set(0.95, 1.32, 0.92);
  tailSeg3.position.set(0.06, 0.22, 0.02);
  tailTip.add(tailSeg3);

  const tailPlume = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.44, 16), lavenderTipMat);
  tailPlume.position.set(0.14, 0.48, 0.04);
  tailPlume.rotation.z = -0.35;
  tailTip.add(tailPlume);

  const tipStar = new THREE.Mesh(starGeoSmall, starGlowMat);
  tipStar.position.set(0.08, 0.28, 0.22);
  tailTip.add(tipStar);

  // ── 7. Orbiting 3D Celestial Gold Stars ──
  const orbitStarsGroup = new THREE.Group();
  orbitStarsGroup.position.set(0, 1.15, 0);
  root.add(orbitStarsGroup);
  const starGeoOrbit = createFourPointStarGeometry(0.095, 0.036, 0.026);
  const orbitStars: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const s = new THREE.Mesh(starGeoOrbit, starGlowMat);
    orbitStars.push(s);
    orbitStarsGroup.add(s);
  }

  // ── 8. Soft Floating 3D Sleep Zzz Indicators ──
  const sleepZGroup = new THREE.Group();
  sleepZGroup.position.set(0.55, 1.65, 0.2);
  sleepZGroup.visible = false;
  root.add(sleepZGroup);

  const sleepZs: THREE.Mesh[] = [];
  const zMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.65,
    roughness: 0.25,
    metalness: 0.4,
  });
  for (let i = 0; i < 3; i++) {
    const zMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.065 + i * 0.018, 0), zMat);
    sleepZs.push(zMesh);
    sleepZGroup.add(zMesh);
  }

  // ── 9. Floating 3D Thought Gems (visible during active 'thinking' emote) ──
  const thoughtGroup = new THREE.Group();
  thoughtGroup.position.set(0.62, 1.56, 0.22);
  thoughtGroup.visible = false;
  root.add(thoughtGroup);

  const thoughtOrbs: THREE.Mesh[] = [];
  const thoughtMat = new THREE.MeshPhysicalMaterial({
    color: 0xd8b4fe,
    emissive: 0x7c3aed,
    emissiveIntensity: 0.45,
    roughness: 0.16,
    metalness: 0.35,
    clearcoat: 1.0,
  });
  const thoughtRadii = [0.048, 0.072, 0.105];
  thoughtRadii.forEach((rad) => {
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 1), thoughtMat);
    thoughtOrbs.push(orb);
    thoughtGroup.add(orb);
  });

  return {
    root,
    bodyPivot,
    torsoGroup,
    headGroup,
    leftEarGroup,
    rightEarGroup,
    leftEyePupil: leftEye.pupilGroup,
    rightEyePupil: rightEye.pupilGroup,
    leftEyelid: leftEye.eyelid,
    rightEyelid: rightEye.eyelid,
    leftBrow,
    rightBrow,
    mouthOpenMesh,
    mouthSmileMesh,
    blushMat,
    leftArmGroup,
    rightArmGroup,
    leftLegGroup,
    rightLegGroup,
    tailBase,
    tailMid,
    tailTip,
    orbitStarsGroup,
    orbitStars,
    sleepZGroup,
    sleepZs,
    thoughtGroup,
    thoughtOrbs,
    contactShadow,
    goldMat,
  };
}

/**
 * Barnaby3DCanvas — True Real-Time Procedural Three.js PBR 3D Companion.
 * Replaces flat 2D PNG sliding with a fully sculpted 16+ part 3D celestial scholar companion
 * featuring RoomEnvironment metallic gold reflections, 3D walking stride & orientation turn,
 * cursor gaze-tracking, 5-viseme 3D lip-sync, mood expressions, and celebratory 3D pirouettes.
 */
export const Barnaby3DCanvas: React.FC<Barnaby3DCanvasProps> = ({
  activity,
  activeEmote = null,
  emoteSignal = 0,
  expression = 'neutral',
  felineBehavior,
  facingDirection = 'left',
  walkSpeedFactor = 1,
  isSpeaking = false,
  speechRms = 0,
  mouthShapeIndex = 0,
  syllableStress = 0,
  isDragging = false,
  dragVelocity = { vx: 0, vy: 0 },
  gazeRotationDeg = 0,
  gazeOffset = { x: 0, y: 0 },
  gazeRef,
  hopSignal = 0,
  affectionSignal = 0,
  isCelebratingSpin = false,
  isEncouragingIdle = false,
  isPurring = false,
  showCelestialStars = true,
  className = '',
  onWebGLUnavailable,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const requestStaticFrameRef = useRef<(() => void) | null>(null);
  const stateRef = useRef({
    activity,
    activeEmote,
    expression,
    felineBehavior,
    facingDirection,
    walkSpeedFactor,
    isSpeaking,
    speechRms,
    mouthShapeIndex,
    syllableStress,
    isDragging,
    dragVelocity,
    gazeRotationDeg,
    gazeOffset,
    gazeRef,
    isCelebratingSpin,
    isEncouragingIdle,
    isPurring,
    showCelestialStars,
  });

  stateRef.current = {
    activity,
    activeEmote,
    expression,
    felineBehavior,
    facingDirection,
    walkSpeedFactor,
    isSpeaking,
    speechRms,
    mouthShapeIndex,
    syllableStress,
    isDragging,
    dragVelocity,
    gazeRotationDeg,
    gazeOffset,
    gazeRef,
    isCelebratingSpin,
    isEncouragingIdle,
    isPurring,
    showCelestialStars,
  };

  // Ensure reduced-motion mode still updates visually whenever props change
  useEffect(() => {
    requestStaticFrameRef.current?.();
  }, [
    activity,
    activeEmote,
    emoteSignal,
    expression,
    facingDirection,
    isSpeaking,
    mouthShapeIndex,
    isDragging,
    isCelebratingSpin,
    isEncouragingIdle,
    isPurring,
    showCelestialStars,
  ]);

  const hopImpulseRef = useRef(0);
  const starBurstRef = useRef(0);
  const spinProgressRef = useRef(0);
  const emoteImpulseRef = useRef(0);
  const prevHopRef = useRef(hopSignal);
  const prevAffectionRef = useRef(affectionSignal);
  const prevSpinRef = useRef(isCelebratingSpin);
  const prevEmoteSignalRef = useRef(emoteSignal);
  const unavailableCbRef = useRef(onWebGLUnavailable);
  unavailableCbRef.current = onWebGLUnavailable;

  useEffect(() => {
    if (hopSignal !== prevHopRef.current) {
      prevHopRef.current = hopSignal;
      hopImpulseRef.current = 1.0;
    }
  }, [hopSignal]);

  useEffect(() => {
    if (affectionSignal !== prevAffectionRef.current) {
      prevAffectionRef.current = affectionSignal;
      hopImpulseRef.current = 1.0;
      starBurstRef.current = 1.0;
    }
  }, [affectionSignal]);

  useEffect(() => {
    if (isCelebratingSpin && !prevSpinRef.current) {
      spinProgressRef.current = 1.0;
      starBurstRef.current = 1.0;
      hopImpulseRef.current = 1.0;
    }
    prevSpinRef.current = isCelebratingSpin;
  }, [isCelebratingSpin]);

  useEffect(() => {
    if (emoteSignal !== prevEmoteSignalRef.current) {
      prevEmoteSignalRef.current = emoteSignal;
      emoteImpulseRef.current = 1.0;
      if (activeEmote === 'celebrating') {
        spinProgressRef.current = 1.0;
        starBurstRef.current = 1.0;
        hopImpulseRef.current = 1.0;
      } else if (activeEmote === 'proud') {
        starBurstRef.current = 0.85;
        hopImpulseRef.current = 0.72;
      } else if (activeEmote === 'surprised') {
        hopImpulseRef.current = 0.95;
      } else if (activeEmote === 'encouraging') {
        starBurstRef.current = 0.45;
        hopImpulseRef.current = 0.45;
      }
    }
  }, [emoteSignal, activeEmote]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || typeof window === 'undefined') return;

    const isSoftwareGl = detectSoftwareWebGL();
    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      unavailableCbRef.current?.();
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);

    const canvasEl = renderer.domElement;
    canvasEl.style.width = '100%';
    canvasEl.style.height = '100%';
    canvasEl.style.display = 'block';
    canvasEl.style.pointerEvents = 'none';
    container.innerHTML = '';
    container.appendChild(canvasEl);

    const scene = new THREE.Scene();

    // Procedural RoomEnvironment for crisp metallic gold reflections on glasses & tunic clasps
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // Generous framing so ears, lush tail & orbiting gold stars never clip the square canvas
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
    camera.position.set(0, 1.18, 4.95);
    camera.lookAt(0, 1.0, 0);

    // Balanced 3-Point Warm/Cool Studio Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xd9f7f0, 0x6f5596, 1.05);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.75);
    keyLight.position.set(2.8, 4.4, 3.6);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(512, 512);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 12;
      keyLight.shadow.camera.left = -2.2;
      keyLight.shadow.camera.right = 2.2;
      keyLight.shadow.camera.top = 2.6;
      keyLight.shadow.camera.bottom = -1.2;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xfde68a, 0.85);
    rimLight.position.set(-2.6, 2.4, -2.5);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xc4b5fd, 0.45);
    fillLight.position.set(-2.2, 1.1, 2.5);
    scene.add(fillLight);

    const rig = buildBarnaby3DModel(isSoftwareGl);
    scene.add(rig.root);

    let disposed = false;
    let contextLost = false;
    let frameId = 0;

    const resize = () => {
      if (disposed || contextLost) return;
      const rect = container.getBoundingClientRect();
      const rawW = Math.round(rect.width || container.clientWidth || 0);
      const rawH = Math.round(rect.height || container.clientHeight || 0);
      if (rawW < 16 || rawH < 16) return;
      const w = Math.max(32, rawW);
      const h = Math.max(32, rawH);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
      if (prefersReducedMotion) {
        renderer.render(scene, camera);
      }
    };
    resize();

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    let lastTime = performance.now();
    let elapsed = 0;
    let stridePhase = 0;
    let tailPhase = 0;
    let blinkStartAt = -1;
    let nextBlinkAt = performance.now() + 2600;
    let earTwitchAt = performance.now() + 4200;

    // Smoothly damped kinematic channels
    let curFacingYaw = 0;
    let curHeadYaw = 0;
    let curHeadPitch = 0;
    let curHeadRoll = 0;
    let curBodyY = 0;
    let curBodyLeanZ = 0;
    let curBodyPitchX = 0;
    let curLeftLegX = 0;
    let curRightLegX = 0;
    let curLeftArmX = 0;
    let curRightArmX = 0;
    let curLeftArmZ = 0;
    let curRightArmZ = 0;
    let curEyelid = 0;
    let curMouthOpen = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const animateStep = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.06, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      const st = stateRef.current;
      const act = st.activity;
      const speedMult = Math.max(0.6, Math.min(1.45, st.walkSpeedFactor || 1));

      // Decay impulses
      if (hopImpulseRef.current > 0.001) {
        hopImpulseRef.current = Math.max(0, hopImpulseRef.current - dt * 1.6);
      }
      if (starBurstRef.current > 0.001) {
        starBurstRef.current = Math.max(0, starBurstRef.current - dt * 0.55);
      }
      if (spinProgressRef.current > 0.001) {
        spinProgressRef.current = Math.max(0, spinProgressRef.current - dt * 1.15);
      }
      if (emoteImpulseRef.current > 0.001) {
        emoteImpulseRef.current = Math.max(0, emoteImpulseRef.current - dt * 0.9);
      }

      // Natural blink envelope (140ms)
      let autoBlink = 0;
      if (!prefersReducedMotion) {
        if (blinkStartAt < 0 && now >= nextBlinkAt) {
          blinkStartAt = now;
        }
        if (blinkStartAt >= 0) {
          const bElapsed = now - blinkStartAt;
          if (bElapsed >= 145) {
            blinkStartAt = -1;
            nextBlinkAt = now + 2900 + Math.random() * 2100;
          } else {
            autoBlink = Math.sin((bElapsed / 145) * Math.PI);
          }
        }
      }

      // Subtle random ear twitch
      let earTwitch = 0;
      if (!prefersReducedMotion && act !== 'sleeping') {
        if (now >= earTwitchAt) {
          const tElapsed = (now - earTwitchAt) / 1000;
          if (tElapsed < 0.24) {
            earTwitch = Math.sin((tElapsed / 0.24) * Math.PI * 2) * 0.22;
          } else {
            earTwitchAt = now + 3800 + Math.random() * 3400;
          }
        }
      }

      // Advance stride & tail phases
      const tailSpeed =
        act === 'energetic'
          ? 6.6
          : act === 'walking'
          ? 4.8
          : act === 'paw-licking'
          ? 3.2
          : act === 'sleeping'
          ? 0.9
          : act === 'bored'
          ? 1.4
          : 2.4;
      if (!prefersReducedMotion) {
        tailPhase += dt * tailSpeed;
        if (act === 'walking') {
          stridePhase += dt * 9.2 * speedMult;
        }
      }

      // Read high-frequency gaze from ref when provided (avoids 60fps React re-renders)
      const liveGaze = st.gazeRef?.current;
      const gazeRotDeg = liveGaze ? liveGaze.rotDeg : st.gazeRotationDeg || 0;
      const gazeOffX = liveGaze ? liveGaze.x : st.gazeOffset?.x || 0;
      const gazeOffY = liveGaze ? liveGaze.y : st.gazeOffset?.y || 0;

      // ── Target 3D Poses per Activity (True 3D Kinematics, Zero Flat PNG Slide) ──
      let targetFacingYaw = 0;
      let targetBodyY = Math.sin(elapsed * 2.0) * 0.04; // warm friendly buoyant idle
      let targetBodyPitchX = 0;
      let targetBodyLeanZ = 0;
      let targetHeadYaw = THREE.MathUtils.clamp(gazeRotDeg * 0.032, -0.34, 0.34);
      let targetHeadPitch = THREE.MathUtils.clamp(gazeOffY * 0.03, -0.18, 0.18);
      let targetHeadRoll = Math.sin(elapsed * 1.1) * 0.035;
      let targetLeftLegX = 0;
      let targetRightLegX = 0;
      let targetLeftArmX = Math.sin(elapsed * 2.0) * 0.07;
      let targetRightArmX = -Math.sin(elapsed * 2.0) * 0.07;
      let targetLeftArmZ = 0.08;
      let targetRightArmZ = -0.08;
      let targetEyelid = autoBlink;

      if (act === 'walking') {
        // Real 3D turn toward direction of travel + alternating contralateral stride
        const dirSign = st.facingDirection === 'right' ? 1 : -1;
        targetFacingYaw = dirSign * 0.72; // authentic 3/4 profile walk
        const strideSin = Math.sin(stridePhase);
        const stepBounce = Math.abs(strideSin);
        targetBodyY = stepBounce * 0.09 - 0.02;
        targetBodyPitchX = 0.11;
        targetBodyLeanZ = -strideSin * 0.055;
        targetLeftLegX = strideSin * 0.65;
        targetRightLegX = -strideSin * 0.65;
        targetLeftArmX = -strideSin * 0.52;
        targetRightArmX = strideSin * 0.52;
        targetHeadYaw = dirSign * 0.14;
        targetHeadPitch = -0.05 + stepBounce * 0.04;
      } else if (act === 'energetic' || st.isCelebratingSpin) {
        const bounce = Math.abs(Math.sin(elapsed * 6.4));
        targetBodyY = bounce * 0.2;
        targetBodyLeanZ = Math.sin(elapsed * 3.2) * 0.1;
        targetLeftArmZ = 0.92 + Math.sin(elapsed * 9) * 0.22;
        targetRightArmZ = -0.92 - Math.sin(elapsed * 9) * 0.22;
        targetLeftArmX = -0.45;
        targetRightArmX = -0.45;
        targetLeftLegX = -bounce * 0.25;
        targetRightLegX = bounce * 0.25;
        targetHeadPitch = -0.12;
        targetHeadRoll = Math.sin(elapsed * 5.2) * 0.12;
      } else if (act === 'paw-licking') {
        // Cute feline grooming: raise right paw to muzzle, dip head rhythmically, close eyes happily
        const lick = Math.sin(elapsed * 5.2);
        targetBodyY = -0.04 + Math.max(0, lick) * 0.03;
        targetHeadPitch = 0.25 + lick * 0.08;
        targetHeadYaw = -0.2;
        targetHeadRoll = -0.12;
        targetRightArmX = -1.32 + lick * 0.14;
        targetRightArmZ = 0.34;
        targetLeftArmX = 0.12;
        targetEyelid = 0.9;
      } else if (act === 'sleeping') {
        // Curled restful nap with slow rhythmic breathing
        const breath = Math.sin(elapsed * 1.15);
        targetBodyY = -0.2 + breath * 0.024;
        targetBodyPitchX = 0.22;
        targetHeadPitch = 0.32 + breath * 0.032;
        targetHeadRoll = 0.16;
        targetHeadYaw = 0;
        targetLeftArmX = -0.34;
        targetRightArmX = -0.34;
        targetLeftArmZ = -0.22;
        targetRightArmZ = 0.22;
        targetEyelid = 1.0;
      } else if (act === 'bored') {
        const sigh = Math.pow(Math.max(0, Math.sin(elapsed * 1.3)), 2);
        targetBodyY = -0.08 - sigh * 0.03;
        targetBodyPitchX = 0.07;
        targetHeadRoll = -0.14 - sigh * 0.04;
        targetHeadPitch = 0.1 + sigh * 0.04;
        targetEyelid = Math.max(0.52, autoBlink);
      } else if (act === 'speaking' || st.isSpeaking) {
        const rms = Math.max(0.18, st.speechRms || 0.35);
        targetBodyY = Math.abs(Math.sin(elapsed * 5.8)) * 0.055 * rms;
        targetHeadPitch = Math.sin(elapsed * 7.2) * 0.09 * rms;
        targetHeadRoll = Math.cos(elapsed * 3.8) * 0.08;
        targetRightArmZ = -0.42 - Math.sin(elapsed * 6.5) * 0.18 * rms;
        targetRightArmX = -0.35;
        targetLeftArmZ = 0.22;
      } else if (act === 'thinking') {
        // Curious scholarly chin-tap pose (only when genuinely thinking/analyzing)
        targetHeadRoll = 0.16 + Math.sin(elapsed * 1.5) * 0.05;
        targetHeadPitch = -0.06;
        targetRightArmX = -1.05;
        targetRightArmZ = 0.28;
        targetLeftArmX = 0.15;
      }

      if (st.isEncouragingIdle && act !== 'walking' && act !== 'sleeping') {
        targetBodyY += Math.abs(Math.sin(elapsed * 3.1)) * 0.07;
        targetLeftArmZ = 0.65 + Math.sin(elapsed * 6.4) * 0.25; // friendly wave!
        targetLeftArmX = -0.32;
        targetHeadRoll = Math.sin(elapsed * 2.2) * 0.1;
      }

      // Expressive Practice-Lab Performance Emote Kinematic Layer
      const emote = st.activeEmote;
      if (emote === 'celebrating') {
        const cheer = Math.abs(Math.sin(elapsed * 6.8));
        targetBodyY = cheer * 0.24;
        targetBodyLeanZ = Math.sin(elapsed * 3.8) * 0.13;
        targetLeftArmZ = 1.05 + Math.sin(elapsed * 10) * 0.24;
        targetRightArmZ = -1.05 - Math.sin(elapsed * 10) * 0.24;
        targetLeftArmX = -0.5;
        targetRightArmX = -0.5;
        targetHeadPitch = -0.14;
        targetHeadRoll = Math.sin(elapsed * 5.6) * 0.14;
      } else if (emote === 'proud') {
        // Confident proud nod + scholar salute
        const nod = Math.sin(elapsed * 4.6);
        targetBodyY = 0.05 + Math.max(0, nod) * 0.055;
        targetBodyPitchX = -0.06;
        targetHeadPitch = -0.08 + nod * 0.14;
        targetHeadRoll = 0.07;
        targetRightArmX = -0.82;
        targetRightArmZ = -0.55 + Math.sin(elapsed * 4.6) * 0.12;
        targetLeftArmX = 0.12;
        targetLeftArmZ = 0.24;
      } else if (emote === 'thinking') {
        // Scholarly chin-tap + curious tilted contemplation
        targetBodyY = Math.sin(elapsed * 1.9) * 0.035;
        targetHeadRoll = 0.22 + Math.sin(elapsed * 1.6) * 0.06;
        targetHeadYaw = Math.sin(elapsed * 1.2) * 0.18;
        targetHeadPitch = -0.08 + Math.cos(elapsed * 1.6) * 0.04;
        targetRightArmX = -1.22;
        targetRightArmZ = 0.34;
        targetLeftArmX = 0.18;
        targetLeftArmZ = 0.12;
      } else if (emote === 'encouraging') {
        // Warm friendly paw wave + gentle supportive nod
        const wave = Math.sin(elapsed * 7.2);
        targetBodyY = Math.abs(Math.sin(elapsed * 3.4)) * 0.08;
        targetBodyPitchX = 0.06;
        targetLeftArmX = -0.45;
        targetLeftArmZ = 0.85 + wave * 0.3;
        targetRightArmX = -0.18;
        targetRightArmZ = -0.22;
        targetHeadPitch = 0.04 + Math.sin(elapsed * 3.4) * 0.09;
        targetHeadRoll = -0.09 + Math.sin(elapsed * 2.2) * 0.06;
      } else if (emote === 'surprised') {
        // Startled pop + inquisitive tilt
        const pulse = emoteImpulseRef.current;
        targetBodyY = 0.06 + pulse * 0.14;
        targetBodyPitchX = -0.1 * pulse;
        targetLeftArmZ = 0.58;
        targetRightArmZ = -0.58;
        targetLeftArmX = -0.35;
        targetRightArmX = -0.35;
        targetHeadPitch = -0.12;
        targetHeadRoll = -0.16;
        targetEyelid = 0; // wide alert eyes
      }

      // Drag momentum lean + click hop impulse
      if (st.isDragging) {
        targetBodyLeanZ += THREE.MathUtils.clamp(-(st.dragVelocity?.vx || 0) * 0.0012, -0.35, 0.35);
        targetLeftLegX = 0.25 + Math.sin(elapsed * 11) * 0.15;
        targetRightLegX = -0.25 - Math.sin(elapsed * 11) * 0.15;
      }
      if (hopImpulseRef.current > 0.005) {
        const hp = (1 - hopImpulseRef.current) * Math.PI;
        targetBodyY += Math.sin(hp) * 0.28 * hopImpulseRef.current;
      }

      // True 3D celebratory Y-axis pirouette spin (no flat 2D DOM cartwheel!)
      let extraSpinYaw = 0;
      if (spinProgressRef.current > 0.001) {
        const p = 1 - spinProgressRef.current;
        const smooth = p * p * (3 - 2 * p);
        extraSpinYaw = smooth * Math.PI * 2;
      }

      // Smooth frame-rate independent exponential damping
      const dampFast = 11;
      const dampMed = 8;
      curFacingYaw = THREE.MathUtils.damp(curFacingYaw, targetFacingYaw, dampMed, dt);
      curBodyY = THREE.MathUtils.damp(curBodyY, targetBodyY, dampFast, dt);
      curBodyPitchX = THREE.MathUtils.damp(curBodyPitchX, targetBodyPitchX, dampMed, dt);
      curBodyLeanZ = THREE.MathUtils.damp(curBodyLeanZ, targetBodyLeanZ, dampFast, dt);
      curHeadYaw = THREE.MathUtils.damp(curHeadYaw, targetHeadYaw, dampFast, dt);
      curHeadPitch = THREE.MathUtils.damp(curHeadPitch, targetHeadPitch, dampFast, dt);
      curHeadRoll = THREE.MathUtils.damp(curHeadRoll, targetHeadRoll, dampMed, dt);
      curLeftLegX = THREE.MathUtils.damp(curLeftLegX, targetLeftLegX, 14, dt);
      curRightLegX = THREE.MathUtils.damp(curRightLegX, targetRightLegX, 14, dt);
      curLeftArmX = THREE.MathUtils.damp(curLeftArmX, targetLeftArmX, 12, dt);
      curRightArmX = THREE.MathUtils.damp(curRightArmX, targetRightArmX, 12, dt);
      curLeftArmZ = THREE.MathUtils.damp(curLeftArmZ, targetLeftArmZ, 12, dt);
      curRightArmZ = THREE.MathUtils.damp(curRightArmZ, targetRightArmZ, 12, dt);
      curEyelid = THREE.MathUtils.damp(curEyelid, targetEyelid, 22, dt);

      // Apply transforms to 3D hierarchy
      rig.bodyPivot.position.y = curBodyY;
      rig.bodyPivot.rotation.y = curFacingYaw + extraSpinYaw;
      rig.bodyPivot.rotation.x = curBodyPitchX;
      rig.bodyPivot.rotation.z = curBodyLeanZ;

      // Subtle breathing squash-and-stretch
      const breathScale = 1 + Math.sin(elapsed * 2.2) * 0.018;
      rig.torsoGroup.scale.set(1 / Math.sqrt(breathScale), breathScale, 1 / Math.sqrt(breathScale));

      rig.headGroup.rotation.y = curHeadYaw;
      rig.headGroup.rotation.x = curHeadPitch;
      rig.headGroup.rotation.z = curHeadRoll;

      rig.leftEarGroup.rotation.z =
        0.28 +
        earTwitch +
        (act === 'energetic' || emote === 'celebrating' || emote === 'surprised' ? -0.14 : 0);
      rig.rightEarGroup.rotation.z =
        -0.28 -
        earTwitch * 0.6 +
        (act === 'energetic' || emote === 'celebrating' || emote === 'surprised' ? 0.14 : 0);

      // Cursor eye-tracking pupils (reads live gazeRef cleanly)
      const gx = THREE.MathUtils.clamp(gazeOffX * 0.008, -0.032, 0.032);
      const gy = THREE.MathUtils.clamp(-gazeOffY * 0.007, -0.026, 0.026);
      rig.leftEyePupil.position.set(gx, gy, 0);
      rig.rightEyePupil.position.set(gx, gy, 0);

      // Eyelids (open = -PI*0.54, closed = +0.04 — zero glasses clipping)
      const lidAngle = THREE.MathUtils.lerp(-Math.PI * 0.54, 0.04, curEyelid);
      rig.leftEyelid.rotation.x = lidAngle;
      rig.rightEyelid.rotation.x = lidAngle;

      // Expressive eyebrows
      const browLift =
        emote === 'surprised'
          ? 0.072
          : act === 'energetic' ||
            st.isEncouragingIdle ||
            emote === 'celebrating' ||
            emote === 'proud' ||
            emote === 'encouraging'
          ? 0.045
          : act === 'thinking' || emote === 'thinking'
          ? -0.014
          : 0.01;
      rig.leftBrow.position.y = 0.67 + browLift;
      rig.rightBrow.position.y = 0.67 + browLift;
      const isThinkingBrow = act === 'thinking' || emote === 'thinking';
      rig.leftBrow.rotation.z = Math.PI / 2 - (isThinkingBrow ? -0.1 : 0.16);
      rig.rightBrow.rotation.z = Math.PI / 2 + (isThinkingBrow ? 0.28 : 0.16);

      // Warm cheek blush response
      const targetBlushOpacity =
        st.isPurring || emote === 'celebrating' || emote === 'proud' || act === 'energetic'
          ? 0.58
          : st.isEncouragingIdle || emote === 'encouraging'
          ? 0.44
          : 0.28;
      rig.blushMat.opacity = THREE.MathUtils.damp(rig.blushMat.opacity, targetBlushOpacity, 8, dt);

      // Real-time 3D Lip-Sync mouth animation (cleanly hides resting smile line when open!)
      let targetMouthOpen = 0;
      if (st.isSpeaking || act === 'speaking') {
        const visemeBoost = [0.12, 0.35, 0.68, 0.92, 0.58][st.mouthShapeIndex || 0] ?? 0.45;
        targetMouthOpen = Math.max(
          visemeBoost * 0.85,
          Math.abs(Math.sin(elapsed * 14)) * (0.35 + (st.speechRms || 0.25) * 0.65)
        );
      } else if (emote === 'surprised') {
        targetMouthOpen = 0.54;
      } else if (emote === 'celebrating' || act === 'energetic') {
        targetMouthOpen = 0.38;
      } else if (emote === 'proud' || emote === 'encouraging') {
        targetMouthOpen = 0.2;
      }
      curMouthOpen = THREE.MathUtils.damp(curMouthOpen, targetMouthOpen, 24, dt);
      const showOpenMouth = curMouthOpen > 0.1;
      rig.mouthOpenMesh.visible = showOpenMouth;
      rig.mouthSmileMesh.visible = !showOpenMouth;
      if (showOpenMouth) {
        rig.mouthOpenMesh.scale.set(
          emote === 'surprised' ? 0.64 : 0.82 + curMouthOpen * 0.28,
          0.22 + curMouthOpen * 0.88,
          0.45
        );
      }

      // Arms & Legs
      rig.leftLegGroup.rotation.x = curLeftLegX;
      rig.rightLegGroup.rotation.x = curRightLegX;
      rig.leftArmGroup.rotation.x = curLeftArmX;
      rig.rightArmGroup.rotation.x = curRightArmX;
      rig.leftArmGroup.rotation.z = curLeftArmZ;
      rig.rightArmGroup.rotation.z = curRightArmZ;

      // Chained 3-segment lush tail harmonic wave
      const tailAmp =
        emote === 'celebrating' || act === 'energetic'
          ? 0.32
          : emote === 'proud' || emote === 'encouraging'
          ? 0.24
          : act === 'walking'
          ? 0.22
          : act === 'sleeping'
          ? 0.05
          : 0.14;
      rig.tailBase.rotation.y = Math.sin(tailPhase) * tailAmp;
      rig.tailBase.rotation.z = Math.cos(tailPhase * 0.7) * (tailAmp * 0.42);
      rig.tailMid.rotation.y = Math.sin(tailPhase - 0.85) * (tailAmp * 1.12);
      rig.tailMid.rotation.z = Math.sin(tailPhase * 0.9 - 0.6) * (tailAmp * 0.46);
      rig.tailTip.rotation.y = Math.sin(tailPhase - 1.6) * (tailAmp * 1.22);

      // Orbiting 3D Celestial Gold Stars (kept safely inside camera frustum, never clipped)
      const starsActive =
        st.showCelestialStars &&
        (act === 'energetic' ||
          act === 'paw-licking' ||
          st.isEncouragingIdle ||
          st.isPurring ||
          emote === 'celebrating' ||
          emote === 'proud' ||
          emote === 'encouraging' ||
          starBurstRef.current > 0.05);
      rig.orbitStarsGroup.visible = starsActive;
      if (starsActive) {
        const starScale =
          0.62 +
          Math.max(
            starBurstRef.current,
            emote === 'celebrating' || act === 'energetic' ? 0.55 : 0.26
          ) *
            0.48;
        for (let i = 0; i < rig.orbitStars.length; i++) {
          const angle = elapsed * 1.9 + (i * Math.PI * 2) / rig.orbitStars.length;
          const r = 0.78 + Math.sin(elapsed * 2.5 + i) * 0.06;
          _vec3A.set(
            Math.cos(angle) * r,
            Math.sin(elapsed * 2.4 + i * 1.5) * 0.26,
            Math.sin(angle) * r * 0.62
          );
          rig.orbitStars[i].position.copy(_vec3A);
          rig.orbitStars[i].rotation.y = elapsed * 3 + i;
          rig.orbitStars[i].rotation.z = Math.sin(elapsed * 2 + i) * 0.35;
          rig.orbitStars[i].scale.setScalar(starScale);
        }
      }

      // Floating 3D Thought Gems (active during 'thinking' practice-lab emote)
      rig.thoughtGroup.visible = emote === 'thinking';
      if (emote === 'thinking') {
        for (let i = 0; i < rig.thoughtOrbs.length; i++) {
          const bob = Math.sin(elapsed * 3.2 + i * 1.1) * 0.04;
          _vec3B.set(i * 0.12, i * 0.15 + bob, i * 0.04);
          rig.thoughtOrbs[i].position.copy(_vec3B);
          rig.thoughtOrbs[i].rotation.y = elapsed * 1.8 + i;
          rig.thoughtOrbs[i].rotation.x = elapsed * 1.1 + i * 0.5;
        }
      }

      // Floating 3D Sleep Zzz gems
      rig.sleepZGroup.visible = act === 'sleeping' && emote !== 'thinking';
      if (rig.sleepZGroup.visible) {
        for (let i = 0; i < rig.sleepZs.length; i++) {
          const cycle = (elapsed * 0.55 + i * 0.33) % 1;
          _vec3B.set(
            Math.sin(elapsed * 1.6 + i) * 0.08 + i * 0.1,
            cycle * 0.54,
            0
          );
          rig.sleepZs[i].position.copy(_vec3B);
          rig.sleepZs[i].rotation.y = elapsed * 1.5 + i;
          const s = Math.sin(cycle * Math.PI);
          rig.sleepZs[i].scale.setScalar(Math.max(0.01, s));
        }
      }

      // Ground contact shadow responds dynamically to jump/hover height
      const shadowScale = THREE.MathUtils.clamp(1.0 - curBodyY * 0.55, 0.68, 1.14);
      rig.contactShadow.scale.set(shadowScale, shadowScale, 1);

      // Subtle warm emissive pulse on gold glasses when celebrating or proud
      _colorA.setHex(
        emote === 'celebrating' || emote === 'proud' || act === 'energetic' || starBurstRef.current > 0.2
          ? 0xf59e0b
          : 0xb45309
      );
      rig.goldMat.emissive.copy(_colorA);
      rig.goldMat.emissiveIntensity =
        emote === 'celebrating' || act === 'energetic'
          ? 0.28
          : emote === 'proud'
          ? 0.2
          : 0.1;

      if (!contextLost) {
        renderer.render(scene, camera);
      }

      if (prefersReducedMotion || contextLost) return;
      if (isSoftwareGl) {
        afterDraw(() => animateStep(performance.now()));
      } else {
        frameId = window.requestAnimationFrame(animateStep);
      }
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
    };

    const handleContextRestored = () => {
      if (disposed) return;
      contextLost = false;
      resize();
      lastTime = performance.now();
      if (prefersReducedMotion) {
        animateStep(performance.now());
      } else {
        frameId = window.requestAnimationFrame(animateStep);
      }
    };

    canvasEl.addEventListener('webglcontextlost', handleContextLost, false);
    canvasEl.addEventListener('webglcontextrestored', handleContextRestored, false);

    requestStaticFrameRef.current = () => {
      if (disposed || contextLost) return;
      if (prefersReducedMotion) {
        animateStep(performance.now());
      }
    };

    if (prefersReducedMotion) {
      animateStep(performance.now());
    } else {
      frameId = window.requestAnimationFrame(animateStep);
    }

    return () => {
      disposed = true;
      requestStaticFrameRef.current = null;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      canvasEl.removeEventListener('webglcontextlost', handleContextLost);
      canvasEl.removeEventListener('webglcontextrestored', handleContextRestored);
      resizeObserver?.disconnect();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => {
              const std = mat as THREE.MeshStandardMaterial;
              std.map?.dispose();
              mat.dispose();
            });
          } else if (m.material) {
            const std = m.material as THREE.MeshStandardMaterial;
            std.map?.dispose();
            m.material.dispose();
          }
        }
      });
      envTarget.dispose();
      renderer.dispose();
      if (canvasEl.parentNode === container) {
        container.removeChild(canvasEl);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      data-testid="barnaby-3d-webgl-stage"
      data-renderer="threejs-pbr-3d-companion"
      className={`w-full h-full pointer-events-none select-none ${className}`}
    />
  );
};

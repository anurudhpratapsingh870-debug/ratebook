import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';

export type HeroLensMode = 'unit' | 'exploded' | 'audit';

interface LandingHeroScene3DProps {
  lensMode: HeroLensMode;
  onChangeLensMode: (mode: HeroLensMode) => void;
  scrollProgress?: number;
}

const LENS_OPTIONS: { id: HeroLensMode; label: string }[] = [
  { id: 'unit', label: '01. Unit Stack' },
  { id: 'exploded', label: '02. Exploded Pack Math' },
  { id: 'audit', label: '03. AP Credit Lock' },
];

function createRoundedRectShape(width: number, height: number, radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  shape.moveTo(x + radius, y);
  shape.lineTo(x + width - radius, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + radius);
  shape.lineTo(x + width, y + height - radius);
  shape.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  shape.lineTo(x + radius, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - radius);
  shape.lineTo(x, y + radius);
  shape.quadraticCurveTo(x, y, x + radius, y);
  return shape;
}

function createLedgerPlateTexture(
  variant: 'baseline' | 'shrink' | 'credit',
  maxAnisotropy: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Deep architectural dark plate surface with subtle metallic grid
    const bgGrad = ctx.createLinearGradient(0, 0, 1024, 640);
    if (variant === 'baseline') {
      bgGrad.addColorStop(0, '#131820');
      bgGrad.addColorStop(1, '#0C1016');
    } else if (variant === 'shrink') {
      bgGrad.addColorStop(0, '#171C26');
      bgGrad.addColorStop(1, '#0F141C');
    } else {
      bgGrad.addColorStop(0, '#0F1B1D');
      bgGrad.addColorStop(1, '#0A1215');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, 1024, 640);

    // Hairline precision border
    ctx.strokeStyle =
      variant === 'credit' ? 'rgba(45, 212, 191, 0.35)' : 'rgba(203, 213, 225, 0.16)';
    ctx.lineWidth = 3;
    ctx.strokeRect(20, 20, 984, 600);

    // Subtle micro-ruled ledger grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1.5;
    for (let y = 130; y <= 550; y += 84) {
      ctx.beginPath();
      ctx.moveTo(48, y);
      ctx.lineTo(976, y);
      ctx.stroke();
    }

    // Top plate identifier
    ctx.fillStyle = variant === 'credit' ? '#5EEAD4' : '#94A3B8';
    ctx.font = '600 22px "IBM Plex Mono", monospace';
    const headerTitle =
      variant === 'baseline'
        ? 'LAYER 01  ·  APPROVED BASELINE RATE CARD'
        : variant === 'shrink'
          ? 'LAYER 02  ·  PACK-SIZE SHRINKFLATION NORMALIZER'
          : 'LAYER 03  ·  QBO AUDIT & CREDIT LEDGER';
    ctx.fillText(headerTitle, 52, 76);

    ctx.fillStyle = variant === 'credit' ? '#2DD4BF' : '#64748B';
    ctx.textAlign = 'right';
    ctx.fillText(
      variant === 'baseline' ? 'USD / Q3' : variant === 'shrink' ? '12 PK → 10 PK' : 'READY',
      970,
      76
    );
    ctx.textAlign = 'left';

    const rows =
      variant === 'baseline'
        ? [
            ['NSF-0014', 'Cold-Brew Concentrate 32oz', '$24.00 / 12 pk', '$2.00 / unit'],
            ['INV-8841', 'Ceremonial Matcha Tin 100g', '$6.25 / unit', 'APPROVED'],
            ['NSF-0092', 'Barista Oat Milk Case', '$37.20 / 12 L', '$3.10 / L'],
            ['QBO-4409', 'Freight & Fuel Clause', '$0.00 fee', 'EXCLUDED'],
          ]
        : variant === 'shrink'
          ? [
              ['NSF-0014', 'Case Price Unchanged ($24.00)', 'Pack 12 → 10', '+20.0% HIKE'],
              ['NSF-0029', 'Almond Butter 16oz Case', 'Pack 24 → 20', '+20.0% HIKE'],
              ['UNIT MATH', 'Normalized Per-Oz Weight', '384oz → 320oz', '+$0.40 / unit'],
              ['FX GUARD', 'Live ECB EUR→USD Parity', '1.0904', 'VERIFIED'],
            ]
          : [
              ['INV-8841', 'Overbilled 480 × $0.85 delta', 'QBO Bill #4409', '+$408.00 CLAIM'],
              ['QBO-4409', 'Unapproved Q4 Fuel Surcharge', 'Contract Audit', '+$145.00 CLAIM'],
              ['MEMO-90D', 'VendorCredit Sync Payload', 'Drafted Ready', '$553.00 TOTAL'],
              ['NSF-0092', 'Barista Oat Milk Drop', 'Credit Passed', '−5.8% DROP'],
            ];

    rows.forEach(([sku, desc, mid, right], idx) => {
      const y = 186 + idx * 84;
      ctx.fillStyle = '#E2E8F0';
      ctx.font = '600 24px "IBM Plex Mono", monospace';
      ctx.fillText(sku, 52, y);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 23px "DM Sans", sans-serif';
      ctx.fillText(desc, 224, y);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = '500 22px "IBM Plex Mono", monospace';
      ctx.fillText(mid, 610, y);

      const isAlert =
        right.includes('+') || right.includes('HIKE') || right.includes('CLAIM');
      const isGood = right.includes('−') || right.includes('TOTAL') || right.includes('VERIFIED');
      ctx.fillStyle = isAlert ? '#FDA4AF' : isGood ? '#5EEAD4' : '#94A3B8';
      ctx.textAlign = 'right';
      ctx.font = '700 23px "IBM Plex Mono", monospace';
      ctx.fillText(right, 970, y);
      ctx.textAlign = 'left';
    });

    // Precision bottom calibration scale bar
    ctx.fillStyle = variant === 'credit' ? 'rgba(45, 212, 191, 0.28)' : 'rgba(148, 163, 184, 0.18)';
    for (let x = 52; x <= 968; x += 24) {
      const tall = (x - 52) % 96 === 0;
      ctx.fillRect(x, tall ? 566 : 574, 2, tall ? 18 : 10);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.max(1, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function createBrushedMetalRoughnessMap(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y++) {
      const shade = 105 + Math.floor(Math.sin(y * 0.7) * 18 + ((y * 37) % 24));
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(0, y, 256, 1);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.28)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function LandingHeroScene3D({
  lensMode,
  onChangeLensMode,
  scrollProgress = 0,
}: LandingHeroScene3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const lensModeRef = useRef<HeroLensMode>(lensMode);
  const scrollProgressRef = useRef<number>(scrollProgress);
  const [webglFailed, setWebglFailed] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);

  useEffect(() => {
    lensModeRef.current = lensMode;
  }, [lensMode]);

  useEffect(() => {
    scrollProgressRef.current = scrollProgress;
  }, [scrollProgress]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x090b0e, 1);

    const initialW = Math.max(320, container.clientWidth || 580);
    const initialH = Math.max(340, container.clientHeight || 500);
    renderer.setSize(initialW, initialH, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090b0e);
    scene.fog = new THREE.FogExp2(0x090b0e, 0.088);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(34, initialW / initialH, 0.1, 60);
    camera.position.set(0.25, 2.75, 6.75);
    camera.lookAt(0, 0.42, 0);

    // 3-Point Warm/Cool Studio Rig + Optional Softboxes
    const hemiLight = new THREE.HemisphereLight(0xa5f3fc, 0x0f172a, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 2.35);
    keyLight.position.set(4.5, 6.5, 4.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 20;
      keyLight.shadow.camera.left = -4.5;
      keyLight.shadow.camera.right = 4.5;
      keyLight.shadow.camera.top = 4.5;
      keyLight.shadow.camera.bottom = -4.5;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 1.55);
    rimLight.position.set(-4.8, 3.4, -3.5);
    scene.add(rimLight);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const topSoftbox = new THREE.RectAreaLight(0xe2e8f0, 2.4, 5.5, 2.2);
      topSoftbox.position.set(0, 5.4, 1.5);
      topSoftbox.lookAt(0, 0.6, 0);
      scene.add(topSoftbox);
    }

    const disposables: Array<{ dispose: () => void }> = [envTarget];
    const maxAniso = Math.min(isSoftwareGl ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
    const brushedMap = createBrushedMetalRoughnessMap();
    const shadowTex = createContactShadowTexture();
    const plateTex1 = createLedgerPlateTexture('baseline', maxAniso);
    const plateTex2 = createLedgerPlateTexture('shrink', maxAniso);
    const plateTex3 = createLedgerPlateTexture('credit', maxAniso);
    disposables.push(brushedMap, shadowTex, plateTex1, plateTex2, plateTex3);

    // Seamless Matte Obsidian Studio Horizon Floor & Contact Shadow
    const floorGeo = new THREE.CircleGeometry(24, 48);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x090b0e,
      roughness: 0.94,
      metalness: 0.06,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -0.78;
    floorMesh.receiveShadow = !isSoftwareGl;
    scene.add(floorMesh);
    disposables.push(floorGeo, floorMat);

    const contactGeo = new THREE.CircleGeometry(3.4, 40);
    const contactMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    const contactMesh = new THREE.Mesh(contactGeo, contactMat);
    contactMesh.rotation.x = -Math.PI / 2;
    contactMesh.position.y = -0.765;
    scene.add(contactMesh);
    disposables.push(contactGeo, contactMat);

    // Master Assembly Group (10 calibrated mechanical & optical parts)
    const assembly = new THREE.Group();
    assembly.position.set(0, 0.16, 0);
    scene.add(assembly);

    // Part 1: Weighted Anodized Base Plinth
    const plinthShape = createRoundedRectShape(4.2, 2.8, 0.24);
    const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, {
      depth: 0.22,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 3,
    });
    plinthGeo.rotateX(Math.PI / 2);
    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x131820,
      roughness: 0.68,
      metalness: 0.38,
      roughnessMap: brushedMap,
    });
    const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
    plinthMesh.position.y = -0.62;
    plinthMesh.castShadow = !isSoftwareGl;
    plinthMesh.receiveShadow = !isSoftwareGl;
    assembly.add(plinthMesh);
    disposables.push(plinthGeo, plinthMat);

    // Part 2: Anodized Gunmetal Caliper Collar Ring
    const collarGeo = new THREE.TorusGeometry(2.26, 0.042, 18, 72);
    collarGeo.rotateX(Math.PI / 2);
    const titaniumMat = isSoftwareGl
      ? new THREE.MeshStandardMaterial({
          color: 0x475569,
          metalness: 0.88,
          roughness: 0.26,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0x475569,
          metalness: 0.88,
          roughness: 0.26,
          anisotropy: 0.72,
          clearcoat: 0.45,
        });
    const collarMesh = new THREE.Mesh(collarGeo, titaniumMat);
    collarMesh.position.y = -0.58;
    assembly.add(collarMesh);
    disposables.push(collarGeo, titaniumMat);

    // Part 3: 36 Instanced Micrometer Tick Detents around Collar
    const tickGeo = new THREE.BoxGeometry(0.025, 0.06, 0.1);
    const tickMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.88,
      roughness: 0.28,
    });
    const tickCount = 36;
    const ticksInstanced = new THREE.InstancedMesh(tickGeo, tickMat, tickCount);
    const dummyObj = new THREE.Object3D();
    for (let i = 0; i < tickCount; i++) {
      const angle = (i / tickCount) * Math.PI * 2;
      const r = 2.38;
      dummyObj.position.set(Math.cos(angle) * r, -0.57, Math.sin(angle) * r);
      dummyObj.rotation.set(0, -angle + Math.PI / 2, 0);
      dummyObj.scale.set(1, i % 3 === 0 ? 1.4 : 0.85, 1);
      dummyObj.updateMatrix();
      ticksInstanced.setMatrixAt(i, dummyObj.matrix);
    }
    ticksInstanced.instanceMatrix.needsUpdate = true;
    ticksInstanced.computeBoundingSphere();
    assembly.add(ticksInstanced);
    disposables.push(tickGeo, tickMat);

    // Part 4-6: Twin Vertical Caliper Guide Pillars (left/right precision rails)
    const pillarGeo = new THREE.CylinderGeometry(0.055, 0.055, 2.0, 20);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.85,
      roughness: 0.22,
    });
    const leftPillar = new THREE.Mesh(pillarGeo, pillarMat);
    leftPillar.position.set(-1.92, 0.42, 0);
    const rightPillar = new THREE.Mesh(pillarGeo, pillarMat);
    rightPillar.position.set(1.92, 0.42, 0);
    assembly.add(leftPillar, rightPillar);
    disposables.push(pillarGeo, pillarMat);

    // Helper to build each chamfered Ledger Wafer (Frame + Etched Top Screen + Micro-bevel)
    const waferShape = createRoundedRectShape(3.55, 2.22, 0.14);
    const waferBodyGeo = new THREE.ExtrudeGeometry(waferShape, {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.02,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
    waferBodyGeo.rotateX(Math.PI / 2);

    const screenGeo = new THREE.PlaneGeometry(3.42, 2.12);
    screenGeo.rotateX(-Math.PI / 2);

    const makeWafer = (
      texture: THREE.CanvasTexture,
      frameColor: number,
      emissiveHex: number,
      emissiveInt: number
    ) => {
      const grp = new THREE.Group();
      const bodyMat = isSoftwareGl
        ? new THREE.MeshStandardMaterial({
            color: frameColor,
            metalness: 0.72,
            roughness: 0.26,
          })
        : new THREE.MeshPhysicalMaterial({
            color: frameColor,
            metalness: 0.72,
            roughness: 0.28,
            clearcoat: 0.65,
            clearcoatRoughness: 0.15,
          });
      const body = new THREE.Mesh(waferBodyGeo, bodyMat);
      body.castShadow = !isSoftwareGl;
      body.receiveShadow = !isSoftwareGl;

      const screenMat = new THREE.MeshStandardMaterial({
        map: texture,
        color: 0xffffff,
        roughness: 0.24,
        metalness: 0.12,
        emissive: emissiveHex,
        emissiveMap: texture,
        emissiveIntensity: emissiveInt,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const screen = new THREE.Mesh(screenGeo, screenMat);
      screen.position.y = 0.026;
      grp.add(body, screen);
      disposables.push(bodyMat, screenMat);
      return grp;
    };

    const waferBaseline = makeWafer(plateTex1, 0x1e2530, 0x334155, 0.28);
    const waferShrink = makeWafer(plateTex2, 0x242d3b, 0x0d9488, 0.35);
    const waferCredit = makeWafer(plateTex3, 0x112a2b, 0x2dd4bf, 0.45);
    waferBaseline.position.y = -0.15;
    waferShrink.position.y = 0.32;
    waferCredit.position.y = 0.82;
    assembly.add(waferBaseline, waferShrink, waferCredit);
    disposables.push(waferBodyGeo, screenGeo);

    // Part 10: Optical Emerald-Teal Scanner Prism Bar + End Caps
    const prismGroup = new THREE.Group();
    const prismShape = new THREE.Shape();
    prismShape.moveTo(-0.18, 0);
    prismShape.lineTo(0.18, 0);
    prismShape.lineTo(0, 0.26);
    prismShape.closePath();
    const prismGeo = new THREE.ExtrudeGeometry(prismShape, {
      depth: 3.7,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
    });
    prismGeo.center();
    prismGeo.rotateY(Math.PI / 2);

    const prismMat = isSoftwareGl
      ? new THREE.MeshStandardMaterial({
          color: 0x2dd4bf,
          metalness: 0.1,
          roughness: 0.14,
          transparent: true,
          opacity: 0.54,
          emissive: 0x0d9488,
          emissiveIntensity: 0.45,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0x2dd4bf,
          metalness: 0.05,
          roughness: 0.08,
          transmission: 0.86,
          transparent: true,
          opacity: 0.94,
          ior: 1.54,
          thickness: 0.8,
          clearcoat: 1.0,
          emissive: 0x0d9488,
          emissiveIntensity: 0.42,
        });
    const prismMesh = new THREE.Mesh(prismGeo, prismMat);
    prismMesh.renderOrder = 3;

    const capGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.14, 16);
    capGeo.rotateZ(Math.PI / 2);
    const capLeft = new THREE.Mesh(capGeo, titaniumMat);
    capLeft.position.x = -1.92;
    const capRight = new THREE.Mesh(capGeo, titaniumMat);
    capRight.position.x = 1.92;

    prismGroup.add(prismMesh, capLeft, capRight);
    prismGroup.position.set(0, 0.65, 0);
    assembly.add(prismGroup);
    disposables.push(prismGeo, prismMat, capGeo);

    // Pointer & Scroll Damped Targets (Zero GC in tick)
    let pointerX = 0;
    let pointerY = 0;
    let currentRotY = -0.26;
    let currentRotX = 0.24;
    let y1 = -0.18;
    let y2 = 0.34;
    let y3 = 0.86;
    let prismZ = 0;
    let prismY = 0.68;

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerY = ((e.clientY - rect.top) / rect.height) * 2 - 1;
    };

    const handlePointerLeave = () => {
      pointerX = 0;
      pointerY = 0;
    };

    container.addEventListener('pointermove', handlePointerMove, { passive: true });
    container.addEventListener('pointerleave', handlePointerLeave, { passive: true });

    // ResizeObserver for crisp layout transitions
    const handleResize = () => {
      const w = Math.max(300, container.clientWidth);
      const h = Math.max(320, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // IntersectionObserver to pause offscreen rendering
    let isVisible = true;
    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    io.observe(container);

    // Context Loss Handling
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    const startMs = performance.now();
    let prevMs = startMs;

    function afterDraw(cb: () => void) {
      try {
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
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } catch {
        frameId = window.setTimeout(cb, 80);
      }
    }

    const tick = () => {
      if (disposed) return;

      const now = performance.now();
      const dt = Math.min((now - prevMs) / 1000, 0.1);
      const elapsed = (now - startMs) / 1000;
      prevMs = now;

      if (isVisible) {
        const mode = lensModeRef.current;
        const scrollP = scrollProgressRef.current;

        const targetY1 = mode === 'exploded' ? -0.32 : -0.18;
        const targetY2 = mode === 'exploded' ? 0.56 : 0.34;
        const targetY3 = mode === 'exploded' ? 1.42 : mode === 'audit' ? 0.98 : 0.86;
        const targetPrismY = mode === 'exploded' ? 1.02 : mode === 'audit' ? 1.14 : 0.68;
        const targetPrismZ =
          prefersReducedMotion ? 0 : Math.sin(elapsed * 0.95) * (mode === 'audit' ? 0.35 : 0.78);

        const targetRotY =
          (mode === 'audit' ? -0.14 : -0.28) +
          pointerX * 0.24 +
          (prefersReducedMotion ? 0 : Math.sin(elapsed * 0.45) * 0.06) +
          scrollP * 0.32;
        const targetRotX =
          (mode === 'exploded' ? 0.28 : 0.24) + pointerY * 0.1 - scrollP * 0.06;

        const dampRate = 6.5;
        y1 = THREE.MathUtils.damp(y1, targetY1, dampRate, dt);
        y2 = THREE.MathUtils.damp(y2, targetY2, dampRate, dt);
        y3 = THREE.MathUtils.damp(y3, targetY3, dampRate, dt);
        prismY = THREE.MathUtils.damp(prismY, targetPrismY, dampRate, dt);
        prismZ = THREE.MathUtils.damp(prismZ, targetPrismZ, dampRate, dt);
        currentRotY = THREE.MathUtils.damp(currentRotY, targetRotY, dampRate, dt);
        currentRotX = THREE.MathUtils.damp(currentRotX, targetRotX, dampRate, dt);

        waferBaseline.position.y = y1;
        waferShrink.position.y = y2;
        waferCredit.position.y = y3;
        prismGroup.position.set(0, prismY, prismZ);

        assembly.rotation.y = currentRotY;
        assembly.rotation.x = currentRotX;

        renderer.render(scene, camera);
      }

      if (prefersReducedMotion) {
        return;
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    // Initial synchronous draw so first paint is crisp and non-empty
    renderer.render(scene, camera);
    setSceneReady(true);

    if (!prefersReducedMotion) {
      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      resizeObserver.disconnect();
      io.disconnect();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, []);

  // Re-render single frame when lensMode changes under prefers-reduced-motion
  useEffect(() => {
    lensModeRef.current = lensMode;
  }, [lensMode]);

  return (
    <div
      className="relative w-full h-[420px] sm:h-[480px] lg:h-[520px] rounded-xl border border-white/[0.1] bg-[#090B0E] overflow-hidden select-none"
      data-testid="landing-3d-viewport"
      data-scene-ready={sceneReady ? 'true' : 'false'}
      data-lens-mode={lensMode}
    >
      {/* Isolated empty mount container outside React HUD controls */}
      <div
        ref={mountRef}
        className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D illustration of RateBook multi-layer supplier price audit ledger"
      />

      {/* Graceful WebGL Fallback if hardware/context is unavailable */}
      {webglFailed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-8 text-center bg-[#0D1117]">
          <svg
            viewBox="0 0 360 220"
            className="w-full max-w-sm h-auto text-[#2DD4BF]"
            aria-hidden="true"
          >
            <rect
              x="28"
              y="130"
              width="304"
              height="48"
              rx="8"
              fill="#111822"
              stroke="rgba(255,255,255,0.16)"
            />
            <rect
              x="44"
              y="84"
              width="272"
              height="48"
              rx="8"
              fill="#15202B"
              stroke="rgba(45,212,191,0.4)"
            />
            <rect
              x="60"
              y="38"
              width="240"
              height="48"
              rx="8"
              fill="#0F2424"
              stroke="#2DD4BF"
            />
            <text x="76" y="66" fill="#5EEAD4" fontSize="11" fontFamily="monospace">
              CREDIT LOCK · +$553.00 CAUGHT
            </text>
          </svg>
          <p className="mt-3 text-xs text-[#94A3B8]">
            Three-layer forensic ledger: Baseline Rate Card · Pack Math · Credit Output
          </p>
        </div>
      )}

      {/* Compact Single Bottom Control Dock (Zero Mid-Side Panel Occlusion, Zero backdrop-blur over WebGL) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 w-[calc(100%-24px)] max-w-[460px]">
        <div
          role="tablist"
          aria-label="3D ledger inspection mode"
          className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#11151C]/95 border border-white/[0.12]"
        >
          {LENS_OPTIONS.map((opt) => {
            const active = lensMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangeLensMode(opt.id)}
                className={`px-2 py-1.5 rounded-md text-[11px] font-medium whitespace-nowrap truncate transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#0D9488] text-white font-semibold'
                    : 'text-[#CBD5E1] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

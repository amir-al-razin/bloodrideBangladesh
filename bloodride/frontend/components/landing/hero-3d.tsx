"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import * as THREE from "three";
import { useLang } from "@/lib/i18n";

export type Hero3DProps = {
  className?: string;
};

let cachedWebGLResult: boolean | null = null;

/**
 * Check once whether WebGL can safely initialize in this browser.
 * Falls back cleanly in headless environments without GPU or when reduced motion is preferred.
 */
function canUseWebGL(): boolean {
  if (typeof window === "undefined") return false;
  if (cachedWebGLResult !== null) return cachedWebGLResult;
  try {
    const canvas = document.createElement("canvas");
    const gl =
      canvas.getContext("webgl2", { antialias: true, powerPreference: "low-power" }) ||
      canvas.getContext("webgl", { antialias: true, powerPreference: "low-power" }) ||
      canvas.getContext("experimental-webgl");
    cachedWebGLResult = Boolean(gl);
  } catch {
    cachedWebGLResult = false;
  }
  return cachedWebGLResult;
}

function subscribeMotion(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getShouldUse3D(): boolean {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  return canUseWebGL();
}

/**
 * Build a mathematically sculpted teardrop profile using LatheGeometry.
 */
function createBloodDropGeometry(): THREE.LatheGeometry {
  const points: THREE.Vector2[] = [];
  const segments = 36;
  for (let i = 0; i <= segments; i++) {
    const t = i / segments; // 0 = bottom rounded tip, 1 = top apex
    const y = (t - 0.36) * 2.25;
    // Parametric smooth teardrop: rounded bulb near t=0.25, graceful taper to t=1.0
    const r = Math.sin(Math.pow(t, 0.68) * Math.PI) * (0.76 - 0.12 * t);
    points.push(new THREE.Vector2(Math.max(0.001, r), y));
  }
  const geo = new THREE.LatheGeometry(points, 48);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Crisp multi-layer animated isometric SVG diorama fallback.
 * Renders instantaneously when WebGL is unavailable or prefers-reduced-motion is active.
 */
function HeroDioramaFallback() {
  return (
    <div className="br-hero-svg-fallback" aria-hidden="true">
      <svg viewBox="0 0 460 420" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <radialGradient id="br-drop-shine" cx="38%" cy="32%" r="65%">
            <stop offset="0%" stopColor="#fb7185" />
            <stop offset="42%" stopColor="#be123c" />
            <stop offset="100%" stopColor="#881337" />
          </radialGradient>
          <linearGradient id="br-pedestal-top" x1="80" y1="220" x2="380" y2="330" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#e6ebf2" />
          </linearGradient>
          <linearGradient id="br-river" x1="120" y1="245" x2="355" y2="330" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#cbd5e1" />
            <stop offset="50%" stopColor="#bfdbfe" />
            <stop offset="100%" stopColor="#cbd5e1" />
          </linearGradient>
          <filter id="br-soft-shadow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur in="SourceAlpha" stdDeviation="10" />
            <feOffset dx="0" dy="12" result="offsetblur" />
            <feComponentTransfer>
              <feFuncA type="linear" slope="0.14" />
            </feComponentTransfer>
            <feMerge>
              <feMergeNode />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Pedestal side depth */}
        <ellipse cx="230" cy="306" rx="182" ry="74" fill="#d8dfe9" />
        <rect x="48" y="286" width="364" height="20" fill="#d8dfe9" />
        {/* Pedestal top surface */}
        <ellipse cx="230" cy="286" rx="182" ry="74" fill="url(#br-pedestal-top)" />

        {/* Concentric radar rings (5 km, 10 km, 20 km) */}
        <ellipse
          cx="230"
          cy="280"
          rx="148"
          ry="58"
          stroke="#94a3b8"
          strokeOpacity="0.32"
          strokeWidth="1.5"
          strokeDasharray="4 6"
        />
        <ellipse
          cx="230"
          cy="280"
          rx="102"
          ry="40"
          stroke="#be123c"
          strokeOpacity="0.28"
          strokeWidth="1.5"
        />
        <ellipse
          className="br-svg-ring-pulse"
          cx="230"
          cy="280"
          rx="100"
          ry="38"
          stroke="#be123c"
          strokeOpacity="0.45"
          strokeWidth="2"
        />
        <ellipse
          className="br-svg-ring-pulse-delay"
          cx="230"
          cy="280"
          rx="100"
          ry="38"
          stroke="#64748b"
          strokeOpacity="0.35"
          strokeWidth="1.5"
        />

        {/* Buriganga-inspired river ribbon */}
        <path
          d="M 86 258 C 145 278, 175 316, 240 318 C 300 320, 330 296, 376 306"
          stroke="url(#br-river)"
          strokeWidth="22"
          strokeLinecap="round"
          opacity="0.72"
        />

        {/* Minimalist Dhaka architectural blocks */}
        <g opacity="0.96">
          <rect x="116" y="230" width="28" height="34" rx="5" fill="#e2e8f0" />
          <rect x="148" y="216" width="22" height="44" rx="5" fill="#ffffff" />
          <rect x="292" y="220" width="32" height="42" rx="5" fill="#e2e8f0" />
          <rect x="330" y="236" width="24" height="30" rx="5" fill="#ffffff" />
          <rect x="174" y="252" width="24" height="22" rx="4" fill="#cbd5e1" />
          <rect x="266" y="250" width="20" height="24" rx="4" fill="#cbd5e1" />
        </g>

        {/* Hospital tower & cross beacon */}
        <g filter="url(#br-soft-shadow)">
          <rect x="256" y="182" width="44" height="72" rx="8" fill="#ffffff" />
          <rect x="262" y="188" width="32" height="12" rx="3" fill="#0a0d12" />
          <rect x="275" y="210" width="6" height="22" rx="2" fill="#be123c" />
          <rect x="267" y="218" width="22" height="6" rx="2" fill="#be123c" />
        </g>

        {/* 3 Donor pickup arcs */}
        <path
          d="M 134 252 Q 190 154 272 212"
          stroke="#be123c"
          strokeWidth="2.5"
          strokeLinecap="round"
          opacity="0.32"
        />
        <path
          className="br-svg-arc-flow"
          d="M 134 252 Q 190 154 272 212"
          stroke="#be123c"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M 342 248 Q 318 170 278 206"
          stroke="#0a0d12"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.22"
        />
        <path
          className="br-svg-arc-flow"
          d="M 342 248 Q 318 170 278 206"
          stroke="#0a0d12"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <path
          d="M 178 298 Q 225 224 272 244"
          stroke="#13793b"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.28"
        />

        {/* Donor pin dots */}
        <circle cx="134" cy="252" r="7" fill="#be123c" />
        <circle cx="134" cy="252" r="3" fill="#ffffff" />
        <circle cx="342" cy="248" r="6.5" fill="#0a0d12" />
        <circle cx="342" cy="248" r="2.5" fill="#ffffff" />
        <circle cx="178" cy="298" r="6" fill="#13793b" />
        <circle cx="178" cy="298" r="2.4" fill="#ffffff" />

        {/* Contact shadow under floating blood drop */}
        <ellipse cx="222" cy="272" rx="34" ry="12" fill="#0a0d12" opacity="0.14" />

        {/* Sculpted crimson blood drop centerpiece */}
        <g className="br-svg-drop-float" filter="url(#br-soft-shadow)">
          <path
            d="M 222 86 C 222 86 164 156 164 198 C 164 230.03 189.97 256 222 256 C 254.03 256 280 230.03 280 198 C 280 156 222 86 222 86 Z"
            fill="url(#br-drop-shine)"
          />
          {/* Specular highlight */}
          <path
            d="M 196 186 C 194 166 206 142 214 128"
            stroke="#ffffff"
            strokeOpacity="0.62"
            strokeWidth="7"
            strokeLinecap="round"
          />
          <circle cx="195" cy="204" r="4" fill="#ffffff" opacity="0.45" />
        </g>
      </svg>
    </div>
  );
}

/**
 * Interactive 3D WebGL Dhaka Medical Network Diorama.
 * Pure Three.js with zero external assets, instant load, interactive pointer tilt,
 * automatic ResizeObserver, graceful SVG fallback, and full GPU resource disposal.
 */
export function Hero3D({ className = "" }: Hero3DProps) {
  const { tx } = useLang();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shouldUse3D = useSyncExternalStore(subscribeMotion, getShouldUse3D, () => false);
  const [rendererFailed, setRendererFailed] = useState(false);
  const showFallback = !shouldUse3D || rendererFailed;

  useEffect(() => {
    if (!shouldUse3D || rendererFailed) return;
    const container = containerRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      queueMicrotask(() => setRendererFailed(true));
      return;
    }

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 300);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
    camera.position.set(0, 6.2, 11.4);
    camera.lookAt(0, 0.55, 0);

    // Studio lighting rig: warm key, cool fill, crisp rim
    const ambient = new THREE.AmbientLight(0xf8fafc, 1.35);
    scene.add(ambient);

    const hemi = new THREE.HemisphereLight(0xffffff, 0xd8e0ec, 1.1);
    hemi.position.set(0, 12, 0);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(6.5, 11, 7.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 26;
    const d = 6.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.radius = 3;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xffe4e8, 0.95);
    rimLight.position.set(-7, 5, -6);
    scene.add(rimLight);

    // Root diorama group for smooth pointer parallax
    const root = new THREE.Group();
    root.position.y = -0.25;
    scene.add(root);

    // 1. Matte circular stone pedestal (2 subtle tiers)
    const pedestalLowerMat = new THREE.MeshStandardMaterial({
      color: 0xdce2ec,
      roughness: 0.9,
      metalness: 0.02,
    });
    const pedestalLower = new THREE.Mesh(
      new THREE.CylinderGeometry(4.45, 4.6, 0.28, 72),
      pedestalLowerMat,
    );
    pedestalLower.position.y = -0.34;
    pedestalLower.receiveShadow = true;
    root.add(pedestalLower);

    const pedestalTopMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.72,
      metalness: 0.02,
    });
    const pedestalTop = new THREE.Mesh(
      new THREE.CylinderGeometry(4.32, 4.38, 0.2, 72),
      pedestalTopMat,
    );
    pedestalTop.position.y = -0.1;
    pedestalTop.receiveShadow = true;
    root.add(pedestalTop);

    // 2. Curved Buriganga-inspired river band
    const riverCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-3.75, 0.015, 0.85),
      new THREE.Vector3(-1.85, 0.015, 1.55),
      new THREE.Vector3(0.35, 0.015, 2.05),
      new THREE.Vector3(2.25, 0.015, 1.55),
      new THREE.Vector3(3.7, 0.015, 0.95),
    ]);
    const riverGeo = new THREE.TubeGeometry(riverCurve, 48, 0.36, 12, false);
    riverGeo.scale(1, 0.08, 1);
    const riverMat = new THREE.MeshPhysicalMaterial({
      color: 0xbfdbfe,
      roughness: 0.25,
      metalness: 0.05,
      clearcoat: 0.65,
      transparent: true,
      opacity: 0.78,
    });
    const river = new THREE.Mesh(riverGeo, riverMat);
    river.position.y = 0.01;
    river.receiveShadow = true;
    root.add(river);

    // 3. Static subtle radius guide rings (5 km, 10 km, 20 km)
    const staticRadii = [1.55, 2.65, 3.72];
    staticRadii.forEach((radius, idx) => {
      const ringGeo = new THREE.RingGeometry(radius - 0.022, radius + 0.022, 84);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: idx === 0 ? 0xbe123c : 0x64748b,
        transparent: true,
        opacity: idx === 0 ? 0.24 : 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.012 + idx * 0.001;
      root.add(ring);
    });

    // Expanding animated radar sweep rings
    const radarRings: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phase: number }[] = [];
    for (let i = 0; i < 3; i++) {
      const rGeo = new THREE.RingGeometry(0.95, 1.01, 72);
      rGeo.rotateX(-Math.PI / 2);
      const rMat = new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xbe123c : 0x475569,
        transparent: true,
        opacity: 0.35,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const rMesh = new THREE.Mesh(rGeo, rMat);
      rMesh.position.y = 0.022;
      root.add(rMesh);
      radarRings.push({ mesh: rMesh, mat: rMat, phase: i / 3 });
    }

    // 4. Stylized Dhaka architectural blocks (matte white & cool slate prisms)
    const blockWhiteMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.55,
      metalness: 0.02,
    });
    const blockSlateMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.65,
      metalness: 0.04,
    });
    const blockDarkMat = new THREE.MeshStandardMaterial({
      color: 0x0a0d12,
      roughness: 0.38,
      metalness: 0.12,
    });

    const blocks: [number, number, number, number, number, boolean][] = [
      // [x, z, w, h, d, isSlate]
      [-2.55, -0.85, 0.62, 0.72, 0.52, true],
      [-1.95, -1.55, 0.54, 1.08, 0.48, false],
      [-2.95, 0.05, 0.48, 0.46, 0.52, false],
      [-1.35, -2.35, 0.58, 0.62, 0.46, true],
      [-0.45, -2.55, 0.48, 0.85, 0.52, false],
      [0.45, -2.45, 0.52, 0.58, 0.48, true],
      [2.65, -0.55, 0.62, 0.82, 0.58, true],
      [3.05, 0.18, 0.46, 0.48, 0.46, false],
      [2.15, -1.65, 0.56, 0.96, 0.52, false],
      [1.25, -2.15, 0.46, 0.56, 0.44, true],
      [-1.55, 0.62, 0.48, 0.36, 0.44, true],
      [0.85, 2.75, 0.52, 0.38, 0.46, false],
      [-0.65, 2.65, 0.56, 0.42, 0.48, true],
      [1.85, 2.38, 0.44, 0.34, 0.42, true],
      [-2.2, 2.05, 0.46, 0.32, 0.42, false],
    ];

    blocks.forEach(([x, z, w, h, depth, isSlate]) => {
      const bGeo = new THREE.BoxGeometry(w, h, depth);
      const bMesh = new THREE.Mesh(bGeo, isSlate ? blockSlateMat : blockWhiteMat);
      bMesh.position.set(x, h / 2, z);
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      root.add(bMesh);
    });

    // 5. Minimalist architectural hospital tower & crimson cross beacon
    const hospitalGroup = new THREE.Group();
    hospitalGroup.position.set(1.75, 0, -0.55);

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 1.02), blockDarkMat);
    plinth.position.y = 0.08;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    hospitalGroup.add(plinth);

    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.55, 0.78), blockWhiteMat);
    tower.position.y = 0.935;
    tower.castShadow = true;
    tower.receiveShadow = true;
    hospitalGroup.add(tower);

    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.12, 0.84), blockDarkMat);
    cap.position.y = 1.74;
    cap.castShadow = true;
    hospitalGroup.add(cap);

    const crimsonMat = new THREE.MeshPhysicalMaterial({
      color: 0xbe123c,
      emissive: 0x881337,
      emissiveIntensity: 0.28,
      roughness: 0.22,
      metalness: 0.05,
      clearcoat: 0.8,
    });

    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.52, 0.08), crimsonMat);
    crossV.position.set(0, 1.16, 0.41);
    hospitalGroup.add(crossV);

    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.16, 0.08), crimsonMat);
    crossH.position.set(0, 1.16, 0.41);
    hospitalGroup.add(crossH);

    // Subtle roof beacon dot
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 20), crimsonMat);
    beacon.position.set(0, 1.88, 0);
    hospitalGroup.add(beacon);

    root.add(hospitalGroup);

    // 6. Sculpted glossy crimson blood drop centerpiece
    const dropGroup = new THREE.Group();
    dropGroup.position.set(-0.22, 1.88, -0.05);

    const dropMat = new THREE.MeshPhysicalMaterial({
      color: 0xbe123c,
      emissive: 0x6b0b25,
      emissiveIntensity: 0.22,
      roughness: 0.12,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      reflectivity: 0.95,
    });
    const dropGeo = createBloodDropGeometry();
    const dropMesh = new THREE.Mesh(dropGeo, dropMat);
    dropMesh.castShadow = true;
    dropGroup.add(dropMesh);

    root.add(dropGroup);

    // Soft halo disc on pedestal right below the drop
    const dropGroundShadowGeo = new THREE.CircleGeometry(0.68, 40);
    dropGroundShadowGeo.rotateX(-Math.PI / 2);
    const dropGroundShadowMat = new THREE.MeshBasicMaterial({
      color: 0xbe123c,
      transparent: true,
      opacity: 0.1,
      depthWrite: false,
    });
    const dropGroundShadow = new THREE.Mesh(dropGroundShadowGeo, dropGroundShadowMat);
    dropGroundShadow.position.set(-0.22, 0.018, -0.05);
    root.add(dropGroundShadow);

    // 7. Three animated glowing arc routes (donor pin -> hospital / return)
    const routeConfigs: {
      start: THREE.Vector3;
      mid: THREE.Vector3;
      end: THREE.Vector3;
      color: number;
      speed: number;
      offset: number;
    }[] = [
      {
        start: new THREE.Vector3(-2.55, 0.12, -0.1),
        mid: new THREE.Vector3(-0.75, 2.55, 0.3),
        end: new THREE.Vector3(1.55, 0.85, -0.3),
        color: 0xbe123c,
        speed: 0.26,
        offset: 0,
      },
      {
        start: new THREE.Vector3(-0.95, 0.12, 2.6),
        mid: new THREE.Vector3(0.45, 2.1, 1.35),
        end: new THREE.Vector3(1.75, 0.65, -0.18),
        color: 0x13793b,
        speed: 0.21,
        offset: 0.38,
      },
      {
        start: new THREE.Vector3(1.9, 0.85, -0.3),
        mid: new THREE.Vector3(2.85, 2.25, 0.65),
        end: new THREE.Vector3(2.95, 0.12, 1.15),
        color: 0x0a0d12,
        speed: 0.23,
        offset: 0.66,
      },
    ];

    const routeTravelers: {
      curve: THREE.QuadraticBezierCurve3;
      sphere: THREE.Mesh;
      speed: number;
      offset: number;
    }[] = [];

    routeConfigs.forEach((cfg) => {
      const curve = new THREE.QuadraticBezierCurve3(cfg.start, cfg.mid, cfg.end);
      const tubeGeo = new THREE.TubeGeometry(curve, 48, 0.032, 10, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: cfg.color,
        transparent: true,
        opacity: 0.34,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      root.add(tube);

      // Anchor pin spheres
      const pinGeo = new THREE.SphereGeometry(0.14, 20, 20);
      const pinMat = new THREE.MeshStandardMaterial({
        color: cfg.color,
        roughness: 0.28,
        metalness: 0.08,
      });
      const pin = new THREE.Mesh(pinGeo, pinMat);
      pin.position.copy(cfg.start);
      pin.castShadow = true;
      root.add(pin);

      // Glowing animated traveler orb along the arc
      const orbGeo = new THREE.SphereGeometry(0.11, 18, 18);
      const orbMat = new THREE.MeshBasicMaterial({
        color: cfg.color,
      });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      root.add(orb);

      routeTravelers.push({ curve, sphere: orb, speed: cfg.speed, offset: cfg.offset });
    });

    // Pointer parallax state
    const pointer = { targetX: 0, targetY: 0, currentX: 0, currentY: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      pointer.targetX = Math.max(-1, Math.min(1, nx));
      pointer.targetY = Math.max(-1, Math.min(1, ny));
    };
    const handlePointerLeave = () => {
      pointer.targetX = 0;
      pointer.targetY = 0;
    };

    container.addEventListener("pointermove", handlePointerMove, { passive: true });
    container.addEventListener("pointerleave", handlePointerLeave, { passive: true });

    // ResizeObserver keeps framing razor sharp across all breakpoints
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextW = Math.max(entry.contentRect.width, 280);
        const nextH = Math.max(entry.contentRect.height, 260);
        camera.aspect = nextW / nextH;
        camera.updateProjectionMatrix();
        renderer.setSize(nextW, nextH);
      }
    });
    resizeObserver.observe(container);

    // Animation loop
    let rafId = 0;
    const clock = new THREE.Clock();

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();

      // Smooth damped pointer parallax + gentle idle sway
      pointer.currentX += (pointer.targetX - pointer.currentX) * 0.055;
      pointer.currentY += (pointer.targetY - pointer.currentY) * 0.055;
      const idleYaw = Math.sin(elapsed * 0.28) * 0.16;
      root.rotation.y = idleYaw + pointer.currentX * 0.34;
      root.rotation.x = 0.06 + pointer.currentY * 0.1;

      // Sculpted blood drop levitation & subtle heartbeat pulse
      const beat = Math.pow(Math.max(0, Math.sin(elapsed * 3.1)), 6);
      const dropScale = 1 + beat * 0.055;
      dropGroup.position.y = 1.9 + Math.sin(elapsed * 1.45) * 0.14;
      dropGroup.rotation.y = elapsed * 0.42;
      dropGroup.scale.setScalar(dropScale);
      dropMat.emissiveIntensity = 0.2 + beat * 0.22;
      dropGroundShadow.scale.setScalar(0.92 + Math.sin(elapsed * 1.45) * 0.08);

      // Beacon subtle pulse
      beacon.scale.setScalar(1 + beat * 0.28);

      // Concentric radar sweep rings
      radarRings.forEach((r) => {
        const p = (elapsed * 0.24 + r.phase) % 1;
        const scale = 0.8 + p * 3.15;
        r.mesh.scale.set(scale, scale, scale);
        r.mat.opacity = (1 - p) * 0.34;
      });

      // Route traveler orbs gliding smoothly
      routeTravelers.forEach((t) => {
        const pos = (elapsed * t.speed + t.offset) % 1;
        t.curve.getPointAt(pos, t.sphere.position);
      });

      renderer.render(scene, camera);
    };
    animate();

    // Clean disposal on unmount (zero GPU memory leaks)
    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      container.removeEventListener("pointermove", handlePointerMove);
      container.removeEventListener("pointerleave", handlePointerLeave);

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material.dispose();
          }
        }
      });

      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [shouldUse3D, rendererFailed]);

  return (
    <div
      className={`br-hero-stage ${className}`.trim()}
      role="img"
      aria-label={tx(
        "Interactive 3D map of Dhaka blood donor routes connecting nearby donors to a hospital tower",
        "ঢাকার কাছের রক্তদাতাদের হাসপাতালের সঙ্গে যুক্ত করা ইন্টারঅ্যাক্টিভ ৩ডি মানচিত্র",
      )}
    >
      {showFallback ? (
        <HeroDioramaFallback />
      ) : (
        <div ref={containerRef} className="br-hero-3d-canvas-wrap" />
      )}

      <div className="br-hero-stage-caption">
        <span className="br-hero-stage-chip">
          <span className="br-hero-stage-dot" aria-hidden="true" />
          {tx("Dhaka live network model", "ঢাকার লাইভ নেটওয়ার্ক মডেল")}
        </span>
        <span className="br-hero-stage-rings">5 km · 10 km · 20 km</span>
      </div>
    </div>
  );
}

export default Hero3D;

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Cpu,
  Layers,
  Pause,
  Play,
  Sliders,
} from 'lucide-react';
import type {
  GaiaCameraPreset,
  GaiaGeometryMode,
  GaiaLightingPreset,
  GaiaRenderConfig,
} from '../utils/htosKernel';

export interface GaiaHardwareReport {
  backend: 'WebGL2 (Hardware GPU)' | 'WebGL2 (Software Rasterizer)';
  webGpuAvailable: boolean;
  rendererName: string;
  maxTextureSize: number;
  maxAnisotropy: number;
  isSoftwareGl: boolean;
  activeInstances: number;
  drawCalls: number;
  triangles: number;
  progressiveSample: number;
}

export interface HtosGaiaViewportProps {
  config: GaiaRenderConfig;
  revision: number;
  onUpdateConfig: (patch: Partial<GaiaRenderConfig>, summary: string) => void;
  onCaptureVisualReference: (payload: {
    dataUrl: string;
    backendLabel: string;
    geometryMode: GaiaGeometryMode;
    recursionDepth: number;
  }) => void;
  onHardwareReport?: (report: GaiaHardwareReport) => void;
}

// Pre-allocated math helpers outside render loop (zero per-frame GC)
const _mat4 = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _color = new THREE.Color();
const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3(0, 0, 0);

const CAMERA_PRESET_POSITIONS: Record<GaiaCameraPreset, [number, number, number]> = {
  isometric: [4.6, 3.6, 4.8],
  front_elevation: [0.0, 0.8, 6.2],
  zenith_polar: [0.01, 6.4, 0.9],
  close_detail: [2.25, 1.55, 2.35],
};

function generateMengerPositions(
  depth: number,
  maxBudget: number
): Array<{ x: number; y: number; z: number; size: number; dist: number }> {
  let cubes = [{ x: 0, y: 0, z: 0, size: 2.5 }];
  const clampedDepth = Math.max(1, Math.min(3, Math.round(depth)));
  for (let d = 0; d < clampedDepth; d += 1) {
    const next: Array<{ x: number; y: number; z: number; size: number }> = [];
    for (const c of cubes) {
      const s = c.size / 3;
      for (let ix = -1; ix <= 1; ix += 1) {
        for (let iy = -1; iy <= 1; iy += 1) {
          for (let iz = -1; iz <= 1; iz += 1) {
            const zeroAxes = (ix === 0 ? 1 : 0) + (iy === 0 ? 1 : 0) + (iz === 0 ? 1 : 0);
            if (zeroAxes >= 2) continue; // Menger hollow center & face centers
            next.push({
              x: c.x + ix * s,
              y: c.y + iy * s,
              z: c.z + iz * s,
              size: s,
            });
          }
        }
      }
      if (next.length >= maxBudget) break;
    }
    cubes = next.slice(0, maxBudget);
  }
  return cubes.map((c) => ({
    ...c,
    dist: Math.sqrt(c.x * c.x + c.y * c.y + c.z * c.z),
  }));
}

function generateVicsekPositions(
  depth: number,
  maxBudget: number
): Array<{ x: number; y: number; z: number; size: number; dist: number }> {
  let cubes = [{ x: 0, y: 0, z: 0, size: 2.6 }];
  const clampedDepth = Math.max(1, Math.min(3, Math.round(depth)));
  const offsets: Array<[number, number, number]> = [
    [0, 0, 0],
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, -1, 0],
    [0, 0, 1],
    [0, 0, -1],
  ];
  for (let d = 0; d < clampedDepth; d += 1) {
    const next: Array<{ x: number; y: number; z: number; size: number }> = [];
    for (const c of cubes) {
      const s = c.size / 3;
      for (const [ox, oy, oz] of offsets) {
        next.push({
          x: c.x + ox * s,
          y: c.y + oy * s,
          z: c.z + oz * s,
          size: s,
        });
      }
      if (next.length >= maxBudget) break;
    }
    cubes = next.slice(0, maxBudget);
  }
  return cubes.map((c) => ({
    ...c,
    dist: Math.sqrt(c.x * c.x + c.y * c.y + c.z * c.z),
  }));
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 122);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.52)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.18)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createSdfRaymarchMaterial(phase: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
      uLightDir: { value: new THREE.Vector3(0.65, 0.85, 0.55).normalize() },
      uAccentA: { value: new THREE.Color('#0f766e') },
      uAccentB: { value: new THREE.Color('#d97706') },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      void main() {
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uPhase;
      uniform vec3 uLightDir;
      uniform vec3 uAccentA;
      uniform vec3 uAccentB;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;

      float sdBox(vec3 p, vec3 b) {
        vec3 q = abs(p) - b;
        return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
      }

      float sdMengerGyroid(vec3 p) {
        float d = sdBox(p, vec3(1.05));
        float s = 1.0;
        for (int m = 0; m < 3; m++) {
          vec3 a = mod(p * s + 1.0, 2.0) - 1.0;
          s *= 3.0;
          vec3 r = abs(1.0 - 3.0 * abs(a));
          float da = max(r.x, r.y);
          float db = max(r.y, r.z);
          float dc = max(r.z, r.x);
          float c = (min(da, min(db, dc)) - 1.0) / s;
          d = max(d, c);
        }
        float gyroid = (dot(sin(p * 4.2 + uTime * 0.4 + uPhase * 3.14), cos(p.yzx * 4.2))) * 0.035;
        return d + gyroid;
      }

      vec3 calcNormal(vec3 p) {
        vec2 e = vec2(0.0025, -0.0025);
        return normalize(
          e.xyy * sdMengerGyroid(p + e.xyy) +
          e.yyx * sdMengerGyroid(p + e.yyx) +
          e.yxy * sdMengerGyroid(p + e.yxy) +
          e.xxx * sdMengerGyroid(p + e.xxx)
        );
      }

      void main() {
        vec3 ro = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        vec3 rd = normalize(vLocalPos - ro);
        float t = 0.0;
        bool hit = false;
        vec3 p = ro;
        for (int i = 0; i < 64; i++) {
          p = ro + rd * t;
          float d = sdMengerGyroid(p);
          if (d < 0.0025) {
            hit = true;
            break;
          }
          t += max(d * 0.85, 0.01);
          if (t > 6.0) break;
        }
        if (!hit) discard;

        vec3 n = calcNormal(p);
        float diff = max(dot(n, uLightDir), 0.0);
        float rim = pow(1.0 - max(dot(n, -rd), 0.0), 3.0);
        float ao = clamp(0.5 + 0.5 * length(p), 0.35, 1.0);
        vec3 baseCol = mix(uAccentA, uAccentB, clamp(0.5 + 0.45 * sin(length(p) * 3.8 + uPhase * 4.0), 0.0, 1.0));
        vec3 col = baseCol * (0.28 + 0.82 * diff) * ao + vec3(0.92, 0.96, 1.0) * rim * 0.45;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.BackSide,
  });
}

function createVolumetricFieldMaterial(phase: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform float uTime;
      uniform float uPhase;
      varying vec3 vLocalPos;

      float fieldDensity(vec3 p) {
        float r2 = dot(p, p);
        float h = sin(p.x * 3.4 + uTime * 0.5) * cos(p.y * 3.4 - uTime * 0.4) * sin(p.z * 3.4 + uPhase * 6.28);
        float shells = exp(-abs(sqrt(r2) - 0.95) * 3.2) + 0.55 * exp(-abs(sqrt(r2) - 0.48) * 5.0);
        return clamp((0.45 + 0.55 * h) * shells, 0.0, 1.0);
      }

      void main() {
        vec3 ro = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
        vec3 rd = normalize(vLocalPos - ro);
        vec3 accum = vec3(0.0);
        float alpha = 0.0;
        float t = 0.25;
        for (int i = 0; i < 36; i++) {
          vec3 p = ro + rd * t;
          if (length(p) < 1.55) {
            float d = fieldDensity(p);
            vec3 tint = mix(vec3(0.06, 0.48, 0.52), vec3(0.95, 0.65, 0.18), d);
            float stepAlpha = d * 0.095;
            accum += (1.0 - alpha) * tint * stepAlpha * 1.45;
            alpha += (1.0 - alpha) * stepAlpha;
            if (alpha > 0.94) break;
          }
          t += 0.095;
          if (t > 4.6) break;
        }
        if (alpha < 0.02) discard;
        gl_FragColor = vec4(accum, clamp(alpha, 0.0, 0.92));
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
  });
}

function disposeGroup(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    child.traverse((obj) => {
      if ((obj as THREE.Mesh).geometry) {
        (obj as THREE.Mesh).geometry.dispose();
      }
      const mat = (obj as THREE.Mesh).material;
      if (Array.isArray(mat)) {
        mat.forEach((m) => m.dispose());
      } else if (mat) {
        mat.dispose();
      }
    });
  }
}

export const HtosGaiaViewport: React.FC<HtosGaiaViewportProps> = ({
  config,
  revision,
  onUpdateConfig,
  onCaptureVisualReference,
  onHardwareReport,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const configRef = useRef<GaiaRenderConfig>(config);
  configRef.current = config;

  const onHardwareReportRef = useRef(onHardwareReport);
  onHardwareReportRef.current = onHardwareReport;

  const captureFnRef = useRef<(() => void) | null>(null);
  const cameraGoalActiveRef = useRef<boolean>(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [hwReport, setHwReport] = useState<GaiaHardwareReport>({
    backend: 'WebGL2 (Hardware GPU)',
    webGpuAvailable: false,
    rendererName: 'Detecting…',
    maxTextureSize: 4096,
    maxAnisotropy: 4,
    isSoftwareGl: false,
    activeInstances: 0,
    drawCalls: 0,
    triangles: 0,
    progressiveSample: 1,
  });

  // Trigger smooth camera preset transition whenever cameraPreset changes
  useEffect(() => {
    const [cx, cy, cz] = CAMERA_PRESET_POSITIONS[config.cameraPreset] || [4.6, 3.6, 4.8];
    _camGoal.set(cx, cy, cz);
    cameraGoalActiveRef.current = true;
  }, [config.cameraPreset]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Hardware capability detection (Software WebGL guard for cost only)
    const probe = (() => {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2');
      if (!gl) {
        return {
          isSoftwareGl: true,
          rendererName: 'Software WebGL Fallback',
          maxTextureSize: 2048,
        };
      }
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const rendererName = String(gl.getParameter(param) || 'WebGL2 GPU');
      const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);
      return { isSoftwareGl, rendererName, maxTextureSize };
    })();

    const webGpuAvailable = typeof navigator !== 'undefined' && 'gpu' in navigator;

    const renderer = new THREE.WebGLRenderer({
      antialias: !probe.isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !probe.isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setPixelRatio(
      probe.isSoftwareGl
        ? Math.min(1, configRef.current.resolutionScale)
        : Math.min(window.devicePixelRatio * configRef.current.resolutionScale, 2)
    );

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 360);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 120);
    const [ix, iy, iz] = CAMERA_PRESET_POSITIONS[configRef.current.cameraPreset];
    camera.position.set(ix, iy, iz);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !probe.isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.minDistance = 1.9;
    controls.maxDistance = 16;
    controls.target.set(0, 0, 0);
    controls.addEventListener('start', () => {
      cameraGoalActiveRef.current = false;
    });

    // 3-point warm/cool studio lighting rig
    const keyLight = new THREE.DirectionalLight('#fff5e6', 2.2);
    keyLight.position.set(5.5, 8.0, 5.0);
    keyLight.castShadow = !probe.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 24;
    keyLight.shadow.camera.left = -4.5;
    keyLight.shadow.camera.right = 4.5;
    keyLight.shadow.camera.top = 4.5;
    keyLight.shadow.camera.bottom = -4.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight('#c8e4ff', '#334155', 0.95);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 1.1);
    rimLight.position.set(-6.0, 3.5, -5.5);
    scene.add(rimLight);

    // Contact shadow & grounded calibration stage (Y = -1.75)
    const contactTex = createContactShadowTexture();
    contactTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(6.4, 6.4),
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.55,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.72;
    scene.add(shadowPlane);

    const gridHelper = new THREE.GridHelper(12, 24, '#64748b', '#334155');
    gridHelper.position.y = -1.75;
    (gridHelper.material as THREE.Material).opacity = 0.28;
    (gridHelper.material as THREE.Material).transparent = true;
    scene.add(gridHelper);

    // Hero procedural subject group
    const heroGroup = new THREE.Group();
    scene.add(heroGroup);

    let activeShaderMat: THREE.ShaderMaterial | null = null;
    let activeParticles: THREE.Points | null = null;
    let builtSignature = '';
    let activeInstances = 0;
    let progressiveSample = 1;

    const applyLightingPreset = (preset: GaiaLightingPreset) => {
      if (preset === 'studio_daylight') {
        const bg = new THREE.Color('#eef2f6');
        scene.background = bg;
        scene.fog = new THREE.FogExp2('#eef2f6', 0.036);
        keyLight.color.set('#fff7ed');
        keyLight.intensity = 2.15;
        hemiLight.color.set('#dbeafe');
        hemiLight.groundColor.set('#64748b');
        hemiLight.intensity = 1.05;
        rimLight.color.set('#0ea5e9');
        rimLight.intensity = 0.95;
      } else if (preset === 'solar_warm') {
        const bg = new THREE.Color('#181310');
        scene.background = bg;
        scene.fog = new THREE.FogExp2('#181310', 0.042);
        keyLight.color.set('#fed7aa');
        keyLight.intensity = 2.55;
        hemiLight.color.set('#fde68a');
        hemiLight.groundColor.set('#1e1b18');
        hemiLight.intensity = 0.78;
        rimLight.color.set('#f59e0b');
        rimLight.intensity = 1.35;
      } else {
        const bg = new THREE.Color('#0c1220');
        scene.background = bg;
        scene.fog = new THREE.FogExp2('#0c1220', 0.042);
        keyLight.color.set('#e2e8f0');
        keyLight.intensity = 2.1;
        hemiLight.color.set('#93c5fd');
        hemiLight.groundColor.set('#0f172a');
        hemiLight.intensity = 0.85;
        rimLight.color.set('#14b8a6');
        rimLight.intensity = 1.45;
      }
    };

    const rebuildGeometry = (cfg: GaiaRenderConfig) => {
      disposeGroup(heroGroup);
      activeShaderMat = null;
      activeParticles = null;
      activeInstances = 0;
      progressiveSample = 1;

      const effectiveDepth =
        cfg.adaptiveLod && cfg.gpuInstanceBudget < 800
          ? Math.min(cfg.recursionDepth, 2)
          : cfg.recursionDepth;

      // Composite pedestal base ring so structure feels anchored as a multi-part scientific instrument
      const baseRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.92, 0.025, 16, 72),
        new THREE.MeshStandardMaterial({
          color: '#64748b',
          metalness: 0.88,
          roughness: 0.24,
        })
      );
      baseRing.rotation.x = Math.PI / 2;
      baseRing.position.y = -1.66;
      heroGroup.add(baseRing);

      const innerRing = new THREE.Mesh(
        new THREE.TorusGeometry(1.38, 0.015, 12, 64),
        new THREE.MeshStandardMaterial({
          color: '#0f766e',
          metalness: 0.55,
          roughness: 0.52,
        })
      );
      innerRing.rotation.x = Math.PI / 2;
      innerRing.position.y = -1.64;
      heroGroup.add(innerRing);

      if (cfg.mode === 'menger_sponge' || cfg.mode === 'vicsek_fractal') {
        const nodes =
          cfg.mode === 'menger_sponge'
            ? generateMengerPositions(effectiveDepth, cfg.gpuInstanceBudget)
            : generateVicsekPositions(effectiveDepth, cfg.gpuInstanceBudget);
        activeInstances = nodes.length;
        const unitBox = new THREE.BoxGeometry(0.95, 0.95, 0.95);
        const mat = new THREE.MeshPhysicalMaterial({
          color: '#ffffff',
          metalness: 0.72,
          roughness: 0.26,
          clearcoat: 0.45,
          clearcoatRoughness: 0.22,
          wireframe: cfg.wireframeOverlay,
        });
        const instanced = new THREE.InstancedMesh(unitBox, mat, nodes.length);
        instanced.castShadow = !probe.isSoftwareGl;
        instanced.receiveShadow = !probe.isSoftwareGl;

        const baseHue = cfg.mode === 'menger_sponge' ? 0.52 : 0.09;
        for (let i = 0; i < nodes.length; i += 1) {
          const n = nodes[i];
          _pos.set(n.x, n.y, n.z);
          _scale.set(n.size, n.size, n.size);
          _quat.identity();
          _mat4.compose(_pos, _quat, _scale);
          instanced.setMatrixAt(i, _mat4);
          const normDist = Math.min(1, n.dist / 2.2);
          _color.setHSL(
            (baseHue + normDist * 0.14 + cfg.harmonicPhase * 0.1) % 1,
            0.52,
            0.42 + (1 - normDist) * 0.22
          );
          instanced.setColorAt(i, _color);
        }
        instanced.instanceMatrix.needsUpdate = true;
        if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
        instanced.computeBoundingSphere();
        heroGroup.add(instanced);

        // Axial symmetry frame accents
        const outerFrame = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(2.72, 2.72, 2.72)),
          new THREE.LineBasicMaterial({ color: '#94a3b8', transparent: true, opacity: 0.35 })
        );
        heroGroup.add(outerFrame);
      } else if (cfg.mode === 'sparse_lattice') {
        const gridN = effectiveDepth + 3; // 4..6
        const spacing = 2.4 / (gridN - 1);
        const offset = 1.2;
        const coords: Array<[number, number, number]> = [];
        for (let ix = 0; ix < gridN; ix += 1) {
          for (let iy = 0; iy < gridN; iy += 1) {
            for (let iz = 0; iz < gridN; iz += 1) {
              const x = ix * spacing - offset;
              const y = iy * spacing - offset;
              const z = iz * spacing - offset;
              const energy = Math.abs(Math.sin(x * 2.1 + cfg.harmonicPhase * 3) + Math.cos(y * 2.1) + Math.sin(z * 2.1));
              if (energy > 1.05 && coords.length < cfg.gpuInstanceBudget) {
                coords.push([x, y, z]);
              }
            }
          }
        }
        activeInstances = coords.length;
        const nodeGeo = new THREE.OctahedronGeometry(0.085, 1);
        const nodeMat = new THREE.MeshStandardMaterial({
          color: '#ffffff',
          metalness: 0.82,
          roughness: 0.22,
          wireframe: cfg.wireframeOverlay,
        });
        const inst = new THREE.InstancedMesh(nodeGeo, nodeMat, Math.max(1, coords.length));
        for (let i = 0; i < coords.length; i += 1) {
          const [x, y, z] = coords[i];
          _pos.set(x, y, z);
          _scale.set(1, 1, 1);
          _quat.identity();
          _mat4.compose(_pos, _quat, _scale);
          inst.setMatrixAt(i, _mat4);
          _color.setHSL((0.55 + (y + 1.2) * 0.12) % 1, 0.65, 0.55);
          inst.setColorAt(i, _color);
        }
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        heroGroup.add(inst);

        // Sparse connecting chords between adjacent lattice nodes
        const segVerts: number[] = [];
        const threshold = spacing * 1.15;
        for (let i = 0; i < coords.length; i += 1) {
          for (let j = i + 1; j < coords.length; j += 1) {
            const dx = coords[i][0] - coords[j][0];
            const dy = coords[i][1] - coords[j][1];
            const dz = coords[i][2] - coords[j][2];
            if (dx * dx + dy * dy + dz * dz <= threshold * threshold) {
              segVerts.push(...coords[i], ...coords[j]);
            }
          }
        }
        const lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(segVerts, 3));
        heroGroup.add(
          new THREE.LineSegments(
            lineGeo,
            new THREE.LineBasicMaterial({ color: '#0ea5e9', transparent: true, opacity: 0.45 })
          )
        );
      } else if (cfg.mode === 'sdf_raymarch') {
        activeInstances = 1;
        activeShaderMat = createSdfRaymarchMaterial(cfg.harmonicPhase);
        const sdfVolumeBox = new THREE.Mesh(new THREE.BoxGeometry(2.65, 2.65, 2.65), activeShaderMat);
        heroGroup.add(sdfVolumeBox);
        const cage = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(2.68, 2.68, 2.68)),
          new THREE.LineBasicMaterial({ color: '#14b8a6', transparent: true, opacity: 0.4 })
        );
        heroGroup.add(cage);
      } else if (cfg.mode === 'volumetric_field') {
        activeInstances = 1;
        activeShaderMat = createVolumetricFieldMaterial(cfg.harmonicPhase);
        const volSphere = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.1, 3.1), activeShaderMat);
        heroGroup.add(volSphere);
        const coreKnot = new THREE.Mesh(
          new THREE.TorusKnotGeometry(0.55, 0.11, 84, 16, 2, 3),
          new THREE.MeshStandardMaterial({
            color: '#f59e0b',
            metalness: 0.85,
            roughness: 0.2,
            wireframe: cfg.wireframeOverlay,
          })
        );
        heroGroup.add(coreKnot);
      } else {
        // Symplectic Particle Field (H = q^2 + p^2 + lambda)
        const count = Math.max(500, Math.min(24000, Math.round(cfg.particlePopulation)));
        activeInstances = count;
        const positions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);
        for (let i = 0; i < count; i += 1) {
          const u = (i / count) * Math.PI * 2 * (effectiveDepth * 5 + 3);
          const v = ((i * 2654435761) % 10000) / 10000 * Math.PI * 2;
          const R = 1.05 + 0.35 * Math.sin(u * 0.5 + cfg.harmonicPhase * 4);
          const r = 0.42 + 0.22 * Math.cos(v * 2.0);
          positions[i * 3] = (R + r * Math.cos(v)) * Math.cos(u);
          positions[i * 3 + 1] = r * Math.sin(v) * 1.45;
          positions[i * 3 + 2] = (R + r * Math.cos(v)) * Math.sin(u);
          _color.setHSL((0.48 + (i / count) * 0.35) % 1, 0.78, 0.58);
          colors[i * 3] = _color.r;
          colors[i * 3 + 1] = _color.g;
          colors[i * 3 + 2] = _color.b;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        const mat = new THREE.PointsMaterial({
          size: 0.032,
          vertexColors: true,
          transparent: true,
          opacity: 0.88,
        });
        activeParticles = new THREE.Points(geo, mat);
        heroGroup.add(activeParticles);

        // Central Hamiltonian anchor core
        const core = new THREE.Mesh(
          new THREE.IcosahedronGeometry(0.32, 1),
          new THREE.MeshStandardMaterial({
            color: '#e2e8f0',
            metalness: 0.92,
            roughness: 0.16,
            wireframe: cfg.wireframeOverlay,
          })
        );
        heroGroup.add(core);
      }
    };

    applyLightingPreset(configRef.current.lightingPreset);
    rebuildGeometry(configRef.current);
    builtSignature = JSON.stringify({
      mode: configRef.current.mode,
      recursionDepth: configRef.current.recursionDepth,
      adaptiveLod: configRef.current.adaptiveLod,
      particlePopulation: configRef.current.particlePopulation,
      gpuInstanceBudget: configRef.current.gpuInstanceBudget,
      wireframeOverlay: configRef.current.wireframeOverlay,
      harmonicPhase: configRef.current.harmonicPhase,
      lightingPreset: configRef.current.lightingPreset,
    });

    if (!probe.isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Visual Reference capture callback (renders immediately before toDataURL)
    captureFnRef.current = () => {
      renderer.render(scene, camera);
      const dataUrl = renderer.domElement.toDataURL('image/png');
      onCaptureVisualReference({
        dataUrl,
        backendLabel: probe.isSoftwareGl
          ? `WebGL2 Software (${probe.rendererName})`
          : `WebGL2 Hardware (${probe.rendererName})`,
        geometryMode: configRef.current.mode,
        recursionDepth: configRef.current.recursionDepth,
      });
    };

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 320);
      const h = Math.max(container.clientHeight, 360);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    const clock = new THREE.Clock();
    let lastReportTime = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.08);
      const elapsed = clock.getElapsedTime();
      const cfg = configRef.current;

      // Sync pixel ratio & geometry if canonical state updated
      const targetPr = probe.isSoftwareGl
        ? Math.min(1, cfg.resolutionScale)
        : Math.min(window.devicePixelRatio * cfg.resolutionScale, 2);
      if (Math.abs(renderer.getPixelRatio() - targetPr) > 0.05) {
        renderer.setPixelRatio(targetPr);
      }

      const nextSig = JSON.stringify({
        mode: cfg.mode,
        recursionDepth: cfg.recursionDepth,
        adaptiveLod: cfg.adaptiveLod,
        particlePopulation: cfg.particlePopulation,
        gpuInstanceBudget: cfg.gpuInstanceBudget,
        wireframeOverlay: cfg.wireframeOverlay,
        harmonicPhase: cfg.harmonicPhase,
        lightingPreset: cfg.lightingPreset,
      });
      if (nextSig !== builtSignature) {
        builtSignature = nextSig;
        applyLightingPreset(cfg.lightingPreset);
        rebuildGeometry(cfg);
      }

      // Smooth damped camera preset transitions
      if (cameraGoalActiveRef.current) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, 5.2, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 5.2, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, 5.2, dt);
        controls.target.lerp(_targetGoal, 1 - Math.exp(-5.2 * dt));
        if (camera.position.distanceTo(_camGoal) < 0.02) {
          cameraGoalActiveRef.current = false;
        }
      }

      if (cfg.autoOrbit) {
        heroGroup.rotation.y += dt * 0.24;
      }
      if (activeShaderMat) {
        activeShaderMat.uniforms.uTime.value = elapsed;
        activeShaderMat.uniforms.uPhase.value = cfg.harmonicPhase;
      }
      if (activeParticles) {
        activeParticles.rotation.z += dt * 0.08;
      }

      controls.update();
      renderer.render(scene, camera);

      if (cfg.quality === 'progressive' && progressiveSample < 64) {
        progressiveSample += 1;
      }

      if (elapsed - lastReportTime > 0.75) {
        lastReportTime = elapsed;
        const report: GaiaHardwareReport = {
          backend: probe.isSoftwareGl
            ? 'WebGL2 (Software Rasterizer)'
            : 'WebGL2 (Hardware GPU)',
          webGpuAvailable,
          rendererName: probe.rendererName,
          maxTextureSize: probe.maxTextureSize,
          maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
          isSoftwareGl: probe.isSoftwareGl,
          activeInstances,
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          progressiveSample,
        };
        setHwReport(report);
        onHardwareReportRef.current?.(report);
      }

      if (probe.isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      disposeGroup(heroGroup);
      contactTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative w-full h-[540px] rounded-md overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
      {/* Isolated WebGL Canvas Container */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Minimal Top-Left Viewport Spec Strip (Zero backdrop-filter over WebGL) */}
      <div className="absolute top-3 left-3 z-10 px-3 py-1.5 rounded bg-slate-900/90 border border-slate-700 text-[11px] font-mono text-slate-100 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 pointer-events-none">
        <span className="font-semibold text-teal-300">GAIA RENDERER · REV #{revision}</span>
        <span className="text-slate-500">·</span>
        <span>{config.mode.replace('_', ' ').toUpperCase()}</span>
        <span className="text-slate-500">·</span>
        <span className="tabular-nums">
          {hwReport.activeInstances.toLocaleString()} inst · {hwReport.drawCalls} draw ·{' '}
          {hwReport.triangles.toLocaleString()} tris
        </span>
      </div>

      {/* Collapsible Bottom Control Dock (Zero Mid-Screen Occlusion, No backdrop-filter) */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 w-[min(940px,96%)] flex flex-col items-center">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium bg-slate-900/95 text-slate-200 border border-b-0 border-slate-700 rounded-t-md hover:bg-slate-800 cursor-pointer"
        >
          <Sliders className="w-3 h-3" />
          <span>{dockOpen ? 'Hide GAIA Controls' : 'Show GAIA Controls'}</span>
          {dockOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
        </button>

        {dockOpen && (
          <div className="w-full bg-slate-900/95 border border-slate-700 rounded-md p-3 text-xs text-slate-100 space-y-2.5">
            {/* Row 1: Geometry Mode & Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: 'menger_sponge', label: 'Menger' },
                    { id: 'vicsek_fractal', label: 'Vicsek' },
                    { id: 'sparse_lattice', label: 'Sparse Lattice' },
                    { id: 'sdf_raymarch', label: 'SDF Shader' },
                    { id: 'volumetric_field', label: 'Volumetric' },
                    { id: 'particle_field', label: 'Particles' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      onUpdateConfig({ mode: m.id }, `Switched GAIA procedural geometry to ${m.label}.`)
                    }
                    className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer whitespace-nowrap ${
                      config.mode === m.id
                        ? 'bg-teal-600 border-teal-500 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig(
                      { autoOrbit: !config.autoOrbit },
                      `${!config.autoOrbit ? 'Enabled' : 'Paused'} GAIA orbital rotation.`
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-slate-800 border border-slate-700 hover:bg-slate-700 rounded cursor-pointer"
                >
                  {config.autoOrbit ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{config.autoOrbit ? 'Pause' : 'Orbit'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => captureFnRef.current?.()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium bg-amber-600 hover:bg-amber-700 text-white rounded cursor-pointer"
                >
                  <Camera className="w-3 h-3" />
                  <span>Capture Visual Ref</span>
                </button>
              </div>
            </div>

            {/* Row 2: Explicit Camera, Lighting, Recursion, Population, Resolution, GPU Budget */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-2 border-t border-slate-800 text-[11px]">
              <label className="space-y-0.5">
                <span className="text-slate-400 block">Recursion ({config.recursionDepth})</span>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={1}
                  value={config.recursionDepth}
                  onChange={(e) =>
                    onUpdateConfig(
                      { recursionDepth: Number(e.target.value) },
                      `Set GAIA fractal recursion depth to ${e.target.value}.`
                    )
                  }
                  className="w-full accent-teal-500"
                />
              </label>

              <label className="space-y-0.5">
                <span className="text-slate-400 block">Camera Preset</span>
                <select
                  value={config.cameraPreset}
                  onChange={(e) =>
                    onUpdateConfig(
                      { cameraPreset: e.target.value as GaiaCameraPreset },
                      `Transitioned GAIA camera preset to ${e.target.value}.`
                    )
                  }
                  className="w-full px-2 py-1 bg-slate-800 border border-slate-700 rounded text-slate-100"
                >
                  <option value="isometric">Isometric</option>
                  <option value="front_elevation">Front Elevation</option>
                  <option value="zenith_polar">Zenith Polar</option>
                  <option value="close_detail">Close Detail</option>
                </select>
              </label>

              <label className="space-y-0.5">
                <span className="text-slate-400 block">Lighting Rig</span>
                <select
                  value={config.lightingPreset}
                  onChange={(e) =>
                    onUpdateConfig(
                      { lightingPreset: e.target.value as GaiaLightingPreset },
                      `Updated GAIA lighting preset to ${e.target.value}.`
                    )
                  }
                  className="w-full px-2 py-1 bg-slate-800 border border-slate-700 rounded text-slate-100"
                >
                  <option value="studio_daylight">Studio Daylight</option>
                  <option value="obsidian_lab">Obsidian Lab</option>
                  <option value="solar_warm">Solar Warm</option>
                </select>
              </label>

              <label className="space-y-0.5">
                <span className="text-slate-400 block tabular-nums">
                  Particles ({config.particlePopulation.toLocaleString()})
                </span>
                <input
                  type="range"
                  min={500}
                  max={20000}
                  step={500}
                  value={config.particlePopulation}
                  onChange={(e) =>
                    onUpdateConfig(
                      { particlePopulation: Number(e.target.value) },
                      `Set GAIA particle population budget to ${e.target.value}.`
                    )
                  }
                  className="w-full accent-teal-500"
                />
              </label>

              <label className="space-y-0.5">
                <span className="text-slate-400 block tabular-nums">
                  GPU Budget ({config.gpuInstanceBudget.toLocaleString()})
                </span>
                <input
                  type="range"
                  min={400}
                  max={8000}
                  step={400}
                  value={config.gpuInstanceBudget}
                  onChange={(e) =>
                    onUpdateConfig(
                      { gpuInstanceBudget: Number(e.target.value) },
                      `Set GAIA GPU instance budget to ${e.target.value}.`
                    )
                  }
                  className="w-full accent-teal-500"
                />
              </label>

              <label className="space-y-0.5">
                <span className="text-slate-400 block tabular-nums">
                  Resolution ({config.resolutionScale.toFixed(2)}x)
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={1.75}
                  step={0.25}
                  value={config.resolutionScale}
                  onChange={(e) =>
                    onUpdateConfig(
                      { resolutionScale: Number(e.target.value) },
                      `Set GAIA resolution scale to ${e.target.value}x.`
                    )
                  }
                  className="w-full accent-teal-500"
                />
              </label>
            </div>

            {/* Row 3: Backend Capability & Progressive LOD Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-800 text-[11px] font-mono text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="w-3 h-3 text-teal-400" />
                <span>
                  {hwReport.backend} · WebGPU API:{' '}
                  {hwReport.webGpuAvailable ? 'Detected' : 'Unavailable'} · Progressive Sample{' '}
                  {hwReport.progressiveSample}/64
                </span>
              </span>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-300">
                  <input
                    type="checkbox"
                    checked={config.adaptiveLod}
                    onChange={(e) =>
                      onUpdateConfig(
                        { adaptiveLod: e.target.checked },
                        `${e.target.checked ? 'Enabled' : 'Disabled'} GAIA adaptive LOD.`
                      )
                    }
                  />
                  <span>Adaptive LOD</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-300">
                  <input
                    type="checkbox"
                    checked={config.wireframeOverlay}
                    onChange={(e) =>
                      onUpdateConfig(
                        { wireframeOverlay: e.target.checked },
                        `${e.target.checked ? 'Enabled' : 'Disabled'} GAIA structural wireframe.`
                      )
                    }
                  />
                  <Layers className="w-3 h-3" />
                  <span>Wireframe</span>
                </label>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

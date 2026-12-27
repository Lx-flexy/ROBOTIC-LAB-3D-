/**
 * props/furniture.js — Tables, chairs, plants, monitors, racks, glass windows
 */
import * as THREE from 'three';
import { box, cyl, put } from '../../utils/geometry.js';
import { M, Bm, C, canvasTex } from '../../utils/materials.js';
import { loadGLB, loadPitchBlackChair, freezeStaticModel } from '../../utils/modelLoader.js';
import { registerChair } from '../../controls/Interactions.js';
import { registerVRSwappable } from '../../vr/vrModelOptimizer.js';

/** Long study/side table (GLB) */
export function createTable(parent, w, d, x, z, h = 0.8) {
  const g = new THREE.Group();
  g.position.set(x, 0.05, z);
  parent.add(g);

  loadGLB('/3d-assets/study_table.glb')
    .then((tableModel) => {
      // study_table.glb natural size: 3.6m (X) x 0.7805m (Y) x 1.2m (Z)
      const sx = w / 3.6;
      const sy = Math.max(0.5, (h - 0.05) / 0.7805);
      const sz = d / 1.2;
      tableModel.scale.set(sx, sy, sz);
      g.add(tableModel);
      registerVRSwappable('study_table', g, tableModel, { scale: new THREE.Vector3(sx, sy, sz) });
      freezeStaticModel(g);
    })
    .catch((err) => {
      console.error('[Furniture] Failed to load study_table.glb:', err);
    });

  return g;
}

// Cached chair textures for performance
let _chairBackTex = null;
let _chairSeatTex = null;

function getChairTextures() {
  if (!_chairBackTex) {
    _chairBackTex = canvasTex(256, 256, (g, w, h) => {
      // Matte charcoal/black shell background
      g.fillStyle = '#16161a';
      g.fillRect(0, 0, w, h);
      // Molded ergonomic border rim
      g.strokeStyle = '#26262e';
      g.lineWidth = 12;
      g.beginPath();
      g.roundRect(8, 8, w - 16, h - 16, 28);
      g.stroke();
      // Breathable perforated matrix of dots (like in reference photos)
      g.fillStyle = '#0a0a0d';
      for (let r = 36; r <= h - 36; r += 16) {
        for (let c = 36; c <= w - 36; c += 16) {
          g.beginPath();
          g.arc(c, r, 3.2, 0, Math.PI * 2);
          g.fill();
        }
      }
    });
  }
  if (!_chairSeatTex) {
    _chairSeatTex = canvasTex(256, 256, (g, w, h) => {
      // Premium dark textured cushion
      g.fillStyle = '#18181c';
      g.fillRect(0, 0, w, h);
      // Subtle orange accent perimeter stitch line
      g.strokeStyle = '#ff7a00';
      g.lineWidth = 4;
      g.beginPath();
      g.roundRect(14, 14, w - 28, h - 28, 22);
      g.stroke();
      // Fine fabric weave
      g.fillStyle = 'rgba(255, 122, 0, 0.06)';
      for (let i = 20; i < w - 20; i += 10) {
        g.fillRect(i, 16, 2, h - 32);
      }
    });
  }
  return { backTex: _chairBackTex, seatTex: _chairSeatTex };
}

/** Helper to draw an angled metal tube leg between two 3D points */
function createTubeLeg(parent, x1, y1, z1, x2, y2, z2, radius, mat) {
  const p1 = new THREE.Vector3(x1, y1, z1);
  const p2 = new THREE.Vector3(x2, y2, z2);
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = dir.length();
  const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);

  const geom = new THREE.CylinderGeometry(radius, radius * 0.9, len, 10);
  const mesh = new THREE.Mesh(geom, mat);
  mesh.position.copy(mid);

  const yAxis = new THREE.Vector3(0, 1, 0);
  mesh.quaternion.setFromUnitVectors(yAxis, dir.clone().normalize());
  parent.add(mesh);

  // Rubber foot glide at floor contact point
  const foot = cyl(parent, radius * 1.4, radius * 1.4, 0.02, M(0x111111), p2.x, p2.y + 0.01, p2.z, 10);
  return mesh;
}

/** Realistic pitch-black ergonomic office chair (GLB) */
export function createChair(parent, x, z, ry = 0, _opts = {}) {
  const g = new THREE.Group();
  g.position.set(x, 0.05, z);
  g.rotation.y = ry;
  parent.add(g);

  loadPitchBlackChair()
    .then((chairModel) => {
      // office_chair.glb faces +Z; rotate 180deg to match createChair's -Z forward convention
      chairModel.rotation.y = Math.PI;
      g.add(chairModel);
      g.userData.pcMeshGroup = chairModel;
      registerChair(g, -1);
      freezeStaticModel(g);
    })
    .catch((err) => {
      console.error('[Furniture] Failed to load office_chair.glb:', err);
    });

  return g;
}

/* Legacy procedural chair helper kept unused below? No — removed to keep bundle clean. */

/** Potted plant */
export function createPlant(parent, x, y, z, scale = 1) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.scale.setScalar(scale);
  // Pot
  cyl(g, 0.14, 0.1, 0.25, M(C.white), 0, 0.125, 0);
  // Soil
  cyl(g, 0.13, 0.13, 0.04, M(0x5a3a1a), 0, 0.26, 0);
  // Leaves (sphere cluster)
  const leafMat = M(C.green);
  const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), leafMat);
  leaf.position.y = 0.48;
  leaf.scale.set(1, 0.75, 1);
  g.add(leaf);
  // Small leaf clusters
  [[-0.1, 0.4, 0.08], [0.12, 0.42, -0.06], [0, 0.55, 0]].forEach(([a, b, c]) => {
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), leafMat);
    l.position.set(a, b, c);
    g.add(l);
  });
  parent.add(g);
  return g;
}

/** Dual monitors on a stand */
export function createMonitor(parent, x, y, z, screenTex, ry = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  // Bezel
  box(g, 0.9, 0.55, 0.04, M(C.black), 0, 0, 0);
  // Stand post
  box(g, 0.06, 0.3, 0.06, M(C.black), 0, -0.42, 0);
  // Stand base
  box(g, 0.35, 0.02, 0.2, M(C.black), 0, -0.56, 0);
  // Screen
  const tex = typeof screenTex === 'function' ? screenTex() : screenTex;
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.82, 0.48),
    new THREE.MeshBasicMaterial({ map: tex })
  );
  screen.position.z = 0.025;
  g.add(screen);
  parent.add(g);
  return g;
}

/** Storage rack / metal-wood shelf (GLB) */
export function createRack(parent, x, z, ry = 0, w = 2.6, h = 2.2, d = 0.52) {
  const g = new THREE.Group();
  const floorY = z > 15 ? 0 : 0.05;
  g.position.set(x, floorY, z);
  g.rotation.y = ry;
  parent.add(g);

  loadGLB('/3d-assets/metal_wood_shelf_textured.glb')
    .then((shelfModel) => {
      // metal_wood_shelf_textured.glb natural size: 2.0m (X) x 2.0m (Y) x 0.45m (Z)
      const sx = w / 2.0, sy = h / 2.0, sz = d / 0.45;
      shelfModel.scale.set(sx, sy, sz);
      g.add(shelfModel);
      registerVRSwappable('rack', g, shelfModel, { scale: new THREE.Vector3(sx, sy, sz) });
      freezeStaticModel(g);
    })
    .catch((err) => {
      console.error('[Furniture] Failed to load metal_wood_shelf_textured.glb:', err);
    });

  return g;
}

/** Window with hollow frame and crystal clear transparent glass */
export function createWindow(parent, x, y, z, ry = 0, w = 2.4, h = 1.8) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;

  const frameMat = M(C.navy, { roughness: 0.35, metalness: 0.4 });

  // 1. Hollow Outer Frame (border around cutout - center is open)
  const fT = 0.07; // frame thickness
  const fD = 0.20; // frame depth (sits flush in 0.5m wall)
  // Top bar
  box(g, w + fT * 2, fT, fD, frameMat, 0, h / 2 + fT / 2, 0);
  // Bottom sill (slightly wider ledge)
  box(g, w + fT * 2 + 0.12, fT + 0.02, fD + 0.08, frameMat, 0, -h / 2 - (fT + 0.02) / 2, 0.02);
  // Left side bar
  box(g, fT, h, fD, frameMat, -w / 2 - fT / 2, 0, 0);
  // Right side bar
  box(g, fT, h, fD, frameMat, w / 2 + fT / 2, 0, 0);

  // 2. Crystal Clear Transparent Glass Pane (100% see-through, no dark shader artifact)
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xd8eeff,
    transparent: true,
    opacity: 0.20,
    roughness: 0.05,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glassMat);
  pane.position.z = 0;
  g.add(pane);

  // 3. Slim Architectural Mullions (window grid bars)
  const mullionMat = M(0x1a2638, { roughness: 0.4, metalness: 0.3 });
  box(g, 0.035, h, 0.06, mullionMat, 0, 0, 0);
  box(g, w, 0.035, 0.06, mullionMat, 0, 0, 0);

  parent.add(g);
  return g;
}

/** Painted wall sign — navy rounded pill with text */
export function createSign(text, w, h, opts = {}) {
  const scale = 200;
  const lines = text.split('\n');
  const tex = canvasTex(w * scale, h * scale, (g, W, H) => {
    if (opts.bg !== 'none') {
      g.fillStyle = opts.bg || '#14284b';
      g.beginPath();
      g.roundRect(0, 0, W, H, H * 0.18);
      g.fill();
      if (opts.bar !== false) {
        g.fillStyle = '#ff7a00';
        g.fillRect(W * 0.08, H * 0.86, W * 0.84, H * 0.05);
      }
    }
    g.fillStyle = opts.fg || '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const maxChars = Math.max(...lines.map(l => l.length));
    const fs = Math.min(H * 0.7 / lines.length, W * 0.85 / (maxChars * 0.6));
    g.font = `bold ${fs}px 'Segoe UI', system-ui, sans-serif`;
    lines.forEach((line, i) => {
      const ty = H / 2 + (i - (lines.length - 1) / 2) * fs * 1.15;
      g.fillText(line, W / 2, ty);
    });
  });
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true })
  );
}

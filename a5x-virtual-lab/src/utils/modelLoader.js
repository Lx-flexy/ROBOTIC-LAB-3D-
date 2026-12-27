/**
 * utils/modelLoader.js — Cached GLB/GLTF loader for 3D assets in /3d-assets/
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader();
loader.setMeshoptDecoder(MeshoptDecoder);
const modelCache = new Map();

const blackChairMatCache = new WeakMap();

function getDarkenedChairMaterial(origMat) {
  let darkMat = blackChairMatCache.get(origMat);
  if (!darkMat) {
    darkMat = origMat.clone();
    darkMat.color.setHex(0x16161a);
    if (darkMat.roughness !== undefined) darkMat.roughness = Math.max(0.38, darkMat.roughness);
    if (darkMat.metalness !== undefined) darkMat.metalness = Math.min(0.35, darkMat.metalness);
    darkMat.needsUpdate = true;
    blackChairMatCache.set(origMat, darkMat);
  }
  return darkMat;
}

/**
 * Freeze world matrices on static GLB instances so Three.js skips per-frame
 * matrix recomputation across hundreds of child meshes.
 * @param {import('three').Object3D} root
 */
export function freezeStaticModel(root) {
  root.updateMatrixWorld(true);
  root.traverse((obj) => {
    obj.matrixAutoUpdate = false;
  });
}

/**
 * Preload all active lab GLB assets in parallel at startup.
 */
export function preloadLabAssets() {
  const urls = [
    '/3d-assets/tile_polished_grey.glb',
    '/3d-assets/wall_paint_preview.glb',
    '/3d-assets/conference_table.glb',
    '/3d-assets/study_table.glb',
    '/3d-assets/office_chair.glb',
    '/3d-assets/metal_wood_shelf_textured.glb',
    '/3d-assets/tool_workbench.glb',
    '/3d-assets/electronics_workbench.glb',
    '/3d-assets/smart_interactive_display_black.glb',
    '/3d-assets/front_panel_desk.glb',
    '/3d-assets/bean_bag_3d_model.glb',
    '/3d-assets/vr_headset.glb',
  ];
  return Promise.allSettled(urls.map((url) => loadGLB(url)));
}

/**
 * Load a .glb/.gltf model (cached by URL) and return a fresh cloned Group.
 * @param {string} url - Path under public/, e.g. '/3d-assets/conference_table.glb'
 * @returns {Promise<import('three').Group>}
 */
export async function loadGLB(url) {
  let promise = modelCache.get(url);
  if (!promise) {
    promise = loader.loadAsync(url).then((gltf) => gltf.scene);
    modelCache.set(url, promise);
  }
  const original = await promise;
  return original.clone(true);
}

/**
 * Load office_chair.glb and override all mesh materials to pitch black.
 * @returns {Promise<import('three').Group>}
 */
export async function loadPitchBlackChair() {
  const chair = await loadGLB('/3d-assets/office_chair.glb');
  chair.traverse((obj) => {
    if (obj.isMesh && obj.material) {
      obj.material = Array.isArray(obj.material)
        ? obj.material.map(getDarkenedChairMaterial)
        : getDarkenedChairMaterial(obj.material);
    }
  });
  return chair;
}

/**
 * Apply the surface paint texture (normalMap & roughnessMap) from a GLB material
 * onto an existing wall material without changing its color or wall designs.
 * @param {import('three').MeshStandardMaterial} targetMat
 * @param {string} url
 * @param {number} repeatX
 * @param {number} repeatY
 */
export async function applyWallTextureFromGLB(targetMat, url = '/3d-assets/wall_paint_preview.glb', repeatX = 8, repeatY = 2) {
  let promise = modelCache.get(url);
  if (!promise) {
    promise = loader.loadAsync(url).then((gltf) => gltf.scene);
    modelCache.set(url, promise);
  }
  const root = await promise;

  let sourceMat = null;
  root.traverse((obj) => {
    if (!sourceMat && obj.isMesh && obj.material) {
      sourceMat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    }
  });
  if (!sourceMat) return;

  const configureTex = (tex) => {
    const cloned = tex.clone();
    cloned.wrapS = THREE.RepeatWrapping;
    cloned.wrapT = THREE.RepeatWrapping;
    cloned.repeat.set(repeatX, repeatY);
    cloned.needsUpdate = true;
    return cloned;
  };

  if (sourceMat.normalMap) {
    targetMat.normalMap = configureTex(sourceMat.normalMap);
    targetMat.normalScale = new THREE.Vector2(0.35, 0.35);
  }
  if (sourceMat.roughnessMap) {
    targetMat.roughnessMap = configureTex(sourceMat.roughnessMap);
  }
  targetMat.needsUpdate = true;
}

/**
 * Apply the polished tile PBR textures (map, normalMap, roughnessMap) from a GLB
 * onto a floor material with matching real-world tiling and anisotropic filtering.
 * @param {import('three').MeshStandardMaterial} targetMat
 * @param {string} url
 * @param {number} repeatX
 * @param {number} repeatY
 */
export async function applyFloorTextureFromGLB(targetMat, url = '/3d-assets/tile_polished_grey.glb', repeatX = 20, repeatY = 15) {
  let promise = modelCache.get(url);
  if (!promise) {
    promise = loader.loadAsync(url).then((gltf) => gltf.scene);
    modelCache.set(url, promise);
  }
  const root = await promise;

  let sourceMat = null;
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m.map && m.normalMap) {
        sourceMat = m;
        break;
      }
      if (!sourceMat && m.map) sourceMat = m;
    }
  });
  if (!sourceMat) return;

  const configureTex = (tex) => {
    const cloned = tex.clone();
    cloned.wrapS = THREE.RepeatWrapping;
    cloned.wrapT = THREE.RepeatWrapping;
    cloned.repeat.set(repeatX, repeatY);
    cloned.anisotropy = 8;
    cloned.needsUpdate = true;
    return cloned;
  };

  if (sourceMat.map) {
    targetMat.map = configureTex(sourceMat.map);
  }
  if (sourceMat.normalMap) {
    targetMat.normalMap = configureTex(sourceMat.normalMap);
    targetMat.normalScale = new THREE.Vector2(0.45, 0.45);
  }
  if (sourceMat.roughnessMap) {
    targetMat.roughnessMap = configureTex(sourceMat.roughnessMap);
  }
  targetMat.color.setHex(0xffffff);
  targetMat.roughness = 0.35;
  targetMat.metalness = 0.0;
  targetMat.needsUpdate = true;
}

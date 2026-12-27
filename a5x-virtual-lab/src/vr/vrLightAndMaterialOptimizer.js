/**
 * vr/vrLightAndMaterialOptimizer.js
 * - Keeps original materials (no MeshLambertMaterial swap)
 * - Disables extra PointLights/DirectionalLights in VR (keeps hemiLight + sun)
 * - Batches only groups of 3+ static procedural meshes (never hides unbatched floor/ceiling)
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function createVROptimizer(scene, { keepLights = [] } = {}) {
  const disabledLights = [];
  const hiddenOriginalMeshes = [];
  const adjustedLights = []; // { light, origIntensity }
  const adjustedMats = new Map(); // mat -> { metalness, roughness }
  const batchGroup = new THREE.Group();
  batchGroup.name = 'vrStaticBatches';
  batchGroup.visible = false;
  scene.add(batchGroup);

  let batchesBuilt = false;

  function isDynamicOrInteractive(obj) {
    let cur = obj;
    while (cur) {
      if (
        cur.name === 'vrRig' ||
        cur.name === 'vrMenuPanel' ||
        cur.name === 'vrChairInstances' ||
        cur.name === 'vrOptimizedModels' ||
        cur.name === 'vrStaticBatches' ||
        cur.name === 'mascotHead' ||
        cur.userData?.isPickable ||
        cur.userData?.isChair ||
        cur.userData?.isInteractiveDoor ||
        cur.userData?.pcMeshGroup
      ) {
        return true;
      }
      cur = cur.parent;
    }
    return false;
  }

  function buildStaticBatches() {
    if (batchesBuilt) return;
    batchesBuilt = true;
    scene.updateMatrixWorld(true);

    const buckets = new Map();
    scene.traverse((obj) => {
      if (!obj.isMesh || !obj.visible || !obj.geometry) return;
      if (obj.isInstancedMesh) return;
      if (isDynamicOrInteractive(obj)) return;
      const gType = obj.geometry.type;
      if (!/BoxGeometry|PlaneGeometry|CylinderGeometry|ConeGeometry|SphereGeometry|TorusGeometry/.test(gType)) {
        return;
      }
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (!mat || mat.transparent) return;

      if (!buckets.has(mat)) buckets.set(mat, []);
      buckets.get(mat).push(obj);
    });

    for (const [mat, objs] of buckets.entries()) {
      if (objs.length < 3) continue; // Leave floor, ceiling & unique meshes untouched
      const geoms = [];
      for (const obj of objs) {
        const g = obj.geometry.clone();
        g.applyMatrix4(obj.matrixWorld);
        const clean = new THREE.BufferGeometry();
        clean.setAttribute('position', g.getAttribute('position'));
        if (g.getAttribute('normal')) clean.setAttribute('normal', g.getAttribute('normal'));
        if (g.getAttribute('uv')) clean.setAttribute('uv', g.getAttribute('uv'));
        if (g.index) clean.setIndex(g.index);
        const nonIdx = clean.toNonIndexed();
        if (!nonIdx.getAttribute('uv')) {
          const count = nonIdx.getAttribute('position').count;
          nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
        }
        geoms.push(nonIdx);
        hiddenOriginalMeshes.push(obj);
      }
      const merged = mergeGeometries(geoms, false);
      if (merged) {
        const batch = new THREE.Mesh(merged, mat);
        batch.matrixAutoUpdate = false;
        batch.updateMatrix();
        batchGroup.add(batch);
      }
    }
  }

  function setVRMode(active) {
    if (active) {
      disabledLights.length = 0;
      adjustedLights.length = 0;
      scene.traverse((obj) => {
        if (obj.isLight && obj.visible) {
          if (!keepLights.includes(obj)) {
            obj.visible = false;
            disabledLights.push(obj);
          } else if (obj.isHemisphereLight) {
            adjustedLights.push({ light: obj, origIntensity: obj.intensity });
            obj.intensity = Math.max(obj.intensity, 1.45);
          }
        }
      });

      // Lower metalness on PBR materials in VR so dark/metallic models (rovers, chairs)
      // receive diffuse + specular shading from HemisphereLight + DirectionalLight instead of reflecting black
      adjustedMats.clear();
      scene.traverse((obj) => {
        if (!obj.isMesh || !obj.material) return;
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if ((m.isMeshStandardMaterial || m.isMeshPhysicalMaterial) && !adjustedMats.has(m) && m.metalness > 0.15) {
            adjustedMats.set(m, { metalness: m.metalness, roughness: m.roughness });
            m.metalness = 0.12;
            m.roughness = Math.max(m.roughness, 0.45);
          }
        }
      });

      buildStaticBatches();
      for (const m of hiddenOriginalMeshes) m.visible = false;
      batchGroup.visible = true;
    } else {
      batchGroup.visible = false;
      for (const m of hiddenOriginalMeshes) m.visible = true;
      for (const [m, orig] of adjustedMats.entries()) {
        m.metalness = orig.metalness;
        m.roughness = orig.roughness;
      }
      adjustedMats.clear();
      for (const { light, origIntensity } of adjustedLights) light.intensity = origIntensity;
      adjustedLights.length = 0;
      for (const l of disabledLights) l.visible = true;
      disabledLights.length = 0;
    }
  }

  return { setVRMode };
}

/**
 * vr/vrChairInstancer.js — Zone-grouped InstancedMesh for VR chairs (office_chair_vr.glb)
 * Replaces 52 high-poly PC chairs (2,964 draw calls, 2.36M tris) with 2 zone-culled
 * InstancedMeshes (2 draw calls, 192k tris total) while keeping sitting interactions working.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadGLB } from '../utils/modelLoader.js';
import { getRegisteredChairs } from '../controls/Interactions.js';

export function createVRChairInstancer(scene) {
  const vrGroup = new THREE.Group();
  vrGroup.name = 'vrChairInstances';
  vrGroup.visible = false;
  scene.add(vrGroup);

  let built = false;
  let building = false;

  async function ensureBuilt() {
    if (built || building) return;
    building = true;
    try {
      const vrChairRoot = await loadGLB('/3d-assets/office_chair_vr.glb');
      vrChairRoot.updateMatrixWorld(true);

      // Dequantize any normalized/integer BufferAttribute to Float32 before applying transforms
      const toFloat32 = (attr) => {
        if (!attr) return null;
        if (attr.array instanceof Float32Array && !attr.normalized) return attr.clone();
        const arr = new Float32Array(attr.count * attr.itemSize);
        for (let i = 0; i < attr.count; i++) {
          arr[i * 3] = attr.getX(i);
          arr[i * 3 + 1] = attr.getY(i);
          arr[i * 3 + 2] = attr.getZ(i);
        }
        return new THREE.BufferAttribute(arr, attr.itemSize);
      };

      // Merge all meshes of office_chair_vr.glb into 1 BufferGeometry for 1 draw call per zone
      const geoms = [];
      let baseMat = null;
      vrChairRoot.traverse((obj) => {
        if (!obj.isMesh || !obj.geometry) return;
        const clean = new THREE.BufferGeometry();
        clean.setAttribute('position', toFloat32(obj.geometry.getAttribute('position')));
        const norm = toFloat32(obj.geometry.getAttribute('normal'));
        if (norm) clean.setAttribute('normal', norm);
        if (obj.geometry.index) clean.setIndex(obj.geometry.index.clone());
        clean.applyMatrix4(obj.matrixWorld);
        geoms.push(clean.toNonIndexed());
        if (!baseMat) {
          const orig = Array.isArray(obj.material) ? obj.material[0] : obj.material;
          baseMat = orig ? orig.clone() : new THREE.MeshStandardMaterial();
          baseMat.color.setHex(0x26262e);
          baseMat.map = null;
          baseMat.roughness = 0.48;
          baseMat.metalness = 0.10;
          baseMat.side = THREE.DoubleSide;
        }
      });

      const merged = mergeGeometries(geoms, false);
      if (!merged) return;

      const chairs = getRegisteredChairs();
      // Group chairs by zone ('arvr' for x > 19.4, 'main' for main hall)
      const byZone = { main: [], arvr: [] };
      const wp = new THREE.Vector3();
      const wq = new THREE.Quaternion();
      const ws = new THREE.Vector3();
      const rotPi = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

      for (const ch of chairs) {
        ch.updateMatrixWorld(true);
        ch.getWorldPosition(wp);
        ch.getWorldQuaternion(wq);
        ch.getWorldScale(ws);
        // Match office_chair.glb +Z forward: furniture.js chairs (-1) need +PI rotation
        if (ch.userData.localForwardZ === -1) {
          wq.multiply(rotPi);
        }
        const m = new THREE.Matrix4().compose(wp, wq, ws);
        if (wp.x > 19.4) byZone.arvr.push(m);
        else byZone.main.push(m);
      }

      for (const [zoneName, matrices] of Object.entries(byZone)) {
        if (!matrices.length) continue;
        const inst = new THREE.InstancedMesh(merged, baseMat, matrices.length);
        inst.name = `vrChairs_${zoneName}`;
        matrices.forEach((m, idx) => inst.setMatrixAt(idx, m));
        inst.instanceMatrix.needsUpdate = true;
        inst.computeBoundingSphere();
        vrGroup.add(inst);
      }
      built = true;
    } catch (err) {
      console.error('[VRChairs] Failed to build VR chair instances:', err);
    } finally {
      building = false;
    }
  }

  async function setVRMode(active) {
    if (active) await ensureBuilt();
    const chairs = getRegisteredChairs();
    for (const ch of chairs) {
      if (ch.userData.pcMeshGroup) {
        ch.userData.pcMeshGroup.visible = !active;
      }
    }
    vrGroup.visible = active;
  }

  return { setVRMode, ensureBuilt };
}

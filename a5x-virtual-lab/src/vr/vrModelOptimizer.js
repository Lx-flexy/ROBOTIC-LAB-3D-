/**
 * vr/vrModelOptimizer.js — Step (b) VR Model & Draw-Call Optimizer
 * - Merges static non-pickable meshes of tool_workbench_vr.glb & electronics_workbench_vr.glb
 * - Instances study_table_vr.glb & metal_wood_shelf_vr.glb by zone
 * - Swaps vr_headset.glb -> vr_headset_vr.glb (kept separate & pickable)
 * - Keeps PC mode 100% untouched on sessionend
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { loadGLB, freezeStaticModel } from '../utils/modelLoader.js';
import { registerPickable } from '../controls/Interactions.js';

const vrSwappables = []; // { type, holder, pcObj, opts }

export function registerVRSwappable(type, holder, pcObj, opts = {}) {
  vrSwappables.push({ type, holder, pcObj, opts });
}

function toFloat32Attr(attr) {
  if (!attr) return null;
  if (attr.array instanceof Float32Array && !attr.normalized) return attr.clone();
  const arr = new Float32Array(attr.count * attr.itemSize);
  for (let i = 0; i < attr.count; i++) {
    arr[i * attr.itemSize] = attr.getX(i);
    if (attr.itemSize > 1) arr[i * attr.itemSize + 1] = attr.getY(i);
    if (attr.itemSize > 2) arr[i * attr.itemSize + 2] = attr.getZ(i);
  }
  return new THREE.BufferAttribute(arr, attr.itemSize);
}

function mergeByMaterial(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry) return;
    // Never merge pickable tools
    let cur = obj;
    while (cur) {
      if (cur.userData?.isPickable) return;
      cur = cur.parent;
    }
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const clean = new THREE.BufferGeometry();
    clean.setAttribute('position', toFloat32Attr(obj.geometry.getAttribute('position')));
    const norm = toFloat32Attr(obj.geometry.getAttribute('normal'));
    if (norm) clean.setAttribute('normal', norm);
    const uv = toFloat32Attr(obj.geometry.getAttribute('uv'));
    if (uv) clean.setAttribute('uv', uv);
    if (obj.geometry.index) clean.setIndex(obj.geometry.index.clone());
    clean.applyMatrix4(obj.matrixWorld);
    const nonIdx = clean.toNonIndexed();
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(nonIdx);
  });

  const mergedGroup = new THREE.Group();
  for (const [mat, geoms] of buckets.entries()) {
    const merged = mergeGeometries(geoms, false);
    if (merged) {
      const m = new THREE.Mesh(merged, mat);
      mergedGroup.add(m);
    }
  }
  return mergedGroup;
}

export function createVRModelOptimizer(scene) {
  const vrRoot = new THREE.Group();
  vrRoot.name = 'vrOptimizedModels';
  vrRoot.visible = false;
  scene.add(vrRoot);

  let built = false;
  let building = false;

  async function ensureBuilt() {
    if (built || building) return;
    building = true;
    try {
      const [studyTableVR, shelfVR, headsetVR, toolWbVR, elecWbVR] = await Promise.all([
        loadGLB('/3d-assets/study_table_vr.glb'),
        loadGLB('/3d-assets/metal_wood_shelf_vr.glb'),
        loadGLB('/3d-assets/vr_headset_vr.glb'),
        loadGLB('/3d-assets/tool_workbench_vr.glb'),
        loadGLB('/3d-assets/electronics_workbench_vr.glb'),
      ]);

      // Helper to build zone-grouped InstancedMesh from a multi-mesh GLB
      const buildInstancedByZone = (template, items, namePrefix) => {
        template.updateMatrixWorld(true);
        const parts = [];
        template.traverse((obj) => {
          if (!obj.isMesh || !obj.geometry) return;
          const g = obj.geometry.clone();
          g.applyMatrix4(obj.matrixWorld);
          parts.push({ geometry: g, material: obj.material });
        });

        const byZone = { main: [], arvr: [] };
        const wp = new THREE.Vector3();
        const wq = new THREE.Quaternion();
        const ws = new THREE.Vector3();
        for (const item of items) {
          item.holder.updateMatrixWorld(true);
          item.holder.getWorldPosition(wp);
          item.holder.getWorldQuaternion(wq);
          const scale = item.opts.scale || new THREE.Vector3(1, 1, 1);
          item.holder.getWorldScale(ws);
          ws.multiply(scale);
          const mat4 = new THREE.Matrix4().compose(wp, wq, ws);
          if (wp.x > 19.4) byZone.arvr.push(mat4);
          else byZone.main.push(mat4);
        }

        for (const [zone, matrices] of Object.entries(byZone)) {
          if (!matrices.length) continue;
          parts.forEach((p, idx) => {
            const inst = new THREE.InstancedMesh(p.geometry, p.material, matrices.length);
            inst.name = `${namePrefix}_${zone}_${idx}`;
            matrices.forEach((m, i) => inst.setMatrixAt(i, m));
            inst.instanceMatrix.needsUpdate = true;
            inst.computeBoundingSphere();
            vrRoot.add(inst);
          });
        }
      };

      const tables = vrSwappables.filter((s) => s.type === 'study_table');
      if (tables.length) buildInstancedByZone(studyTableVR, tables, 'vrTables');

      const racks = vrSwappables.filter((s) => s.type === 'rack');
      if (racks.length) buildInstancedByZone(shelfVR, racks, 'vrRacks');

      // Swap VR headsets (kept individual & pickable)
      const headsets = vrSwappables.filter((s) => s.type === 'vr_headset');
      for (const item of headsets) {
        const hs = headsetVR.clone(true);
        hs.scale.copy(item.pcObj.scale);
        hs.position.copy(item.pcObj.position);
        hs.rotation.copy(item.pcObj.rotation);
        item.holder.add(hs);
        item.vrObj = hs;
        registerPickable(hs, 'VR Headset');
        freezeStaticModel(hs);
      }

      // Swap & merge static parts of tool_workbench & electronics_workbench (keep pickable tools separate)
      const toolWbs = vrSwappables.filter((s) => s.type === 'tool_workbench');
      for (const item of toolWbs) {
        const wb = toolWbVR.clone(true);
        wb.position.copy(item.pcObj.position);
        wb.rotation.copy(item.pcObj.rotation);
        wb.scale.copy(item.pcObj.scale);
        wb.updateMatrixWorld(true);

        // Group pickable tools into whole-tool groups
        const toolMeshes = [];
        wb.traverse((obj) => {
          if (obj.isMesh && /^(tool_|rotary_tool_|multimeter_|tape_measure_|caliper_|blade_|part_[3-5]|lcd_|disc_[1-4]|label_)/i.test(obj.name)) {
            obj.geometry.computeBoundingBox();
            const c = new THREE.Vector3();
            obj.geometry.boundingBox.getCenter(c);
            toolMeshes.push({ mesh: obj, center: c });
          }
        });
        const used = new Set();
        const pickGroups = [];
        for (let i = 0; i < toolMeshes.length; i++) {
          if (used.has(i)) continue;
          used.add(i);
          const cluster = [toolMeshes[i]];
          for (let k = 0; k < cluster.length; k++) {
            for (let j = 0; j < toolMeshes.length; j++) {
              if (used.has(j)) continue;
              if (cluster[k].center.distanceTo(toolMeshes[j].center) < 0.22) {
                used.add(j);
                cluster.push(toolMeshes[j]);
              }
            }
          }
          const tg = new THREE.Group();
          cluster[0].mesh.parent.add(tg);
          let label = 'Workshop Tool';
          cluster.forEach(({ mesh }) => {
            tg.add(mesh);
            if (mesh.name.startsWith('multimeter')) label = 'Multimeter';
            else if (mesh.name.startsWith('rotary')) label = 'Rotary Tool';
            else if (mesh.name.startsWith('tape')) label = 'Tape Measure';
            else if (mesh.name.startsWith('caliper')) label = 'Caliper';
            else if (mesh.name.startsWith('blade')) label = 'Hacksaw';
          });
          registerPickable(tg, label);
          pickGroups.push(tg);
        }

        const mergedStatic = mergeByMaterial(wb);
        // Hide original unmerged static meshes, keep only pickGroups + mergedStatic
        wb.traverse((obj) => {
          if (obj.isMesh) {
            let isPick = false;
            let cur = obj;
            while (cur) {
              if (cur.userData?.isPickable) { isPick = true; break; }
              cur = cur.parent;
            }
            if (!isPick) obj.visible = false;
          }
        });
        vrRoot.add(mergedStatic);
        vrRoot.add(wb);
        item.vrObj = wb;
        freezeStaticModel(wb);
        freezeStaticModel(mergedStatic);
      }

      const elecWbs = vrSwappables.filter((s) => s.type === 'electronics_workbench');
      for (const item of elecWbs) {
        const wb = elecWbVR.clone(true);
        wb.position.copy(item.pcObj.position);
        wb.rotation.copy(item.pcObj.rotation);
        wb.scale.copy(item.pcObj.scale);
        wb.updateMatrixWorld(true);
        wb.traverse((obj) => {
          if (obj.isMesh && /^(iron_|multimeter_)/i.test(obj.name)) {
            registerPickable(obj, obj.name.startsWith('iron') ? 'Soldering Iron' : 'Multimeter');
          }
        });
        const mergedStatic = mergeByMaterial(wb);
        wb.traverse((obj) => {
          if (obj.isMesh && !obj.userData?.isPickable) obj.visible = false;
        });
        vrRoot.add(mergedStatic);
        vrRoot.add(wb);
        item.vrObj = wb;
        freezeStaticModel(wb);
        freezeStaticModel(mergedStatic);
      }

      built = true;
    } catch (err) {
      console.error('[VRModelOptimizer] Failed:', err);
    } finally {
      building = false;
    }
  }

  async function setVRMode(active) {
    if (active) await ensureBuilt();
    for (const item of vrSwappables) {
      if (item.pcObj) item.pcObj.visible = !active;
      if (item.vrObj) item.vrObj.visible = active;
    }
    vrRoot.visible = active;
  }

  return { setVRMode, ensureBuilt };
}

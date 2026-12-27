/**
 * controls/Interactions.js — Shared Sit-on-Chair & Pick-Up-Tool/VR-Headset system
 * Works seamlessly in both PC/Mobile mode (F key) and Meta Quest VR mode (Trigger).
 */
import * as THREE from 'three';

const registeredChairs = [];
const registeredPickables = [];

export function getRegisteredChairs() {
  return registeredChairs;
}

/**
 * Register a chair group so the player can sit on it in PC or VR mode.
 * @param {import('three').Object3D} obj
 * @param {number} localForwardZ - -1 if local forward is -Z (furniture.js), +1 if +Z (arvr.js)
 */
export function registerChair(obj, localForwardZ = -1) {
  obj.userData.isChair = true;
  obj.userData.localForwardZ = localForwardZ;
  registeredChairs.push(obj);
}

/**
 * Register a tool or VR headset so the player can pick it up in PC or VR mode.
 * @param {import('three').Object3D} obj
 * @param {string} label
 */
export function registerPickable(obj, label = 'Item') {
  obj.userData.isPickable = true;
  obj.userData.pickLabel = label;
  registeredPickables.push(obj);
}

function setSubtreeMatrixAuto(root, enabled) {
  root.traverse((o) => {
    o.matrixAutoUpdate = enabled;
  });
  if (enabled) root.updateMatrixWorld(true);
}

export function createInteractionSystem({ camera, controls, vrControls, promptEl }) {
  const raycaster = new THREE.Raycaster();
  const centerNDC = new THREE.Vector2(0, 0);
  const tempMat = new THREE.Matrix4();
  const worldPos = new THREE.Vector3();
  const worldQuat = new THREE.Quaternion();
  const forwardVec = new THREE.Vector3();

  // First-person hand anchor attached to camera for PC mode (visible bottom-right of view)
  const pcHandAnchor = new THREE.Group();
  pcHandAnchor.position.set(0.28, -0.20, -0.52);
  camera.add(pcHandAnchor);

  // Wrapper group that centers any object (even with baked vertex offsets) into the hand
  const handWrapper = new THREE.Group();

  let seatedChair = null;
  let preSitPos = new THREE.Vector3();
  let heldState = null; // { obj, origParent, origPos, origQuat, origScale, label }

  function findPickableAncestor(obj) {
    let cur = obj;
    while (cur) {
      if (cur.userData?.isPickable) return cur;
      cur = cur.parent;
    }
    return null;
  }

  function findChairAncestor(obj) {
    let cur = obj;
    while (cur) {
      if (cur.userData?.isChair) return cur;
      cur = cur.parent;
    }
    return null;
  }

  function getTargetFromRay(sourceCtrl = null) {
    if (sourceCtrl) {
      tempMat.identity().extractRotation(sourceCtrl.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(sourceCtrl.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMat);
    } else {
      raycaster.setFromCamera(centerNDC, camera);
    }

    // 1. Check pickables (tools & VR headsets)
    const maxPickDist = sourceCtrl ? 5.0 : 3.8;
    const pickHits = raycaster.intersectObjects(registeredPickables, true);
    if (pickHits.length > 0 && pickHits[0].distance <= maxPickDist) {
      const target = findPickableAncestor(pickHits[0].object);
      if (target) return { type: 'pickable', obj: target };
    }

    // 2. Check chairs via raycast
    const maxChairDist = sourceCtrl ? 5.0 : 3.2;
    const chairHits = raycaster.intersectObjects(registeredChairs, true);
    if (chairHits.length > 0 && chairHits[0].distance <= maxChairDist) {
      const target = findChairAncestor(chairHits[0].object);
      if (target) return { type: 'chair', obj: target };
    }

    // 3. Fallback: nearest chair within 1.8m of player
    const refPos = vrControls.isPresenting() ? vrControls.vrRig.position : camera.position;
    let nearest = null;
    let bestDist = 1.8;
    for (const ch of registeredChairs) {
      ch.getWorldPosition(worldPos);
      const d = Math.hypot(refPos.x - worldPos.x, refPos.z - worldPos.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = ch;
      }
    }
    if (nearest) return { type: 'chair', obj: nearest };
    return null;
  }

  function pickUp(obj, sourceCtrl = null) {
    if (heldState) return;
    obj.updateMatrixWorld(true);
    heldState = {
      obj,
      origParent: obj.parent,
      origPos: obj.position.clone(),
      origQuat: obj.quaternion.clone(),
      origScale: obj.scale.clone(),
      label: obj.userData.pickLabel || 'Item',
    };

    setSubtreeMatrixAuto(obj, true);

    // Reset wrapper and attach obj to compute its local bounds centered at origin
    handWrapper.position.set(0, 0, 0);
    handWrapper.rotation.set(0, 0, 0);
    handWrapper.scale.set(1, 1, 1);

    // Preserve world scale when moving out of parent
    const wScale = new THREE.Vector3();
    obj.getWorldScale(wScale);
    obj.position.set(0, 0, 0);
    obj.quaternion.identity();
    obj.scale.copy(wScale);
    handWrapper.add(obj);
    handWrapper.updateMatrixWorld(true);

    // Center obj's visual bounding box at (0, 0, 0) inside handWrapper
    const box = new THREE.Box3().setFromObject(obj);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    obj.position.sub(center);

    // Scale wrapper so the held item fits comfortably in hand (~0.28m)
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const targetSize = sourceCtrl ? 0.24 : 0.28;
    const s = maxDim > targetSize ? targetSize / maxDim : 1;
    handWrapper.scale.setScalar(s);

    if (sourceCtrl) {
      sourceCtrl.add(handWrapper);
      handWrapper.position.set(0, 0.02, -0.08);
      handWrapper.rotation.set(-0.35, 0, 0);
    } else {
      pcHandAnchor.add(handWrapper);
      handWrapper.position.set(0, 0, 0);
      handWrapper.rotation.set(0.15, -0.35, 0);
    }
  }

  function putBack() {
    if (!heldState) return;
    const { obj, origParent, origPos, origQuat, origScale } = heldState;
    if (handWrapper.parent) {
      handWrapper.parent.remove(handWrapper);
    }
    if (origParent) {
      origParent.add(obj);
    }
    obj.position.copy(origPos);
    obj.quaternion.copy(origQuat);
    obj.scale.copy(origScale);
    obj.updateMatrixWorld(true);
    setSubtreeMatrixAuto(obj, false);
    heldState = null;
  }

  function sitOn(chair) {
    chair.updateMatrixWorld(true);
    chair.getWorldPosition(worldPos);
    chair.getWorldQuaternion(worldQuat);

    const localFwd = new THREE.Vector3(0, 0, chair.userData.localForwardZ ?? -1);
    forwardVec.copy(localFwd).applyQuaternion(worldQuat);
    const yaw = Math.atan2(-forwardVec.x, -forwardVec.z);

    if (vrControls.isPresenting()) {
      preSitPos.copy(vrControls.vrRig.position);
      // Match PC mode seated eye height (1.18m above floor) regardless of standing/seated real-world pose
      const targetEyeY = 1.18;
      const rigY = targetEyeY - camera.position.y;
      vrControls.vrRig.position.set(worldPos.x, rigY, worldPos.z);
      vrControls.vrRig.rotation.y = yaw;
    } else {
      preSitPos.copy(camera.position);
      camera.position.set(worldPos.x, 1.18, worldPos.z);
      controls.setYaw(yaw);
    }
    seatedChair = chair;
  }

  function standUp() {
    if (!seatedChair) return;
    if (vrControls.isPresenting()) {
      vrControls.vrRig.position.set(preSitPos.x, 0.05, preSitPos.z);
    } else {
      camera.position.set(preSitPos.x, 1.7, preSitPos.z);
    }
    seatedChair = null;
  }

  function handleAction(sourceCtrl = null) {
    if (heldState) {
      putBack();
      return true;
    }
    if (seatedChair) {
      standUp();
      return true;
    }
    const target = getTargetFromRay(sourceCtrl);
    if (!target) return false;

    if (target.type === 'pickable') {
      pickUp(target.obj, sourceCtrl);
      return true;
    }
    if (target.type === 'chair') {
      sitOn(target.obj);
      return true;
    }
    return false;
  }

  function update(doorNear = false) {
    if (seatedChair && !vrControls.isPresenting()) {
      camera.position.y = 1.18;
    }
    if (!promptEl || doorNear) return;

    const textEl = promptEl.querySelector('.prompt-text');
    if (heldState) {
      if (textEl) textEl.innerHTML = `Press <b>F</b> to put back ${heldState.label}`;
      promptEl.classList.remove('hidden');
      return;
    }
    if (seatedChair) {
      if (textEl) textEl.innerHTML = `Press <b>F</b> or move to stand up`;
      promptEl.classList.remove('hidden');
      return;
    }
    const target = getTargetFromRay(null);
    if (target) {
      if (textEl) {
        textEl.innerHTML = target.type === 'pickable'
          ? `Press <b>F</b> to pick up ${target.obj.userData.pickLabel}`
          : `Press <b>F</b> to sit on chair`;
      }
      promptEl.classList.remove('hidden');
    } else {
      promptEl.classList.add('hidden');
    }
  }

  function sitNearestOrStand() {
    if (seatedChair) {
      standUp();
      return true;
    }
    const refPos = vrControls.isPresenting() ? vrControls.vrRig.position : camera.position;
    let nearest = null;
    let bestDist = 3.5;
    for (const ch of registeredChairs) {
      ch.getWorldPosition(worldPos);
      const d = Math.hypot(refPos.x - worldPos.x, refPos.z - worldPos.z);
      if (d < bestDist) {
        bestDist = d;
        nearest = ch;
      }
    }
    if (nearest) {
      sitOn(nearest);
      return true;
    }
    return false;
  }

  return {
    handleAction,
    sitNearestOrStand,
    standUp,
    isSeated: () => Boolean(seatedChair),
    isHolding: () => Boolean(heldState),
    update,
  };
}

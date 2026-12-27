/**
 * controls/VRControls.js — Universal Meta Quest WebXR support (Quest 1 / 2 / Pro / 3 / 3S)
 * Provides:
 *  - vrRig camera/controller rig in 'local-floor' reference space
 *  - 3D Touch controller models + laser pointers
 *  - Left thumbstick: head-relative smooth locomotion with full lab collision
 *  - Right thumbstick: comfortable 30deg snap turning
 *  - Trigger: interact with AR/VR Lab door OR floor-teleport with glowing reticle
 */
import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { resolvePlayerCollision } from './FirstPersonControls.js';
import { createVRHud } from '../vr/vrHud.js';
import { createVRMenu } from '../vr/vrMenu.js';
import { TOUR_STOPS } from '../config/tour.js';

export function setupVRControls({ renderer, scene, camera, getDoor, onSessionStart, onSessionEnd }) {
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');

  const vrRig = new THREE.Group();
  vrRig.name = 'vrRig';
  vrRig.add(camera);
  scene.add(vrRig);

  const controllerModelFactory = new XRControllerModelFactory();
  const raycaster = new THREE.Raycaster();
  const tempMatrix = new THREE.Matrix4();
  const headDir = new THREE.Vector3();
  const headWorldPos = new THREE.Vector3();
  const rightDir = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);
  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.05);
  const hitPoint = new THREE.Vector3();

  // Teleport floor reticle (glowing orange ring)
  const reticle = new THREE.Mesh(
    new THREE.RingGeometry(0.18, 0.26, 28),
    new THREE.MeshBasicMaterial({ color: 0xff7a00, side: THREE.DoubleSide })
  );
  reticle.rotation.x = -Math.PI / 2;
  reticle.position.y = 0.056;
  reticle.visible = false;
  scene.add(reticle);

  const controllers = [];
  let activeTeleportCtrl = null;
  let snapCooldown = 0;
  let xButtonWasPressed = false;
  let currentSession = null;
  let onSelectAction = null;
  let onMoveInput = null;
  let onModeSwitchRequest = null;
  let vrMode = 'standalone'; // 'standalone' | 'remote'
  let seatedOffsetY = 0; // 0 for standing, +0.45m for seated
  let remoteControlActive = false;

  const vrHud = createVRHud({ scene, camera });

  function goToStop(stop, { useFade = true } = {}) {
    if (!stop) return;
    const applyStop = () => {
      const safe = resolvePlayerCollision(vrRig.position.x, vrRig.position.z, stop.position[0], stop.position[2]);
      vrRig.position.set(safe.x, 0.05 + seatedOffsetY, safe.z);
      vrRig.rotation.y = stop.yaw || 0;
      vrHud.showStopInfo(stop);
      vrHud.playNarration(stop);
      vrMenu.setState({ activeStopId: stop.id });
    };
    if (useFade && renderer.xr.isPresenting) {
      vrHud.fadeTeleport(applyStop);
    } else {
      applyStop();
    }
  }

  const vrMenu = createVRMenu({
    onSelectStop: (stop) => goToStop(stop, { useFade: true }),
    onToggleInfo: (on) => vrHud.setInfoEnabled(on),
    onToggleAudio: (on) => vrHud.setAudioEnabled(on),
    onRecenterHeight: (seated) => {
      seatedOffsetY = seated ? 0.45 : 0;
      vrRig.position.y = 0.05 + seatedOffsetY;
      vrHud.showStatusBanner(seated ? 'Seated Mode' : 'Standing Mode', 'Height recentered.', 2200);
    },
    onSwitchMode: () => onModeSwitchRequest?.(vrMode),
    onExitVR: () => {
      vrHud.stopNarration();
      currentSession?.end();
    },
  });

  const rayGeom = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, -6),
  ]);
  const rayMat = new THREE.LineBasicMaterial({ color: 0xff7a00, transparent: true, opacity: 0.75 });

  scene.add(vrMenu.mesh); // World-anchored menu (not attached to controller)

  for (let i = 0; i < 2; i++) {
    const ctrl = renderer.xr.getController(i);
    const rayLine = new THREE.Line(rayGeom, rayMat);
    rayLine.name = 'vrRay';
    ctrl.add(rayLine);
    vrRig.add(ctrl);

    const grip = renderer.xr.getControllerGrip(i);
    grip.add(controllerModelFactory.createControllerModel(grip));
    vrRig.add(grip);

    ctrl.addEventListener('selectstart', () => {
      // 0. Check in-VR 3D menu buttons first
      tempMatrix.identity().extractRotation(ctrl.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);
      if (vrMenu.handleRaycast(raycaster)) {
        return;
      }

      // In Remote Guided mode while controller is connected, block manual teleport unless standalone
      if (vrMode === 'remote' && remoteControlActive) {
        return;
      }

      // 1. Check pickable tool / VR headset / chair sit-or-stand first
      if (onSelectAction && onSelectAction(ctrl)) {
        return;
      }

      // 2. Check if pointing at interactive AR/VR Lab door
      const door = getDoor?.();
      if (door) {
        const hits = raycaster.intersectObjects(door.doorMeshes, true);
        if (hits.length > 0 && hits[0].distance < 8.0) {
          door.toggle();
          return;
        }
      }
      activeTeleportCtrl = ctrl;
    });

    ctrl.addEventListener('selectend', () => {
      if (activeTeleportCtrl === ctrl && reticle.visible) {
        const tx = reticle.position.x;
        const tz = reticle.position.z;
        vrHud.fadeTeleport(() => {
          const safe = resolvePlayerCollision(vrRig.position.x, vrRig.position.z, tx, tz);
          vrRig.position.x = safe.x;
          vrRig.position.z = safe.z;
        });
      }
      if (activeTeleportCtrl === ctrl) {
        activeTeleportCtrl = null;
        reticle.visible = false;
      }
    });

    controllers.push(ctrl);
  }

  renderer.xr.addEventListener('sessionstart', () => {
    try {
      renderer.xr.setFoveation?.(1.0);
    } catch (_) {
      // Not all runtimes support dynamic foveation
    }
    // Move rig inside hall if starting from exterior intro
    const startX = camera.position.x;
    const startZ = camera.position.z > 14 ? 11.5 : camera.position.z;
    vrRig.position.set(startX, 0.05 + seatedOffsetY, startZ);
    camera.position.set(0, 0, 0);
    camera.rotation.set(0, 0, 0);
    vrMenu.setState({ mode: vrMode });
    vrHud.showStopInfo(TOUR_STOPS[0]);
    onSessionStart?.(vrMode);
  });

  renderer.xr.addEventListener('sessionend', () => {
    currentSession = null;
    vrHud.stopNarration();
    vrHud.setRemoteMarker(null);
    const wx = vrRig.position.x;
    const wz = vrRig.position.z;
    vrRig.position.set(0, 0, 0);
    vrRig.rotation.set(0, 0, 0);
    camera.position.set(wx, 1.7, wz);
    reticle.visible = false;
    activeTeleportCtrl = null;
    onSessionEnd?.();
  });

  async function enterVRSession(mode = 'standalone') {
    vrMode = mode;
    if (currentSession) {
      vrMenu.setState({ mode: vrMode });
      onSessionStart?.(vrMode);
      return;
    }
    if (!navigator.xr) {
      alert('WebXR is not available in this browser. Open this URL in Meta Quest Browser (or Chrome with Immersive Web Emulator).');
      return;
    }
    const supported = await navigator.xr.isSessionSupported('immersive-vr').catch(() => false);
    if (!supported) {
      alert('Immersive VR headset not detected. Open this lab in Meta Quest Browser or enable the Immersive Web Emulator extension.');
      return;
    }
    const session = await navigator.xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
    });
    currentSession = session;
    renderer.xr.setFramebufferScaleFactor?.(0.8);
    await renderer.xr.setSession(session);
  }

  async function toggleVRSession() {
    if (currentSession) {
      await currentSession.end();
      return;
    }
    await enterVRSession('standalone');
  }

  function update(dt, elapsed = 0) {
    vrHud.update(elapsed);
    if (!renderer.xr.isPresenting) return;

    const session = renderer.xr.getSession();
    if (!session) return;

    if (snapCooldown > 0) snapCooldown -= dt;

    // 1. Update teleport reticle while trigger held
    if (activeTeleportCtrl) {
      tempMatrix.identity().extractRotation(activeTeleportCtrl.matrixWorld);
      raycaster.ray.origin.setFromMatrixPosition(activeTeleportCtrl.matrixWorld);
      raycaster.ray.direction.set(0, 0, -1).applyMatrix4(tempMatrix);
      const hit = raycaster.ray.intersectPlane(floorPlane, hitPoint);
      if (hit && hit.distanceTo(vrRig.position) < 18) {
        const clamped = resolvePlayerCollision(vrRig.position.x, vrRig.position.z, hit.x, hit.z);
        reticle.position.set(clamped.x, 0.056, clamped.z);
        reticle.visible = true;
      } else {
        reticle.visible = false;
      }
    }

    // 2. Thumbstick locomotion (left) + X button menu toggle (left) + snap turn (right)
    for (const source of session.inputSources) {
      const gp = source.gamepad;
      if (!gp) continue;

      if (source.handedness === 'left' && gp.buttons && gp.buttons[4]) {
        const xPressed = Boolean(gp.buttons[4].pressed);
        if (xPressed && !xButtonWasPressed) {
          vrMenu.toggleInFrontOf(camera);
        }
        xButtonWasPressed = xPressed;
      }

      if (!gp.axes || gp.axes.length < 4) continue;

      const ax = Math.abs(gp.axes[2]) > 0.16 ? gp.axes[2] : 0;
      const ay = Math.abs(gp.axes[3]) > 0.16 ? gp.axes[3] : 0;

      if (source.handedness === 'left' && (ax !== 0 || ay !== 0)) {
        onMoveInput?.();
        camera.getWorldDirection(headDir);
        headDir.y = 0;
        if (headDir.lengthSq() > 0.0001) headDir.normalize();
        rightDir.crossVectors(headDir, upVec).normalize();

        const speed = 3.8 * dt;
        const nextX = vrRig.position.x + (headDir.x * -ay + rightDir.x * ax) * speed;
        const nextZ = vrRig.position.z + (headDir.z * -ay + rightDir.z * ax) * speed;
        const safe = resolvePlayerCollision(vrRig.position.x, vrRig.position.z, nextX, nextZ);
        vrRig.position.x = safe.x;
        vrRig.position.z = safe.z;
      } else if (source.handedness === 'right') {
        const rotateRigAroundHead = (deltaYaw) => {
          camera.getWorldPosition(headWorldPos);
          const ox = vrRig.position.x - headWorldPos.x;
          const oz = vrRig.position.z - headWorldPos.z;
          const cos = Math.cos(deltaYaw);
          const sin = Math.sin(deltaYaw);
          vrRig.position.x = headWorldPos.x + (ox * cos + oz * sin);
          vrRig.position.z = headWorldPos.z + (-ox * sin + oz * cos);
          vrRig.rotation.y += deltaYaw;
        };

        if (vrMenu.isSmoothTurn()) {
          const rawX = gp.axes[2];
          if (Math.abs(rawX) > 0.15) {
            // Smooth turn ~90 deg/sec scaled by stick amount and frame delta
            const deltaYaw = -rawX * (Math.PI / 2) * dt;
            rotateRigAroundHead(deltaYaw);
          }
        } else if (Math.abs(ax) > 0.65 && snapCooldown <= 0) {
          rotateRigAroundHead(ax > 0 ? -Math.PI / 6 : Math.PI / 6);
          snapCooldown = 0.28;
        }
      }
    }
  }

  return {
    vrRig,
    vrHud,
    vrMenu,
    enterVRSession,
    toggleVRSession,
    goToStop,
    update,
    setMode(mode) {
      vrMode = mode;
      vrMenu.setState({ mode });
    },
    getMode: () => vrMode,
    setRemoteControlActive(active) {
      remoteControlActive = active;
      vrMenu.setState({ controllerConnected: active });
    },
    setOnSelectAction: (fn) => { onSelectAction = fn; },
    setOnMoveInput: (fn) => { onMoveInput = fn; },
    setOnModeSwitchRequest: (fn) => { onModeSwitchRequest = fn; },
    isPresenting: () => renderer.xr.isPresenting,
    teleportRig(x, z, yaw = null, useFade = true) {
      const doMove = () => {
        const safe = resolvePlayerCollision(vrRig.position.x, vrRig.position.z, x, z);
        vrRig.position.set(safe.x, 0.05 + seatedOffsetY, safe.z);
        if (yaw !== null && yaw !== undefined) vrRig.rotation.y = yaw;
      };
      if (useFade && renderer.xr.isPresenting) vrHud.fadeTeleport(doMove);
      else doMove();
    },
    setRigPositionSmooth(x, z, alpha = 0.25) {
      const safe = resolvePlayerCollision(vrRig.position.x, vrRig.position.z, x, z);
      vrRig.position.x = THREE.MathUtils.lerp(vrRig.position.x, safe.x, alpha);
      vrRig.position.z = THREE.MathUtils.lerp(vrRig.position.z, safe.z, alpha);
      vrRig.position.y = 0.05 + seatedOffsetY;
    },
    moveRigByInput(fwd, strafe, dt) {
      if (!fwd && !strafe) return;
      camera.getWorldDirection(headDir);
      headDir.y = 0;
      if (headDir.lengthSq() > 0.0001) headDir.normalize();
      rightDir.crossVectors(headDir, upVec).normalize();
      const speed = 3.2 * dt;
      const nextX = vrRig.position.x + (headDir.x * fwd + rightDir.x * strafe) * speed;
      const nextZ = vrRig.position.z + (headDir.z * fwd + rightDir.z * strafe) * speed;
      const safe = resolvePlayerCollision(vrRig.position.x, vrRig.position.z, nextX, nextZ);
      vrRig.position.x = safe.x;
      vrRig.position.z = safe.z;
      vrRig.position.y = 0.05 + seatedOffsetY;
    },
  };
}

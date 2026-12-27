/**
 * main.js — Entry point: init renderer, scene, controls, UI, animation loop
 */
import * as THREE from 'three';
import { gsap } from 'gsap';
import { ZONES, BRAND_SHORT, LAB_TITLE, USE_VR_MODELS, USE_VR_CHAIRS } from './config.js';
import { detectQuality, showWebGLFallback } from './utils/performance.js';
import { preloadLabAssets } from './utils/modelLoader.js';
import { buildShell } from './scene/building.js';
import { buildCentre } from './scene/zones/centre.js';
import { buildBackWall } from './scene/zones/backwall.js';
import { buildTestingZone } from './scene/zones/testing.js';
import { buildRightWall } from './scene/zones/rightwall.js';
import { buildHardwareZone } from './scene/zones/hardware.js';
import { buildArVrLab } from './scene/zones/arvr.js';
import { getInteractiveDoor } from './scene/props/door.js';
import { FirstPersonControls } from './controls/FirstPersonControls.js';
import { setupVRControls } from './controls/VRControls.js';
import { createInteractionSystem } from './controls/Interactions.js';
import { TOUR_STOPS } from './config/tour.js';
import { startHostSession } from './firebase/sessionHost.js';
import { createVRChairInstancer } from './vr/vrChairInstancer.js';
import { createVRModelOptimizer } from './vr/vrModelOptimizer.js';
import { createVROptimizer } from './vr/vrLightAndMaterialOptimizer.js';
import { createLoader } from './ui/loader.js';
import { createMenu, createZoneCard } from './ui/menu.js';
import { createInfoPanel, findNearestHotspot } from './ui/infoPanel.js';
import { createMinimap } from './ui/minimap.js';
import { createSoundToggle } from './ui/sound.js';

const $ = (s) => document.querySelector(s);

// ══════════════════ QUALITY CHECK ══════════════════
const quality = detectQuality();
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas: $('#scene'),
    antialias: quality.antialias,
    powerPreference: 'high-performance',
  });
} catch (e) {
  showWebGLFallback();
  throw e;
}
if (!renderer.capabilities.isWebGL2 && !renderer.capabilities) {
  showWebGLFallback();
  throw new Error('WebGL not available');
}

renderer.setPixelRatio(quality.dpr);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.outputColorSpace = THREE.SRGBColorSpace;

// ══════════════════ SCENE + CAMERA ══════════════════
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, 1, 0.15, 120);
camera.position.set(0, 1.7, 32); // Start outside

// ══════════════════ LIGHTING ══════════════════
const hemiLight = new THREE.HemisphereLight(0xffffff, 0xffd9b0, 1.0);
scene.add(hemiLight);
const sun = new THREE.DirectionalLight(0xffffff, 0.8);
sun.position.set(15, 30, 25);
scene.add(sun);

// ══════════════════ BUILD WORLD ══════════════════
const loader = createLoader();
loader.update(0.1);
preloadLabAssets();

const { doors, animParts, mascot } = buildShell(scene);
loader.update(0.3);

buildCentre(scene);
loader.update(0.45);

const backWallAnim = buildBackWall(scene);
loader.update(0.6);

const testingAnim = buildTestingZone(scene);
loader.update(0.75);

const rightWallAnim = buildRightWall(scene);
loader.update(0.85);

const hardwareAnim = buildHardwareZone(scene);
loader.update(0.92);

let arvrAnim;
try {
  arvrAnim = buildArVrLab(scene);
} catch (err) {
  console.error('[AR/VR Lab] Error during build:', err);
}
loader.update(0.98);

// ══════════════════ CONTROLS (Desktop / Mobile + Meta Quest WebXR) ══════════════════
const controls = new FirstPersonControls(camera, renderer.domElement, $('#stick'));
let hostSession = null;
let remoteTargetPose = null;
let remoteMoveVec = { fwd: 0, strafe: 0 };
const remoteCodeBadge = $('#remote-code-badge');
const vrChairInstancer = createVRChairInstancer(scene);
const vrModelOptimizer = createVRModelOptimizer(scene);
const vrSceneOptimizer = createVROptimizer(scene, { keepLights: [hemiLight, sun] });

const poseWorldPos = new THREE.Vector3();
const poseWorldQuat = new THREE.Quaternion();
const poseEuler = new THREE.Euler(0, 0, 0, 'YXZ');

async function startRemoteHosting() {
  if (hostSession) return;
  try {
    hostSession = await startHostSession({
      getPose: () => {
        // Read XR/desktop camera world position & orientation without modifying it
        camera.getWorldPosition(poseWorldPos);
        camera.getWorldQuaternion(poseWorldQuat);
        poseEuler.setFromQuaternion(poseWorldQuat, 'YXZ');
        return {
          x: poseWorldPos.x,
          y: poseWorldPos.y,
          z: poseWorldPos.z,
          qx: poseWorldQuat.x,
          qy: poseWorldQuat.y,
          qz: poseWorldQuat.z,
          qw: poseWorldQuat.w,
          yaw: poseEuler.y,
        };
      },
      onControllerChange(connected, reason) {
        vrControls.setRemoteControlActive(connected);
        if (remoteCodeBadge) {
          remoteCodeBadge.textContent = connected
            ? `📡 Remote Connected (${hostSession.code})`
            : `📡 VR Code: ${hostSession.code} (Waiting...)`;
        }
        if (connected) {
          vrControls.vrHud.setInfoEnabled(false);
          vrControls.vrHud.hideInfo();
          vrControls.vrMenu.setState({ infoOn: false });
          vrControls.vrHud.showStatusBanner('Remote Connected', 'Controller is now guiding your tour.', 2500);
        } else {
          remoteTargetPose = null;
          remoteMoveVec = { fwd: 0, strafe: 0 };
          vrControls.vrHud.showStatusBanner('Remote Disconnected', reason || 'Switched to standalone VR controls.', 4000);
        }
      },
      onCommand(cmd) {
        if (cmd.type === 'stop') {
          const stop = TOUR_STOPS.find((s) => s.id === cmd.stopId);
          if (stop) {
            remoteTargetPose = null;
            remoteMoveVec = { fwd: 0, strafe: 0 };
            vrControls.goToStop(stop, { useFade: true });
            hostSession?.updateActiveStop(stop.id);
          }
        } else if (cmd.type === 'teleport') {
          remoteTargetPose = null;
          remoteMoveVec = { fwd: 0, strafe: 0 };
          vrControls.teleportRig(cmd.x, cmd.z, null, true);
        } else if (cmd.type === 'move') {
          remoteTargetPose = null;
          if (interactions.isSeated() && (Math.abs(cmd.fwd) > 0.1 || Math.abs(cmd.strafe) > 0.1)) {
            interactions.standUp();
          }
          remoteMoveVec = { fwd: cmd.fwd || 0, strafe: cmd.strafe || 0 };
        } else if (cmd.type === 'walk') {
          remoteTargetPose = { x: cmd.x, z: cmd.z };
        } else if (cmd.type === 'sit') {
          remoteMoveVec = { fwd: 0, strafe: 0 };
          interactions.sitNearestOrStand();
        } else if (cmd.type === 'marker') {
          vrControls.vrHud.setRemoteMarker(cmd.clear ? null : { x: cmd.x, z: cmd.z });
        } else if (cmd.type === 'info') {
          vrControls.vrHud.setInfoEnabled(Boolean(cmd.enabled));
          vrControls.vrMenu.setState({ infoOn: Boolean(cmd.enabled) });
        } else if (cmd.type === 'audio') {
          vrControls.vrHud.setAudioEnabled(Boolean(cmd.enabled));
          vrControls.vrMenu.setState({ audioOn: Boolean(cmd.enabled) });
        } else if (cmd.type === 'door') {
          getInteractiveDoor()?.toggle();
        }
      },
    });
    vrControls.vrMenu.setState({ mode: 'remote', pairingCode: hostSession.code, controllerConnected: false });
    if (remoteCodeBadge) {
      remoteCodeBadge.textContent = `📡 VR Code: ${hostSession.code} — Open /remote`;
      remoteCodeBadge.classList.remove('hidden');
    }
    vrControls.vrHud.showStatusBanner(`Remote Code: ${hostSession.code}`, 'Open /remote on phone/laptop & enter code.', 6000);
  } catch (err) {
    console.error('[RemoteHost] Failed to start:', err);
    vrControls.setMode('standalone');
    vrControls.vrHud.showStatusBanner('Offline / Firebase Error', 'Falling back to Standalone VR mode.', 4000);
  }
}

async function stopRemoteHosting() {
  remoteTargetPose = null;
  vrControls.setRemoteControlActive(false);
  vrControls.vrHud.setRemoteMarker(null);
  if (remoteCodeBadge) remoteCodeBadge.classList.add('hidden');
  if (hostSession) {
    await hostSession.stop();
    hostSession = null;
  }
}

const vrControls = setupVRControls({
  renderer,
  scene,
  camera,
  getDoor: getInteractiveDoor,
  onSessionStart: (mode) => {
    gsap.killTweensOf(camera.position);
    doors.forEach((d) => { d.pivot.rotation.y = d.s * -1.7; });
    $('#intro')?.classList.add('hidden');
    state = 'free';
    controls.enabled = false;
    vrSceneOptimizer.setVRMode(true);
    if (USE_VR_CHAIRS) vrChairInstancer.setVRMode(true);
    if (USE_VR_MODELS) vrModelOptimizer.setVRMode(true);
    if (mode === 'remote') startRemoteHosting();
    else stopRemoteHosting();
  },
  onSessionEnd: () => {
    vrSceneOptimizer.setVRMode(false);
    if (USE_VR_CHAIRS) vrChairInstancer.setVRMode(false);
    if (USE_VR_MODELS) vrModelOptimizer.setVRMode(false);
    stopRemoteHosting();
    if (state === 'free') controls.enabled = true;
  },
});

vrControls.setOnModeSwitchRequest((currentMode) => {
  if (currentMode === 'remote') {
    stopRemoteHosting();
    vrControls.setMode('standalone');
    vrControls.vrHud.showStatusBanner('Standalone VR', 'You now have full manual control.', 3000);
  } else {
    vrControls.setMode('remote');
    startRemoteHosting();
  }
});

const actionPromptEl = $('#action-prompt');
const interactions = createInteractionSystem({
  camera,
  controls,
  vrControls,
  promptEl: actionPromptEl,
});
vrControls.setOnSelectAction((ctrl) => interactions.handleAction(ctrl));
vrControls.setOnMoveInput(() => interactions.standUp());

$('#vrStandaloneBtn')?.addEventListener('click', () => vrControls.enterVRSession('standalone'));
$('#vrRemoteBtn')?.addEventListener('click', () => vrControls.enterVRSession('remote'));
$('#vr-toggle')?.addEventListener('click', () => vrControls.toggleVRSession());

// ══════════════════ UI ══════════════════
const zoneCard = createZoneCard();
const infoPanel = createInfoPanel();
const minimap = createMinimap(camera);

createMenu((zone) => {
  // Close all popups on teleport
  infoPanel.hide();
  zoneCard.hide();
  currentZone = null;
  $('#action-prompt')?.classList.add('hidden');

  // If teleporting to AR / VR Lab, make sure the door is open so the user sees inside
  if (zone.id === 'arvr' || zone.id === 'meeting') {
    const door = getInteractiveDoor();
    if (door && !door.isOpen) {
      door.toggle(true);
    }
  }
  // Smooth fly-to teleport (or instant rig move in VR)
  if (vrControls.isPresenting()) {
    vrControls.teleportRig(zone.stand[0], zone.stand[1], zone.yaw);
  } else {
    gsap.to(camera.position, {
      x: zone.stand[0],
      z: zone.stand[1],
      y: 1.7,
      duration: 1.2,
      ease: 'power2.inOut',
      onComplete: () => controls.setYaw(zone.yaw),
    });
  }
});

loader.update(1.0);
createSoundToggle();
loader.ready();

$('#loaderPcBtn')?.addEventListener('click', () => {
  loader.hide();
});

$('#loaderVrStandaloneBtn')?.addEventListener('click', () => {
  loader.hide();
  vrControls.enterVRSession('standalone');
});

$('#loaderVrRemoteBtn')?.addEventListener('click', () => {
  loader.hide();
  vrControls.enterVRSession('remote');
});

// ══════════════════ RESIZE ══════════════════
function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
onResize();

// ══════════════════ STATE MACHINE ══════════════════
let state = 'intro';  // intro -> opening -> walking -> free
let transTime = 0;
let currentZone = null;

function startFreeMode() {
  state = 'free';
  controls.enabled = true;
  $('#hud')?.classList.remove('hidden');
  if (quality.isMobile) {
    $('#stick')?.classList.remove('hidden');
  }
}

// ── Enter button ──
$('#enterBtn')?.addEventListener('click', () => {
  state = 'opening';
  transTime = 0;
  gsap.to($('#intro'), { opacity: 0, duration: 0.8, onComplete: () => {
    $('#intro')?.classList.add('hidden');
  }});
});

// ── Skip intro ──
$('#skipBtn')?.addEventListener('click', () => {
  doors.forEach((d) => { d.pivot.rotation.y = d.s * -1.7; });
  camera.position.set(0, 1.7, 8);
  controls.setYaw(0);
  $('#intro')?.classList.add('hidden');
  startFreeMode();
});

// ── Door interaction & Hotspot click ──
const raycaster = new THREE.Raycaster();
const mouseVec = new THREE.Vector2();

function handleInteraction(clientX, clientY) {
  if (state !== 'free') return;

  // If an info popup is currently open, clicking anywhere closes it
  if (infoPanel.isOpen()) {
    infoPanel.hide();
    return;
  }

  const door = getInteractiveDoor();
  if (door) {
    const rect = renderer.domElement.getBoundingClientRect();
    mouseVec.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    mouseVec.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(mouseVec, camera);
    const hits = raycaster.intersectObjects(door.doorMeshes, true);
    if (hits.length > 0 && hits[0].distance < 6.5) {
      door.toggle();
      return;
    }
  }

  const hotspot = findNearestHotspot(camera, 5);
  if (hotspot) {
    // Only ONE popup at a time: close zoneCard and door prompt, then open infoPanel
    zoneCard.hide();
    currentZone = null;
    $('#action-prompt')?.classList.add('hidden');
    infoPanel.show(hotspot);
  }
}

renderer.domElement.addEventListener('click', (e) => {
  handleInteraction(e.clientX, e.clientY);
});

// Key E for door, Key F for sit/pick-up, WASD stands up if seated
window.addEventListener('keydown', (e) => {
  if (state !== 'free') return;
  if (e.key === 'f' || e.key === 'F') {
    interactions.handleAction(null);
    return;
  }
  if (interactions.isSeated() && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
    interactions.standUp();
    return;
  }
  if (e.key === 'e' || e.key === 'E') {
    if (infoPanel.isOpen()) {
      infoPanel.hide();
      return;
    }
    const door = getInteractiveDoor();
    if (door && camera.position.distanceTo(door.position) < 4.0) {
      door.toggle();
    }
  }
});

// Action prompt click (for both desktop and mobile tap)
$('#action-prompt')?.addEventListener('click', () => {
  const door = getInteractiveDoor();
  if (door) door.toggle();
});

// ══════════════════ ANIMATION LOOP ══════════════════
const clock = new THREE.Clock();
let mascotHeadObj = null;
let vrFrameCount = 0;
let vrPerfAccum = 0;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  const elapsed = clock.elapsedTime;

  if (vrControls.isPresenting()) {
    vrFrameCount++;
    vrPerfAccum += dt;
    if (vrPerfAccum >= 1.0) {
      const fps = Math.round(vrFrameCount / vrPerfAccum);
      const { calls, triangles } = renderer.info.render;
      const { textures, geometries } = renderer.info.memory;
      const perfLine = `FPS:${fps} | Calls:${calls} | Tris:${Math.round(triangles / 1000)}k | Tex:${textures}`;
      console.log('[VR Perf]', { fps, calls, triangles, textures, geometries });
      if (vrControls.vrMenu.mesh.visible && vrControls.vrMenu.isDebugOn()) {
        vrControls.vrMenu.setState({ perfText: perfLine });
      }
      vrFrameCount = 0;
      vrPerfAccum = 0;
    }
  }

  // ── Animated elements ──
  // Spinning print objects
  backWallAnim.spin.forEach((o) => { o.rotation.y += dt * 1.5; });
  if (rightWallAnim?.spin) {
    rightWallAnim.spin.forEach((o) => { o.rotation.y += dt * 1.5; });
  }
  if (hardwareAnim?.spin) {
    hardwareAnim.spin.forEach((o) => { o.rotation.y += dt * 1.5; });
  }
  // Ceiling fans
  animParts.fans.forEach((f) => { f.rotation.y += dt * 5; });
  if (arvrAnim?.fans) {
    arvrAnim.fans.forEach((f) => { f.rotation.y += dt * 4.5; });
  }
  // Testing zone live bots, ball & patrolling drone
  if (testingAnim.update) {
    testingAnim.update(dt, elapsed);
  }
  // Mascot head turn (cached lookup — avoids full scene traversal every frame)
  if (!mascotHeadObj) mascotHeadObj = scene.getObjectByName('mascotHead');
  if (mascotHeadObj) {
    mascotHeadObj.rotation.y = Math.sin(elapsed * 0.8) * 0.5;
  }

  // ── State machine ──
  switch (state) {
    case 'intro':
      // Gentle camera sway
      camera.position.x = Math.sin(elapsed * 0.3) * 1.5;
      camera.position.y = 1.7 + Math.sin(elapsed * 0.5) * 0.1;
      camera.lookAt(0, 3, 15);
      break;

    case 'opening':
      transTime += dt;
      // Swing doors open
      const doorAngle = Math.min(transTime / 2.2, 1) * 1.7;
      doors.forEach((d) => { d.pivot.rotation.y = d.s * -doorAngle; });
      if (transTime > 2.2) {
        state = 'walking';
      }
      break;

    case 'walking':
      // Glide camera forward through the gate
      camera.position.z -= dt * 5;
      camera.position.x = THREE.MathUtils.lerp(camera.position.x, 0, 0.08);
      camera.lookAt(0, 2.5, camera.position.z - 10);
      if (camera.position.z < 8) {
        startFreeMode();
      }
      break;

    case 'free':
      if (vrControls.isPresenting()) {
        if (remoteMoveVec.fwd !== 0 || remoteMoveVec.strafe !== 0) {
          vrControls.moveRigByInput(remoteMoveVec.fwd, remoteMoveVec.strafe, dt);
        } else if (remoteTargetPose) {
          vrControls.setRigPositionSmooth(remoteTargetPose.x, remoteTargetPose.z, 1 - Math.exp(-10 * dt));
        }
        vrControls.update(dt, elapsed);
        break; // Skip 2D HUD, minimap, zoneCard & camera raycasts in VR
      }
      controls.update(dt);

      if (infoPanel.isOpen()) {
        // While hotspot popup is active, keep other popups suppressed
        zoneCard.hide();
        currentZone = null;
        $('#action-prompt')?.classList.add('hidden');
      } else {
        // Zone proximity check (only 1 zone card at a time)
        let nearestZone = null;
        let bestDist = Infinity;
        for (const z of ZONES) {
          const d = Math.hypot(
            camera.position.x - z.center[0],
            camera.position.z - z.center[1]
          );
          if (d < z.r && d < bestDist) {
            bestDist = d;
            nearestZone = z;
          }
        }
        if (nearestZone !== currentZone) {
          currentZone = nearestZone;
          zoneCard.show(nearestZone);
        }

        // Check interactive door proximity for prompt (only when no info popup is open)
        const door = getInteractiveDoor();
        let doorNear = false;
        if (door && actionPromptEl) {
          const dDoor = camera.position.distanceTo(door.position);
          if (dDoor < 4.0) {
            doorNear = true;
            actionPromptEl.classList.remove('hidden');
            door.updatePromptUI();
          }
        }
        interactions.update(doorNear);
      }
      // Update minimap
      minimap.update();
      break;
  }

  renderer.render(scene, camera);
});

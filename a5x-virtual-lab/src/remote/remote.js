/**
 * remote/remote.js — Full-screen live 3D POV Remote Controller
 * Reuses the exact same 3D lab scene & models, smoothly interpolates visitor pose
 * (position + head orientation), supports tap-to-mark in 3D view, joystick/WASD,
 * small minimap, "Stops" drawer, and "More" drawer.
 */
import * as THREE from 'three';
import { TOUR_STOPS } from '../config/tour.js';
import { ZONES } from '../config.js';
import { detectQuality } from '../utils/performance.js';
import { preloadLabAssets } from '../utils/modelLoader.js';
import { buildShell } from '../scene/building.js';
import { buildCentre } from '../scene/zones/centre.js';
import { buildBackWall } from '../scene/zones/backwall.js';
import { buildTestingZone } from '../scene/zones/testing.js';
import { buildRightWall } from '../scene/zones/rightwall.js';
import { buildHardwareZone } from '../scene/zones/hardware.js';
import { buildArVrLab } from '../scene/zones/arvr.js';
import { getInteractiveDoor } from '../scene/props/door.js';
import { joinControllerSession } from '../firebase/sessionController.js';

const $ = (s) => document.querySelector(s);

// ── 1. Full-screen 3D Scene (reusing exact lab builders) ──
const canvas = $('#rm-canvas');
const quality = detectQuality();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.antialias, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(quality.dpr, 1.5));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.15, 120);
camera.position.set(0, 1.7, 11.5);

scene.add(new THREE.HemisphereLight(0xffffff, 0xffd9b0, 1.0));
const sun = new THREE.DirectionalLight(0xffffff, 0.8);
sun.position.set(15, 30, 25);
scene.add(sun);

preloadLabAssets();
const { doors } = buildShell(scene);
doors.forEach((d) => { d.pivot.rotation.y = d.s * -1.7; });
buildCentre(scene);
buildBackWall(scene);
const testingAnim = buildTestingZone(scene);
buildRightWall(scene);
buildHardwareZone(scene);
buildArVrLab(scene);

// Local glowing pointer marker mirroring the VR marker
const pointerMarker = new THREE.Mesh(
  new THREE.RingGeometry(0.22, 0.34, 24),
  new THREE.MeshBasicMaterial({ color: 0xff7a00, side: THREE.DoubleSide })
);
pointerMarker.rotation.x = -Math.PI / 2;
pointerMarker.visible = false;
scene.add(pointerMarker);

function onResize() {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', onResize);
onResize();

// Target pose for smooth interpolation
const targetPos = new THREE.Vector3(0, 1.7, 11.5);
const targetQuat = new THREE.Quaternion();
let visitorYaw = 0;

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  testingAnim?.update?.(dt, clock.elapsedTime);

  // Frame-rate-independent exponential smoothing for silky 3D POV on laptop/phone
  const alpha = 1 - Math.exp(-14 * dt);
  camera.position.lerp(targetPos, alpha);
  camera.quaternion.slerp(targetQuat, alpha);

  renderer.render(scene, camera);
});

// ── 2. UI State & Pairing ──
const pairView = $('#rm-pair-view');
const hud = $('#rm-hud');
const errorEl = $('#rm-pair-error');
const mapCanvas = $('#rm-map');
const mapCtx = mapCanvas.getContext('2d');
const stopsDrawer = $('#rm-stops-drawer');
const moreDrawer = $('#rm-more-drawer');

let session = null;
let activeStopIdx = 0;
let infoOn = false;
let audioOn = true;
let smoothWalk = true;

const minX = -20.5, maxX = 34.5, minZ = -15.5, maxZ = 17.0;
const mapX = (wx) => 6 + ((wx - minX) / (maxX - minX)) * (mapCanvas.width - 12);
const mapZ = (wz) => 6 + ((maxZ - wz) / (maxZ - minZ)) * (mapCanvas.height - 12);

function drawMinimap() {
  const W = mapCanvas.width, H = mapCanvas.height;
  mapCtx.clearRect(0, 0, W, H);
  mapCtx.fillStyle = '#14223d';
  mapCtx.fillRect(mapX(-20), mapZ(-15), mapX(20) - mapX(-20), mapZ(15) - mapZ(-15));
  mapCtx.fillRect(mapX(19.8), mapZ(2.4), mapX(33.8) - mapX(19.8), mapZ(16.4) - mapZ(2.4));

  mapCtx.strokeStyle = '#ff7a00';
  mapCtx.lineWidth = 1;
  mapCtx.strokeRect(mapX(-20), mapZ(-15), mapX(20) - mapX(-20), mapZ(15) - mapZ(-15));
  mapCtx.strokeRect(mapX(19.8), mapZ(2.4), mapX(33.8) - mapX(19.8), mapZ(16.4) - mapZ(2.4));

  ZONES.forEach((z) => {
    mapCtx.fillStyle = 'rgba(255,122,0,0.28)';
    mapCtx.beginPath();
    mapCtx.arc(mapX(z.center[0]), mapZ(z.center[1]), 6, 0, Math.PI * 2);
    mapCtx.fill();
  });

  const px = mapX(targetPos.x), py = mapZ(targetPos.z);
  mapCtx.save();
  mapCtx.translate(px, py);
  mapCtx.rotate(-visitorYaw);
  mapCtx.fillStyle = '#22c55e';
  mapCtx.beginPath();
  mapCtx.moveTo(0, -6);
  mapCtx.lineTo(-4, 5);
  mapCtx.lineTo(4, 5);
  mapCtx.closePath();
  mapCtx.fill();
  mapCtx.restore();
}

function renderStops() {
  const list = $('#rm-stops');
  list.innerHTML = '';
  TOUR_STOPS.forEach((stop, idx) => {
    const btn = document.createElement('button');
    btn.className = `rm-stop-btn ${idx === activeStopIdx ? 'active' : ''}`;
    btn.textContent = `${idx + 1}. ${stop.name}`;
    btn.addEventListener('click', () => {
      selectStop(idx);
      stopsDrawer.classList.add('hidden');
    });
    list.appendChild(btn);
  });
}

function selectStop(idx) {
  activeStopIdx = (idx + TOUR_STOPS.length) % TOUR_STOPS.length;
  renderStops();
  const stop = TOUR_STOPS[activeStopIdx];
  session?.sendCommand({ type: 'stop', stopId: stop.id }, true);
}

$('#rm-pair-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  errorEl.classList.add('hidden');
  const code = $('#rm-code-input').value.trim();
  const btn = $('#rm-connect-btn');
  btn.disabled = true;
  btn.textContent = 'Connecting...';
  try {
    session = await joinControllerSession(code, {
      onPose(pose) {
        targetPos.set(pose.x, pose.y ?? 1.7, pose.z);
        if (pose.qw !== undefined) {
          targetQuat.set(pose.qx, pose.qy, pose.qz, pose.qw);
        }
        visitorYaw = pose.yaw ?? 0;
        drawMinimap();
      },
      onStopChange(stopId) {
        const idx = TOUR_STOPS.findIndex((s) => s.id === stopId);
        if (idx !== -1 && idx !== activeStopIdx) {
          activeStopIdx = idx;
          renderStops();
        }
      },
      onHostDisconnect(reason) {
        alert(reason || 'VR headset disconnected.');
        leaveToPairing();
      },
    });
    $('#rm-status-text').textContent = `Live (${session.code})`;
    pairView.classList.add('hidden');
    hud.classList.remove('hidden');
    renderStops();
    drawMinimap();
  } catch (err) {
    errorEl.textContent = err.message || 'Failed to connect.';
    errorEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Connect';
  }
});

function leaveToPairing() {
  session = null;
  hud.classList.add('hidden');
  pairView.classList.remove('hidden');
}

$('#rm-disconnect').addEventListener('click', async () => {
  await session?.disconnect();
  leaveToPairing();
});

// Drawers
$('#rm-stops-btn').addEventListener('click', () => {
  moreDrawer.classList.add('hidden');
  stopsDrawer.classList.toggle('hidden');
});
$('#rm-more-btn').addEventListener('click', () => {
  stopsDrawer.classList.add('hidden');
  moreDrawer.classList.toggle('hidden');
});

$('#rm-prev-stop').addEventListener('click', () => selectStop(activeStopIdx - 1));
$('#rm-next-stop').addEventListener('click', () => selectStop(activeStopIdx + 1));

$('#rm-sit-toggle').addEventListener('click', () => {
  session?.sendCommand({ type: 'sit' }, true);
});
$('#rm-info-toggle').addEventListener('click', (e) => {
  infoOn = !infoOn;
  e.target.classList.toggle('on', infoOn);
  e.target.textContent = `ℹ️ Info: ${infoOn ? 'ON' : 'OFF'}`;
  session?.sendCommand({ type: 'info', enabled: infoOn }, true);
});
$('#rm-audio-toggle').addEventListener('click', (e) => {
  audioOn = !audioOn;
  e.target.classList.toggle('on', audioOn);
  e.target.textContent = `🔊 Narration: ${audioOn ? 'ON' : 'OFF'}`;
  session?.sendCommand({ type: 'audio', enabled: audioOn }, true);
});
$('#rm-door-toggle').addEventListener('click', () => {
  getInteractiveDoor()?.toggle();
  session?.sendCommand({ type: 'door' }, true);
});
$('#rm-smooth-toggle').addEventListener('click', (e) => {
  smoothWalk = !smoothWalk;
  e.target.classList.toggle('on', smoothWalk);
  e.target.textContent = `🚶 Smooth Walk: ${smoothWalk ? 'ON' : 'OFF'}`;
});
$('#rm-clear-marker').addEventListener('click', () => {
  pointerMarker.visible = false;
  session?.sendCommand({ type: 'marker', clear: true }, true);
});

// ── 3. Tap/Click 3D View to Place Glowing Pointer Marker in VR ──
const raycaster = new THREE.Raycaster();
const tapVec = new THREE.Vector2();
canvas.addEventListener('click', (e) => {
  if (!session) return;
  const rect = canvas.getBoundingClientRect();
  tapVec.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  tapVec.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(tapVec, camera);
  const hits = raycaster.intersectObjects(scene.children, true);
  if (hits.length > 0) {
    const p = hits[0].point;
    pointerMarker.position.set(p.x, Math.max(0.06, p.y + 0.02), p.z);
    pointerMarker.visible = true;
    session.sendCommand({ type: 'marker', x: p.x, z: p.z }, true);
  }
});

// ── 4. Touch Joystick + Laptop WASD/Arrows ──
const stick = $('#rm-stick');
const knob = $('#rm-knob');
const keys = {};
let joyVec = { x: 0, y: 0 };

window.addEventListener('keydown', (e) => { keys[e.code] = true; });
window.addEventListener('keyup', (e) => { keys[e.code] = false; });

let activeTouch = null;
stick.addEventListener('pointerdown', (e) => {
  activeTouch = e.pointerId;
  stick.setPointerCapture(e.pointerId);
});
stick.addEventListener('pointermove', (e) => {
  if (activeTouch !== e.pointerId) return;
  const rect = stick.getBoundingClientRect();
  const maxR = rect.width / 2 - 18;
  let dx = (e.clientX - (rect.left + rect.width / 2)) / maxR;
  let dy = (e.clientY - (rect.top + rect.height / 2)) / maxR;
  const len = Math.min(1, Math.hypot(dx, dy));
  if (len > 0.05) {
    const a = Math.atan2(dy, dx);
    dx = Math.cos(a) * len;
    dy = Math.sin(a) * len;
  } else {
    dx = 0; dy = 0;
  }
  joyVec = { x: dx, y: dy };
  knob.style.transform = `translate(calc(-50% + ${dx * maxR}px), calc(-50% + ${dy * maxR}px))`;
});
const resetStick = () => {
  activeTouch = null;
  joyVec = { x: 0, y: 0 };
  knob.style.transform = 'translate(-50%, -50%)';
};
stick.addEventListener('pointerup', resetStick);
stick.addEventListener('pointercancel', resetStick);

let lastStepAt = 0;
let wasMoving = false;
setInterval(() => {
  if (!session) return;
  const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - joyVec.y;
  const strafe = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + joyVec.x;
  const moving = Math.abs(fwd) >= 0.12 || Math.abs(strafe) >= 0.12;

  if (smoothWalk) {
    if (moving) {
      wasMoving = true;
      session.sendCommand({
        type: 'move',
        fwd: Math.max(-1, Math.min(1, fwd)),
        strafe: Math.max(-1, Math.min(1, strafe)),
      });
    } else if (wasMoving) {
      wasMoving = false;
      session.sendCommand({ type: 'move', fwd: 0, strafe: 0 }, true);
    }
    return;
  }

  if (!moving) return;
  const sinY = Math.sin(visitorYaw);
  const cosY = Math.cos(visitorYaw);
  const dirX = -sinY * fwd + cosY * strafe;
  const dirZ = -cosY * fwd - sinY * strafe;
  const now = Date.now();
  if (now - lastStepAt > 450) {
    lastStepAt = now;
    session.sendCommand({
      type: 'teleport',
      x: targetPos.x + dirX * 1.6,
      z: targetPos.z + dirZ * 1.6,
    }, true);
  }
}, 66);

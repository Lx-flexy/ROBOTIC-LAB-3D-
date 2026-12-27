/**
 * remote/remote.js — /remote controller page logic (pairing, stops, map, joystick/WASD, toggles)
 */
import { TOUR_STOPS } from '../config/tour.js';
import { ZONES } from '../config.js';
import { joinControllerSession } from '../firebase/sessionController.js';

const $ = (s) => document.querySelector(s);

const pairView = $('#rm-pair-view');
const controlView = $('#rm-control-view');
const statusEl = $('#rm-status');
const disconnectBtn = $('#rm-disconnect');
const errorEl = $('#rm-pair-error');
const mapCanvas = $('#rm-map');
const mapCtx = mapCanvas.getContext('2d');

let session = null;
let activeStopIdx = 0;
let infoOn = true;
let audioOn = true;
let smoothWalk = false;
let tapMode = 'mark'; // 'mark' | 'teleport'
let visitorPose = { x: 0, z: 11.5, yaw: 0 };
let markerPos = null;

// World-to-map transform (Main Hall + AR/VR Lab)
const minX = -20.5, maxX = 34.5, minZ = -15.5, maxZ = 17.0;
const mapX = (wx) => 12 + ((wx - minX) / (maxX - minX)) * (mapCanvas.width - 24);
const mapZ = (wz) => 12 + ((maxZ - wz) / (maxZ - minZ)) * (mapCanvas.height - 24);
const worldX = (cx) => minX + ((cx - 12) / (mapCanvas.width - 24)) * (maxX - minX);
const worldZ = (cy) => maxZ - ((cy - 12) / (mapCanvas.height - 24)) * (maxZ - minZ);

function drawMap() {
  const W = mapCanvas.width, H = mapCanvas.height;
  mapCtx.clearRect(0, 0, W, H);

  // Main Hall
  const hX1 = mapX(-20), hX2 = mapX(20);
  const hZ1 = mapZ(15), hZ2 = mapZ(-15);
  mapCtx.fillStyle = '#182b4d';
  mapCtx.fillRect(hX1, hZ2, hX2 - hX1, hZ1 - hZ2);
  mapCtx.strokeStyle = '#ff7a00';
  mapCtx.lineWidth = 2;
  mapCtx.strokeRect(hX1, hZ2, hX2 - hX1, hZ1 - hZ2);

  // AR/VR Lab
  const arX1 = mapX(19.8), arX2 = mapX(33.8);
  const arZ1 = mapZ(16.4), arZ2 = mapZ(2.4);
  mapCtx.fillStyle = '#14223d';
  mapCtx.fillRect(arX1, arZ2, arX2 - arX1, arZ1 - arZ2);
  mapCtx.strokeRect(arX1, arZ2, arX2 - arX1, arZ1 - arZ2);

  // Central tables
  mapCtx.fillStyle = '#d4a373';
  const box = (x1, x2, z1, z2) => {
    mapCtx.fillRect(mapX(x1), mapZ(z2), mapX(x2) - mapX(x1), mapZ(z1) - mapZ(z2));
  };
  box(-8.04, -4.96, -3.28, 7.28);
  box(4.96, 8.04, -3.28, 7.28);

  // Zone circles & labels
  ZONES.forEach((z) => {
    mapCtx.fillStyle = 'rgba(255, 122, 0, 0.22)';
    mapCtx.beginPath();
    mapCtx.arc(mapX(z.center[0]), mapZ(z.center[1]), 18, 0, Math.PI * 2);
    mapCtx.fill();
    mapCtx.fillStyle = '#e2e8f0';
    mapCtx.font = 'bold 10px Segoe UI, sans-serif';
    mapCtx.textAlign = 'center';
    mapCtx.fillText(z.title.split(' ')[0], mapX(z.center[0]), mapZ(z.center[1]) + 3);
  });

  // Pointer marker
  if (markerPos) {
    const mx = mapX(markerPos.x), my = mapZ(markerPos.z);
    mapCtx.strokeStyle = '#ff7a00';
    mapCtx.lineWidth = 3;
    mapCtx.beginPath();
    mapCtx.arc(mx, my, 10, 0, Math.PI * 2);
    mapCtx.stroke();
  }

  // Visitor position & facing arrow
  const px = mapX(visitorPose.x), py = mapZ(visitorPose.z);
  mapCtx.save();
  mapCtx.translate(px, py);
  mapCtx.rotate(-visitorPose.yaw);
  mapCtx.fillStyle = '#22c55e';
  mapCtx.beginPath();
  mapCtx.moveTo(0, -11);
  mapCtx.lineTo(-7, 8);
  mapCtx.lineTo(7, 8);
  mapCtx.closePath();
  mapCtx.fill();
  mapCtx.restore();
}

function renderStops() {
  const container = $('#rm-stops');
  container.innerHTML = '';
  TOUR_STOPS.forEach((stop, idx) => {
    const btn = document.createElement('button');
    btn.className = `rm-stop-btn ${idx === activeStopIdx ? 'active' : ''}`;
    btn.textContent = `${idx + 1}. ${stop.name}`;
    btn.addEventListener('click', () => selectStop(idx));
    container.appendChild(btn);
  });
}

function selectStop(idx) {
  activeStopIdx = (idx + TOUR_STOPS.length) % TOUR_STOPS.length;
  renderStops();
  const stop = TOUR_STOPS[activeStopIdx];
  session?.sendCommand({ type: 'stop', stopId: stop.id }, true);
}

// Pairing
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
        visitorPose = pose;
        drawMap();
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
    statusEl.textContent = `Connected (${session.code})`;
    statusEl.className = 'rm-status connected';
    disconnectBtn.classList.remove('hidden');
    pairView.classList.add('hidden');
    controlView.classList.remove('hidden');
    renderStops();
    drawMap();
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
  statusEl.textContent = 'Disconnected';
  statusEl.className = 'rm-status disconnected';
  disconnectBtn.classList.add('hidden');
  controlView.classList.add('hidden');
  pairView.classList.remove('hidden');
}

disconnectBtn.addEventListener('click', async () => {
  await session?.disconnect();
  leaveToPairing();
});

// Tour Navigation
$('#rm-prev-stop').addEventListener('click', () => selectStop(activeStopIdx - 1));
$('#rm-next-stop').addEventListener('click', () => selectStop(activeStopIdx + 1));

// Toggles
$('#rm-info-toggle').addEventListener('click', (e) => {
  infoOn = !infoOn;
  e.target.classList.toggle('on', infoOn);
  e.target.textContent = `ℹ️ Info Panel: ${infoOn ? 'ON' : 'OFF'}`;
  session?.sendCommand({ type: 'info', enabled: infoOn }, true);
});

$('#rm-audio-toggle').addEventListener('click', (e) => {
  audioOn = !audioOn;
  e.target.classList.toggle('on', audioOn);
  e.target.textContent = `🔊 Narration: ${audioOn ? 'ON' : 'OFF'}`;
  session?.sendCommand({ type: 'audio', enabled: audioOn }, true);
});

$('#rm-smooth-toggle').addEventListener('click', (e) => {
  smoothWalk = !smoothWalk;
  e.target.classList.toggle('on', smoothWalk);
  e.target.textContent = `🚶 Smooth Walk: ${smoothWalk ? 'ON' : 'OFF'}`;
});

$('#rm-door-toggle').addEventListener('click', () => {
  session?.sendCommand({ type: 'door' }, true);
});

// Map Tap (Pointer Marker or Teleport)
$('#rm-tap-mark').addEventListener('click', () => {
  tapMode = 'mark';
  $('#rm-tap-mark').classList.add('active');
  $('#rm-tap-tp').classList.remove('active');
});
$('#rm-tap-tp').addEventListener('click', () => {
  tapMode = 'teleport';
  $('#rm-tap-tp').classList.add('active');
  $('#rm-tap-mark').classList.remove('active');
});
$('#rm-clear-marker').addEventListener('click', () => {
  markerPos = null;
  drawMap();
  session?.sendCommand({ type: 'marker', clear: true }, true);
});

mapCanvas.addEventListener('click', (e) => {
  if (!session) return;
  const rect = mapCanvas.getBoundingClientRect();
  const cx = ((e.clientX - rect.left) / rect.width) * mapCanvas.width;
  const cy = ((e.clientY - rect.top) / rect.height) * mapCanvas.height;
  const wx = Math.max(-19.4, Math.min(33.4, worldX(cx)));
  const wz = Math.max(-14.4, Math.min(16.0, worldZ(cy)));
  if (tapMode === 'mark') {
    markerPos = { x: wx, z: wz };
    drawMap();
    session.sendCommand({ type: 'marker', x: wx, z: wz }, true);
  } else {
    session.sendCommand({ type: 'teleport', x: wx, z: wz }, true);
  }
});

// Free Movement: Touch Joystick + Laptop WASD/Arrows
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

// 10 Hz movement loop (sends smoothWalk or fade-teleport step when input active)
let lastStepAt = 0;
setInterval(() => {
  if (!session) return;
  const fwd = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) - joyVec.y;
  const strafe = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + joyVec.x;
  if (Math.abs(fwd) < 0.12 && Math.abs(strafe) < 0.12) return;

  const sinY = Math.sin(visitorPose.yaw);
  const cosY = Math.cos(visitorPose.yaw);
  const dirX = -sinY * fwd + cosY * strafe;
  const dirZ = -cosY * fwd - sinY * strafe;

  if (smoothWalk) {
    session.sendCommand({
      type: 'walk',
      x: visitorPose.x + dirX * 0.35,
      z: visitorPose.z + dirZ * 0.35,
    });
  } else {
    const now = Date.now();
    if (now - lastStepAt > 450) {
      lastStepAt = now;
      session.sendCommand({
        type: 'teleport',
        x: visitorPose.x + dirX * 1.6,
        z: visitorPose.z + dirZ * 1.6,
      }, true);
    }
  }
}, 100);

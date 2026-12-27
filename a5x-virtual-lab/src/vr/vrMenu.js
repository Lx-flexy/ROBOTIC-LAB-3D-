/**
 * vr/vrMenu.js — Interactive 3D Wrist/Hand Menu for Meta Quest VR
 * Features: Tour Stops, Info On/Off, Audio On/Off, Seated/Standing Height,
 *           Switch to Remote / Leave Remote, Pairing Code Display, Exit VR.
 */
import * as THREE from 'three';
import { TOUR_STOPS } from '../config/tour.js';

export function createVRMenu({ onSelectStop, onToggleInfo, onToggleAudio, onRecenterHeight, onSwitchMode, onExitVR }) {
  const W = 640;
  const H = 640;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;

  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(0.8, 0.8),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
  );
  mesh.name = 'vrMenuPanel';
  mesh.visible = false; // Hidden by default

  const buttons = [];
  let state = {
    infoOn: true,
    audioOn: true,
    seated: false,
    smoothTurn: true,
    showPerf: false,
    mode: 'standalone', // 'standalone' | 'remote'
    pairingCode: '',
    controllerConnected: false,
    activeStopId: 'entrance',
    perfText: 'FPS: -- | Calls: -- | Tris: -- | Tex: --',
  };

  function redraw() {
    buttons.length = 0;
    ctx.clearRect(0, 0, W, H);

    // Panel background
    ctx.fillStyle = 'rgba(15, 28, 54, 0.94)';
    ctx.beginPath();
    ctx.roundRect(8, 8, W - 16, H - 16, 26);
    ctx.fill();
    ctx.strokeStyle = '#ff7a00';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Header
    ctx.fillStyle = '#ff7a00';
    ctx.font = 'bold 26px Segoe UI, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('A5X VR MENU', 28, 42);

    if (state.mode === 'remote' && state.pairingCode) {
      ctx.fillStyle = state.controllerConnected ? '#22c55e' : '#facc15';
      ctx.font = 'bold 22px monospace';
      ctx.textAlign = 'right';
      const label = state.controllerConnected
        ? `REMOTE LINKED (${state.pairingCode})`
        : `CODE: ${state.pairingCode}`;
      ctx.fillText(label, W - 28, 42);
    } else {
      ctx.fillStyle = '#94a3b8';
      ctx.font = 'bold 18px Segoe UI, sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('STANDALONE', W - 28, 42);
    }

    const addBtn = (x, y, w, h, label, bg, action) => {
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 12);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 20px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + w / 2, y + h / 2);
      buttons.push({ x, y, w, h, action });
    };

    // Tour Stops Grid (2 columns)
    ctx.fillStyle = '#cbd5e1';
    ctx.font = 'bold 18px Segoe UI, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('TOUR STOPS', 28, 84);

    const cols = 2;
    const bw = 282;
    const bh = 52;
    const gapX = 20;
    const gapY = 12;
    TOUR_STOPS.forEach((stop, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const bx = 28 + col * (bw + gapX);
      const by = 104 + row * (bh + gapY);
      const isActive = stop.id === state.activeStopId;
      addBtn(
        bx,
        by,
        bw,
        bh,
        stop.name.slice(0, 20),
        isActive ? '#ff7a00' : '#1e3a6e',
        () => {
          state.activeStopId = stop.id;
          mesh.visible = false; // Auto-close after selecting a tour stop
          redraw();
          onSelectStop?.(stop);
        }
      );
    });

    // Bottom Controls Row 1: Info, Audio, Height, Turn
    const row1Y = 440;
    addBtn(28, row1Y, 136, 54, `Info: ${state.infoOn ? 'ON' : 'OFF'}`, state.infoOn ? '#0284c7' : '#334155', () => {
      state.infoOn = !state.infoOn;
      redraw();
      onToggleInfo?.(state.infoOn);
    });
    addBtn(176, row1Y, 136, 54, `Audio: ${state.audioOn ? 'ON' : 'OFF'}`, state.audioOn ? '#0284c7' : '#334155', () => {
      state.audioOn = !state.audioOn;
      redraw();
      onToggleAudio?.(state.audioOn);
    });
    addBtn(324, row1Y, 136, 54, state.seated ? 'Height: Seat' : 'Height: Stand', '#475569', () => {
      state.seated = !state.seated;
      redraw();
      onRecenterHeight?.(state.seated);
    });
    addBtn(472, row1Y, 140, 54, `Turn: ${state.smoothTurn ? 'Smooth' : 'Snap'}`, '#475569', () => {
      state.smoothTurn = !state.smoothTurn;
      redraw();
    });

    // Bottom Controls Row 2: Switch Remote / Standalone + Debug Toggle + Exit VR
    const row2Y = 510;
    const modeLabel = state.mode === 'remote' ? 'Leave Remote' : 'Switch to Remote';
    addBtn(28, row2Y, 240, 56, modeLabel, state.mode === 'remote' ? '#b45309' : '#0f766e', () => {
      onSwitchMode?.();
    });
    addBtn(282, row2Y, 160, 56, `Debug: ${state.showPerf ? 'ON' : 'OFF'}`, state.showPerf ? '#0284c7' : '#334155', () => {
      state.showPerf = !state.showPerf;
      redraw();
    });
    addBtn(456, row2Y, 156, 56, 'Exit VR', '#dc2626', () => {
      onExitVR?.();
    });

    if (state.showPerf) {
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 16px monospace';
      ctx.textAlign = 'center';
      ctx.fillText(state.perfText, W / 2, 598);
    }

    tex.needsUpdate = true;
  }

  redraw();

  function handleRaycast(raycaster) {
    if (!mesh.visible) return false;
    const hits = raycaster.intersectObject(mesh, false);
    if (!hits.length || !hits[0].uv) return false;
    const px = hits[0].uv.x * W;
    const py = (1 - hits[0].uv.y) * H;
    for (const btn of buttons) {
      if (px >= btn.x && px <= btn.x + btn.w && py >= btn.y && py <= btn.y + btn.h) {
        btn.action();
        return true;
      }
    }
    return true; // consumed ray on menu background
  }

  const headPos = new THREE.Vector3();
  const headDir = new THREE.Vector3();

  function openInFrontOf(camera) {
    camera.getWorldPosition(headPos);
    camera.getWorldDirection(headDir);
    headDir.y = 0;
    if (headDir.lengthSq() < 0.0001) headDir.set(0, 0, -1);
    headDir.normalize();

    // Place 1.5m in front of user, slightly below eye level, upright facing user
    mesh.position.set(
      headPos.x + headDir.x * 1.5,
      headPos.y - 0.16,
      headPos.z + headDir.z * 1.5
    );
    mesh.rotation.set(0, Math.atan2(-headDir.x, -headDir.z), 0);
    mesh.visible = true;
  }

  return {
    mesh,
    handleRaycast,
    setState(partial) {
      Object.assign(state, partial);
      redraw();
    },
    toggleInFrontOf(camera) {
      if (mesh.visible) mesh.visible = false;
      else openInFrontOf(camera);
    },
    isDebugOn: () => state.showPerf,
    isSmoothTurn: () => state.smoothTurn,
  };
}

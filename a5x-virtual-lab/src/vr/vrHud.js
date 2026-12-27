/**
 * vr/vrHud.js — In-VR Info Card, Narration Audio, Fade Teleport, Pointer Marker & Pairing Badge
 */
import * as THREE from 'three';

export function createVRHud({ scene, camera }) {
  // 1. Fade-to-black sphere attached to camera for comfortable VR teleportation
  const fadeMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0,
    depthTest: false,
    depthWrite: false,
    side: THREE.BackSide,
  });
  const fadeSphere = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), fadeMat);
  fadeSphere.renderOrder = 999;
  fadeSphere.visible = false;
  camera.add(fadeSphere);

  let fading = false;
  function fadeTeleport(onMidpoint) {
    if (fading) {
      onMidpoint?.();
      return;
    }
    fading = true;
    fadeSphere.visible = true;
    const start = performance.now();
    const halfDur = 140;
    function step(now) {
      const t = now - start;
      if (t < halfDur) {
        fadeMat.opacity = t / halfDur;
        requestAnimationFrame(step);
      } else if (t < halfDur * 2) {
        if (fadeMat.opacity !== 1) {
          fadeMat.opacity = 1;
          onMidpoint?.();
        }
        fadeMat.opacity = 1 - (t - halfDur) / halfDur;
        requestAnimationFrame(step);
      } else {
        fadeMat.opacity = 0;
        fadeSphere.visible = false;
        fading = false;
      }
    }
    requestAnimationFrame(step);
  }

  // 2. Floating 3D Info Card (attached slightly below-front in camera/rig space or world)
  const infoCanvas = document.createElement('canvas');
  infoCanvas.width = 768;
  infoCanvas.height = 256;
  const infoCtx = infoCanvas.getContext('2d');
  const infoTex = new THREE.CanvasTexture(infoCanvas);
  const infoCard = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 0.38),
    new THREE.MeshBasicMaterial({ map: infoTex, transparent: true, depthWrite: false })
  );
  infoCard.position.set(0, -0.32, -1.35);
  infoCard.renderOrder = 50;
  infoCard.visible = false;
  camera.add(infoCard);

  let infoEnabled = true;
  let lastStop = null;

  function drawInfoCard(title, body, badge = '') {
    const g = infoCtx;
    const W = 768, H = 256;
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(20, 40, 75, 0.92)';
    g.beginPath();
    g.roundRect(8, 8, W - 16, H - 16, 22);
    g.fill();
    g.strokeStyle = '#ff7a00';
    g.lineWidth = 4;
    g.stroke();

    g.fillStyle = '#ff7a00';
    g.font = 'bold 30px Segoe UI, sans-serif';
    g.textBaseline = 'top';
    g.fillText(title, 30, 26);

    if (badge) {
      g.fillStyle = '#ffffff';
      g.font = 'bold 24px monospace';
      g.textAlign = 'right';
      g.fillText(badge, W - 30, 28);
      g.textAlign = 'left';
    }

    g.fillStyle = '#f8fafc';
    g.font = '22px Segoe UI, sans-serif';
    const words = (body || '').split(' ');
    let line = '';
    let y = 76;
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (g.measureText(test).width > W - 64) {
        g.fillText(line, 30, y);
        line = w;
        y += 30;
        if (y > H - 40) break;
      } else {
        line = test;
      }
    }
    if (line && y <= H - 40) g.fillText(line, 30, y);
    infoTex.needsUpdate = true;
  }

  function showStopInfo(stop, badge = '') {
    lastStop = stop;
    if (!infoEnabled || !stop) {
      infoCard.visible = false;
      return;
    }
    drawInfoCard(stop.name, stop.infoText, badge);
    infoCard.visible = true;
  }

  function hideInfo() {
    infoCard.visible = false;
  }

  function showStatusBanner(title, msg, durationMs = 4500) {
    drawInfoCard(title, msg);
    infoCard.visible = true;
    if (durationMs > 0) {
      setTimeout(() => {
        if (lastStop && infoEnabled) showStopInfo(lastStop);
        else infoCard.visible = false;
      }, durationMs);
    }
  }

  // 3. Narration Audio (plays recorded MP3 if present; if missing, shows text card only)
  let audioEnabled = true;
  let currentAudio = null;

  function stopNarration() {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio = null;
    }
  }

  function playNarration(stop) {
    stopNarration();
    if (!audioEnabled || !stop || !stop.audioFile) return;
    const audio = new Audio(stop.audioFile);
    audio.volume = 0.75;
    audio.play().catch(() => {
      // Recorded audio file missing or blocked — keep text info card visible without Web Speech
    });
    currentAudio = audio;
  }

  // 4. Remote Pointer Marker (glowing orange ring + beam in 3D space)
  const pointerGroup = new THREE.Group();
  const pointerRing = new THREE.Mesh(
    new THREE.RingGeometry(0.22, 0.34, 28),
    new THREE.MeshBasicMaterial({ color: 0xff7a00, side: THREE.DoubleSide })
  );
  pointerRing.rotation.x = -Math.PI / 2;
  const pointerBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.08, 2.2, 12),
    new THREE.MeshBasicMaterial({ color: 0xff7a00, transparent: true, opacity: 0.45 })
  );
  pointerBeam.position.y = 1.1;
  pointerGroup.add(pointerRing, pointerBeam);
  pointerGroup.visible = false;
  scene.add(pointerGroup);

  function setRemoteMarker(pos) {
    if (!pos) {
      pointerGroup.visible = false;
      return;
    }
    pointerGroup.position.set(pos.x, 0.06, pos.z);
    pointerGroup.visible = true;
  }

  return {
    fadeTeleport,
    showStopInfo,
    hideInfo,
    showStatusBanner,
    playNarration,
    stopNarration,
    setRemoteMarker,
    setInfoEnabled(val) {
      infoEnabled = val;
      if (!val) infoCard.visible = false;
      else if (lastStop) showStopInfo(lastStop);
    },
    isInfoEnabled: () => infoEnabled,
    setAudioEnabled(val) {
      audioEnabled = val;
      if (!val) stopNarration();
    },
    isAudioEnabled: () => audioEnabled,
    update(elapsed) {
      if (pointerGroup.visible) {
        const s = 1 + Math.sin(elapsed * 5) * 0.14;
        pointerRing.scale.setScalar(s);
      }
    },
  };
}

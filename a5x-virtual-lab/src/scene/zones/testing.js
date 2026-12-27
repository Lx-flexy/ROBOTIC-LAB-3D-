/**
 * zones/testing.js — Testing Zone on left wall (x ≈ -19.74)
 * Robo Race, Robo Soccer, Line Following, Obstacle Test arenas
 *
 * FIXES (v3):
 *  • Drone moved to z=+8, y=2.2 (over shelves, away from mural/logo)
 *  • Tagline "Build / Test / Compete / Innovate" on a dedicated SIDE panel
 *    at z=12 (front section of left wall — no mascot overlap)
 *  • Pill labels enlarged to 36px bold for readability
 *  • Lonely dot removed
 */
import * as THREE from 'three';
import { box, cyl, put } from '../../utils/geometry.js';
import { M, Bm, C, canvasTex, stripeTexture } from '../../utils/materials.js';
import { createSign, createRack, createPlant } from '../props/furniture.js';
import { createTestingZoneMural } from '../props/wallmurals.js';
import { createDrone, createCar } from '../props/equipment.js';

export function buildTestingZone(scene) {
  const anim  = { bob: [], ball: null };
  const LW    = -19.76;          // left wall x
  const RY    = Math.PI / 2;
  const X     = -15.5;           // centre of arena floor

  // ━━━━━━━ WALL MURAL (full-wall painted look) ━━━━━━━
  createTestingZoneMural(scene);

  // ━━━━━━━ TAGLINE — painted on side wall section z≈12 ━━━━━━━
  // Uses a transparent canvas so it looks hand-painted on the wall
  {
    const W = 512, H = 640;
    const tTex = canvasTex(W, H, (g) => {
      g.clearRect(0, 0, W, H);
      // Stacked bold text
      const lines = ['Build', 'Test', 'Compete', 'Innovate'];
      const fSize = 88;
      g.font      = `900 ${fSize}px 'Segoe UI', sans-serif`;
      g.fillStyle = '#14284b';
      g.textAlign = 'left';
      g.textBaseline = 'top';
      lines.forEach((ln, i) => {
        g.fillText(ln, 20, 20 + i * (fSize + 20));
      });
      // Orange brushstroke underline
      g.strokeStyle = '#ff7a00';
      g.lineWidth   = 14;
      g.lineCap     = 'round';
      g.beginPath();
      g.moveTo(14, H - 28);
      g.quadraticCurveTo(W * 0.5, H - 10, W - 14, H - 36);
      g.stroke();
    });
    const tMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 3.2),
      new THREE.MeshBasicMaterial({ map: tTex, transparent: true, depthWrite: false })
    );
    tMesh.position.set(LW, 2.8, 12);
    tMesh.rotation.y = RY;
    scene.add(tMesh);
  }

  // ━━━━━━━ HAZARD BORDER (yellow/black) ━━━━━━━
  const hz = (w, d, x, z) => {
    const t = stripeTexture(Math.max(w, d));
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.1, d),
      new THREE.MeshBasicMaterial({ map: t }));
    m.position.set(x, 0.06, z);
    scene.add(m);
  };
  hz(7.6, 0.3, X, -8.2);
  hz(7.6, 0.3, X, 12.2);
  hz(0.3, 20.7, -19.2, 2);
  hz(0.3, 20.7, -11.8, 2);

  // ━━━━━━━ ROBO SOCCER FIELD ━━━━━━━
  const flat = (w, d, col, x, z) =>
    box(scene, w, 0.04, d, M(col, { roughness: 0.9 }), x, 0.05, z);

  flat(7, 4.6, C.green, X, -5.6);
  box(scene, 0.05, 0.02, 4.6, M(C.white), X, 0.08, -5.6);
  const cc = new THREE.Mesh(
    new THREE.TorusGeometry(0.7, 0.03, 6, 32), M(C.white)
  );
  cc.rotation.x = Math.PI / 2;
  cc.position.set(X, 0.08, -5.6);
  scene.add(cc);
  [X - 3, X + 3].forEach(px => {
    box(scene, 0.04, 0.02, 2.5, M(C.white), px, 0.08, -5.6);
    box(scene, 0.6, 0.02, 0.04, M(C.white), px + (px < X ? 0.3 : -0.3), 0.08, -5.6 - 1.25);
    box(scene, 0.6, 0.02, 0.04, M(C.white), px + (px < X ? 0.3 : -0.3), 0.08, -5.6 + 1.25);
  });
  [-19, -12].forEach(gx => {
    box(scene, 0.06, 0.8, 1.7, M(C.white), gx, 0.4, -5.6);
    box(scene, 0.4, 0.06, 1.7, M(C.white), gx + (gx < X ? 0.2 : -0.2), 0.8, -5.6);
    box(scene, 0.3, 0.75, 1.6, M(C.white, { transparent: true, opacity: 0.15, wireframe: true }),
      gx + (gx < X ? 0.15 : -0.15), 0.4, -5.6);
  });
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 14, 10), M(C.white)
  );
  ball.position.set(X, 0.21, -5.6);
  scene.add(ball);
  anim.ball = ball;

  // Helper to build a compact arena bot (wheels, chassis, bumper/sensor)
  const makeArenaBot = (color, opts = {}) => {
    const bot = new THREE.Group();
    // Chassis
    box(bot, 0.34, 0.12, 0.42, M(color, { roughness: 0.4, metalness: 0.2 }), 0, 0.10, 0);
    // Top deck / battery
    box(bot, 0.24, 0.05, 0.26, M(0x18181c, { roughness: 0.5 }), 0, 0.18, -0.02);
    // 4 wheels
    [[-0.19, -0.14], [0.19, -0.14], [-0.19, 0.14], [0.19, 0.14]].forEach(([wx, wz]) => {
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.05, 10), M(0x111115));
      w.rotation.z = Math.PI / 2;
      w.position.set(wx, 0.065, wz);
      bot.add(w);
    });
    if (opts.soccerBumper) {
      // Front angled dribbler/kicker scoop (+Z forward)
      box(bot, 0.32, 0.08, 0.06, M(0xf8fafc, { roughness: 0.3 }), 0, 0.07, 0.23);
    }
    if (opts.irArray) {
      // Front IR line-sensor bar + green LED
      box(bot, 0.28, 0.025, 0.05, M(0x111115), 0, 0.04, 0.23);
      box(bot, 0.06, 0.02, 0.02, Bm(0x22c55e), 0, 0.21, 0.08);
    }
    if (opts.ultrasonic) {
      // Rotating ultrasonic "eyes" head
      const head = new THREE.Group();
      head.position.set(0, 0.23, 0.08);
      box(head, 0.14, 0.06, 0.05, M(0x2563eb), 0, 0, 0);
      [-0.035, 0.035].forEach((ex) => {
        const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 10), M(0xd1d5db, { metalness: 0.8 }));
        eye.rotation.x = Math.PI / 2;
        eye.position.set(ex, 0, 0.03);
        head.add(eye);
      });
      bot.add(head);
      bot.userData.sensorHead = head;
    }
    bot.position.y = 0.07;
    scene.add(bot);
    return bot;
  };

  // Robo Soccer Bots: 2 Strikers (Orange vs Blue) + 2 Goalkeepers
  const soccerOrangeStriker = makeArenaBot(C.orange, { soccerBumper: true });
  const soccerBlueStriker = makeArenaBot(0x2563eb, { soccerBumper: true });
  const soccerOrangeGK = makeArenaBot(C.orange, { soccerBumper: true });
  const soccerBlueGK = makeArenaBot(0x2563eb, { soccerBumper: true });
  soccerOrangeGK.position.set(-18.55, 0.07, -5.6);
  soccerOrangeGK.rotation.y = Math.PI / 2;
  soccerBlueGK.position.set(-12.45, 0.07, -5.6);
  soccerBlueGK.rotation.y = -Math.PI / 2;

  // ━━━━━━━ ROBO RACE TRACK ━━━━━━━
  flat(7, 5.4, 0x2a2a30, X, 0.3);
  const raceTex = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#2a2a30';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#e53935';
    g.lineWidth = 8;
    g.setLineDash([12, 8]);
    g.beginPath();
    g.moveTo(20, h / 2);
    g.bezierCurveTo(w * 0.25, h * 0.1, w * 0.35, h * 0.9, w * 0.55, h / 2);
    g.bezierCurveTo(w * 0.7, h * 0.2, w * 0.85, h * 0.8, w - 20, h / 2);
    g.stroke();
    g.strokeStyle = '#fff';
    g.lineWidth = 3;
    g.stroke();
  });
  const raceOverlay = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 5.4),
    new THREE.MeshBasicMaterial({ map: raceTex, transparent: true })
  );
  raceOverlay.rotation.x = -Math.PI / 2;
  raceOverlay.position.set(X, 0.08, 0.3);
  scene.add(raceOverlay);
  const racerRed = makeArenaBot(0xe53935);
  const racerCyan = makeArenaBot(0x06b6d4);

  // ━━━━━━━ LINE FOLLOWING MAT ━━━━━━━
  flat(7, 3.8, C.white, X, 5.9);
  const lfTex = canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#fff';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#111';
    g.lineWidth = 12;
    g.beginPath();
    g.moveTo(20, h / 2);
    g.bezierCurveTo(100, 30, 200, h - 30, 300, h / 2);
    g.bezierCurveTo(380, 30, 440, h - 30, w - 20, h / 2);
    g.stroke();
  });
  const lfMat = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 3.8),
    new THREE.MeshBasicMaterial({ map: lfTex })
  );
  lfMat.rotation.x = -Math.PI / 2;
  lfMat.position.set(X, 0.07, 5.9);
  scene.add(lfMat);
  const lineFollowerBot = makeArenaBot(0x14284b, { irArray: true });

  // ━━━━━━━ OBSTACLE TEST AREA ━━━━━━━
  flat(7, 3.8, 0x777780, X, 10);
  const ramp = box(scene, 1.6, 0.12, 1.2, M(C.orange), X - 1.8, 0.3, 10);
  ramp.rotation.z = 0.35;
  [[0, 9.5], [0.5, 10.5], [-0.5, 9.6]].forEach(([a, b]) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.45, 8), M(C.orange));
    cone.position.set(X + a, 0.27, b);
    scene.add(cone);
    const stripe = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.1, 8), M(C.black));
    stripe.position.set(X + a, 0.35, b);
    scene.add(stripe);
  });
  box(scene, 0.12, 0.7, 1.4, M(C.orange), X + 1.8, 0.35, 10);
  box(scene, 0.12, 0.7, 1.4, M(C.orange), X + 3, 0.35, 10);
  box(scene, 1.3, 0.12, 1.4, M(C.black), X + 2.4, 0.72, 10);
  const obstacleBot = makeArenaBot(0xfacc15, { ultrasonic: true });

  // ━━━━━━━ FLOOR LABELS (larger, readable) ━━━━━━━
  const flab = (text, z) => {
    const g = new THREE.Group();
    g.position.set(-12.2, 0.09, z);
    g.rotation.y = Math.PI / 2;
    // Bigger sign for readability
    const s = createSign(text, 2.8, 0.55, { bg: 'none', bar: false, fg: '#ffffff' });
    s.rotation.x = -Math.PI / 2;
    g.add(s);
    scene.add(g);
  };
  flab('ROBO SOCCER',   -7.6);
  flab('ROBO RACE',     -2.1);
  flab('LINE FOLLOWING', 4.2);
  flab('OBSTACLE TEST',  7.9);

  // ━━━━━━━ HOVERING DRONE — patrolling over Drone Test area ━━━━━━━
  const drone = createDrone(scene, X, 2.9, 10);

  // Per-frame live arena bot & drone animation
  anim.update = (dt, elapsed) => {
    // 1. Robo Soccer: ball figure-8 + strikers chasing + goalkeepers tracking
    const bx = X + Math.sin(elapsed * 0.85) * 2.1;
    const bz = -5.6 + Math.sin(elapsed * 1.7) * 1.25;
    const dbx = Math.cos(elapsed * 0.85) * 2.1 * 0.85;
    const dbz = Math.cos(elapsed * 1.7) * 1.25 * 1.7;
    ball.position.set(bx, 0.21, bz);
    ball.rotation.z -= dbx * dt * 4;
    ball.rotation.x += dbz * dt * 4;

    const steerToward = (bot, tx, tz, speed) => {
      const dx = tx - bot.position.x;
      const dz = tz - bot.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.05) {
        bot.position.x += (dx / dist) * Math.min(dist, speed * dt);
        bot.position.z += (dz / dist) * Math.min(dist, speed * dt);
        bot.rotation.y = Math.atan2(dx, dz);
      }
    };
    steerToward(soccerOrangeStriker, bx - 0.45, bz - 0.15, 1.9);
    steerToward(soccerBlueStriker, bx + 0.55, bz + 0.20, 1.75);
    soccerOrangeGK.position.z = THREE.MathUtils.clamp(bz, -6.25, -4.95);
    soccerBlueGK.position.z = THREE.MathUtils.clamp(bz, -6.25, -4.95);

    // 2. Robo Race: 2 racers on figure-8 track
    const moveRacer = (bot, t) => {
      const nx = X + Math.sin(t) * 2.6;
      const nz = 0.3 + Math.sin(t * 2) * 1.45;
      const vx = Math.cos(t) * 2.6;
      const vz = Math.cos(t * 2) * 2.9;
      bot.position.set(nx, 0.07, nz);
      bot.rotation.y = Math.atan2(vx, vz);
    };
    moveRacer(racerRed, elapsed * 0.95);
    moveRacer(racerCyan, elapsed * 0.95 + Math.PI);

    // 3. Line Following: bot smoothly tracing S-curve across white mat
    const lfT = elapsed * 0.7;
    const lx = X + Math.sin(lfT) * 2.8;
    const lz = 5.9 + Math.sin(lfT * 2) * 1.05;
    const lvx = Math.cos(lfT) * 2.8;
    const lvz = Math.cos(lfT * 2) * 2.1;
    lineFollowerBot.position.set(lx, 0.07, lz);
    lineFollowerBot.rotation.y = Math.atan2(lvx, lvz);

    // 4. Obstacle Test: rover navigating around cones & scanning ultrasonic head
    const obT = elapsed * 0.65;
    const ox = X + Math.cos(obT) * 1.15;
    const oz = 10.0 + Math.sin(obT) * 1.05;
    const ovx = -Math.sin(obT) * 1.15;
    const ovz = Math.cos(obT) * 1.05;
    obstacleBot.position.set(ox, 0.07, oz);
    obstacleBot.rotation.y = Math.atan2(ovx, ovz);
    if (obstacleBot.userData.sensorHead) {
      obstacleBot.userData.sensorHead.rotation.y = Math.sin(elapsed * 3.0) * 0.65;
    }

    // 5. Drone Test: hovering & patrolling quadcopter
    const drT = elapsed * 0.55;
    drone.position.set(
      X + Math.sin(drT) * 2.0,
      2.9 + Math.sin(elapsed * 2.4) * 0.22,
      10.0 + Math.cos(drT) * 0.95
    );
    drone.rotation.y = Math.atan2(Math.cos(drT) * 2.0, -Math.sin(drT) * 0.95);
    drone.rotation.z = Math.sin(drT) * 0.08;
  };

  // ━━━━━━━ STORAGE RACKS ━━━━━━━
  createRack(scene, -12.5, 8, -Math.PI / 2, 2.2);
  createCar(scene, -12.5, 0.5,  7.5, C.orange);
  createCar(scene, -12.5, 1.3,  8.3, 0x2f6bff);

  // ━━━━━━━ CORNER DIAGONAL STRIPE ACCENTS (small, decorative) ━━━━━━━
  const diagTex = canvasTex(200, 512, (g, w, h) => {
    g.fillStyle = '#14284b';
    g.beginPath(); g.moveTo(0, 0); g.lineTo(w, 0); g.lineTo(0, h * 0.6); g.fill();
    g.fillStyle = '#ff7a00';
    g.beginPath(); g.moveTo(0, h * 0.12); g.lineTo(w * 0.6, 0); g.lineTo(0, h * 0.35); g.fill();
  });
  [put(scene, new THREE.Mesh(new THREE.PlaneGeometry(1.5, 6), new THREE.MeshBasicMaterial({ map: diagTex, transparent: true })), LW, 3, -14, RY),
   put(scene, new THREE.Mesh(new THREE.PlaneGeometry(1.5, 6), new THREE.MeshBasicMaterial({ map: diagTex, transparent: true })), LW, 3, 14, RY)];

  // ━━━━━━━ SIDE PILL LABELS (Coding, Electronics…) — ENLARGED ━━━━━━━
  const pillLabels = ['Coding', 'Electronics', 'Robotics', 'IoT', '3D Printing', 'Drones'];
  pillLabels.forEach((t, i) => {
    const pillTex = canvasTex(380, 100, (g, w, h) => {
      // Navy arrow-pill shape
      g.fillStyle = '#14284b';
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(w - 26, 0); g.lineTo(w, h / 2);
      g.lineTo(w - 26, h); g.lineTo(0, h); g.closePath(); g.fill();
      // White text — 36px bold for readability
      g.fillStyle = '#fff';
      g.font = 'bold 36px sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(t, (w - 26) / 2, h / 2);
    });
    const pill = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 0.55),
      new THREE.MeshBasicMaterial({ map: pillTex, transparent: true })
    );
    put(scene, pill, LW, 3.8 - i * 0.65, -12.5 + i * 0.08, RY);
  });

  return anim;
}

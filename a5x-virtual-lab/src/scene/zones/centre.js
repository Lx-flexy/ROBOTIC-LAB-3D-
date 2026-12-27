/**
 * zones/centre.js — Central conference tables (GLB), chairs, plants, and non-interfering contact shadows
 */
import * as THREE from 'three';
import { createChair, createPlant } from '../props/furniture.js';
import { loadGLB, freezeStaticModel } from '../../utils/modelLoader.js';

const TABLE_POSITIONS_X = [-6.5, 6.5];
const TABLE_Z = 2;
const TABLE_SCALE = [2.2, 1.08, 2.2]; // 10.56m long (Z) x 3.08m wide (X) x 0.81m tall (Y)
const FLOOR_Y = 0.05;
const TABLE_TOP_Y = FLOOR_Y + 0.75 * TABLE_SCALE[1]; // 0.86m

export function buildCentre(scene) {
  // Use pure depthWrite: false materials for contact shadows so they NEVER cause sorting flicker
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.15,
    depthWrite: false,
  });
  const legShadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.20,
    depthWrite: false,
  });

  // Two central conference tables running front-to-back
  TABLE_POSITIONS_X.forEach((x) => {
    // 1. Soft Table Footprint Contact Shadow / AO on Floor (y = 0.054)
    const tableShadow = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 10.7), shadowMat);
    tableShadow.rotation.x = -Math.PI / 2;
    tableShadow.position.set(x, 0.054, TABLE_Z);
    tableShadow.renderOrder = 2;
    scene.add(tableShadow);

    // 2. Table Leg Darker Contact Pads (4 corners matching leveling_feet bounds)
    const lx = 0.595 * TABLE_SCALE[0];
    const lz = 2.305 * TABLE_SCALE[2];
    [[-lx, -lz], [lx, -lz], [-lx, lz], [lx, lz]].forEach(([a, b]) => {
      const legPad = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.24), legShadowMat);
      legPad.rotation.x = -Math.PI / 2;
      legPad.position.set(x + a, 0.0545, TABLE_Z + b);
      legPad.renderOrder = 2;
      scene.add(legPad);
    });

    // Load conference_table.glb from /3d-assets/
    loadGLB('/3d-assets/conference_table.glb')
      .then((tableModel) => {
        tableModel.rotation.y = Math.PI / 2;
        tableModel.scale.set(...TABLE_SCALE);
        tableModel.position.set(x, FLOOR_Y, TABLE_Z);
        scene.add(tableModel);
        freezeStaticModel(tableModel);
      })
      .catch((err) => {
        console.error('[Centre] Failed to load conference_table.glb:', err);
      });

    // Chairs (5 per side = 10 per table = 20 total) + Soft Circular Contact Shadows
    const chairOffsetX = 1.92;
    const chairShadowGeom = new THREE.CircleGeometry(0.36, 20);
    const chairShadowMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.10,
      depthWrite: false,
    });
    for (let i = 0; i < 5; i++) {
      const z = -1.8 + i * 1.9;

      // Inner chair & contact shadow
      const cPad1 = new THREE.Mesh(chairShadowGeom, chairShadowMat);
      cPad1.rotation.x = -Math.PI / 2;
      cPad1.position.set(x - chairOffsetX, 0.054, z);
      cPad1.renderOrder = 2;
      scene.add(cPad1);
      createChair(scene, x - chairOffsetX, z, -Math.PI / 2);

      // Outer chair & contact shadow
      const cPad2 = new THREE.Mesh(chairShadowGeom, chairShadowMat);
      cPad2.rotation.x = -Math.PI / 2;
      cPad2.position.set(x + chairOffsetX, 0.054, z);
      cPad2.renderOrder = 2;
      scene.add(cPad2);
      createChair(scene, x + chairOffsetX, z, Math.PI / 2);
    }

    // Plants on tables
    for (let i = 0; i < 3; i++) {
      createPlant(scene, x, TABLE_TOP_Y, -1.2 + i * 3.2, 0.6);
    }
  });
}

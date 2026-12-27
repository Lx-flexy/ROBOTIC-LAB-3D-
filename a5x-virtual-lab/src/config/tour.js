/**
 * config/tour.js — Single source of truth for Guided Tour stops (PC, VR & Remote)
 * Coordinates are derived from the existing scene zones in config.js.
 */
import { ZONES } from '../config.js';

export const TOUR_STOPS = [
  {
    id: 'entrance',
    name: 'Lab Entrance',
    position: [0, 1.7, 11.5],
    yaw: 0,
    infoText: 'Welcome to the SRI Public School Robotics & Innovation Lab. Explore 3D printing, CAD design, coding, testing arenas, hardware prototyping, and the AR/VR Lab.',
    audioFile: '/audio/entrance.mp3',
  },
  ...ZONES.map((z) => ({
    id: z.id,
    name: z.title,
    position: [z.stand[0], 1.7, z.stand[1]],
    yaw: z.yaw,
    infoText: z.desc,
    audioFile: `/audio/${z.id}.mp3`,
  })),
];

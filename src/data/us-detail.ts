/**
 * Coarse through-fog geography: state borders, a major river, and highways
 * for the demo slice (LA/MS/AL) plus a few national anchors. Hand-authored
 * [lng, lat] polylines — recognizable, not survey data. Drawn faintly
 * THROUGH the fog so players can orient in unlit territory, and brighter
 * inside lit zones as a reward texture. Fully offline.
 */

/** State-border segments (demo slice + near neighbors). */
export const STATE_LINES: [number, number][][] = [
  // Louisiana north border (33rd parallel, TX line to the Mississippi).
  [[-94.05, 33.0], [-91.15, 33.0]],
  // Louisiana/Texas (Sabine meridian + river, coarse).
  [[-94.05, 33.0], [-94.05, 32.0], [-93.85, 31.0], [-93.75, 29.7]],
  // Louisiana/Mississippi: 31st parallel, then the Pearl down to the Gulf.
  [[-91.2, 31.0], [-89.85, 31.0], [-89.75, 30.4], [-89.6, 29.9]],
  // Mississippi north border (35th parallel).
  [[-91.05, 35.0], [-88.1, 35.0]],
  // Mississippi/Alabama meridian.
  [[-88.1, 35.0], [-88.2, 33.5], [-88.35, 32.0], [-88.45, 31.0]],
  // Mississippi/Alabama along 31N to the Pearl.
  [[-88.45, 31.0], [-89.85, 31.0]],
  // Alabama north border (35th parallel).
  [[-88.1, 35.0], [-85.6, 35.0]],
  // Alabama/Georgia (Chattahoochee, coarse).
  [[-85.6, 35.0], [-85.3, 34.0], [-85.0, 33.0], [-85.0, 32.0], [-84.9, 31.0]],
  // Alabama/Florida (31st parallel to the Perdido).
  [[-84.9, 31.0], [-87.5, 31.0]],
  // Tennessee/Mississippi river edge hint (Memphis up).
  [[-90.3, 35.0], [-90.1, 36.0], [-89.6, 36.5]],
  // Arkansas/Louisiana is the LA north border above; Texas Gulf hint.
  [[-97.2, 25.9], [-94.7, 29.7], [-93.75, 29.7]],
];

/** Major rivers (Mississippi from Cairo to the Gulf + Red river stub). */
export const RIVERS: [number, number][][] = [
  [
    [-89.13, 37.0], [-89.4, 36.2], [-90.05, 35.15], [-90.5, 34.5],
    [-91.05, 34.0], [-91.1, 33.3], [-91.15, 32.6], [-91.05, 32.1],
    [-91.2, 31.6], [-91.4, 31.1], [-91.35, 30.6], [-91.2, 30.45],
    [-91.0, 30.1], [-90.6, 29.95], [-90.2, 29.4], [-89.7, 29.15],
    [-89.25, 29.0],
  ],
  // Red river stub (Shreveport → Mississippi).
  [[-93.75, 32.5], [-93.0, 31.9], [-92.3, 31.5], [-91.75, 31.15], [-91.5, 31.05]],
  // Pearl river stub (Jackson → Gulf), shared with the state line above.
  [[-90.18, 32.3], [-89.9, 31.6], [-89.85, 31.0], [-89.75, 30.4], [-89.6, 29.9]],
];

/** Faint highways inside lit zones (I-10, I-20, I-55, I-59, I-49). */
export const HIGHWAYS: [number, number][][] = [
  // I-10: Jacksonville → Los Angeles (coarse national run).
  [
    [-81.6, 30.33], [-84.3, 30.45], [-86.0, 30.45], [-88.0, 30.35],
    [-89.0, 30.3], [-90.1, 30.2], [-91.1, 30.45], [-92.0, 30.22],
    [-93.22, 30.23], [-94.1, 30.08], [-95.4, 29.9], [-97.0, 29.6],
    [-98.5, 29.4], [-100.0, 29.8], [-102.0, 30.4], [-104.0, 30.6],
    [-106.4, 31.8], [-108.2, 32.3], [-110.9, 32.2], [-114.6, 33.6],
  ],
  // I-20: Florence SC → Kent TX.
  [
    [-79.8, 34.2], [-81.0, 34.0], [-83.0, 33.9], [-84.4, 33.75],
    [-86.8, 33.5], [-88.5, 32.4], [-90.18, 32.3], [-91.9, 32.5],
    [-93.75, 32.5], [-95.0, 32.55], [-96.8, 32.8], [-98.0, 32.75],
  ],
  // I-55: Chicago → New Orleans.
  [
    [-87.6, 41.8], [-89.0, 40.0], [-90.2, 38.8], [-90.1, 37.0],
    [-90.3, 35.15], [-90.08, 32.3], [-90.1, 31.2], [-89.9, 30.4], [-90.07, 29.95],
  ],
  // I-59: Slidell → Chattanooga.
  [[-89.78, 30.28], [-89.3, 31.2], [-88.9, 32.0], [-88.45, 33.0], [-87.5, 34.0], [-85.3, 35.05]],
  // I-49: Shreveport → Lafayette.
  [[-93.75, 32.51], [-93.3, 31.8], [-92.45, 31.31], [-92.02, 30.22]],
];

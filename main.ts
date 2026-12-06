// Rubik's Cube solver: Herbert Kociemba's two-phase algorithm as cubejs 1.3.2
// implements it (cube.mjs, twophase.mjs, MIT, NOTICE), run under three whole-cube
// rotations and keeping the shortest solution found.
//
// Why three rotations: the two-phase search is strongest when the scramble's
// structure lines up with its U/D phase-2 subgroup. Rotating the cube (a face
// relabelling: positions permuted and face letters renamed together, so the
// centres still match their faces) tries all three choices of phase-2 axis
// (U/D, F/B, R/L). Each orientation is searched with the same fixed node
// budget, and the shortest solution is mapped back to the original faces.
// The search counts nodes, never the clock, so two runs write identical bytes.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/** Fixed search budget per orientation, in nodes. 3 orientations x 10M nodes
 *  per cube: about 19 s for a set of 10 on this machine, well inside 60 s. */
const NODES_PER_ORIENTATION = 10000000;
const FALLBACK_NODES = 30000000;

const FACES = 'URFDLB';

/** 3D position of a facelet, on a lattice that keeps edge facelets of
 *  neighbouring faces distinct: face normal at +/-3, in-face offsets -2/0/+2. */
function pos(face, row, col) {
  const o = (v) => 2 * v;
  switch (face) {
    case 'U': return [o(col - 1), 3, o(row - 1)];
    case 'D': return [o(col - 1), -3, o(1 - row)];
    case 'F': return [o(col - 1), o(1 - row), 3];
    case 'B': return [o(1 - col), o(1 - row), -3];
    case 'R': return [3, o(1 - row), o(1 - col)];
    case 'L': return [-3, o(1 - row), o(col - 1)];
  }
  return [0, 0, 0];
}

const indexByPos = new Map();
for (let f = 0; f < 6; f++) {
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) indexByPos.set(pos(FACES[f], r, c).join(','), f * 9 + r * 3 + c);
  }
}

/** Facelet permutation of a rotation R: facelet i moves to position R(pos(i)). */
function permFor(R) {
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const f = (i / 9) | 0;
    const r = ((i % 9) / 3) | 0;
    const c = i % 3;
    perm[i] = indexByPos.get(R(pos(FACES[f], r, c)).join(','));
  }
  return perm;
}

/** Rotate a facelet string: facelets move by `perm`, face letters renamed by
 *  `faceMap` (old face -> new face), so centres keep matching their faces. */
function rotateStr(s, perm, faceMap) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = faceMap[s[i]];
  return out.join('');
}

const ROT_X = permFor(([x, y, z]) => [x, -z, y]);
const ROT_Z = permFor(([x, y, z]) => [-y, x, z]);
// Old face -> new face under each rotation (U->F... for X, U->L... for Z).
const MAP_X = { U: 'F', D: 'B', F: 'D', B: 'U', R: 'R', L: 'L' };
const MAP_Z = { U: 'L', D: 'R', F: 'F', B: 'B', R: 'U', L: 'D' };

const ORIENTATIONS = [
  { perm: null, faceMap: null },
  { perm: ROT_X, faceMap: MAP_X },
  { perm: ROT_Z, faceMap: MAP_Z },
];

function invertFaceMap(faceMap) {
  return Object.fromEntries(Object.entries(faceMap).map(([k, v]) => [v, k]));
}

/** Map a solution of the rotated cube back to the original faces. */
function mapBack(moves, faceMap) {
  const inv = invertFaceMap(faceMap);
  return moves.map((m) => {
    const name = moveName(m);
    return inv[name[0]] + name.slice(1);
  }).join(' ');
}

initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  let best = null;
  const cube0 = Cube.fromFacelets(facelets);
  if (cube0 !== null) {
    for (const { perm, faceMap } of ORIENTATIONS) {
      const cube = perm === null ? cube0 : Cube.fromFacelets(rotateStr(facelets, perm, faceMap));
      if (cube === null) continue;
      const { moves } = solve(cube, { maxLength: 22, first: false, nodes: NODES_PER_ORIENTATION });
      if (moves === null) continue;
      const text = faceMap === null ? moves.map(moveName).join(' ') : mapBack(moves, faceMap);
      if (best === null || moves.length < best.len) best = { text, len: moves.length };
    }
    if (best === null) {
      // No orientation found a solution within budget: take the first solution
      // of at most 22 moves, whatever its length, rather than answering blank.
      const { moves } = solve(cube0, { maxLength: 22, first: true, nodes: FALLBACK_NODES });
      if (moves !== null) best = { text: moves.map(moveName).join(' '), len: moves.length };
    }
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (best === null ? '' : best.text) + '\n');
}

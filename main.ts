// Own two-phase Rubik's Cube solver, implemented from the published Kociemba
// two-phase algorithm description. No solver code is copied: the cubie move
// tables and facelet tables are the published Kociemba/cubejs data (the kit's
// subject definition), everything else here is written from scratch in this
// session. Deterministic: budgets are node counts, never wall clock.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const MOVE_SUFFIX = ['', '2', "'"];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face: U<->D, R<->L, F<->B

const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = [
  ['U', 'R', 'F'], ['U', 'F', 'L'], ['U', 'L', 'B'], ['U', 'B', 'R'],
  ['D', 'F', 'R'], ['D', 'L', 'F'], ['D', 'B', 'L'], ['D', 'R', 'B'],
];
const EDGE_COLOR = [
  ['U', 'R'], ['U', 'F'], ['U', 'L'], ['U', 'B'],
  ['D', 'R'], ['D', 'F'], ['D', 'L'], ['D', 'B'],
  ['F', 'R'], ['F', 'L'], ['B', 'L'], ['B', 'R'],
];

// Base quarter-turn cubie moves (U, R, F, D, L, B), the published Kociemba
// moveCube tables. cp/ep: the cubie now at a position came from cp/ep[i].
const BASE_CP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const BASE_CO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASE_EP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const BASE_EO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Compose two moves: apply a, then b.
function composeMove(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = a.cp[b.cp[i]]; co[i] = (a.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = a.ep[b.ep[i]]; eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}

// The 18 moves: face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
const BASIC = [];
for (let f = 0; f < 6; f++) {
  const base = { cp: BASE_CP[f], co: BASE_CO[f], ep: BASE_EP[f], eo: BASE_EO[f] };
  const m2 = composeMove(base, base);
  const m3 = composeMove(m2, base);
  BASIC.push(base, m2, m3);
}

function moveName(m) { return FACES[(m / 3) | 0] + MOVE_SUFFIX[m % 3]; }
function solvedCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}
function cloneCube(c) { return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() }; }
function applyMove(c, m) {
  const M = BASIC[m];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = c.cp[M.cp[i]]; co[i] = (c.co[M.cp[i]] + M.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = c.ep[M.ep[i]]; eo[i] = (c.eo[M.ep[i]] + M.eo[i]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
}
function applyMoves(c, moves) { for (const m of moves) applyMove(c, m); }
// In-place move application (no allocation, for the search hot loop). Undo a
// move by applying its inverse: INV[m] is the move that turns back m.
const INV = [];
for (let m = 0; m < 18; m++) INV.push(((m / 3) | 0) * 3 + (2 - (m % 3)));
const _tCp = new Array(8), _tCo = new Array(8), _tEp = new Array(12), _tEo = new Array(12);
function applyMoveInPlace(c, m) {
  const M = BASIC[m];
  for (let i = 0; i < 8; i++) { _tCp[i] = c.cp[M.cp[i]]; _tCo[i] = (c.co[M.cp[i]] + M.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { _tEp[i] = c.ep[M.ep[i]]; _tEo[i] = (c.eo[M.ep[i]] + M.eo[i]) % 2; }
  for (let i = 0; i < 8; i++) { c.cp[i] = _tCp[i]; c.co[i] = _tCo[i]; }
  for (let i = 0; i < 12; i++) { c.ep[i] = _tEp[i]; c.eo[i] = _tEo[i]; }
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const a = s[CORNER_FACELET[i][ori]];
    const b = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const d = s[CORNER_FACELET[i][(ori + 2) % 3]];
    let j = -1;
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k][0] === a && CORNER_COLOR[k][1] === b && CORNER_COLOR[k][2] === d) { j = k; break; }
    }
    if (j < 0) return null;
    c.cp[i] = j;
    c.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = -1, o = 0;
    for (let k = 0; k < 12; k++) {
      if (EDGE_COLOR[k][0] === a && EDGE_COLOR[k][1] === b) { j = k; o = 0; break; }
      if (EDGE_COLOR[k][0] === b && EDGE_COLOR[k][1] === a) { j = k; o = 1; break; }
    }
    if (j < 0) return null;
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// ---- Coordinates ----
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function binom(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
function twistOf(c) { let v = 0; for (let i = 0; i < 7; i++) v = v * 3 + c.co[i]; return v; }
function flipOf(c) { let v = 0; for (let i = 0; i < 11; i++) v = v * 2 + c.eo[i]; return v; }
function sliceOf(c) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  const t = pos.map((p) => 11 - p);
  return binom(t[0], 4) + binom(t[1], 3) + binom(t[2], 2) + binom(t[3], 1);
}
function cpOf(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) { let s = 0; for (let j = i + 1; j < 8; j++) if (c.cp[j] < c.cp[i]) s++; v += s * FACT[7 - i]; }
  return v;
}
function epUDOf(c) {
  let v = 0;
  for (let i = 0; i < 7; i++) { let s = 0; for (let j = i + 1; j < 8; j++) if (c.ep[j] < c.ep[i]) s++; v += s * FACT[7 - i]; }
  return v;
}
function mpOf(c) {
  const a = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  let v = 0;
  for (let i = 0; i < 3; i++) { let s = 0; for (let j = i + 1; j < 4; j++) if (a[j] < a[i]) s++; v += s * FACT[3 - i]; }
  return v;
}
function decodeTwist(v) {
  const co = new Array(8).fill(0);
  let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = v % 3; sum += co[i]; v = (v / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3;
  return co;
}
function decodeFlip(v) {
  const eo = new Array(12).fill(0);
  let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = v % 2; sum += eo[i]; v = (v / 2) | 0; }
  eo[11] = sum % 2;
  return eo;
}
function decodeSlice(v) {
  const t = [];
  let rem = v;
  const ks = [4, 3, 2, 1];
  let prev = 12;
  for (let k = 0; k < 4; k++) {
    let tk = prev - 1;
    while (binom(tk, ks[k]) > rem) tk--;
    t.push(tk);
    rem -= binom(tk, ks[k]);
    prev = tk;
  }
  const pos = t.map((x) => 11 - x).sort((a, b) => a - b);
  const ep = new Array(12);
  let u = 0, s = 0;
  for (let i = 0; i < 12; i++) { if (pos.includes(i)) ep[i] = 8 + s++; else ep[i] = u++; }
  return ep;
}
function decodeCp(v) {
  const items = [0, 1, 2, 3, 4, 5, 6, 7];
  const cp = new Array(8);
  for (let i = 0; i < 8; i++) { const f = FACT[7 - i]; const idx = (v / f) | 0; cp[i] = items.splice(idx, 1)[0]; v -= idx * f; }
  return cp;
}
function decodeEpUD(v) {
  const items = [0, 1, 2, 3, 4, 5, 6, 7];
  const ep = new Array(12);
  for (let i = 0; i < 8; i++) { const f = FACT[7 - i]; const idx = (v / f) | 0; ep[i] = items.splice(idx, 1)[0]; v -= idx * f; }
  ep[8] = 8; ep[9] = 9; ep[10] = 10; ep[11] = 11;
  return ep;
}
function decodeMp(v) {
  const items = [0, 1, 2, 3];
  const a = new Array(4);
  for (let i = 0; i < 4; i++) { const f = FACT[3 - i]; const idx = (v / f) | 0; a[i] = items.splice(idx, 1)[0]; v -= idx * f; }
  const ep = [0, 1, 2, 3, 4, 5, 6, 7, 8 + a[0], 8 + a[1], 8 + a[2], 8 + a[3]];
  return ep;
}

// ---- Coordinate move tables (built at runtime from representative cubes) ----
function buildMoveTables() {
  const twistT = [], flipT = [], sliceT = [], cpT = [], epT = [], mpT = [];
  for (let v = 0; v < 2187; v++) {
    const c = solvedCube(); c.co = decodeTwist(v);
    const row = new Uint16Array(18);
    for (let m = 0; m < 18; m++) { const d = cloneCube(c); applyMove(d, m); row[m] = twistOf(d); }
    twistT.push(row);
  }
  for (let v = 0; v < 2048; v++) {
    const c = solvedCube(); c.eo = decodeFlip(v);
    const row = new Uint16Array(18);
    for (let m = 0; m < 18; m++) { const d = cloneCube(c); applyMove(d, m); row[m] = flipOf(d); }
    flipT.push(row);
  }
  for (let v = 0; v < 495; v++) {
    const c = solvedCube(); c.ep = decodeSlice(v);
    const row = new Uint16Array(18);
    for (let m = 0; m < 18; m++) { const d = cloneCube(c); applyMove(d, m); row[m] = sliceOf(d); }
    sliceT.push(row);
  }
  for (let v = 0; v < 40320; v++) {
    const c = solvedCube(); c.cp = decodeCp(v);
    const row = new Uint16Array(18);
    for (let m = 0; m < 18; m++) { const d = cloneCube(c); applyMove(d, m); row[m] = cpOf(d); }
    cpT.push(row);
  }
  for (let v = 0; v < 40320; v++) {
    const c = solvedCube(); c.ep = decodeEpUD(v);
    const row = new Uint16Array(18);
    for (let m = 0; m < 18; m++) { const d = cloneCube(c); applyMove(d, m); row[m] = epUDOf(d); }
    epT.push(row);
  }
  for (let v = 0; v < 24; v++) {
    const c = solvedCube(); c.ep = decodeMp(v);
    const row = new Uint16Array(18);
    for (let m = 0; m < 18; m++) { const d = cloneCube(c); applyMove(d, m); row[m] = mpOf(d); }
    mpT.push(row);
  }
  return { twistT, flipT, sliceT, cpT, epT, mpT };
}

// ---- Pruning tables (BFS over a pair of coordinates) ----
function bfsPair(nA, nB, tableA, tableB, moves) {
  const N = nA * nB;
  const dist = new Int8Array(N).fill(-1);
  const q = new Int32Array(N);
  let h = 0, t = 0;
  dist[0] = 0; q[t++] = 0;
  while (h < t) {
    const s = q[h++];
    const d = dist[s] + 1;
    const a = (s / nB) | 0, b = s % nB;
    const tA = tableA[a], tB = tableB[b];
    for (let k = 0; k < moves.length; k++) {
      const m = moves[k];
      const ns = tA[m] * nB + tB[m];
      if (dist[ns] < 0) { dist[ns] = d; q[t++] = ns; }
    }
  }
  return dist;
}
const ALL18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
const G1_MOVES = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const G1_SET = new Set(G1_MOVES);
function buildPruning(T) {
  const flipSlice = bfsPair(2048, 495, T.flipT, T.sliceT, ALL18);
  const twistSlice = bfsPair(2187, 495, T.twistT, T.sliceT, ALL18);
  const twistFlip = bfsPair(2187, 2048, T.twistT, T.flipT, ALL18);
  const cpMp = bfsPair(40320, 24, T.cpT, T.mpT, G1_MOVES);
  const epMp = bfsPair(40320, 24, T.epT, T.mpT, G1_MOVES);
  return { flipSlice, twistSlice, twistFlip, cpMp, epMp };
}

// ---- Cube orientations (rotations of the whole cube) ----
// Each facelet has a cell position (x, y, z) and a face normal, derived from
// the facelet tables. A rotation maps positions and normals; the rotated
// string is the stickers that moved there, with colours relabelled so the
// centres match their faces again.
const FACE_NORMAL = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function faceletGeom(i) {
  const f = (i / 9) | 0, r = ((i % 9) / 3) | 0, c = i % 3;
  let x, y, z;
  if (f === 0) { x = c - 1; y = 1; z = r - 1; }
  else if (f === 1) { x = 1; y = 1 - r; z = 1 - c; }
  else if (f === 2) { x = c - 1; y = 1 - r; z = 1; }
  else if (f === 3) { x = c - 1; y = -1; z = 1 - r; }
  else if (f === 4) { x = -1; y = 1 - r; z = c - 1; }
  else { x = 1 - c; y = 1 - r; z = -1; }
  return { p: [x, y, z], n: FACE_NORMAL[f] };
}
function faceIndexOfNormal(n) {
  for (let f = 0; f < 6; f++) {
    if (FACE_NORMAL[f][0] === n[0] && FACE_NORMAL[f][1] === n[1] && FACE_NORMAL[f][2] === n[2]) return f;
  }
  return -1;
}
function buildRotation(kind) {
  // R maps old coords to new coords; Rinv is its inverse.
  let R, Rinv;
  if (kind === 'x') { R = ([x, y, z]) => [x, -z, y]; Rinv = ([x, y, z]) => [x, z, -y]; }
  else if (kind === 'z') { R = ([x, y, z]) => [y, -x, z]; Rinv = ([x, y, z]) => [-y, x, z]; }
  else { R = ([x, y, z]) => [x, y, z]; Rinv = R; }
  const geoms = [];
  for (let i = 0; i < 54; i++) geoms.push(faceletGeom(i));
  const key = (p, n) => p.join(',') + '|' + n.join(',');
  const byKey = new Map();
  geoms.forEach((g, i) => byKey.set(key(g.p, g.n), i));
  const perm = new Array(54);
  for (let j = 0; j < 54; j++) {
    perm[j] = byKey.get(key(Rinv(geoms[j].p), Rinv(geoms[j].n)));
  }
  // Colour relabel: the old centre colour of face f now sits on face R(f).
  const relabel = {};
  for (let f = 0; f < 6; f++) relabel[FACES[f]] = FACES[faceIndexOfNormal(R(FACE_NORMAL[f]))];
  // Move translation: a move on face g in the rotated frame is a move on
  // face R^-1(g) in the original frame (same power, rotations keep the sense).
  const faceMap = new Array(6);
  for (let g = 0; g < 6; g++) faceMap[g] = faceIndexOfNormal(Rinv(FACE_NORMAL[g]));
  // Forward map (for tests): a move on face f in the original frame is a
  // move on face R(f) in the rotated frame.
  const faceMapFwd = new Array(6);
  for (let f = 0; f < 6; f++) faceMapFwd[f] = faceIndexOfNormal(R(FACE_NORMAL[f]));
  return { perm, relabel, faceMap, faceMapFwd };
}
const ROTATIONS = [buildRotation('id'), buildRotation('x'), buildRotation('z')];
function rotateFacelets(s, rot) {
  const out = new Array(54);
  for (let j = 0; j < 54; j++) out[j] = rot.relabel[s[rot.perm[j]]];
  return out.join('');
}

// ---- Two-phase search ----
class AbortSearch extends Error {}
class Found extends Error { constructor(moves) { super('found'); this.moves = moves; } }

function makeSolver(T, P, phase2Mode, countPhase2, cap1) {
  if (countPhase2 === undefined) countPhase2 = true;
  if (cap1 === undefined) cap1 = 12;
  const CAP1 = cap1;
  let nodes = 0, budget = 0, best = null, limit = 22, firstMode = false;
  let n1 = 0, n2 = 0;
  // Per-depth scratch for the candidate list (depth <= CAP1): a shared array
  // would be clobbered by the recursion, so each level has its own.
  const cand = [], candH = [], candIdx = [];
  for (let d = 0; d <= CAP1; d++) { cand.push(new Int32Array(18 * 4)); candH.push(new Int32Array(18)); candIdx.push(new Int32Array(18)); }
  function h1(tw, fl, sl) {
    const a = P.flipSlice[fl * 495 + sl];
    const b = P.twistSlice[tw * 495 + sl];
    const c = P.twistFlip[tw * 2048 + fl];
    return a > b ? (a > c ? a : c) : (b > c ? b : c);
  }
  function h2(cp, ep, mp) {
    const a = P.cpMp[cp * 24 + mp];
    const b = P.epMp[ep * 24 + mp];
    return a > b ? a : b;
  }
  // Phase 2: IDA* over G1 moves from a G1 node. First solution found at the
  // smallest depth is the shortest tail for this node.
  function dfs2(cube, cp, ep, mp, d2, maxD, lastFace, tail, moves) {
    if (countPhase2) { if (nodes >= budget) throw new AbortSearch(); nodes++; }
    n2++;
    if (h2(cp, ep, mp) > maxD - d2) return false;
    if (cp === 0 && ep === 0 && mp === 0) {
      const total = moves.concat(tail);
      best = total;
      limit = total.length - 1;
      if (firstMode) throw new Found(total);
      return true;
    }
    if (d2 === maxD) return false;
    for (const m of G1_MOVES) {
      const f = (m / 3) | 0;
      if (f === lastFace) continue;
      if (OPP[f] === lastFace && f < lastFace) continue;
      applyMoveInPlace(cube, m);
      tail.push(m);
      const ok = dfs2(cube, T.cpT[cp][m], T.epT[ep][m], T.mpT[mp][m], d2 + 1, maxD, f, tail, moves);
      tail.pop();
      applyMoveInPlace(cube, INV[m]);
      if (ok) return true;
    }
    return false;
  }
  function phase2IDA(cube, moves, depth) {
    const cp0 = cpOf(cube), ep0 = epUDOf(cube), mp0 = mpOf(cube);
    const maxTail = limit - depth;
    const h0 = h2(cp0, ep0, mp0);
    if (h0 > maxTail) return false;
    if (phase2Mode === 'bb') {
      dfs2bb(cube, cp0, ep0, mp0, 0, depth, -1, [], moves);
      return best !== null;
    }
    if (phase2Mode === 'single') {
      return dfs2(cube, cp0, ep0, mp0, 0, maxTail, -1, [], moves);
    }
    for (let maxD = h0; maxD <= maxTail; maxD++) {
      if (dfs2(cube, cp0, ep0, mp0, 0, maxD, -1, [], moves)) return true;
    }
    return false;
  }
  // Branch-and-bound phase 2: one DFS that records every solution it finds
  // and keeps searching for a shorter one under the tightened limit.
  function dfs2bb(cube, cp, ep, mp, d2, depth, lastFace, tail, moves) {
    if (countPhase2) { if (nodes >= budget) throw new AbortSearch(); nodes++; }
    n2++;
    if (h2(cp, ep, mp) > limit - depth - d2) return;
    if (cp === 0 && ep === 0 && mp === 0) {
      const total = moves.concat(tail);
      if (!best || total.length < best.length) {
        best = total;
        limit = total.length - 1;
        if (firstMode) throw new Found(total);
      }
      return;
    }
    if (d2 >= limit - depth) return;
    for (const m of G1_MOVES) {
      const f = (m / 3) | 0;
      if (f === lastFace) continue;
      if (OPP[f] === lastFace && f < lastFace) continue;
      applyMoveInPlace(cube, m);
      tail.push(m);
      dfs2bb(cube, T.cpT[cp][m], T.epT[ep][m], T.mpT[mp][m], d2 + 1, depth, f, tail, moves);
      tail.pop();
      applyMoveInPlace(cube, INV[m]);
    }
  }
  // Phase 1: single-pass DFS to depth CAP1. At a G1 node, solve phase 2 and
  // keep searching deeper: a deeper phase-1 prefix may give a shorter total.
  // A G1 node reached by a G1 move from a G1 node skips its own phase-2 call:
  // its best tail is one move shorter than its parent's, so its total cannot
  // beat the parent's.
  function dfs1(cube, tw, fl, sl, depth, lastFace, moves, prevInG1) {
    if (nodes >= budget) throw new AbortSearch();
    nodes++; n1++;
    if (h1(tw, fl, sl) > CAP1 - depth) return;
    const inG1 = tw === 0 && fl === 0 && sl === 0;
    if (inG1) {
      if (!prevInG1) phase2IDA(cube, moves, depth);
      if (depth === CAP1) return;
    } else if (depth === CAP1) return;
    const cd = cand[depth], ch = candH[depth], ci = candIdx[depth];
    let ncand = 0;
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0;
      if (f === lastFace) continue;
      if (OPP[f] === lastFace && f < lastFace) continue;
      const ntw = T.twistT[tw][m], nfl = T.flipT[fl][m], nsl = T.sliceT[sl][m];
      const h = h1(ntw, nfl, nsl);
      if (h > CAP1 - depth - 1) continue;
      cd[ncand * 4] = m; cd[ncand * 4 + 1] = ntw; cd[ncand * 4 + 2] = nfl; cd[ncand * 4 + 3] = nsl;
      ch[ncand] = h;
      ci[ncand] = ncand;
      ncand++;
    }
    // Stable insertion sort by heuristic (moves were collected in ascending
    // move order, so equal heuristics keep that order, as the buckets did).
    for (let i = 1; i < ncand; i++) {
      const t = ci[i], th = ch[t];
      let j = i - 1;
      while (j >= 0 && ch[ci[j]] > th) { ci[j + 1] = ci[j]; j--; }
      ci[j + 1] = t;
    }
    for (let k = 0; k < ncand; k++) {
      const c = ci[k];
      const m = cd[c * 4], ntw = cd[c * 4 + 1], nfl = cd[c * 4 + 2], nsl = cd[c * 4 + 3];
      const f = (m / 3) | 0;
      applyMoveInPlace(cube, m);
      moves.push(m);
      dfs1(cube, ntw, nfl, nsl, depth + 1, f, moves, inG1 && G1_SET.has(m));
      moves.pop();
      applyMoveInPlace(cube, INV[m]);
    }
  }
  function solveAxis(cube0, nodeBudget) {
    nodes = 0; n1 = 0; n2 = 0; budget = nodeBudget; best = null; limit = 22; firstMode = false;
    const tw = twistOf(cube0), fl = flipOf(cube0), sl = sliceOf(cube0);
    try {
      dfs1(cube0, tw, fl, sl, 0, -1, [], false);
    } catch (e) {
      if (!(e instanceof AbortSearch)) throw e;
    }
    return { moves: best, nodes, n1, n2, aborted: nodes >= budget };
  }
  // Fallback: first solution found, generous budget. Only used when the main
  // searches return nothing, so an unanswered cube never zeroes the gate.
  function solveFirst(cube0, nodeBudget) {
    nodes = 0; n1 = 0; n2 = 0; budget = nodeBudget; best = null; limit = 22; firstMode = true;
    const tw = twistOf(cube0), fl = flipOf(cube0), sl = sliceOf(cube0);
    try {
      dfs1(cube0, tw, fl, sl, 0, -1, [], false);
    } catch (e) {
      if (e instanceof Found) return { moves: e.moves, nodes, n1, n2, aborted: false };
      if (!(e instanceof AbortSearch)) throw e;
    } finally {
      firstMode = false;
    }
    return { moves: best, nodes, n1, n2, aborted: nodes >= budget };
  }
  return { solveAxis, solveFirst };
}

// Merge/cancel consecutive moves on the same face (also fixes the phase-1 /
// phase-2 boundary).
function cleanup(moves) {
  const out = [];
  for (const m of moves) {
    const f = (m / 3) | 0, p = m % 3;
    if (out.length && ((out[out.length - 1] / 3) | 0) === f) {
      const prev = out.pop();
      const tot = ((prev % 3) + 1 + p + 1) % 4;
      if (tot !== 0) out.push(f * 3 + (tot - 1));
    } else out.push(m);
  }
  return out;
}

// Solve one cube string. Per-axis node budgets adapt to the best length found
// so far; every candidate solution is verified on the original cube before it
// is accepted, so a rotation or mapping mistake can never ship a bad answer.
// The node budget counts phase-1 nodes only: phase-2 work at a G1 node is
// bounded by the tables and the live limit, and counting it starves phase 1.
function solveCube(s, solver, stats, budgets) {
  const B = budgets || { b0: 800000, bgood: 200000, bmid: 700000, bbad: 900000, fallback: 2000000 };
  let best = null;
  for (let ai = 0; ai < ROTATIONS.length; ai++) {
    const rot = ROTATIONS[ai];
    const cube = fromFacelets(rotateFacelets(s, rot));
    if (!cube) continue;
    let b;
    if (ai === 0) b = B.b0;
    else if (!best) b = B.bbad;
    else if (best.length <= 17) b = B.bgood;
    else if (best.length <= 19) b = B.bmid;
    else b = B.bbad;
    const r = solver.solveAxis(cube, b);
    if (stats) stats.push({ axis: ai, budget: b, len: r.moves ? r.moves.length : null, n1: r.n1, n2: r.n2, aborted: r.aborted });
    if (r.moves) {
      const mv = cleanup(r.moves.map((m) => rot.faceMap[(m / 3) | 0] * 3 + (m % 3)));
      const chk = fromFacelets(s);
      applyMoves(chk, mv);
      if (isSolved(chk) && (!best || mv.length < best.length)) best = mv;
    }
  }
  if (!best) {
    const cube = fromFacelets(s);
    if (cube) {
      const r = solver.solveFirst(cube, B.fallback);
      if (stats) stats.push({ axis: 'fallback', budget: 2000000, len: r.moves ? r.moves.length : null, n1: r.n1, n2: r.n2, aborted: r.aborted });
      if (r.moves) {
        const mv = cleanup(r.moves);
        const chk = fromFacelets(s);
        applyMoves(chk, mv);
        if (isSolved(chk)) best = mv;
      }
    }
  }
  return best;
}


// ---- Entry driver (the kit's contract): one set of 10 cubes in one run. ----
// Reads /input/<id>/cube.txt (or MAKEFUN_INPUT_DIR), writes
// /output/<id>/solution.txt (or MAKEFUN_OUTPUT_DIR). A cube that cannot be
// solved still gets an (empty) answer file, so one bad cube never fails the
// whole run.
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const T = buildMoveTables();
const P = buildPruning(T);
const solver = makeSolver(T, P, 'ida', false);
for (const id of readdirSync(I).sort()) {
  let moves = null;
  try {
    const s = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    moves = solveCube(s, solver);
  } catch { moves = null; }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ? moves.map(moveName).join(' ') : '') + '\n');
}

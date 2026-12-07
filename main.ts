import { mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface CubieState {
  cp: Uint8Array;
  co: Uint8Array;
  ep: Uint8Array;
  eo: Uint8Array;
}

export const FACE_CHARS = 'URFDLB';

export const MOVE_NAMES: readonly string[] = [
  'U', 'U2', "U'",
  'R', 'R2', "R'",
  'F', 'F2', "F'",
  'D', 'D2', "D'",
  'L', 'L2', "L'",
  'B', 'B2', "B'",
];

// Phase 2 move order (SPEC fixed order): U, U2, U', R2, F2, D, D2, D', L2, B2
export const PHASE2_MOVES = new Uint8Array([0, 1, 2, 4, 7, 9, 10, 11, 13, 16]);
export const PHASE2_MOVE_NAMES: readonly string[] = [
  'U', 'U2', "U'", 'R2', 'F2', 'D', 'D2', "D'", 'L2', 'B2',
];

export const N_TWIST = 2187;
export const N_FLIP = 2048;
export const N_SLICE = 495;
export const N_CPERM = 40320;
export const N_EPERM = 40320;
export const N_MPERM = 24;
export const N_CCOMB = 70;
export const N_ECOMB = 70;
export const N_EDGE4 = 11880;
export const N_U4E_G1 = 1680;
export const N_MOVES18 = 18;
export const N_MOVES10 = 10;

export const N_UDSLICE_TWIST = N_SLICE * N_TWIST;
export const N_UDSLICE_FLIP = N_SLICE * N_FLIP;
export const N_MC_PERM = N_CPERM * N_MPERM;
export const N_ME_PERM = N_EPERM * N_MPERM;
export const N_CCOMB_EPERM = N_CCOMB * N_EPERM;
export const N_ECOMB_CPERM = N_ECOMB * N_CPERM;
export const N_TWIST_FLIP = N_TWIST * N_FLIP;

// Feature flags for later-stage pruning tables (Stage 1.5 / V2 Phase 2).
export const ENABLE_CCOMB_EPERM = true;
export const ENABLE_ECOMB_CPERM = true;
export const ENABLE_TWIST_FLIP = false;

// Corner slots (Kociemba order): 0:URF, 1:UFL, 2:ULB, 3:UBR, 4:DFR, 5:DLF, 6:DBL, 7:DRB
// Each slot lists its 3 facelet indices in clockwise order starting from the U/D facelet.
const CORNER_FACELETS = new Uint8Array([
   8,  9, 20,
   6, 18, 38,
   0, 36, 47,
   2, 45, 11,
  29, 26, 15,
  27, 44, 24,
  33, 53, 42,
  35, 17, 51,
]);

const CORNER_COLORS = new Uint8Array([
  0, 1, 2,
  0, 2, 4,
  0, 4, 5,
  0, 5, 1,
  3, 2, 1,
  3, 4, 2,
  3, 5, 4,
  3, 1, 5,
]);

// Edge slots (Kociemba order): 0:UR, 1:UF, 2:UL, 3:UB, 4:DR, 5:DF, 6:DL, 7:DB, 8:FR, 9:FL, 10:BL, 11:BR
// Each slot lists its 2 facelet indices starting from U/D (or F/B for equatorial edges).
const EDGE_FACELETS = new Uint8Array([
   5, 10,
   7, 19,
   3, 37,
   1, 46,
  32, 16,
  28, 25,
  30, 43,
  34, 52,
  23, 12,
  21, 41,
  50, 39,
  48, 14,
]);

const EDGE_COLORS = new Uint8Array([
  0, 1,
  0, 2,
  0, 4,
  0, 5,
  3, 1,
  3, 2,
  3, 4,
  3, 5,
  2, 1,
  2, 4,
  5, 4,
  5, 1,
]);

function makeCubie(
  cp: readonly number[],
  co: readonly number[],
  ep: readonly number[],
  eo: readonly number[],
): CubieState {
  return {
    cp: Uint8Array.from(cp),
    co: Uint8Array.from(co),
    ep: Uint8Array.from(ep),
    eo: Uint8Array.from(eo),
  };
}

// Six basic clockwise quarter turns in U, R, F, D, L, B order.
export const BASIC_MOVES: readonly CubieState[] = [
  // U
  makeCubie(
    [3, 0, 1, 2, 4, 5, 6, 7],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ),
  // R
  makeCubie(
    [4, 1, 2, 0, 7, 5, 6, 3],
    [2, 0, 0, 1, 1, 0, 0, 2],
    [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ),
  // F
  makeCubie(
    [1, 5, 2, 3, 0, 4, 6, 7],
    [1, 2, 0, 0, 2, 1, 0, 0],
    [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
    [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  ),
  // D
  makeCubie(
    [0, 1, 2, 3, 5, 6, 7, 4],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ),
  // L
  makeCubie(
    [0, 2, 6, 3, 4, 1, 5, 7],
    [0, 1, 2, 0, 0, 2, 1, 0],
    [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  ),
  // B
  makeCubie(
    [0, 1, 3, 7, 4, 5, 2, 6],
    [0, 0, 1, 2, 0, 0, 2, 1],
    [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
    [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
  ),
];

// Reusable module-level scratch buffers to avoid allocations during cubie operations.
const tmpCp = new Uint8Array(8);
const tmpCo = new Uint8Array(8);
const tmpEp = new Uint8Array(12);
const tmpEo = new Uint8Array(12);
const parseFaceletBuf = new Uint8Array(54);
const parseColorCounts = new Uint8Array(6);

export function createSolvedCubie(): CubieState {
  return makeCubie(
    [0, 1, 2, 3, 4, 5, 6, 7],
    [0, 0, 0, 0, 0, 0, 0, 0],
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  );
}

export function cloneCubie(src: CubieState): CubieState {
  return {
    cp: src.cp.slice(),
    co: src.co.slice(),
    ep: src.ep.slice(),
    eo: src.eo.slice(),
  };
}

export function copyCubie(src: CubieState, dst: CubieState): void {
  dst.cp.set(src.cp);
  dst.co.set(src.co);
  dst.ep.set(src.ep);
  dst.eo.set(src.eo);
}

export function multiplyCubie(a: CubieState, b: CubieState, out: CubieState): void {
  for (let i = 0; i < 8; i++) {
    const from = b.cp[i];
    tmpCp[i] = a.cp[from];
    const ori = a.co[from] + b.co[i];
    tmpCo[i] = ori >= 3 ? ori - 3 : ori;
  }
  for (let i = 0; i < 12; i++) {
    const from = b.ep[i];
    tmpEp[i] = a.ep[from];
    tmpEo[i] = (a.eo[from] + b.eo[i]) & 1;
  }
  out.cp.set(tmpCp);
  out.co.set(tmpCo);
  out.ep.set(tmpEp);
  out.eo.set(tmpEo);
}

export function applyBasicMove(state: CubieState, face: number): void {
  multiplyCubie(state, BASIC_MOVES[face], state);
}

function buildAllMoves(): readonly CubieState[] {
  const moves: CubieState[] = new Array<CubieState>(N_MOVES18);
  for (let face = 0; face < 6; face++) {
    const m1 = cloneCubie(BASIC_MOVES[face]);
    const m2 = createSolvedCubie();
    multiplyCubie(m1, m1, m2);
    const m3 = createSolvedCubie();
    multiplyCubie(m2, m1, m3);
    moves[face * 3] = m1;
    moves[face * 3 + 1] = m2;
    moves[face * 3 + 2] = m3;
  }
  return moves;
}

export const ALL_MOVES: readonly CubieState[] = buildAllMoves();

export function applyMove(state: CubieState, move: number): void {
  multiplyCubie(state, ALL_MOVES[move], state);
}

export function applyMoves(state: CubieState, moves: readonly number[]): void {
  for (let i = 0; i < moves.length; i++) {
    applyMove(state, moves[i]);
  }
}

export function inverseMove(move: number): number {
  const face = (move / 3) | 0;
  return face * 3 + (2 - (move % 3));
}

export function isSolved(state: CubieState): boolean {
  for (let i = 0; i < 8; i++) {
    if (state.cp[i] !== i || state.co[i] !== 0) return false;
  }
  for (let i = 0; i < 12; i++) {
    if (state.ep[i] !== i || state.eo[i] !== 0) return false;
  }
  return true;
}

// --- 6-view cubie transformations (R120 conjugation & state inversion) ---

// 120-degree whole-cube rotation around the URF-DLB diagonal.
// Face permutation (old -> new): U->R, R->F, F->U, D->L, L->B, B->D.
export const R120_CUBIE: CubieState = makeCubie(
  [0, 4, 5, 1, 3, 7, 6, 2],
  [1, 2, 1, 2, 2, 1, 2, 1],
  [1, 8, 5, 9, 3, 11, 7, 10, 0, 4, 6, 2],
  [1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 1, 1],
);

export function invertCubie(src: CubieState, out: CubieState): void {
  const sCp = src.cp;
  const sCo = src.co;
  const sEp = src.ep;
  const sEo = src.eo;
  for (let i = 0; i < 8; i++) {
    const p = sCp[i];
    tmpCp[p] = i;
    const ori = sCo[i];
    tmpCo[p] = ori === 0 ? 0 : 3 - ori;
  }
  for (let i = 0; i < 12; i++) {
    const p = sEp[i];
    tmpEp[p] = i;
    tmpEo[p] = sEo[i];
  }
  out.cp.set(tmpCp);
  out.co.set(tmpCo);
  out.ep.set(tmpEp);
  out.eo.set(tmpEo);
}

export const R120_INV_CUBIE: CubieState = createSolvedCubie();
invertCubie(R120_CUBIE, R120_INV_CUBIE);

const tmpConjCubie: CubieState = createSolvedCubie();

// Conjugates a cubie state by R120: out = R120^-1 * src * R120 (left-to-right cubie product).
// Maps move X to R120(X): U->R, R->F, F->U, D->L, L->B, B->D.
export function conjugateR120(src: CubieState, out: CubieState): void {
  multiplyCubie(R120_INV_CUBIE, src, tmpConjCubie);
  multiplyCubie(tmpConjCubie, R120_CUBIE, out);
}

// Computes cubie state for view 0..5 (SPEC fixed order):
// 0: S, 1: R120^-1*S*R120, 2: R120^-2*S*R120^2,
// 3: S^-1, 4: R120^-1*S^-1*R120, 5: R120^-2*S^-1*R120^2.
export function transformToView(src: CubieState, view: number, out: CubieState): void {
  if (view === 0) {
    copyCubie(src, out);
  } else if (view === 1) {
    conjugateR120(src, out);
  } else if (view === 2) {
    multiplyCubie(R120_CUBIE, src, tmpConjCubie);
    multiplyCubie(tmpConjCubie, R120_INV_CUBIE, out);
  } else if (view === 3) {
    invertCubie(src, out);
  } else if (view === 4) {
    invertCubie(src, out);
    conjugateR120(out, out);
  } else if (view === 5) {
    invertCubie(src, out);
    multiplyCubie(R120_CUBIE, out, tmpConjCubie);
    multiplyCubie(tmpConjCubie, R120_INV_CUBIE, out);
  } else {
    throw new Error('Invalid view index');
  }
}

// Face restoration maps (new -> old):
// R120^-1 (views 1, 4): U->F, R->U, F->R, D->B, L->D, B->L
// R120^-2 (views 2, 5): U->R, R->F, F->U, D->L, L->B, B->D
const RESTORE_FACE_BY_ROT: readonly Uint8Array[] = [
  new Uint8Array([0, 1, 2, 3, 4, 5]),
  new Uint8Array([2, 0, 1, 5, 3, 4]),
  new Uint8Array([1, 2, 0, 4, 5, 3]),
];

// Flat move restoration lookup: VIEW_RESTORE_MOVE[view * 18 + move].
// Views 3..5 also invert turn power (X <-> X', X2 unchanged); sequence reversal happens during restoration.
export const VIEW_RESTORE_MOVE = new Uint8Array(6 * N_MOVES18);
for (let view = 0; view < 6; view++) {
  const faceMap = RESTORE_FACE_BY_ROT[view % 3];
  const invertPower = view >= 3;
  const base = view * N_MOVES18;
  for (let mv = 0; mv < N_MOVES18; mv++) {
    const face = (mv / 3) | 0;
    const power = mv - face * 3;
    const newPower = invertPower ? 2 - power : power;
    VIEW_RESTORE_MOVE[base + mv] = faceMap[face] * 3 + newPower;
  }
}

export function restoreViewMoves(rawMoves: readonly number[] | Uint8Array, view: number, len: number = rawMoves.length): number[] {
  const out = new Array<number>(len);
  const base = view * N_MOVES18;
  if (view < 3) {
    for (let i = 0; i < len; i++) {
      out[i] = VIEW_RESTORE_MOVE[base + rawMoves[i]];
    }
  } else {
    for (let i = 0; i < len; i++) {
      out[len - 1 - i] = VIEW_RESTORE_MOVE[base + rawMoves[i]];
    }
  }
  return out;
}

function charCodeToFace(code: number): number {
  switch (code) {
    case 85: return 0; // 'U'
    case 82: return 1; // 'R'
    case 70: return 2; // 'F'
    case 68: return 3; // 'D'
    case 76: return 4; // 'L'
    case 66: return 5; // 'B'
    default: return -1;
  }
}

function permutationParity(perm: Uint8Array, length: number): number {
  let parity = 0;
  for (let i = 0; i < length - 1; i++) {
    const pi = perm[i];
    for (let j = i + 1; j < length; j++) {
      if (pi > perm[j]) parity ^= 1;
    }
  }
  return parity;
}

export function parseFacelets(facelets: string): CubieState | null {
  if (typeof facelets !== 'string' || facelets.length !== 54) return null;

  parseColorCounts.fill(0);
  for (let i = 0; i < 54; i++) {
    const face = charCodeToFace(facelets.charCodeAt(i));
    if (face < 0) return null;
    parseFaceletBuf[i] = face;
    parseColorCounts[face]++;
  }

  for (let f = 0; f < 6; f++) {
    if (parseColorCounts[f] !== 9) return null;
    if (parseFaceletBuf[f * 9 + 4] !== f) return null;
  }

  const cp = new Uint8Array(8);
  const co = new Uint8Array(8);
  const ep = new Uint8Array(12);
  const eo = new Uint8Array(12);

  let seenCorners = 0;
  let coSum = 0;
  for (let i = 0; i < 8; i++) {
    const base = i * 3;
    let ori = 0;
    while (ori < 3) {
      const col = parseFaceletBuf[CORNER_FACELETS[base + ori]];
      if (col === 0 || col === 3) break;
      ori++;
    }
    if (ori === 3) return null;

    const c0 = parseFaceletBuf[CORNER_FACELETS[base + ori]];
    const c1 = parseFaceletBuf[CORNER_FACELETS[base + ((ori + 1) % 3)]];
    const c2 = parseFaceletBuf[CORNER_FACELETS[base + ((ori + 2) % 3)]];

    let piece = -1;
    for (let j = 0; j < 8; j++) {
      const cb = j * 3;
      if (
        CORNER_COLORS[cb] === c0 &&
        CORNER_COLORS[cb + 1] === c1 &&
        CORNER_COLORS[cb + 2] === c2
      ) {
        piece = j;
        break;
      }
    }
    if (piece < 0 || (seenCorners & (1 << piece)) !== 0) return null;
    seenCorners |= 1 << piece;
    cp[i] = piece;
    co[i] = ori;
    coSum += ori;
  }
  if (coSum % 3 !== 0) return null;

  let seenEdges = 0;
  let eoSum = 0;
  for (let i = 0; i < 12; i++) {
    const base = i * 2;
    const a = parseFaceletBuf[EDGE_FACELETS[base]];
    const b = parseFaceletBuf[EDGE_FACELETS[base + 1]];

    let piece = -1;
    let ori = 0;
    for (let j = 0; j < 12; j++) {
      const eb = j * 2;
      if (EDGE_COLORS[eb] === a && EDGE_COLORS[eb + 1] === b) {
        piece = j;
        ori = 0;
        break;
      }
      if (EDGE_COLORS[eb] === b && EDGE_COLORS[eb + 1] === a) {
        piece = j;
        ori = 1;
        break;
      }
    }
    if (piece < 0 || (seenEdges & (1 << piece)) !== 0) return null;
    seenEdges |= 1 << piece;
    ep[i] = piece;
    eo[i] = ori;
    eoSum += ori;
  }
  if ((eoSum & 1) !== 0) return null;

  if (permutationParity(cp, 8) !== permutationParity(ep, 12)) return null;

  return { cp, co, ep, eo };
}

export function toFacelets(state: CubieState): string {
  const out = new Array<string>(54);
  for (let f = 0; f < 6; f++) {
    out[f * 9 + 4] = FACE_CHARS[f];
  }
  for (let i = 0; i < 8; i++) {
    const piece = state.cp[i];
    const ori = state.co[i];
    const fBase = i * 3;
    const cBase = piece * 3;
    for (let k = 0; k < 3; k++) {
      const slotOff = k + ori;
      const pos = CORNER_FACELETS[fBase + (slotOff >= 3 ? slotOff - 3 : slotOff)];
      out[pos] = FACE_CHARS[CORNER_COLORS[cBase + k]];
    }
  }
  for (let i = 0; i < 12; i++) {
    const piece = state.ep[i];
    const ori = state.eo[i];
    const fBase = i * 2;
    const cBase = piece * 2;
    for (let k = 0; k < 2; k++) {
      const pos = EDGE_FACELETS[fBase + ((k + ori) & 1)];
      out[pos] = FACE_CHARS[EDGE_COLORS[cBase + k]];
    }
  }
  return out.join('');
}

// Binomial coefficients C(n, k) for n = 0..12, k = 0..4, flat index n * 5 + k (0 when n < k).
const C_NK = new Uint16Array(13 * 5);
for (let n = 0; n <= 12; n++) {
  C_NK[n * 5] = 1;
  for (let k = 1; k <= 4 && k <= n; k++) {
    C_NK[n * 5 + k] = C_NK[(n - 1) * 5 + (k - 1)] + C_NK[(n - 1) * 5 + k];
  }
}

// Reusable module-level scratch buffers for coordinate encode/decode and table generation.
const tmpPos4 = new Uint8Array(4);
const tmpVal4 = new Uint8Array(4);
const permDigits = new Uint8Array(8);
const permPool = new Uint8Array(8);
const initBaseCubie: CubieState = createSolvedCubie();
const initWorkCubie: CubieState = createSolvedCubie();

function resetCubie(state: CubieState): void {
  for (let i = 0; i < 8; i++) {
    state.cp[i] = i;
    state.co[i] = 0;
  }
  for (let i = 0; i < 12; i++) {
    state.ep[i] = i;
    state.eo[i] = 0;
  }
}

function encodePerm(arr: Uint8Array, offset: number, n: number): number {
  let rank = 0;
  for (let i = 0; i < n - 1; i++) {
    const ai = arr[offset + i];
    let smaller = 0;
    for (let j = i + 1; j < n; j++) {
      if (arr[offset + j] < ai) smaller++;
    }
    rank = (rank + smaller) * (n - 1 - i);
  }
  return rank;
}

function decodePerm(
  rank: number,
  n: number,
  out: Uint8Array,
  offset: number,
  baseVal: number,
): void {
  let r = rank;
  for (let i = n - 1; i >= 0; i--) {
    const base = n - i;
    const digit = r % base;
    permDigits[i] = digit;
    r = (r - digit) / base;
  }
  for (let i = 0; i < n; i++) permPool[i] = i;
  let poolLen = n;
  for (let i = 0; i < n; i++) {
    const idx = permDigits[i];
    out[offset + i] = baseVal + permPool[idx];
    poolLen--;
    for (let j = idx; j < poolLen; j++) {
      permPool[j] = permPool[j + 1];
    }
  }
}

function decodeComb4(comb: number, n: number, outPos: Uint8Array): void {
  let rem = comb;
  let r = 4;
  for (let p = n - 1; p >= 0 && r > 0; p--) {
    const c = C_NK[p * 5 + r];
    if (rem >= c) {
      outPos[r - 1] = p;
      rem -= c;
      r--;
    }
  }
}

// --- Coordinate extraction & restoration ---

export function getTwist(state: CubieState): number {
  const co = state.co;
  let twist = 0;
  for (let i = 0; i < 7; i++) {
    twist = twist * 3 + co[i];
  }
  return twist;
}

export function setTwist(state: CubieState, twist: number): void {
  const co = state.co;
  let parity = 0;
  let t = twist;
  for (let i = 6; i >= 0; i--) {
    const o = t % 3;
    co[i] = o;
    parity += o;
    t = (t - o) / 3;
  }
  co[7] = (3 - (parity % 3)) % 3;
}

export function getFlip(state: CubieState): number {
  const eo = state.eo;
  let flip = 0;
  for (let i = 0; i < 11; i++) {
    flip = (flip << 1) | eo[i];
  }
  return flip;
}

export function setFlip(state: CubieState, flip: number): void {
  const eo = state.eo;
  let parity = 0;
  let f = flip;
  for (let i = 10; i >= 0; i--) {
    const o = f & 1;
    eo[i] = o;
    parity ^= o;
    f >>= 1;
  }
  eo[11] = parity;
}

// udSlice in 0..494; 0 iff slice edges (8..11) occupy slots 8..11 (G1).
export function getUdSlice(state: CubieState): number {
  const ep = state.ep;
  let comb = 0;
  let k = 1;
  for (let i = 0; i < 12; i++) {
    if (ep[i] >= 8) {
      comb += C_NK[i * 5 + k];
      k++;
    }
  }
  return 494 - comb;
}

export function setUdSlice(state: CubieState, udSlice: number): void {
  const ep = state.ep;
  decodeComb4(494 - udSlice, 12, tmpPos4);
  let pIdx = 0;
  let nonSlice = 0;
  for (let i = 0; i < 12; i++) {
    if (pIdx < 4 && i === tmpPos4[pIdx]) {
      ep[i] = 8 + pIdx;
      pIdx++;
    } else {
      ep[i] = nonSlice++;
    }
  }
}

export function getCPerm(state: CubieState): number {
  return encodePerm(state.cp, 0, 8);
}

export function setCPerm(state: CubieState, cPerm: number): void {
  decodePerm(cPerm, 8, state.cp, 0, 0);
}

function getEdge4FromEp(ep: Uint8Array, base: number): number {
  const end = base + 4;
  let comb = 0;
  let k = 0;
  for (let i = 0; i < 12; i++) {
    const e = ep[i];
    if (e >= base && e < end) {
      tmpVal4[k] = e - base;
      k++;
      comb += C_NK[i * 5 + k];
    }
  }
  const v0 = tmpVal4[0];
  const v1 = tmpVal4[1];
  const v2 = tmpVal4[2];
  const v3 = tmpVal4[3];
  const d0 = (v1 < v0 ? 1 : 0) + (v2 < v0 ? 1 : 0) + (v3 < v0 ? 1 : 0);
  const d1 = (v2 < v1 ? 1 : 0) + (v3 < v1 ? 1 : 0);
  const d2 = v3 < v2 ? 1 : 0;
  const perm = (d0 * 3 + d1) * 2 + d2;
  return comb * 24 + perm;
}

export function getU4e(state: CubieState): number {
  return getEdge4FromEp(state.ep, 0);
}

export function getD4e(state: CubieState): number {
  return getEdge4FromEp(state.ep, 4);
}

export function getM4e(state: CubieState): number {
  return getEdge4FromEp(state.ep, 8);
}

export function setEdge4(state: CubieState, coord: number, base: number = 0): void {
  const ep = state.ep;
  const comb = (coord / 24) | 0;
  const perm = coord - comb * 24;
  decodeComb4(comb, 12, tmpPos4);
  decodePerm(perm, 4, tmpVal4, 0, base);
  let pIdx = 0;
  let other = 0;
  const end = base + 4;
  for (let i = 0; i < 12; i++) {
    if (pIdx < 4 && i === tmpPos4[pIdx]) {
      ep[i] = tmpVal4[pIdx];
      pIdx++;
    } else {
      if (other === base) other = end;
      ep[i] = other++;
    }
  }
}

// Phase 2 coordinates (valid directly on G1 states).
export function getEPerm(state: CubieState): number {
  return encodePerm(state.ep, 0, 8);
}

export function setEPerm(state: CubieState, ePerm: number): void {
  decodePerm(ePerm, 8, state.ep, 0, 0);
  state.ep[8] = 8;
  state.ep[9] = 9;
  state.ep[10] = 10;
  state.ep[11] = 11;
}

export function getMPerm(state: CubieState): number {
  return encodePerm(state.ep, 8, 4);
}

export function setMPerm(state: CubieState, mPerm: number): void {
  for (let i = 0; i < 8; i++) state.ep[i] = i;
  decodePerm(mPerm, 4, state.ep, 8, 8);
}

export function getCComb(state: CubieState): number {
  const cp = state.cp;
  let comb = 0;
  let k = 1;
  for (let i = 0; i < 8; i++) {
    if (cp[i] < 4) {
      comb += C_NK[i * 5 + k];
      k++;
    }
  }
  return comb;
}

export function setCComb(state: CubieState, cComb: number): void {
  const cp = state.cp;
  decodeComb4(cComb, 8, tmpPos4);
  let pIdx = 0;
  let dCorner = 4;
  for (let i = 0; i < 8; i++) {
    if (pIdx < 4 && i === tmpPos4[pIdx]) {
      cp[i] = pIdx;
      pIdx++;
    } else {
      cp[i] = dCorner++;
    }
  }
}

export function getEComb(state: CubieState): number {
  const ep = state.ep;
  let comb = 0;
  let k = 1;
  for (let i = 0; i < 8; i++) {
    if (ep[i] < 4) {
      comb += C_NK[i * 5 + k];
      k++;
    }
  }
  return comb;
}

export function setEComb(state: CubieState, eComb: number): void {
  const ep = state.ep;
  decodeComb4(eComb, 8, tmpPos4);
  let pIdx = 0;
  let dEdge = 4;
  for (let i = 0; i < 8; i++) {
    if (pIdx < 4 && i === tmpPos4[pIdx]) {
      ep[i] = pIdx;
      pIdx++;
    } else {
      ep[i] = dEdge++;
    }
  }
  ep[8] = 8;
  ep[9] = 9;
  ep[10] = 10;
  ep[11] = 11;
}

// In G1, U-layer edges (0..3) lie within slots 0..7, so the colexicographic C_NK combination
// rank from getU4e ((u4e / 24) | 0) in 0..69 is already identical to the 8-slot eComb rank.
export function eCombFromU4eComb(u4eComb: number): number {
  return u4eComb;
}

// --- Move tables and conversion tables (dynamically generated at startup) ---

export const twistMove = new Uint16Array(N_TWIST * N_MOVES18);
export const flipMove = new Uint16Array(N_FLIP * N_MOVES18);
export const udSliceMove = new Uint16Array(N_SLICE * N_MOVES18);
export const cPermMove18 = new Uint16Array(N_CPERM * N_MOVES18);
export const edge4Move = new Uint16Array(N_EDGE4 * N_MOVES18);

export const cPermMove10 = new Uint16Array(N_CPERM * N_MOVES10);
export const ePermMove10 = new Uint16Array(N_EPERM * N_MOVES10);
export const mPermMove10 = new Uint8Array(N_MPERM * N_MOVES10);
export const cCombMove10 = new Uint8Array(N_CCOMB * N_MOVES10);
export const eCombMove10 = new Uint8Array(N_ECOMB * N_MOVES10);

export const cPermToCComb = new Uint8Array(N_CPERM);
export const mergeURtoDF = new Uint16Array(N_U4E_G1 * N_MPERM);

let moveTablesReady = false;

function multiplyCornerOri(a: CubieState, b: CubieState, out: CubieState): void {
  const aCo = a.co;
  const bCp = b.cp;
  const bCo = b.co;
  const outCo = out.co;
  for (let i = 0; i < 8; i++) {
    const ori = aCo[bCp[i]] + bCo[i];
    outCo[i] = ori >= 3 ? ori - 3 : ori;
  }
}

function multiplyEdgeOri(a: CubieState, b: CubieState, out: CubieState): void {
  const aEo = a.eo;
  const bEp = b.ep;
  const bEo = b.eo;
  const outEo = out.eo;
  for (let i = 0; i < 12; i++) {
    outEo[i] = (aEo[bEp[i]] + bEo[i]) & 1;
  }
}

function multiplyCornerPerm(a: CubieState, b: CubieState, out: CubieState): void {
  const aCp = a.cp;
  const bCp = b.cp;
  const outCp = out.cp;
  for (let i = 0; i < 8; i++) {
    outCp[i] = aCp[bCp[i]];
  }
}

function multiplyEdgePerm(a: CubieState, b: CubieState, out: CubieState): void {
  const aEp = a.ep;
  const bEp = b.ep;
  const outEp = out.ep;
  for (let i = 0; i < 12; i++) {
    outEp[i] = aEp[bEp[i]];
  }
}

function fillQuarterTurnCompositions(table: Uint16Array, count: number): void {
  for (let c = 0; c < count; c++) {
    const row = c * N_MOVES18;
    for (let f = 0; f < 6; f++) {
      const m1 = f * 3;
      const c1 = table[row + m1];
      const c2 = table[c1 * N_MOVES18 + m1];
      const c3 = table[c2 * N_MOVES18 + m1];
      table[row + m1 + 1] = c2;
      table[row + m1 + 2] = c3;
    }
  }
}

export function initMoveTables(): void {
  // 1. twistMove
  resetCubie(initBaseCubie);
  for (let t = 0; t < N_TWIST; t++) {
    setTwist(initBaseCubie, t);
    const row = t * N_MOVES18;
    for (let f = 0; f < 6; f++) {
      multiplyCornerOri(initBaseCubie, BASIC_MOVES[f], initWorkCubie);
      twistMove[row + f * 3] = getTwist(initWorkCubie);
    }
  }
  fillQuarterTurnCompositions(twistMove, N_TWIST);

  // 2. flipMove
  resetCubie(initBaseCubie);
  for (let f = 0; f < N_FLIP; f++) {
    setFlip(initBaseCubie, f);
    const row = f * N_MOVES18;
    for (let face = 0; face < 6; face++) {
      multiplyEdgeOri(initBaseCubie, BASIC_MOVES[face], initWorkCubie);
      flipMove[row + face * 3] = getFlip(initWorkCubie);
    }
  }
  fillQuarterTurnCompositions(flipMove, N_FLIP);

  // 3. udSliceMove
  resetCubie(initBaseCubie);
  for (let s = 0; s < N_SLICE; s++) {
    setUdSlice(initBaseCubie, s);
    const row = s * N_MOVES18;
    for (let face = 0; face < 6; face++) {
      multiplyEdgePerm(initBaseCubie, BASIC_MOVES[face], initWorkCubie);
      udSliceMove[row + face * 3] = getUdSlice(initWorkCubie);
    }
  }
  fillQuarterTurnCompositions(udSliceMove, N_SLICE);

  // 4. cPermMove18, cPermToCComb, and cPermMove10 (extracted from cPermMove18)
  resetCubie(initBaseCubie);
  for (let c = 0; c < N_CPERM; c++) {
    setCPerm(initBaseCubie, c);
    cPermToCComb[c] = getCComb(initBaseCubie);
    const row18 = c * N_MOVES18;
    for (let face = 0; face < 6; face++) {
      multiplyCornerPerm(initBaseCubie, BASIC_MOVES[face], initWorkCubie);
      cPermMove18[row18 + face * 3] = getCPerm(initWorkCubie);
    }
  }
  fillQuarterTurnCompositions(cPermMove18, N_CPERM);
  for (let c = 0; c < N_CPERM; c++) {
    const row18 = c * N_MOVES18;
    const row10 = c * N_MOVES10;
    for (let j = 0; j < N_MOVES10; j++) {
      cPermMove10[row10 + j] = cPermMove18[row18 + PHASE2_MOVES[j]];
    }
  }

  // 5. edge4Move (shared across u4e, d4e, m4e)
  resetCubie(initBaseCubie);
  for (let coord = 0; coord < N_EDGE4; coord++) {
    setEdge4(initBaseCubie, coord, 0);
    const row = coord * N_MOVES18;
    for (let face = 0; face < 6; face++) {
      multiplyEdgePerm(initBaseCubie, BASIC_MOVES[face], initWorkCubie);
      edge4Move[row + face * 3] = getU4e(initWorkCubie);
    }
  }
  fillQuarterTurnCompositions(edge4Move, N_EDGE4);

  // 6. ePermMove10 and mergeURtoDF (by enumerating all 40,320 G1 U/D edge permutations)
  // In G1, u4e edges (0..3) lie within slots 0..7, so comb(pos) is automatically in 0..69
  // and u = comb * 24 + perm lies directly in 0..1679.
  // Phase 2 generators: 0:U, 3:R2, 4:F2, 5:D, 8:L2, 9:B2; then U2, U', D2, D' by composition.
  const mU = ALL_MOVES[PHASE2_MOVES[0]];
  const mR2 = ALL_MOVES[PHASE2_MOVES[3]];
  const mF2 = ALL_MOVES[PHASE2_MOVES[4]];
  const mD = ALL_MOVES[PHASE2_MOVES[5]];
  const mL2 = ALL_MOVES[PHASE2_MOVES[8]];
  const mB2 = ALL_MOVES[PHASE2_MOVES[9]];
  resetCubie(initBaseCubie);
  for (let e = 0; e < N_EPERM; e++) {
    setEPerm(initBaseCubie, e);
    const u = getU4e(initBaseCubie);
    const d = getD4e(initBaseCubie);
    mergeURtoDF[u * N_MPERM + (d % 24)] = e;
    const row = e * N_MOVES10;
    multiplyEdgePerm(initBaseCubie, mU, initWorkCubie);
    ePermMove10[row] = getEPerm(initWorkCubie);
    multiplyEdgePerm(initBaseCubie, mR2, initWorkCubie);
    ePermMove10[row + 3] = getEPerm(initWorkCubie);
    multiplyEdgePerm(initBaseCubie, mF2, initWorkCubie);
    ePermMove10[row + 4] = getEPerm(initWorkCubie);
    multiplyEdgePerm(initBaseCubie, mD, initWorkCubie);
    ePermMove10[row + 5] = getEPerm(initWorkCubie);
    multiplyEdgePerm(initBaseCubie, mL2, initWorkCubie);
    ePermMove10[row + 8] = getEPerm(initWorkCubie);
    multiplyEdgePerm(initBaseCubie, mB2, initWorkCubie);
    ePermMove10[row + 9] = getEPerm(initWorkCubie);
  }
  for (let e = 0; e < N_EPERM; e++) {
    const row = e * N_MOVES10;
    const u1 = ePermMove10[row];
    const u2 = ePermMove10[u1 * N_MOVES10];
    const u3 = ePermMove10[u2 * N_MOVES10];
    ePermMove10[row + 1] = u2;
    ePermMove10[row + 2] = u3;
    const d1 = ePermMove10[row + 5];
    const d2 = ePermMove10[d1 * N_MOVES10 + 5];
    const d3 = ePermMove10[d2 * N_MOVES10 + 5];
    ePermMove10[row + 6] = d2;
    ePermMove10[row + 7] = d3;
  }

  // 7. mPermMove10
  resetCubie(initBaseCubie);
  for (let m = 0; m < N_MPERM; m++) {
    setMPerm(initBaseCubie, m);
    const row = m * N_MOVES10;
    for (let j = 0; j < N_MOVES10; j++) {
      multiplyEdgePerm(initBaseCubie, ALL_MOVES[PHASE2_MOVES[j]], initWorkCubie);
      mPermMove10[row + j] = getMPerm(initWorkCubie);
    }
  }

  // 8. cCombMove10
  resetCubie(initBaseCubie);
  for (let cc = 0; cc < N_CCOMB; cc++) {
    setCComb(initBaseCubie, cc);
    const row = cc * N_MOVES10;
    for (let j = 0; j < N_MOVES10; j++) {
      multiplyCornerPerm(initBaseCubie, ALL_MOVES[PHASE2_MOVES[j]], initWorkCubie);
      cCombMove10[row + j] = getCComb(initWorkCubie);
    }
  }

  // 9. eCombMove10
  resetCubie(initBaseCubie);
  for (let ec = 0; ec < N_ECOMB; ec++) {
    setEComb(initBaseCubie, ec);
    const row = ec * N_MOVES10;
    for (let j = 0; j < N_MOVES10; j++) {
      multiplyEdgePerm(initBaseCubie, ALL_MOVES[PHASE2_MOVES[j]], initWorkCubie);
      eCombMove10[row + j] = getEComb(initWorkCubie);
    }
  }

  moveTablesReady = true;
}

function ensureMoveTables(): void {
  if (!moveTablesReady) {
    initMoveTables();
  }
}

// --- Pruning tables (hybrid forward BFS + backward scan, dynamically generated at startup) ---

export type MoveTable = Uint8Array | Uint16Array;

export interface PairMoveTables {
  readonly moveA: MoveTable;
  readonly moveB: MoveTable;
  readonly sizeB: number;
}

export interface PruningTableSet {
  // Legacy Round 1 Phase 1 pruning tables (not auto-generated; built only on explicit call for tests)
  udSliceTwist: Uint8Array | null;
  udSliceFlip: Uint8Array | null;
  twistFlip: Uint8Array | null;
  // Phase 2 pruning tables
  mcPerm: Uint8Array;
  mePerm: Uint8Array;
  cCombEPerm: Uint8Array | null;
  eCombCPerm: Uint8Array | null;
}

// Phase 2 pruning tables (all Uint8Array, initialized to 255 before BFS).
// Index layouts:
// - mcPermPrun:       cPerm * 24 + mPerm
// - mePermPrun:       ePerm * 24 + mPerm  (chosen over mPerm * 40320 + ePerm for symmetry with mcPermPrun and fast generation)
export const mcPermPrun = new Uint8Array(N_MC_PERM);
export const mePermPrun = new Uint8Array(N_ME_PERM);

// Legacy Round 1 Phase 1 pruning tables (not auto-generated at startup; allocated/built via initLegacyPhase1PruningTables):
// - udSliceTwistPrun: udSlice * 2187 + twist
// - udSliceFlipPrun:  udSlice * 2048 + flip
// - twistFlipPrun:    twist * 2048 + flip
export let udSliceTwistPrun: Uint8Array | null = null;
export let udSliceFlipPrun: Uint8Array | null = null;
export let twistFlipPrun: Uint8Array | null = null;

// Stage 1.5 / V2 optional Phase 2 pruning tables (allocated and built when enabled via flags).
// - cCombEPermPrun (Stage 1.5): cComb * 40320 + ePerm
// - eCombCPermPrun (V2 P2):     eComb * 40320 + cPerm
export let cCombEPermPrun: Uint8Array | null = null;
export let eCombCPermPrun: Uint8Array | null = null;

export const pruningTables: PruningTableSet = {
  udSliceTwist: null,
  udSliceFlip: null,
  twistFlip: null,
  mcPerm: mcPermPrun,
  mePerm: mePermPrun,
  cCombEPerm: null,
  eCombCPerm: null,
};

const udSliceTwistMoves: PairMoveTables = {
  moveA: udSliceMove,
  moveB: twistMove,
  sizeB: N_TWIST,
};
const udSliceFlipMoves: PairMoveTables = {
  moveA: udSliceMove,
  moveB: flipMove,
  sizeB: N_FLIP,
};
const mcPermMoves: PairMoveTables = {
  moveA: cPermMove10,
  moveB: mPermMove10,
  sizeB: N_MPERM,
};
const mePermMoves: PairMoveTables = {
  moveA: ePermMove10,
  moveB: mPermMove10,
  sizeB: N_MPERM,
};
const cCombEPermMoves: PairMoveTables = {
  moveA: cCombMove10,
  moveB: ePermMove10,
  sizeB: N_EPERM,
};
const eCombCPermMoves: PairMoveTables = {
  moveA: eCombMove10,
  moveB: cPermMove10,
  sizeB: N_CPERM,
};
const twistFlipMoves: PairMoveTables = {
  moveA: twistMove,
  moveB: flipMove,
  sizeB: N_FLIP,
};

// Module-level shared BFS queue reused across pruning table builds and released after generation.
let pruningBfsQueue: Int32Array | null = null;
const bfsNextABase = new Int32Array(N_MOVES18);

function ensurePruningQueue(minSize: number): Int32Array {
  if (pruningBfsQueue === null || pruningBfsQueue.length < minSize) {
    pruningBfsQueue = new Int32Array(minSize);
  }
  return pruningBfsQueue;
}

export function releasePruningQueue(): void {
  pruningBfsQueue = null;
}

export function hasPruningQueue(): boolean {
  return pruningBfsQueue !== null;
}

// Generic pruning table builder using the SPEC hybrid BFS algorithm:
// - Forward BFS from index 0 while done < totalSize * 0.45
// - Backward scan once done >= totalSize * 0.45 until all reachable states are filled
export function generatePruningTable(
  totalSize: number,
  moves: PairMoveTables,
  numMoves: number,
  out?: Uint8Array,
): Uint8Array {
  const { moveA, moveB, sizeB } = moves;
  const sizeA = (totalSize / sizeB) | 0;
  if (totalSize <= 0 || sizeB <= 0 || sizeA * sizeB !== totalSize) {
    throw new Error('Invalid pruning table dimensions');
  }

  const prun = out ?? new Uint8Array(totalSize);
  if (prun.length !== totalSize) {
    throw new Error('Output pruning buffer length mismatch');
  }

  prun.fill(255);
  prun[0] = 0;

  const queue = ensurePruningQueue(totalSize);
  queue[0] = 0;
  let qHead = 0;
  let qTail = 1;
  let done = 1;
  let depth = 0;
  const forwardLimit = totalSize * 0.45;

  // Phase A: Forward BFS while done < totalSize * 0.45
  while (done < forwardLimit && qHead < qTail) {
    const levelEnd = qTail;
    const nextDepth = depth + 1;
    while (qHead < levelEnd) {
      const cur = queue[qHead++];
      const a = (cur / sizeB) | 0;
      const b = cur - a * sizeB;
      const rowA = a * numMoves;
      const rowB = b * numMoves;
      for (let m = 0; m < numMoves; m++) {
        const next = moveA[rowA + m] * sizeB + moveB[rowB + m];
        if (prun[next] === 255) {
          prun[next] = nextDepth;
          queue[qTail++] = next;
          done++;
        }
      }
    }
    depth = nextDepth;
  }

  // Phase B: Backward scan once done >= totalSize * 0.45
  const nextABase = numMoves <= bfsNextABase.length ? bfsNextABase : new Int32Array(numMoves);
  while (done < totalSize) {
    const nextDepth = depth + 1;
    const prevDone = done;
    let cur = 0;
    passLoop: for (let a = 0; a < sizeA; a++) {
      let aReady = false;
      for (let b = 0; b < sizeB; b++, cur++) {
        if (prun[cur] !== 255) continue;
        if (!aReady) {
          const rowA = a * numMoves;
          for (let m = 0; m < numMoves; m++) {
            nextABase[m] = moveA[rowA + m] * sizeB;
          }
          aReady = true;
        }
        const rowB = b * numMoves;
        for (let m = 0; m < numMoves; m++) {
          if (prun[nextABase[m] + moveB[rowB + m]] === depth) {
            prun[cur] = nextDepth;
            done++;
            if (done === totalSize) break passLoop;
            break;
          }
        }
      }
    }
    if (done === prevDone) break;
    depth = nextDepth;
  }

  return prun;
}

function getMaxEnabledPrunSize(): number {
  let maxSize = N_MC_PERM;
  if (N_ME_PERM > maxSize) maxSize = N_ME_PERM;
  if (ENABLE_CCOMB_EPERM && N_CCOMB_EPERM > maxSize) maxSize = N_CCOMB_EPERM;
  if (ENABLE_ECOMB_CPERM && N_ECOMB_CPERM > maxSize) maxSize = N_ECOMB_CPERM;
  return maxSize;
}

let pruningTablesReady = false;

export function initPruningTables(): void {
  ensureMoveTables();
  ensurePruningQueue(getMaxEnabledPrunSize());
  try {
    generatePruningTable(N_MC_PERM, mcPermMoves, N_MOVES10, mcPermPrun);
    generatePruningTable(N_ME_PERM, mePermMoves, N_MOVES10, mePermPrun);

    if (ENABLE_CCOMB_EPERM) {
      if (cCombEPermPrun === null) {
        cCombEPermPrun = new Uint8Array(N_CCOMB_EPERM);
      }
      generatePruningTable(N_CCOMB_EPERM, cCombEPermMoves, N_MOVES10, cCombEPermPrun);
      pruningTables.cCombEPerm = cCombEPermPrun;
    } else {
      cCombEPermPrun = null;
      pruningTables.cCombEPerm = null;
    }

    if (ENABLE_ECOMB_CPERM) {
      if (eCombCPermPrun === null) {
        eCombCPermPrun = new Uint8Array(N_ECOMB_CPERM);
      }
      generatePruningTable(N_ECOMB_CPERM, eCombCPermMoves, N_MOVES10, eCombCPermPrun);
      pruningTables.eCombCPerm = eCombCPermPrun;
    } else {
      eCombCPermPrun = null;
      pruningTables.eCombCPerm = null;
    }

    pruningTablesReady = true;
  } finally {
    releasePruningQueue();
  }
}

// Explicit builder for legacy Round 1 Phase 1 pruning tables (not called during startup; kept for tests).
export function initLegacyPhase1PruningTables(): {
  udSliceTwist: Uint8Array;
  udSliceFlip: Uint8Array;
  twistFlip: Uint8Array;
} {
  ensureMoveTables();
  ensurePruningQueue(N_TWIST_FLIP);
  try {
    if (udSliceTwistPrun === null) {
      udSliceTwistPrun = new Uint8Array(N_UDSLICE_TWIST);
    }
    generatePruningTable(N_UDSLICE_TWIST, udSliceTwistMoves, N_MOVES18, udSliceTwistPrun);
    pruningTables.udSliceTwist = udSliceTwistPrun;

    if (udSliceFlipPrun === null) {
      udSliceFlipPrun = new Uint8Array(N_UDSLICE_FLIP);
    }
    generatePruningTable(N_UDSLICE_FLIP, udSliceFlipMoves, N_MOVES18, udSliceFlipPrun);
    pruningTables.udSliceFlip = udSliceFlipPrun;

    if (twistFlipPrun === null) {
      twistFlipPrun = new Uint8Array(N_TWIST_FLIP);
    }
    generatePruningTable(N_TWIST_FLIP, twistFlipMoves, N_MOVES18, twistFlipPrun);
    pruningTables.twistFlip = twistFlipPrun;
  } finally {
    releasePruningQueue();
  }
  return {
    udSliceTwist: udSliceTwistPrun,
    udSliceFlip: udSliceFlipPrun,
    twistFlip: twistFlipPrun,
  };
}

function ensurePruningTables(): void {
  if (!pruningTablesReady) {
    initPruningTables();
  }
}

ensureMoveTables();
ensurePruningTables();

// --- V2 Step 1: D4h 16-symmetry module and FlipSlice symmetry class tables ---

export const N_SYM = 16;
export const N_FLIPSLICE_RAW = N_SLICE * N_FLIP;
export const N_FLIPSLICE_CLASS = 64430;

// D4h symmetry generators (preserving the U-D axis and G1):
// - SYM_F2: 180-degree rotation around the F-B axis (U<->D, R<->L, F->F, B->B).
// - SYM_U4: 90-degree clockwise rotation around the U-D axis (B->R->F->L->B; flips equatorial edges).
// - SYM_LR: left-right mirror reflection (R<->L; mirrored corner orientations encoded as 3..5 in D3).
export const SYM_F2: CubieState = makeCubie(
  [5, 4, 7, 6, 1, 0, 3, 2],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [6, 5, 4, 7, 2, 1, 0, 3, 9, 8, 11, 10],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);

export const SYM_U4: CubieState = makeCubie(
  [3, 0, 1, 2, 7, 4, 5, 6],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [3, 0, 1, 2, 7, 4, 5, 6, 11, 8, 9, 10],
  [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
);

export const SYM_LR: CubieState = makeCubie(
  [1, 0, 3, 2, 5, 4, 7, 6],
  [3, 3, 3, 3, 3, 3, 3, 3],
  [2, 1, 0, 3, 6, 5, 4, 7, 9, 8, 11, 10],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
);

// Dedicated module-level scratch buffers for symmetry cubie operations.
const symTmpCp = new Uint8Array(8);
const symTmpCo = new Uint8Array(8);
const symTmpEp = new Uint8Array(12);
const symTmpEo = new Uint8Array(12);
const symConjTmpCubie: CubieState = createSolvedCubie();
const symBaseCubie: CubieState = createSolvedCubie();
const symWorkCubie: CubieState = createSolvedCubie();

// Symmetry-aware cubie multiplication supporting mirrored corner orientations (co in 0..5 = D3):
// - Unmirrored o in 0..2 represents sticker map phi_o(k) = (o + k) mod 3.
// - Mirrored o = 3 + r (r in 0..2) represents sticker map phi_{3+r}(k) = (r - k) mod 3.
// Left-to-right product a * b applies a then b (phi_out = phi_b o phi_a), matching multiplyCubie on 0..2.
export function multiplySymCubie(a: CubieState, b: CubieState, out: CubieState): void {
  const aCp = a.cp;
  const aCo = a.co;
  const bCp = b.cp;
  const bCo = b.co;
  for (let i = 0; i < 8; i++) {
    const from = bCp[i];
    symTmpCp[i] = aCp[from];
    const oriA = aCo[from];
    const oriB = bCo[i];
    let ori: number;
    if (oriA < 3 && oriB < 3) {
      ori = oriA + oriB;
      if (ori >= 3) ori -= 3;
    } else if (oriA < 3) {
      ori = oriB - oriA;
      if (ori < 3) ori += 3;
    } else if (oriB < 3) {
      ori = oriA + oriB;
      if (ori >= 6) ori -= 3;
    } else {
      ori = oriB - oriA;
      if (ori < 0) ori += 3;
    }
    symTmpCo[i] = ori;
  }
  const aEp = a.ep;
  const aEo = a.eo;
  const bEp = b.ep;
  const bEo = b.eo;
  for (let i = 0; i < 12; i++) {
    const from = bEp[i];
    symTmpEp[i] = aEp[from];
    symTmpEo[i] = (aEo[from] + bEo[i]) & 1;
  }
  out.cp.set(symTmpCp);
  out.co.set(symTmpCo);
  out.ep.set(symTmpEp);
  out.eo.set(symTmpEo);
}

export function invertSymCubie(src: CubieState, out: CubieState): void {
  const sCp = src.cp;
  const sCo = src.co;
  const sEp = src.ep;
  const sEo = src.eo;
  for (let i = 0; i < 8; i++) {
    const p = sCp[i];
    symTmpCp[p] = i;
    const ori = sCo[i];
    symTmpCo[p] = ori >= 3 ? ori : ori === 0 ? 0 : 3 - ori;
  }
  for (let i = 0; i < 12; i++) {
    const p = sEp[i];
    symTmpEp[p] = i;
    symTmpEo[p] = sEo[i];
  }
  out.cp.set(symTmpCp);
  out.co.set(symTmpCo);
  out.ep.set(symTmpEp);
  out.eo.set(symTmpEo);
}

function symCubieEquals(a: CubieState, b: CubieState): boolean {
  for (let i = 0; i < 8; i++) {
    if (a.cp[i] !== b.cp[i] || a.co[i] !== b.co[i]) return false;
  }
  for (let i = 0; i < 12; i++) {
    if (a.ep[i] !== b.ep[i] || a.eo[i] !== b.eo[i]) return false;
  }
  return true;
}

// 16 D4h symmetry cubies in fixed order s = (f2 << 3) | (u4 << 1) | lr,
// representing S_s = F2^f2 * U4^u4 * LR^lr.
export const SYM_CUBIES: readonly CubieState[] = Array.from(
  { length: N_SYM },
  () => createSolvedCubie(),
);

export const symMult = new Uint8Array(N_SYM * N_SYM);
export const symInv = new Uint8Array(N_SYM);
export const moveConj = new Uint8Array(N_MOVES18 * N_SYM);
export const twistConj = new Uint16Array(N_TWIST * N_SYM);
export const udSliceConj = new Uint16Array(N_SLICE * N_SYM);
// Equatorial edge flip mask induced by odd-U4 conjugation on a udSlice representative (eo = 0).
export const udSliceFlipConj = new Uint16Array(N_SLICE * N_SYM);
export const flipConj = new Uint16Array(N_FLIP * N_SYM);

export const flipSliceRawToSym = new Int32Array(N_FLIPSLICE_RAW);
export const symState = new Uint16Array(N_FLIPSLICE_CLASS);
export const flipSliceClassToRaw = new Int32Array(N_FLIPSLICE_CLASS);
export const flipSliceMove = new Int32Array(N_FLIPSLICE_CLASS * N_MOVES18);

// Conjugation convention (uniform across all tables): Phi_s(C) = S_s * C * S_s^-1.
export function conjugateSymCubie(src: CubieState, s: number, out: CubieState): void {
  multiplySymCubie(SYM_CUBIES[s], src, symConjTmpCubie);
  multiplySymCubie(symConjTmpCubie, SYM_CUBIES[symInv[s]], out);
}

// Conjugates raw FlipSlice coordinate raw = udSlice * 2048 + flip by Phi_s in O(1) via
// intermediate tables: udSlice -> udSliceConj, flip -> flipConj ^ udSliceFlipConj.
export function conjFlipSlice(raw: number, s: number): number {
  const udSlice = raw >>> 11;
  const flip = raw & 2047;
  const uIdx = udSlice * N_SYM + s;
  return (udSliceConj[uIdx] << 11) | (flipConj[flip * N_SYM + s] ^ udSliceFlipConj[uIdx]);
}

export function initSymBaseTables(): void {
  // 1. Build all 16 symmetry cubies: S_s = F2^f2 * U4^u4 * LR^lr for s = (f2 << 3) | (u4 << 1) | lr
  for (let f2 = 0; f2 < 2; f2++) {
    for (let u4 = 0; u4 < 4; u4++) {
      for (let lr = 0; lr < 2; lr++) {
        const s = (f2 << 3) | (u4 << 1) | lr;
        resetCubie(symWorkCubie);
        if (f2 === 1) {
          multiplySymCubie(symWorkCubie, SYM_F2, symWorkCubie);
        }
        for (let k = 0; k < u4; k++) {
          multiplySymCubie(symWorkCubie, SYM_U4, symWorkCubie);
        }
        if (lr === 1) {
          multiplySymCubie(symWorkCubie, SYM_LR, symWorkCubie);
        }
        copyCubie(symWorkCubie, SYM_CUBIES[s]);
      }
    }
  }

  // 2. Build symMult and symInv from cubie composition
  symInv.fill(255);
  for (let a = 0; a < N_SYM; a++) {
    const row = a * N_SYM;
    for (let b = 0; b < N_SYM; b++) {
      multiplySymCubie(SYM_CUBIES[a], SYM_CUBIES[b], symWorkCubie);
      let found = -1;
      for (let c = 0; c < N_SYM; c++) {
        if (symCubieEquals(symWorkCubie, SYM_CUBIES[c])) {
          found = c;
          break;
        }
      }
      if (found < 0) {
        throw new Error(`D4h group closure failed for (${a}, ${b})`);
      }
      symMult[row + b] = found;
      if (found === 0) {
        symInv[a] = b;
      }
    }
    if (symInv[a] === 255) {
      throw new Error(`Missing inverse for symmetry ${a}`);
    }
  }

  // 3. Build moveConj: moveConj[m * 16 + s] = index of Phi_s(Move m) = S_s * Move_m * S_s^-1
  for (let m = 0; m < N_MOVES18; m++) {
    const row = m * N_SYM;
    for (let s = 0; s < N_SYM; s++) {
      conjugateSymCubie(ALL_MOVES[m], s, symWorkCubie);
      let found = -1;
      for (let m2 = 0; m2 < N_MOVES18; m2++) {
        if (symCubieEquals(symWorkCubie, ALL_MOVES[m2])) {
          found = m2;
          break;
        }
      }
      if (found < 0) {
        throw new Error(`Move conjugation failed for move=${m}, sym=${s}`);
      }
      moveConj[row + s] = found;
    }
  }

  // 4. Build twistConj: twistConj[t * 16 + s] = getTwist(Phi_s(rep(t)))
  resetCubie(symBaseCubie);
  for (let t = 0; t < N_TWIST; t++) {
    setTwist(symBaseCubie, t);
    const row = t * N_SYM;
    for (let s = 0; s < N_SYM; s++) {
      conjugateSymCubie(symBaseCubie, s, symWorkCubie);
      twistConj[row + s] = getTwist(symWorkCubie);
    }
  }

  // 5. Build udSliceConj and udSliceFlipConj from udSlice representatives (eo = 0)
  resetCubie(symBaseCubie);
  for (let u = 0; u < N_SLICE; u++) {
    setUdSlice(symBaseCubie, u);
    const row = u * N_SYM;
    for (let s = 0; s < N_SYM; s++) {
      conjugateSymCubie(symBaseCubie, s, symWorkCubie);
      udSliceConj[row + s] = getUdSlice(symWorkCubie);
      udSliceFlipConj[row + s] = getFlip(symWorkCubie);
    }
  }

  // 6. Build flipConj from flip representatives (ep = identity)
  resetCubie(symBaseCubie);
  for (let f = 0; f < N_FLIP; f++) {
    setFlip(symBaseCubie, f);
    const row = f * N_SYM;
    for (let s = 0; s < N_SYM; s++) {
      conjugateSymCubie(symBaseCubie, s, symWorkCubie);
      flipConj[row + s] = getFlip(symWorkCubie);
    }
  }
}

export function initFlipSliceClasses(): number {
  flipSliceRawToSym.fill(-1);
  symState.fill(0);
  let cls = 0;
  for (let raw = 0; raw < N_FLIPSLICE_RAW; raw++) {
    if (flipSliceRawToSym[raw] !== -1) continue;
    if (cls >= N_FLIPSLICE_CLASS) {
      throw new Error(`FlipSlice symmetry class overflow at raw=${raw}`);
    }
    flipSliceClassToRaw[cls] = raw;
    const uRow = (raw >>> 11) * N_SYM;
    const fRow = (raw & 2047) * N_SYM;
    const clsShifted = cls << 4;
    let stateMask = 0;
    for (let s = 0; s < N_SYM; s++) {
      const sInv = symInv[s];
      const uIdx = uRow + sInv;
      const raw2 = (udSliceConj[uIdx] << 11) | (flipConj[fRow + sInv] ^ udSliceFlipConj[uIdx]);
      if (flipSliceRawToSym[raw2] === -1) {
        flipSliceRawToSym[raw2] = clsShifted | s;
      }
      if (raw2 === raw) {
        stateMask |= 1 << s;
      }
    }
    symState[cls] = stateMask;
    cls++;
  }
  if (cls !== N_FLIPSLICE_CLASS) {
    throw new Error(`Expected ${N_FLIPSLICE_CLASS} FlipSlice classes, got ${cls}`);
  }
  return cls;
}

export function initFlipSliceMove(): void {
  ensureMoveTables();
  for (let cls = 0; cls < N_FLIPSLICE_CLASS; cls++) {
    const rep = flipSliceClassToRaw[cls];
    const uRow = (rep >>> 11) * N_MOVES18;
    const fRow = (rep & 2047) * N_MOVES18;
    const outRow = cls * N_MOVES18;
    for (let m = 0; m < N_MOVES18; m++) {
      const nextRaw = (udSliceMove[uRow + m] << 11) | flipMove[fRow + m];
      flipSliceMove[outRow + m] = flipSliceRawToSym[nextRaw];
    }
  }
}

let symTablesReady = false;

export function initSymTables(): void {
  ensureMoveTables();
  initSymBaseTables();
  initFlipSliceClasses();
  initFlipSliceMove();
  symTablesReady = true;
}

function ensureSymTables(): void {
  if (!symTablesReady) {
    initSymTables();
  }
}

ensureSymTables();

// --- V2 Step 2: Phase 1 3-coordinate FlipSliceTwistPrun table (4-bit packed) ---

export const P1_PRUN_CAP = 9;
export const N_FLIPSLICE_TWIST = N_FLIPSLICE_CLASS * N_TWIST;
export const N_FLIPSLICE_TWIST_BYTES = N_FLIPSLICE_TWIST / 2;
export const P1_BFS_QUEUE_SIZE = 4_000_000;

export const flipSliceTwistPrun = new Uint8Array(N_FLIPSLICE_TWIST_BYTES);
export const fsMinDist = new Uint8Array(N_FLIPSLICE_CLASS);
export let lastP1PrunQueueCount = 0;
let p1PrunReady = false;
let currentP1PrunCap = P1_PRUN_CAP;

export function getPrun4(idx: number): number {
  return (flipSliceTwistPrun[idx >>> 1] >>> ((idx & 1) << 2)) & 15;
}

export function setPrun4(idx: number, val: number): void {
  const byteIdx = idx >>> 1;
  const shift = (idx & 1) << 2;
  flipSliceTwistPrun[byteIdx] =
    (flipSliceTwistPrun[byteIdx] & ~(15 << shift)) | ((val & 15) << shift);
}

export function buildFlipSliceTwistPrun(cap: number = P1_PRUN_CAP): Uint8Array {
  if (!Number.isInteger(cap) || cap < 1 || cap > 15) {
    throw new Error(`Invalid P1 pruning cap: ${cap}`);
  }
  ensureMoveTables();
  ensureSymTables();

  const prun = flipSliceTwistPrun;
  prun.fill((cap << 4) | cap);
  setPrun4(0, 0);

  const minDist = fsMinDist;
  minDist.fill(cap);
  minDist[0] = 0;

  const bfsQueue = ensurePruningQueue(P1_BFS_QUEUE_SIZE);
  const queueCap = bfsQueue.length;
  const fsMove = flipSliceMove;
  const twMove = twistMove;
  const twConj = twistConj;
  const sState = symState;

  try {
    bfsQueue[0] = 0;
    let head = 0;
    let tail = 1;
    const maxExpandDepth = cap - 2;

    for (let depth = 0; depth <= maxExpandDepth; depth++) {
      const levelEnd = tail;
      const nextDepth = depth + 1;
      const enqueueNext = nextDepth <= maxExpandDepth;

      while (head < levelEnd) {
        const cur = bfsQueue[head++];
        const fs = (cur / N_TWIST) | 0;
        const tw = cur - fs * N_TWIST;
        const fsRow = fs * N_MOVES18;
        const twRow = tw * N_MOVES18;

        for (let m = 0; m < N_MOVES18; m++) {
          const packed = fsMove[fsRow + m];
          const nfs = packed >>> 4;
          const ns = packed & 15;
          const ntw = twConj[twMove[twRow + m] * N_SYM + ns];
          const nIdx = nfs * N_TWIST + ntw;

          const byteIdx = nIdx >>> 1;
          const byteVal = prun[byteIdx];
          const shift = (nIdx & 1) << 2;
          if (((byteVal >>> shift) & 15) === cap) {
            prun[byteIdx] = (byteVal & ~(15 << shift)) | (nextDepth << shift);
            if (minDist[nfs] === cap) {
              minDist[nfs] = nextDepth;
            }
            if (enqueueNext) {
              if (tail >= queueCap) {
                throw new Error(
                  `FlipSliceTwistPrun BFS queue overflow at depth ${nextDepth} (cap=${cap})`,
                );
              }
              bfsQueue[tail++] = nIdx;
            }
            const mask = sState[nfs];
            if (mask > 1) {
              const nfsBase = nfs * N_TWIST;
              const ntwRow = ntw * N_SYM;
              let remMask = mask >>> 1;
              let s = 1;
              while (remMask !== 0) {
                if ((remMask & 1) !== 0) {
                  const eqIdx = nfsBase + twConj[ntwRow + s];
                  const eqByteIdx = eqIdx >>> 1;
                  const eqShift = (eqIdx & 1) << 2;
                  prun[eqByteIdx] =
                    (prun[eqByteIdx] & ~(15 << eqShift)) | (nextDepth << eqShift);
                }
                remMask >>>= 1;
                s++;
              }
            }
          }
        }
      }
    }

    lastP1PrunQueueCount = tail;
    currentP1PrunCap = cap;
    p1PrunReady = true;
  } finally {
    releasePruningQueue();
  }

  return prun;
}

function ensureFlipSliceTwistPrun(): void {
  if (!p1PrunReady) {
    buildFlipSliceTwistPrun(P1_PRUN_CAP);
  }
}

ensureFlipSliceTwistPrun();

// --- Phase 1 / Phase 2 IDA* search engine (6 views, SymCoord Phase 1, 2-stage probe, staged maxDep2) ---

export const WORK_P1_NODE = 1;
export const WORK_PROBE_FAST = 2;
export const WORK_PROBE_FULL = 8;
export const WORK_P2_NODE = 1;

export const TOTAL_WORK_BUDGET = 50_000_000;
export const MAX_PER_CUBE = Math.floor(TOTAL_WORK_BUDGET * 0.2);
export const MIN_RESERVE_PER_CUBE = 200_000;
export const PASS1_BUDGET_TOTAL = 30_000;
export const PASS1_BUDGET_PER_VIEW = Math.floor(PASS1_BUDGET_TOTAL / 6);
export const PASS1_TARGET_LEN = 20;
export const PASS1_MAX_D2 = 10;
export const PASS2_FAST_MAX_D2 = 8;
export const PASS2_SECOND_MIN_D2 = 9;
export const PASS2_UNFOUND_MAX_D2 = 12;
export const PASS2_SEQ_MAX_D1 = 8;
export const EARLY_STOP_LEN = 14;
export const EMERGENCY_MAX_D2 = 14;
export const EMERGENCY_WORK_BUDGET = 100_000;
export const MAX_P2_NODES_PER_PROBE = 100_000;

export const MAX_PHASE1_DEPTH = 12;
export const DEFAULT_PHASE2_WORK_LIMIT = 500_000_000;

const N_VIEWS = 6;
const MAX_SEARCH_DEPTH = 40;
const P1_STACK_SIZE = MAX_SEARCH_DEPTH + 1;
const PASS2_EXT_MAX_D1 = MAX_SEARCH_DEPTH - PASS2_FAST_MAX_D2;
const INF_LEN = 255;
const NO_FACE = 6;

// Map 18-move index (0..17) and Phase 2 10-move index (0..9) to face index (0..5: U,R,F,D,L,B).
export const MOVE18_FACE = new Uint8Array([
  0, 0, 0,
  1, 1, 1,
  2, 2, 2,
  3, 3, 3,
  4, 4, 4,
  5, 5, 5,
]);
export const PHASE2_MOVE_FACE = new Uint8Array([0, 0, 0, 1, 2, 3, 3, 3, 4, 5]);

// Eight moves outside G1 allowed as the final Phase 1 move when depth1 >= 1 (SPEC fixed order):
// R, R', F, F', L, L', B, B'.
export const PHASE1_LAST_MOVES = new Uint8Array([3, 5, 6, 8, 12, 14, 15, 17]);
const IS_PHASE1_LAST_MOVE = new Uint8Array(N_MOVES18);
for (let i = 0; i < PHASE1_LAST_MOVES.length; i++) {
  IS_PHASE1_LAST_MOVE[PHASE1_LAST_MOVES[i]] = 1;
}

function isMoveAllowedAfter(nextFace: number, lastFace: number, checkOppositeOrder: boolean): boolean {
  if (lastFace === NO_FACE) return true;
  if (nextFace === lastFace) return false;
  if (checkOppositeOrder && lastFace === nextFace + 3) return false;
  return true;
}

function buildAllowedMoveTable(
  sourceMoves: Uint8Array,
  faceLookup: Uint8Array,
  checkOppositeOrder: boolean,
): readonly Uint8Array[] {
  const table: Uint8Array[] = new Array<Uint8Array>(7);
  for (let lastFace = 0; lastFace <= NO_FACE; lastFace++) {
    let count = 0;
    for (let i = 0; i < sourceMoves.length; i++) {
      if (isMoveAllowedAfter(faceLookup[sourceMoves[i]], lastFace, checkOppositeOrder)) {
        count++;
      }
    }
    const list = new Uint8Array(count);
    let idx = 0;
    for (let i = 0; i < sourceMoves.length; i++) {
      const mv = sourceMoves[i];
      if (isMoveAllowedAfter(faceLookup[mv], lastFace, checkOppositeOrder)) {
        list[idx++] = mv;
      }
    }
    table[lastFace] = list;
  }
  return table;
}

const ALL_MOVES18_INDICES = new Uint8Array([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
]);
const ALL_MOVES10_INDICES = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

// Precomputed normalized move lists indexed by lastFace (0..5) or NO_FACE (6).
const P1_MOVES_BY_LAST_FACE: readonly Uint8Array[] = buildAllowedMoveTable(
  ALL_MOVES18_INDICES,
  MOVE18_FACE,
  true,
);
const P1_LAST8_BY_LAST_FACE: readonly Uint8Array[] = buildAllowedMoveTable(
  PHASE1_LAST_MOVES,
  MOVE18_FACE,
  true,
);
const P2_FIRST_MOVES_BY_P1_FACE: readonly Uint8Array[] = buildAllowedMoveTable(
  ALL_MOVES10_INDICES,
  PHASE2_MOVE_FACE,
  false,
);
const P2_MOVES_BY_LAST_FACE: readonly Uint8Array[] = buildAllowedMoveTable(
  ALL_MOVES10_INDICES,
  PHASE2_MOVE_FACE,
  true,
);

// Reusable module-level search workspace (zero allocations inside search loops).
const p1Path = new Uint8Array(P1_STACK_SIZE);
const p2Path = new Uint8Array(MAX_SEARCH_DEPTH);
const p1FsSymStack = new Int32Array(P1_STACK_SIZE);
const p1SymStack = new Uint8Array(P1_STACK_SIZE);
const p1TwistStack = new Uint16Array(P1_STACK_SIZE);
const p1CPermStack = new Uint16Array(P1_STACK_SIZE);
const p1M4eStack = new Uint16Array(P1_STACK_SIZE);
const p1U4eStack = new Uint16Array(P1_STACK_SIZE);
const p1D4eStack = new Uint16Array(P1_STACK_SIZE);
const bestRawMoves = new Uint8Array(MAX_SEARCH_DEPTH);

// Per-view initial coordinates for the 6 views (populated once per cube).
const viewFsSym = new Int32Array(N_VIEWS);
const viewSym = new Uint8Array(N_VIEWS);
const viewTwist = new Uint16Array(N_VIEWS);
const viewCPerm = new Uint16Array(N_VIEWS);
const viewU4e = new Uint16Array(N_VIEWS);
const viewD4e = new Uint16Array(N_VIEWS);
const viewM4e = new Uint16Array(N_VIEWS);
const viewInitH1 = new Uint8Array(N_VIEWS);
const viewCubieCur: CubieState = createSolvedCubie();
const viewCubieInv: CubieState = createSolvedCubie();

let p1Valid1 = 0;
let p1Valid2 = 0;
let curView = 0;
let curTargetD1 = 0;
let curMinD2 = 0;
let curMaxD2 = 0;
let curMaxD2Cap = 0;
let curUnfoundMaxD2 = 0;
let curStopLen = 0;

let bestLen = INF_LEN;
let bestView = 0;
let maxD1Reached = 0;

let searchWork = 0;
let searchWorkLimit = DEFAULT_PHASE2_WORK_LIMIT;
let curPhaseWorkCap = DEFAULT_PHASE2_WORK_LIMIT;
let curSoftBudget = DEFAULT_PHASE2_WORK_LIMIT;
let searchAborted = false;
let searchStopReached = false;

export interface SolveResult {
  moves: number[] | null;
  usedWork: number;
  view: number;
  softBudget: number;
  hardBudget: number;
  usedEmergency: boolean;
  maxD1: number;
}

export function getSearchWork(): number {
  return searchWork;
}

export function wasSearchAborted(): boolean {
  return searchAborted;
}

export function formatMoves(moves: readonly number[]): string {
  if (moves.length === 0) return '';
  let out = MOVE_NAMES[moves[0]];
  for (let i = 1; i < moves.length; i++) {
    out += ' ' + MOVE_NAMES[moves[i]];
  }
  return out;
}

export function getPhase1LowerBound(twist: number, flip: number, udSlice: number): number {
  if (udSliceTwistPrun === null || udSliceFlipPrun === null || twistFlipPrun === null) {
    initLegacyPhase1PruningTables();
  }
  let h = 0;
  if (udSliceTwistPrun !== null) {
    h = udSliceTwistPrun[udSlice * N_TWIST + twist];
  }
  if (udSliceFlipPrun !== null) {
    const hf = udSliceFlipPrun[(udSlice << 11) | flip];
    if (hf > h) h = hf;
  }
  if (twistFlipPrun !== null) {
    const htf = twistFlipPrun[(twist << 11) | flip];
    if (htf > h) h = htf;
  }
  return h;
}

export function getPhase2LowerBound(
  cPerm: number,
  ePerm: number,
  mPerm: number,
  cComb: number = cPermToCComb[cPerm],
  eComb: number = cPermToCComb[ePerm],
): number {
  let h = mcPermPrun[cPerm * N_MPERM + mPerm];
  const he = mePermPrun[ePerm * N_MPERM + mPerm];
  if (he > h) h = he;
  if (ENABLE_CCOMB_EPERM && cCombEPermPrun !== null) {
    const hce = cCombEPermPrun[cComb * N_EPERM + ePerm];
    if (hce > h) h = hce;
  }
  if (ENABLE_ECOMB_CPERM && eCombCPermPrun !== null) {
    const hec = eCombCPermPrun[eComb * N_CPERM + cPerm];
    if (hec > h) h = hec;
  }
  return h;
}

function storeViewCoords(view: number, state: CubieState): void {
  const tw = getTwist(state);
  const raw = (getUdSlice(state) << 11) | getFlip(state);
  const packed = flipSliceRawToSym[raw];
  const fsSym = packed >>> 4;
  const sym = packed & 15;
  viewFsSym[view] = fsSym;
  viewSym[view] = sym;
  viewTwist[view] = tw;
  viewCPerm[view] = getCPerm(state);
  viewU4e[view] = getU4e(state);
  viewD4e[view] = getD4e(state);
  viewM4e[view] = getM4e(state);
  viewInitH1[view] = getPrun4(fsSym * N_TWIST + twistConj[(tw << 4) | sym]);
}

function initAllViewCoords(state: CubieState): void {
  // 0: S, 1: R120^-1*S*R120, 2: R120^-2*S*R120^2
  storeViewCoords(0, state);
  conjugateR120(state, viewCubieCur);
  storeViewCoords(1, viewCubieCur);
  conjugateR120(viewCubieCur, viewCubieCur);
  storeViewCoords(2, viewCubieCur);

  // 3: S^-1, 4: R120^-1*S^-1*R120, 5: R120^-2*S^-1*R120^2
  invertCubie(state, viewCubieInv);
  storeViewCoords(3, viewCubieInv);
  conjugateR120(viewCubieInv, viewCubieCur);
  storeViewCoords(4, viewCubieCur);
  conjugateR120(viewCubieCur, viewCubieCur);
  storeViewCoords(5, viewCubieCur);
}

function updateCurMaxD2(): void {
  if (bestLen < INF_LEN) {
    const byBest = bestLen - 1 - curTargetD1;
    curMaxD2 = byBest < curMaxD2Cap ? byBest : curMaxD2Cap;
  } else {
    curMaxD2 = curUnfoundMaxD2;
  }
}

function recordSolution(view: number, d1: number, d2: number): void {
  const total = d1 + d2;
  if (total >= bestLen) return;
  const wasUnfound = bestLen >= INF_LEN;
  bestLen = total;
  bestView = view;
  for (let i = 0; i < d1; i++) {
    bestRawMoves[i] = p1Path[i];
  }
  for (let i = 0; i < d2; i++) {
    bestRawMoves[d1 + i] = PHASE2_MOVES[p2Path[i]];
  }
  if (wasUnfound) {
    const nextCap = curPhaseWorkCap < curSoftBudget ? curPhaseWorkCap : curSoftBudget;
    if (nextCap < searchWorkLimit) {
      searchWorkLimit = nextCap;
    }
  }
  updateCurMaxD2();
}

function searchPhase2Dfs(
  cPerm: number,
  ePerm: number,
  mPerm: number,
  cComb: number,
  eComb: number,
  rem: number,
  ply: number,
  lastFace: number,
): boolean {
  if (searchWork >= searchWorkLimit) {
    searchAborted = true;
    return false;
  }
  searchWork += WORK_P2_NODE;

  const allowed = ply === 0 ? P2_FIRST_MOVES_BY_P1_FACE[lastFace] : P2_MOVES_BY_LAST_FACE[lastFace];
  const mRow = mPerm * N_MOVES10;
  const cRow = cPerm * N_MOVES10;
  const eRow = ePerm * N_MOVES10;

  if (rem === 1) {
    for (let i = 0; i < allowed.length; i++) {
      const j = allowed[i];
      if (mPermMove10[mRow + j] !== 0) continue;
      if (cPermMove10[cRow + j] !== 0) continue;
      if (ePermMove10[eRow + j] !== 0) continue;
      p2Path[ply] = j;
      return true;
    }
    return false;
  }

  const nextRem = rem - 1;
  const ccPrun = ENABLE_CCOMB_EPERM ? cCombEPermPrun : null;
  const ccRow = ccPrun !== null ? cComb * N_MOVES10 : 0;
  const ecPrun = ENABLE_ECOMB_CPERM ? eCombCPermPrun : null;
  const ecRow = ecPrun !== null ? eComb * N_MOVES10 : 0;

  for (let i = 0; i < allowed.length; i++) {
    const j = allowed[i];
    const nm = mPermMove10[mRow + j];
    const nc = cPermMove10[cRow + j];
    const hmc = mcPermPrun[nc * N_MPERM + nm];
    if (hmc > nextRem) continue;
    const ne = ePermMove10[eRow + j];
    const hme = mePermPrun[ne * N_MPERM + nm];
    if (hme > nextRem) continue;
    let ncc = 0;
    if (ccPrun !== null) {
      ncc = cCombMove10[ccRow + j];
      if (ccPrun[ncc * N_EPERM + ne] > nextRem) continue;
    }
    let nec = 0;
    if (ecPrun !== null) {
      nec = eCombMove10[ecRow + j];
      if (ecPrun[nec * N_CPERM + nc] > nextRem) continue;
    }
    // Already solved before exhausting remaining depth: skip non-minimal identity loops.
    if (hmc === 0 && hme === 0) continue;

    p2Path[ply] = j;
    if (searchPhase2Dfs(nc, ne, nm, ncc, nec, nextRem, ply + 1, PHASE2_MOVE_FACE[j])) {
      return true;
    }
    if (searchAborted) return false;
  }
  return false;
}

// Probes a G1 state reached at depth1, updating bestLen if a shorter solution is found.
// Uses two-stage lazy coordinate synchronization and a per-probe Phase 2 node limit.
// Returns true iff the enclosing Phase 1 DFS for this depth1 must unwind immediately
// (work limit reached, target stop length reached, or no further improvement possible at curTargetD1).
function probeG1(p1LastFace: number): boolean {
  if (curMaxD2 < curMinD2) return true;
  if (searchWork + WORK_PROBE_FAST > searchWorkLimit) {
    searchAborted = true;
    return true;
  }

  const d1 = curTargetD1;

  // Stage 1: sync cPerm and m4e only, check mcPermPrun lower bound h2a
  for (let i = p1Valid1; i < d1; i++) {
    const mv = p1Path[i];
    p1CPermStack[i + 1] = cPermMove18[p1CPermStack[i] * N_MOVES18 + mv];
    p1M4eStack[i + 1] = edge4Move[p1M4eStack[i] * N_MOVES18 + mv];
  }
  p1Valid1 = d1;

  const cPerm = p1CPermStack[d1];
  const mPerm = p1M4eStack[d1] - 11856;
  const h2a = mcPermPrun[cPerm * N_MPERM + mPerm];
  if (h2a > curMaxD2) {
    searchWork += WORK_PROBE_FAST;
    if (searchWork >= searchWorkLimit) {
      searchAborted = true;
      return true;
    }
    return false;
  }

  // Stage 2: sync u4e and d4e, compute full 4-table Phase 2 lower bound h2
  if (searchWork + WORK_PROBE_FULL > searchWorkLimit) {
    searchAborted = true;
    return true;
  }
  searchWork += WORK_PROBE_FULL;

  for (let i = p1Valid2; i < d1; i++) {
    const mv = p1Path[i];
    p1U4eStack[i + 1] = edge4Move[p1U4eStack[i] * N_MOVES18 + mv];
    p1D4eStack[i + 1] = edge4Move[p1D4eStack[i] * N_MOVES18 + mv];
  }
  p1Valid2 = d1;

  const u4e = p1U4eStack[d1];
  const d4e = p1D4eStack[d1];
  const ePerm = mergeURtoDF[u4e * N_MPERM + (d4e % 24)];
  const cComb = cPermToCComb[cPerm];
  const eComb = eCombFromU4eComb((u4e / 24) | 0);

  let h2 = h2a;
  const he = mePermPrun[ePerm * N_MPERM + mPerm];
  if (he > h2) h2 = he;
  if (h2 > curMaxD2) {
    if (searchWork >= searchWorkLimit) {
      searchAborted = true;
      return true;
    }
    return false;
  }
  if (ENABLE_CCOMB_EPERM && cCombEPermPrun !== null) {
    const hce = cCombEPermPrun[cComb * N_EPERM + ePerm];
    if (hce > h2) h2 = hce;
    if (h2 > curMaxD2) {
      if (searchWork >= searchWorkLimit) {
        searchAborted = true;
        return true;
      }
      return false;
    }
  }
  if (ENABLE_ECOMB_CPERM && eCombCPermPrun !== null) {
    const hec = eCombCPermPrun[eComb * N_CPERM + cPerm];
    if (hec > h2) h2 = hec;
    if (h2 > curMaxD2) {
      if (searchWork >= searchWorkLimit) {
        searchAborted = true;
        return true;
      }
      return false;
    }
  }

  if (h2 === 0) {
    if (curMinD2 > 0) {
      if (searchWork >= searchWorkLimit) {
        searchAborted = true;
        return true;
      }
      return false;
    }
    recordSolution(curView, d1, 0);
    if (bestLen <= curStopLen) {
      searchStopReached = true;
    } else if (searchWork >= searchWorkLimit) {
      searchAborted = true;
    }
    // bestLen <= d1 now, so curMaxD2 < 0 and no further path at d1 can beat bestLen.
    return true;
  }

  const startD2 = h2 > curMinD2 ? h2 : curMinD2;
  if (startD2 > curMaxD2) {
    if (searchWork >= searchWorkLimit) {
      searchAborted = true;
      return true;
    }
    return false;
  }

  const savedWorkLimit = searchWorkLimit;
  const probeCap = searchWork + MAX_P2_NODES_PER_PROBE * WORK_P2_NODE;
  if (probeCap < savedWorkLimit) {
    searchWorkLimit = probeCap;
  }

  for (let d2 = startD2; d2 <= curMaxD2; d2++) {
    if (searchPhase2Dfs(cPerm, ePerm, mPerm, cComb, eComb, d2, 0, p1LastFace)) {
      searchWorkLimit = savedWorkLimit;
      recordSolution(curView, d1, d2);
      if (bestLen <= curStopLen) {
        searchStopReached = true;
        return true;
      }
      if (searchWork >= searchWorkLimit) {
        searchAborted = true;
        return true;
      }
      if (curMaxD2 < curMinD2) {
        return true;
      }
      // Found shortest Phase 2 for this G1 state; continue enumerating remaining Phase 1 paths.
      return false;
    }
    if (searchAborted) {
      searchWorkLimit = savedWorkLimit;
      if (searchWork >= searchWorkLimit) {
        return true;
      }
      // Reached per-probe Phase 2 node limit only; safely abort this probe and continue Phase 1.
      searchAborted = false;
      return false;
    }
  }

  searchWorkLimit = savedWorkLimit;
  if (searchWork >= searchWorkLimit) {
    searchAborted = true;
    return true;
  }
  return false;
}

// Enumerates Phase 1 paths at curTargetD1 using SymCoord state (fsSym, sym, twist)
// stored in per-depth stacks, calling probeG1 on each G1 hit.
// Returns true iff DFS must unwind immediately (budget abort, stop target reached, or curMaxD2 < curMinD2).
function searchPhase1Dfs(rem: number, ply: number, lastFace: number): boolean {
  if (searchWork >= searchWorkLimit) {
    searchAborted = true;
    return true;
  }
  searchWork += WORK_P1_NODE;

  const fsSym = p1FsSymStack[ply];
  const sym = p1SymStack[ply];
  const twist = p1TwistStack[ply];
  const fsRow = fsSym * N_MOVES18;
  const twRow = twist * N_MOVES18;

  if (rem === 1) {
    const allowed8 = P1_LAST8_BY_LAST_FACE[lastFace];
    for (let i = 0; i < allowed8.length; i++) {
      const mv = allowed8[i];
      const mConj = moveConj[(mv << 4) | sym];
      const packed = flipSliceMove[fsRow + mConj];
      const nextFsSym = packed >>> 4;
      if (nextFsSym !== 0) continue;
      const nextSym = symMult[((packed & 15) << 4) | sym];
      const nextTwist = twistMove[twRow + mv];
      if (twistConj[(nextTwist << 4) | nextSym] !== 0) continue;

      p1FsSymStack[ply + 1] = 0;
      p1SymStack[ply + 1] = nextSym;
      p1TwistStack[ply + 1] = nextTwist;
      p1Path[ply] = mv;
      if (ply < p1Valid1) p1Valid1 = ply;
      if (ply < p1Valid2) p1Valid2 = ply;
      if (probeG1(MOVE18_FACE[mv])) return true;
    }
    return false;
  }

  const nextRem = rem - 1;
  const checkPrun = nextRem < currentP1PrunCap;
  const allowed = P1_MOVES_BY_LAST_FACE[lastFace];

  if (checkPrun) {
    for (let i = 0; i < allowed.length; i++) {
      const mv = allowed[i];
      const mConj = moveConj[(mv << 4) | sym];
      const packed = flipSliceMove[fsRow + mConj];
      const nextFsSym = packed >>> 4;
      if (fsMinDist[nextFsSym] > nextRem) continue;
      const nextSym = symMult[((packed & 15) << 4) | sym];
      const nextTwist = twistMove[twRow + mv];
      const idx = nextFsSym * N_TWIST + twistConj[(nextTwist << 4) | nextSym];
      if (((flipSliceTwistPrun[idx >>> 1] >>> ((idx & 1) << 2)) & 15) > nextRem) continue;

      p1FsSymStack[ply + 1] = nextFsSym;
      p1SymStack[ply + 1] = nextSym;
      p1TwistStack[ply + 1] = nextTwist;
      p1Path[ply] = mv;
      if (ply < p1Valid1) p1Valid1 = ply;
      if (ply < p1Valid2) p1Valid2 = ply;
      if (searchPhase1Dfs(nextRem, ply + 1, MOVE18_FACE[mv])) {
        return true;
      }
    }
  } else {
    for (let i = 0; i < allowed.length; i++) {
      const mv = allowed[i];
      const mConj = moveConj[(mv << 4) | sym];
      const packed = flipSliceMove[fsRow + mConj];
      const nextFsSym = packed >>> 4;
      const nextSym = symMult[((packed & 15) << 4) | sym];
      const nextTwist = twistMove[twRow + mv];

      p1FsSymStack[ply + 1] = nextFsSym;
      p1SymStack[ply + 1] = nextSym;
      p1TwistStack[ply + 1] = nextTwist;
      p1Path[ply] = mv;
      if (ply < p1Valid1) p1Valid1 = ply;
      if (ply < p1Valid2) p1Valid2 = ply;
      if (searchPhase1Dfs(nextRem, ply + 1, MOVE18_FACE[mv])) {
        return true;
      }
    }
  }
  return false;
}

// Runs Phase 1 enumeration + Phase 2 probing for a single (view, depth1), optionally restricted
// to a fixed initial move fixedMove0 (0..17), or -1 for unrestricted.
function searchPhase1AtDepth(
  view: number,
  depth1: number,
  fixedMove0: number,
  minD2: number,
  maxD2Cap: number,
  unfoundMaxD2: number,
  stopLen: number,
): void {
  if (depth1 < viewInitH1[view]) return;
  curView = view;
  curTargetD1 = depth1;
  curMinD2 = minD2;
  curMaxD2Cap = maxD2Cap;
  curUnfoundMaxD2 = unfoundMaxD2;
  curStopLen = stopLen;
  updateCurMaxD2();
  if (curMaxD2 < curMinD2) return;

  if (searchWork >= searchWorkLimit) {
    searchAborted = true;
    return;
  }

  const fsSym0 = viewFsSym[view];
  const sym0 = viewSym[view];
  const tw0 = viewTwist[view];

  p1FsSymStack[0] = fsSym0;
  p1SymStack[0] = sym0;
  p1TwistStack[0] = tw0;
  p1CPermStack[0] = viewCPerm[view];
  p1M4eStack[0] = viewM4e[view];
  p1U4eStack[0] = viewU4e[view];
  p1D4eStack[0] = viewD4e[view];
  p1Valid1 = 0;
  p1Valid2 = 0;

  if (depth1 === 0) {
    if (depth1 > maxD1Reached) maxD1Reached = depth1;
    probeG1(NO_FACE);
    return;
  }

  if (fixedMove0 < 0) {
    if (depth1 > maxD1Reached) maxD1Reached = depth1;
    searchPhase1Dfs(depth1, 0, NO_FACE);
    return;
  }

  // Restricted initial move (used by Pass 2 round-robin at depth1 >= 9).
  const mConj = moveConj[(fixedMove0 << 4) | sym0];
  const packed = flipSliceMove[fsSym0 * N_MOVES18 + mConj];
  const nextFsSym = packed >>> 4;

  if (depth1 === 1) {
    if (IS_PHASE1_LAST_MOVE[fixedMove0] === 0) return;
    if (nextFsSym !== 0) return;
    const nextSym = symMult[((packed & 15) << 4) | sym0];
    const nextTwist = twistMove[tw0 * N_MOVES18 + fixedMove0];
    if (twistConj[(nextTwist << 4) | nextSym] !== 0) return;
    if (depth1 > maxD1Reached) maxD1Reached = depth1;
    p1FsSymStack[1] = 0;
    p1SymStack[1] = nextSym;
    p1TwistStack[1] = nextTwist;
    p1Path[0] = fixedMove0;
    p1Valid1 = 0;
    p1Valid2 = 0;
    probeG1(MOVE18_FACE[fixedMove0]);
    return;
  }

  const nextRem = depth1 - 1;
  if (nextRem < currentP1PrunCap && fsMinDist[nextFsSym] > nextRem) return;
  const nextSym = symMult[((packed & 15) << 4) | sym0];
  const nextTwist = twistMove[tw0 * N_MOVES18 + fixedMove0];
  if (
    nextRem < currentP1PrunCap &&
    getPrun4(nextFsSym * N_TWIST + twistConj[(nextTwist << 4) | nextSym]) > nextRem
  ) {
    return;
  }

  if (depth1 > maxD1Reached) maxD1Reached = depth1;
  p1FsSymStack[1] = nextFsSym;
  p1SymStack[1] = nextSym;
  p1TwistStack[1] = nextTwist;
  p1Path[0] = fixedMove0;
  p1Valid1 = 0;
  p1Valid2 = 0;
  searchPhase1Dfs(nextRem, 1, MOVE18_FACE[fixedMove0]);
}

export function searchPhase2(
  cPerm: number,
  ePerm: number,
  mPerm: number,
  depth2: number,
  p1LastFace: number = NO_FACE,
  workLimit: number = DEFAULT_PHASE2_WORK_LIMIT,
): number[] | null {
  ensureMoveTables();
  ensurePruningTables();

  searchWork = 0;
  searchWorkLimit = workLimit;
  searchAborted = false;

  const cComb = cPermToCComb[cPerm];
  const eComb = cPermToCComb[ePerm];
  const h2 = getPhase2LowerBound(cPerm, ePerm, mPerm, cComb, eComb);
  if (h2 > depth2) return null;
  if (h2 === 0) {
    return depth2 === 0 ? [] : null;
  }
  const lastFace = p1LastFace >= 0 && p1LastFace < 6 ? p1LastFace : NO_FACE;
  if (!searchPhase2Dfs(cPerm, ePerm, mPerm, cComb, eComb, depth2, 0, lastFace)) {
    return null;
  }
  const moves = new Array<number>(depth2);
  for (let i = 0; i < depth2; i++) {
    moves[i] = PHASE2_MOVES[p2Path[i]];
  }
  return moves;
}

export function computeCubeBudgets(
  remainingWork: number,
  remainingCubes: number,
): { softBudget: number; hardBudget: number } {
  const rem = remainingCubes >= 1 ? remainingCubes : 1;
  const avail = remainingWork > 0 ? remainingWork : 0;
  const perCube = Math.floor(avail / rem);
  const softBudget = perCube < MAX_PER_CUBE ? perCube : MAX_PER_CUBE;
  const reserved = avail - MIN_RESERVE_PER_CUBE * (rem - 1);
  const twiceSoft = softBudget * 2;
  const rawHard = twiceSoft < reserved ? twiceSoft : reserved;
  const hardBudget = rawHard > softBudget ? rawHard : softBudget;
  return { softBudget, hardBudget };
}

// Single-view light solver (Pass 1 style on the given state as-is, stopping on first solution).
export function solveSingleView(
  state: CubieState,
  workLimit: number = PASS1_BUDGET_TOTAL,
  maxD2: number = PASS1_MAX_D2,
): number[] | null {
  ensureMoveTables();
  ensurePruningTables();
  ensureSymTables();
  ensureFlipSliceTwistPrun();

  searchWork = 0;
  searchAborted = false;
  searchStopReached = false;
  bestLen = INF_LEN;
  bestView = 0;

  if (isSolved(state)) {
    return [];
  }

  storeViewCoords(0, state);
  curPhaseWorkCap = workLimit;
  curSoftBudget = workLimit;
  searchWorkLimit = workLimit;

  const startD1 = viewInitH1[0];
  for (let depth1 = startD1; depth1 <= MAX_PHASE1_DEPTH; depth1++) {
    searchPhase1AtDepth(0, depth1, -1, 0, maxD2, maxD2, INF_LEN - 1);
    if (searchStopReached || searchAborted) break;
  }

  if (bestLen >= INF_LEN) return null;
  const moves = new Array<number>(bestLen);
  for (let i = 0; i < bestLen; i++) {
    moves[i] = bestRawMoves[i];
  }
  return moves;
}

function runPass2Stage(
  startD1: number,
  maxD1: number,
  minD2: number,
  maxD2Cap: number,
  unfoundMaxD2: number,
): void {
  for (let depth1 = startD1; depth1 <= maxD1; depth1++) {
    if (bestLen < INF_LEN && bestLen - 1 - depth1 < minD2) break;

    if (depth1 <= PASS2_SEQ_MAX_D1) {
      for (let view = 0; view < N_VIEWS; view++) {
        if (bestLen < INF_LEN && bestLen - 1 - depth1 < minD2) break;
        searchPhase1AtDepth(view, depth1, -1, minD2, maxD2Cap, unfoundMaxD2, EARLY_STOP_LEN);
        if (searchStopReached || searchAborted) break;
      }
    } else {
      for (let move0 = 0; move0 < N_MOVES18; move0++) {
        for (let view = 0; view < N_VIEWS; view++) {
          if (bestLen < INF_LEN && bestLen - 1 - depth1 < minD2) break;
          searchPhase1AtDepth(view, depth1, move0, minD2, maxD2Cap, unfoundMaxD2, EARLY_STOP_LEN);
          if (searchStopReached || searchAborted) break;
        }
        if (searchStopReached || searchAborted || (bestLen < INF_LEN && bestLen - 1 - depth1 < minD2)) {
          break;
        }
      }
    }

    if (searchStopReached || searchAborted) break;
  }
}

// SPEC 6-view, 2-pass IDA* driver with staged maxDep2 release, depth1 extension,
// deterministic work budget management, and emergency fallback.
export function solveCube(
  state: CubieState,
  cubeIndex: number = 0,
  remainingCubes: number = 1,
  remainingWork: number = TOTAL_WORK_BUDGET,
): SolveResult {
  ensureMoveTables();
  ensurePruningTables();
  ensureSymTables();
  ensureFlipSliceTwistPrun();

  void cubeIndex;
  const { softBudget, hardBudget } = computeCubeBudgets(remainingWork, remainingCubes);

  searchWork = 0;
  searchAborted = false;
  searchStopReached = false;
  bestLen = INF_LEN;
  bestView = 0;
  maxD1Reached = 0;

  if (isSolved(state)) {
    return {
      moves: [],
      usedWork: 0,
      view: 0,
      softBudget,
      hardBudget,
      usedEmergency: false,
      maxD1: 0,
    };
  }

  initAllViewCoords(state);
  curSoftBudget = softBudget;

  // --- Pass 1: Initial solution acquisition (views 0..5, up to 5,000 work each, maxDep2 <= 10) ---
  for (let view = 0; view < N_VIEWS; view++) {
    if (bestLen <= PASS1_TARGET_LEN) break;
    const cubeBudget = bestLen < INF_LEN ? softBudget : hardBudget;
    if (searchWork >= cubeBudget) break;

    curPhaseWorkCap = searchWork + PASS1_BUDGET_PER_VIEW;
    searchWorkLimit = curPhaseWorkCap < cubeBudget ? curPhaseWorkCap : cubeBudget;
    searchAborted = false;
    searchStopReached = false;

    const startD1 = viewInitH1[view];
    for (let depth1 = startD1; depth1 <= MAX_PHASE1_DEPTH; depth1++) {
      if (bestLen < INF_LEN && bestLen - 1 - depth1 < 0) break;
      searchPhase1AtDepth(view, depth1, -1, 0, PASS1_MAX_D2, PASS1_MAX_D2, PASS1_TARGET_LEN);
      if (searchStopReached || searchAborted) break;
    }
  }

  // --- Pass 2: Main iterative shortening across all 6 views (staged maxDep2 release + depth1 extension) ---
  if (bestLen > EARLY_STOP_LEN) {
    const cubeBudget = bestLen < INF_LEN ? softBudget : hardBudget;
    if (searchWork < cubeBudget) {
      curPhaseWorkCap = hardBudget;
      searchWorkLimit = cubeBudget;
      searchAborted = false;
      searchStopReached = false;

      // Pass 2 first half (fast shortening): depth1 = 0..12, maxDep2 = min(8, bestLen - 1 - depth1)
      runPass2Stage(0, MAX_PHASE1_DEPTH, 0, PASS2_FAST_MAX_D2, PASS2_FAST_MAX_D2);

      // Pass 2 second half (full remaining budget release): depth1 = 0..min(12, bestLen - 1),
      // maxDep2 = bestLen - 1 - depth1, Phase 2 start depth = max(h2, 9)
      if (bestLen > EARLY_STOP_LEN && !searchStopReached && !searchAborted) {
        const cubeBudget2 = bestLen < INF_LEN ? softBudget : hardBudget;
        if (searchWork < cubeBudget2) {
          curPhaseWorkCap = hardBudget;
          searchWorkLimit = cubeBudget2;
          runPass2Stage(0, MAX_PHASE1_DEPTH, PASS2_SECOND_MIN_D2, MAX_SEARCH_DEPTH, PASS2_UNFOUND_MAX_D2);
        }
      }

      // Pass 2 extension: depth1 = 13..bestLen - 1, maxDep2 = min(8, bestLen - 1 - depth1),
      // using the same move0 x view round-robin scan as depth1 >= 9.
      if (bestLen > EARLY_STOP_LEN && !searchStopReached && !searchAborted) {
        const cubeBudget3 = bestLen < INF_LEN ? softBudget : hardBudget;
        if (searchWork < cubeBudget3) {
          curPhaseWorkCap = hardBudget;
          searchWorkLimit = cubeBudget3;
          runPass2Stage(
            MAX_PHASE1_DEPTH + 1,
            PASS2_EXT_MAX_D1,
            0,
            PASS2_FAST_MAX_D2,
            PASS2_FAST_MAX_D2,
          );
        }
      }
    }
  }

  // --- Emergency safety net: only if no solution found even after hardBudget ---
  // View 0, up to maxDep2=14, max 100,000 additional work.
  // Escalates maxDep2 progressively (11 -> 12 -> 14) within the 100,000 work cap so a single
  // deep Phase 2 probe cannot starve easier G1 hits.
  let usedEmergency = false;
  if (bestLen >= INF_LEN) {
    usedEmergency = true;
    const emergencyStartWork = searchWork;
    const emergencyTotalLimit = emergencyStartWork + EMERGENCY_WORK_BUDGET;
    const startD1 = viewInitH1[0];
    for (let stage = 0; stage < 3 && bestLen >= INF_LEN; stage++) {
      const stageD2 = stage === 0 ? 11 : stage === 1 ? 12 : EMERGENCY_MAX_D2;
      const stageCap =
        stage === 0
          ? emergencyStartWork + 35_000
          : stage === 1
            ? emergencyStartWork + 70_000
            : emergencyTotalLimit;
      if (searchWork >= stageCap) continue;
      curPhaseWorkCap = stageCap;
      curSoftBudget = stageCap;
      searchWorkLimit = stageCap;
      searchAborted = false;
      searchStopReached = false;

      for (let depth1 = startD1; depth1 <= MAX_PHASE1_DEPTH; depth1++) {
        searchPhase1AtDepth(0, depth1, -1, 0, stageD2, stageD2, INF_LEN - 1);
        if (searchStopReached || searchAborted) break;
      }
    }
  }

  const moves = bestLen < INF_LEN ? restoreViewMoves(bestRawMoves, bestView, bestLen) : null;
  return {
    moves,
    usedWork: searchWork,
    view: bestLen < INF_LEN ? bestView : -1,
    softBudget,
    hardBudget,
    usedEmergency,
    maxD1: maxD1Reached,
  };
}

export function solveCubie(state: CubieState): string {
  const res = solveCube(state);
  if (res.moves === null) return '';
  return formatMoves(res.moves);
}

export function runBatch(inputDir: string, outputDir: string): void {
  ensureMoveTables();
  ensurePruningTables();
  ensureSymTables();
  ensureFlipSliceTwistPrun();
  const entries = readdirSync(inputDir).sort();
  const totalEntries = entries.length;
  let remainingWork = TOTAL_WORK_BUDGET;
  for (let i = 0; i < totalEntries; i++) {
    const id = entries[i];
    const rem = totalEntries - i;
    const outSubDir = join(outputDir, id);
    mkdirSync(outSubDir, { recursive: true });
    let solution = '';
    try {
      const raw = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
      const cubie = parseFacelets(raw);
      if (cubie !== null && !isSolved(cubie)) {
        const res = solveCube(cubie, i, rem, remainingWork);
        remainingWork -= res.usedWork;
        if (res.moves !== null) {
          solution = formatMoves(res.moves);
        }
      }
    } catch {
      solution = '';
    }
    writeFileSync(join(outSubDir, 'solution.txt'), solution + '\n', 'utf8');
  }
}

function isMainEntry(): boolean {
  const entryArg = process.argv[1];
  if (!entryArg) return false;
  const selfFile = import.meta.filename;
  if (!selfFile) return true;
  try {
    return realpathSync.native(resolve(entryArg)) === realpathSync.native(resolve(selfFile));
  } catch {
    return resolve(entryArg) === resolve(selfFile);
  }
}

if (isMainEntry()) {
  const inputDir = process.env.MAKEFUN_INPUT_DIR || '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
  runBatch(inputDir, outputDir);
}

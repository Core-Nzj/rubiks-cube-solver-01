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

export function applyMove(state: CubieState, move: number): void {
  const face = (move / 3) | 0;
  const turns = (move % 3) + 1;
  const basic = BASIC_MOVES[face];
  for (let t = 0; t < turns; t++) {
    multiplyCubie(state, basic, state);
  }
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

function solveCubie(_state: CubieState): string {
  // Scaffold step: search engine will be implemented in subsequent steps.
  return '';
}

export function runBatch(inputDir: string, outputDir: string): void {
  const entries = readdirSync(inputDir).sort();
  for (let i = 0; i < entries.length; i++) {
    const id = entries[i];
    const outSubDir = join(outputDir, id);
    mkdirSync(outSubDir, { recursive: true });
    let solution = '';
    try {
      const raw = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
      const cubie = parseFacelets(raw);
      if (cubie !== null && !isSolved(cubie)) {
        solution = solveCubie(cubie);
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

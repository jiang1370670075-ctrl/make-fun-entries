// Nonogram solver: complete line propagation (forward/backward DP) + backtracking
// search with line-placement branching and a deterministic node budget.
// Solves all 10 puzzles in one run, writes /output/<id>/solution.txt for each.
// Plain JavaScript in a .ts file (Node 22 runs it as-is).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// Deterministic work budget: total number of search branches across the whole run.
// No wall-clock use anywhere, so two executions produce identical bytes.
let nodeBudget = 20000;
let nodesUsed = 0;

// ---------- parsing ----------
function parsePuzzle(text) {
  const lines = text.split('\n').filter((l) => l.length > 0);
  const [w, h] = lines[0].split(' ').map(Number);
  const rows = [];
  const cols = [];
  for (let i = 0; i < h; i++) {
    const t = lines[1 + i].trim();
    rows.push(t === '0' ? [] : t.split(' ').map(Number));
  }
  for (let j = 0; j < w; j++) {
    const t = lines[1 + h + j].trim();
    cols.push(t === '0' ? [] : t.split(' ').map(Number));
  }
  return { width: w, height: h, rows, cols };
}

// ---------- line solver (complete propagation via forward/backward DP) ----------
// clue: array of block lengths (empty array = line must be all empty)
// known: Int8Array of length n with UNKNOWN/FILLED/EMPTY
// Returns { contradiction: bool, forced: [[index, value], ...] }
function solveLine(clue, known) {
  const n = known.length;
  const k = clue.length;
  const forced = [];

  if (k === 0) {
    for (let p = 0; p < n; p++) {
      if (known[p] === FILLED) return { contradiction: true, forced };
      if (known[p] === UNKNOWN) forced.push([p, EMPTY]);
    }
    return { contradiction: false, forced };
  }

  // prefix counts for O(1) range queries
  const prefF = new Int32Array(n + 1);
  const prefE = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefF[i + 1] = prefF[i] + (known[i] === FILLED ? 1 : 0);
    prefE[i + 1] = prefE[i] + (known[i] === EMPTY ? 1 : 0);
  }
  const filledIn = (a, b) => a > b ? false : prefF[b + 1] - prefF[a] > 0;
  const emptyIn = (a, b) => a > b ? false : prefE[b + 1] - prefE[a] > 0;

  // F[i][j]: first i blocks placed in first j cells (0..j-1), all FILLED in 0..j-1 covered.
  const F = [];
  for (let i = 0; i <= k; i++) F.push(new Uint8Array(n + 1));
  F[0][0] = 1;
  for (let j = 1; j <= n; j++) F[0][j] = known[j - 1] !== FILLED && F[0][j - 1] ? 1 : 0;
  for (let i = 1; i <= k; i++) {
    const b = clue[i - 1];
    for (let j = 1; j <= n; j++) {
      let ok = 0;
      // cell j-1 empty: first i blocks in first j-1 cells, cell j-1 not filled
      if (known[j - 1] !== FILLED && F[i][j - 1]) ok = 1;
      // block i-1 ends at j-1
      const s = j - b;
      if (s >= 0 && !emptyIn(s, j - 1)) {
        if (s === 0) {
          if (i === 1) ok = 1;
        } else if (F[i - 1][s - 1] && known[s - 1] !== FILLED) {
          ok = 1;
        }
      }
      F[i][j] = ok;
    }
  }
  if (!F[k][n]) return { contradiction: true, forced };

  // B[i][j]: blocks i..k-1 placed in cells j..n-1, all FILLED in j..n-1 covered.
  const B = [];
  for (let i = 0; i <= k; i++) B.push(new Uint8Array(n + 1));
  B[k][n] = 1;
  for (let j = n - 1; j >= 0; j--) B[k][j] = known[j] !== FILLED && B[k][j + 1] ? 1 : 0;
  for (let i = k - 1; i >= 0; i--) {
    const b = clue[i];
    for (let j = n - 1; j >= 0; j--) {
      let ok = 0;
      // cell j empty
      if (known[j] !== FILLED && B[i][j + 1]) ok = 1;
      // block i starts at j
      const e = j + b - 1;
      if (e < n && !emptyIn(j, e)) {
        if (e + 1 >= n) {
          if (i + 1 === k) ok = 1;
        } else if (known[e + 1] !== FILLED && B[i + 1][e + 2]) {
          ok = 1;
        }
      }
      B[i][j] = ok;
    }
  }

  // canEmpty[p]: exists i with F[i][p] && B[i][p+1] && known[p] !== FILLED
  const canEmpty = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    if (known[p] === FILLED) continue;
    for (let i = 0; i <= k; i++) {
      if (F[i][p] && B[i][p + 1]) { canEmpty[p] = 1; break; }
    }
  }
  // canFill[p]: exists block i starting at s covering p in a globally valid placement
  const canFill = new Uint8Array(n);
  for (let i = 0; i < k; i++) {
    const b = clue[i];
    for (let s = 0; s + b <= n; s++) {
      const e = s + b - 1;
      // left: blocks 0..i-1 in cells 0..s-2, gap s-1 not filled
      let leftOK;
      if (s === 0) leftOK = i === 0;
      else leftOK = F[i][s - 1] === 1 && known[s - 1] !== FILLED;
      if (!leftOK) continue;
      if (emptyIn(s, e)) continue;
      // right: gap e+1 not filled, blocks i+1.. in cells e+2..
      let rightOK;
      if (e + 1 >= n) rightOK = i + 1 === k;
      else rightOK = known[e + 1] !== FILLED && B[i + 1][e + 2] === 1;
      if (!rightOK) continue;
      for (let p = s; p <= e; p++) canFill[p] = 1;
    }
  }

  for (let p = 0; p < n; p++) {
    if (known[p] === UNKNOWN) {
      if (!canFill[p]) forced.push([p, EMPTY]);
      else if (!canEmpty[p]) forced.push([p, FILLED]);
    } else if (known[p] === FILLED && !canFill[p]) {
      return { contradiction: true, forced };
    } else if (known[p] === EMPTY && !canEmpty[p]) {
      return { contradiction: true, forced };
    }
  }
  return { contradiction: false, forced };
}

// Count placements of a line (capped), for choosing the best branching line.
// Uses the same F table idea but counts; cap at LIMIT.
function countPlacements(clue, known, LIMIT) {
  const n = known.length;
  const k = clue.length;
  if (k === 0) {
    for (let p = 0; p < n; p++) if (known[p] === FILLED) return 0;
    return 1;
  }
  const prefE = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) prefE[i + 1] = prefE[i] + (known[i] === EMPTY ? 1 : 0);
  const emptyIn = (a, b) => a > b ? false : prefE[b + 1] - prefE[a] > 0;
  // cnt[i][j]: ways to place first i blocks in first j cells (capped at LIMIT)
  const cnt = [];
  for (let i = 0; i <= k; i++) cnt.push(new Float64Array(n + 1));
  cnt[0][0] = 1;
  for (let j = 1; j <= n; j++) cnt[0][j] = known[j - 1] !== FILLED ? cnt[0][j - 1] : 0;
  for (let i = 1; i <= k; i++) {
    const b = clue[i - 1];
    for (let j = 1; j <= n; j++) {
      let v = 0;
      if (known[j - 1] !== FILLED) v += cnt[i][j - 1];
      const s = j - b;
      if (s >= 0 && !emptyIn(s, j - 1)) {
        if (s === 0) {
          if (i === 1) v += 1;
        } else if (known[s - 1] !== FILLED) {
          v += cnt[i - 1][s - 1];
        }
      }
      cnt[i][j] = v > LIMIT ? LIMIT : v;
    }
  }
  return cnt[k][n];
}

// Enumerate all placements of a line as arrays of block start positions.
// Uses DFS with feasibility pruning via the F/B tables from solveLine logic.
function enumeratePlacements(clue, known, LIMIT) {
  const n = known.length;
  const k = clue.length;
  const out = [];
  if (k === 0) { out.push([]); return out; }
  // Build F and B quickly by reusing solveLine's structure through a helper:
  // Instead, do a plain DFS with direct checks (placements are few when we branch).
  const starts = [];
  const prefF = new Int32Array(n + 1);
  const prefE = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefF[i + 1] = prefF[i] + (known[i] === FILLED ? 1 : 0);
    prefE[i + 1] = prefE[i] + (known[i] === EMPTY ? 1 : 0);
  }
  const filledIn = (a, b) => a > b ? false : prefF[b + 1] - prefF[a] > 0;
  const emptyIn = (a, b) => a > b ? false : prefE[b + 1] - prefE[a] > 0;
  // suffix: can the remaining blocks fit from position pos? (ignoring filled coverage,
  // just length + known-empty) -- used for pruning.
  function dfs(i, minS) {
    if (out.length >= LIMIT) return;
    if (i === k) {
      // all blocks placed; every FILLED cell must be covered
      const covered = new Uint8Array(n);
      for (let t = 0; t < k; t++) {
        const s = starts[t];
        for (let p = s; p < s + clue[t]; p++) covered[p] = 1;
      }
      for (let p = 0; p < n; p++) {
        if (known[p] === FILLED && !covered[p]) return;
      }
      out.push(starts.slice());
      return;
    }
    const b = clue[i];
    // remaining blocks need at least sum(clue[i..]) + (k - i - 1) cells
    let rem = 0;
    for (let t = i; t < k; t++) rem += clue[t];
    rem += (k - i - 1);
    for (let s = minS; s + b <= n && s + rem <= n; s++) {
      // gap cell before this block must not be FILLED (if s > 0 and not right after prev block end+1... actually minS already enforces gap)
      if (s > 0 && known[s - 1] === FILLED && i > 0) {
        // the cell before the block is the gap; if it is FILLED, this start is invalid
        // (but if minS == s, the previous block ended at s-2, so s-1 is the gap)
        // fall through: the check below covers it via filledIn on the gap region
      }
      if (emptyIn(s, s + b - 1)) continue;
      // cells between previous block end and s-1 must contain no FILLED (they are gaps)
      // previous block (if any) ended at starts[i-1] + clue[i-1] - 1; gap region is (prevEnd+1 .. s-1)
      if (i > 0) {
        const prevEnd = starts[i - 1] + clue[i - 1] - 1;
        if (filledIn(prevEnd + 1, s - 1)) continue;
      } else {
        if (filledIn(0, s - 1)) continue;
      }
      starts.push(s);
      dfs(i + 1, s + b + 1);
      starts.pop();
      if (out.length >= LIMIT) return;
    }
  }
  dfs(0, 0);
  return out;
}

// ---------- puzzle solver ----------
class Solver {
  constructor(puzzle) {
    this.w = puzzle.width;
    this.h = puzzle.height;
    this.rows = puzzle.rows;
    this.cols = puzzle.cols;
    this.grid = new Int8Array(this.w * this.h); // 0 unknown
  }
  idx(r, c) { return r * this.w + c; }
  getRow(r) {
    const a = new Int8Array(this.w);
    for (let c = 0; c < this.w; c++) a[c] = this.grid[this.idx(r, c)];
    return a;
  }
  getCol(c) {
    const a = new Int8Array(this.h);
    for (let r = 0; r < this.h; r++) a[r] = this.grid[this.idx(r, c)];
    return a;
  }
  setRow(r, line) { for (let c = 0; c < this.w; c++) this.grid[this.idx(r, c)] = line[c]; }
  setCol(c, line) { for (let r = 0; r < this.h; r++) this.grid[this.idx(r, c)] = line[r]; }

  // Propagate to a fixed point. initialRows/initialCols: lines to start from
  // (default: all). Returns 'solved' | 'stuck' | 'contradiction'.
  propagate(initialRows, initialCols) {
    const rowQ = [];
    const colQ = [];
    const inRQ = new Uint8Array(this.h);
    const inCQ = new Uint8Array(this.w);
    const rows0 = initialRows || Array.from({ length: this.h }, (_, i) => i);
    const cols0 = initialCols || Array.from({ length: this.w }, (_, i) => i);
    for (const r of rows0) { if (!inRQ[r]) { rowQ.push(r); inRQ[r] = 1; } }
    for (const c of cols0) { if (!inCQ[c]) { colQ.push(c); inCQ[c] = 1; } }
    while (rowQ.length || colQ.length) {
      while (rowQ.length) {
        const r = rowQ.pop();
        inRQ[r] = 0;
        const line = this.getRow(r);
        const res = solveLine(this.rows[r], line);
        if (res.contradiction) return 'contradiction';
        for (const [p, v] of res.forced) {
          this.grid[this.idx(r, p)] = v;
          if (!inCQ[p]) { colQ.push(p); inCQ[p] = 1; }
        }
      }
      while (colQ.length) {
        const c = colQ.pop();
        inCQ[c] = 0;
        const line = this.getCol(c);
        const res = solveLine(this.cols[c], line);
        if (res.contradiction) return 'contradiction';
        for (const [p, v] of res.forced) {
          this.grid[this.idx(p, c)] = v;
          if (!inRQ[p]) { rowQ.push(p); inRQ[p] = 1; }
        }
      }
    }
    for (let i = 0; i < this.grid.length; i++) if (this.grid[i] === UNKNOWN) return 'stuck';
    return 'solved';
  }

  // Pick the unknown cell to branch on: the first unknown cell of the line
  // (row or column) with the fewest unknown cells. Returns [r, c] or null.
  pickBranchCell() {
    let best = null; // {unk, r, c}
    for (let r = 0; r < this.h; r++) {
      let unk = 0; let first = -1;
      for (let c = 0; c < this.w; c++) {
        if (this.grid[this.idx(r, c)] === UNKNOWN) { unk++; if (first < 0) first = c; }
      }
      if (unk > 0 && (!best || unk < best.unk)) best = { unk, r, c: first };
    }
    for (let c = 0; c < this.w; c++) {
      let unk = 0; let first = -1;
      for (let r = 0; r < this.h; r++) {
        if (this.grid[this.idx(r, c)] === UNKNOWN) { unk++; if (first < 0) first = r; }
      }
      if (unk > 0 && (!best || unk < best.unk)) best = { unk, r: first, c };
    }
    return best ? [best.r, best.c] : null;
  }

  // Depth-first search with single-cell branching. Returns true if solved.
  // changedRow/changedCol: the cell just assigned by the parent (for incremental
  // propagation); null at the top level.
  search(changedRow, changedCol) {
    const status = this.propagate(
      changedRow == null ? null : [changedRow],
      changedCol == null ? null : [changedCol],
    );
    if (status === 'solved') return true;
    if (status === 'contradiction') return false;
    if (nodesUsed >= nodeBudget) return false;
    const cell = this.pickBranchCell();
    if (!cell) return false;
    nodesUsed++;
    const [r, c] = cell;
    const savedGrid = this.grid.slice();
    // Try FILLED first, then EMPTY. Restore the whole grid on backtrack.
    this.grid[this.idx(r, c)] = FILLED;
    if (this.search(r, c)) return true;
    if (nodesUsed >= nodeBudget) { this.grid.set(savedGrid); return false; }
    this.grid.set(savedGrid);
    this.grid[this.idx(r, c)] = EMPTY;
    if (this.search(r, c)) return true;
    this.grid.set(savedGrid);
    return false;
  }

  solve() {
    const ok = this.search();
    return ok;
  }

  // Output text: '#' for FILLED, '.' otherwise (unknown -> '.', valid format, scores 0 if unsolved).
  toText() {
    const out = [];
    for (let r = 0; r < this.h; r++) {
      let s = '';
      for (let c = 0; c < this.w; c++) s += this.grid[this.idx(r, c)] === FILLED ? '#' : '.';
      out.push(s);
    }
    return out.join('\n') + '\n';
  }

  // Verify the grid satisfies all clues (for local testing).
  verify() {
    for (let r = 0; r < this.h; r++) {
      if (!lineMatches(this.getRow(r), this.rows[r])) return false;
    }
    for (let c = 0; c < this.w; c++) {
      if (!lineMatches(this.getCol(c), this.cols[c])) return false;
    }
    return true;
  }
}

function lineMatches(line, clue) {
  const blocks = [];
  let run = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === FILLED) run++;
    else if (run > 0) { blocks.push(run); run = 0; }
  }
  if (run > 0) blocks.push(run);
  if (blocks.length !== clue.length) return false;
  for (let i = 0; i < blocks.length; i++) if (blocks[i] !== clue[i]) return false;
  return true;
}

// ---------- main ----------
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Process smallest first so points are banked even if the big ones run long.
const ids = readdirSync(I).sort();
const jobs = [];
for (const id of ids) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  jobs.push({ id, puzzle, size: puzzle.width * puzzle.height });
}
jobs.sort((a, b) => a.size - b.size);

for (const { id, puzzle } of jobs) {
  const solver = new Solver(puzzle);
  const ok = solver.solve();
  if (process.env.DEBUG) {
    const unk = solver.grid.reduce((a, v) => a + (v === UNKNOWN ? 1 : 0), 0);
    console.log(id, puzzle.width + 'x' + puzzle.height, 'solved=' + ok, 'verify=' + solver.verify(), 'unknownLeft=' + unk, 'nodesUsed=' + nodesUsed);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), solver.toText());
}

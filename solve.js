// A faster drop-in for makefun-diff 1.0.0: run(input) returns exactly the
// patch makefun-diff's diffPatch returns for the same input, as one string.
// Same rule (the reference's header states it), different engine: lines are
// interned to integers once, the Myers search runs on typed arrays with no
// allocation per cell, and the edit script is rebuilt by backtracking the
// stored V arrays instead of carrying a linked list of components per path.
//
// The reference spends its time building a path object per (d, k) cell, each
// with its own linked list of components, and comparing line strings in
// every snake step. This keeps one integer per diagonal per d and compares
// integers. The tie-break is the reference's own: on a diagonal, the
// candidate further into the old text wins, and the deletion wins a tie;
// a step past either text's end is no candidate; no edge diagonal is pruned.

const KEEP = '=';
const DELETE = '-';
const INSERT = '+';
const CONTEXT = 3;
const FORMAT = 'makefun-diff/1';

/** A text's lines, each with its "\n" (the last one without, when the text does not end in one). */
function tokenize(text) {
  const parts = text.split('\n');
  const lines = [];
  const last = parts.length - 1;
  for (let i = 0; i < last; i++) lines.push(`${parts[i]}\n`);
  if (parts[last] !== '') lines.push(parts[last]);
  return lines;
}

/**
 * The edit runs of the trimmed old lines into the trimmed new lines:
 * [{ kind, count }] in order, kind one of KEEP, DELETE, INSERT.
 * a and b are Int32Arrays of interned line ids.
 */
function editRuns(a, b) {
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  // Vs[d] is the furthest x (old lines consumed, after the snake) per
  // diagonal k = -d..d step 2, at index (k + d) / 2, stored plus one so 0
  // means the diagonal holds no path at this d (a fresh Int32Array is
  // already zeroed, so no fill pass is needed).
  const Vs = [];
  let D = -1;
  // d = 0: the snake from the start. Out-of-bounds reads of an Int32Array
  // are undefined, which never equals an element, so the snake loop needs
  // no bounds checks.
  let v0 = new Int32Array(1);
  let x = 0;
  while (x < n && a[x] === b[x]) x++;
  v0[0] = x + 1;
  Vs.push(v0);
  if (x < n || x < m) {
    outer: for (let d = 1; d <= n + m; d++) {
      const V = new Int32Array(d + 1);
      const prev = Vs[d - 1];
      for (let k = -d; k <= d; k += 2) {
        const idx = (k + d) >> 1;
        const xd = k > -d ? prev[idx - 1] : 0;
        const xi = k < d ? prev[idx] : 0;
        const delOk = xd > 0 && xd <= n;
        const insOk = xi > 0 && xi - k <= m + 1;
        if (!delOk && !insOk) continue;
        let nx;
        if (delOk && (!insOk || xd + 1 >= xi)) nx = xd;
        else nx = xi - 1;
        let ny = nx - k;
        while (nx < n && a[nx] === b[ny]) { nx++; ny++; }
        V[idx] = nx + 1;
        if (nx >= n && ny >= m) { D = d; Vs.push(V); break outer; }
      }
      Vs.push(V);
    }
    if (D === -1) throw new Error('makefun-diff: the search ended without reaching both ends');
  } else {
    D = 0;
  }
  // Backtrack from (n, m) at d = D. The forward pass's V arrays pin the
  // path: at each step the edit is the same one the forward pass chose
  // (same tie-break on the same V values), and the snake is exactly the
  // stretch from that edit's landing point to the step's V value — never
  // walked back by comparing lines, which would overshoot into the previous
  // step's snake wherever lines repeat.
  const ops = [];
  x = n;
  let y = m;
  for (let d = D; d >= 1; d--) {
    const k = x - y;
    const prev = Vs[d - 1];
    const idx = (k + d) >> 1;
    const xd = k > -d ? prev[idx - 1] : 0;
    const xi = k < d ? prev[idx] : 0;
    const delOk = xd > 0 && xd <= n;
    const insOk = xi > 0 && xi - k <= m + 1;
    const del = delOk && (!insOk || xd + 1 >= xi);
    const x0 = del ? xd : xi - 1;
    for (let i = x; i > x0; i--) ops.push(KEEP);
    x = x0;
    y = x0 - k;
    if (del) { ops.push(DELETE); x = x0 - 1; }
    else { ops.push(INSERT); y = y - 1; }
  }
  for (let i = x; i > 0; i--) ops.push(KEEP);
  // Forward order, merged into runs.
  const runs = [];
  for (let i = ops.length - 1; i >= 0; i--) {
    const kind = ops[i];
    const last = runs[runs.length - 1];
    if (last !== undefined && last.kind === kind) last.count++;
    else runs.push({ kind, count: 1 });
  }
  return runs;
}

/** A line as the patch writes it: its op, the line, a newline, and "%" on a line of its own when it had none. */
function written(op, line) {
  return line.endsWith('\n') ? `${op}${line}` : `${op}${line}\n%\n`;
}

/** make.fun's own patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenize(input.old);
  const b = tokenize(input.new);
  const n = a.length;
  const m = b.length;
  // Intern both texts' lines to integers, in one table, so equal lines are
  // equal ids and every comparison in the search is an integer compare.
  const ids = new Map();
  let nextId = 0;
  const intern = (line) => {
    let id = ids.get(line);
    if (id === undefined) { id = nextId++; ids.set(line, id); }
    return id;
  };
  const A = new Int32Array(n);
  const B = new Int32Array(m);
  for (let i = 0; i < n; i++) A[i] = intern(a[i]);
  for (let i = 0; i < m; i++) B[i] = intern(b[i]);
  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  runs.push(...editRuns(A.subarray(prefix, n - suffix), B.subarray(prefix, m - suffix)));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });

  // The change runs: each a stretch of deletions and insertions between two kept lines, at old line o and new line p.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (const r of runs) {
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.at(-1);
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }

  // The hunks: change runs at most 2 * CONTEXT kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks.at(-1);
    const prev = h?.at(-1);
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`${FORMAT} old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h.at(-1);
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) out.push(written(KEEP, a[at]));
      for (let i = 0; i < c.dels; i++) out.push(written(DELETE, a[c.o + i]));
      for (let i = 0; i < c.ins; i++) out.push(written(INSERT, b[c.p + i]));
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) out.push(written(KEEP, a[at]));
  }
  return out.join('');
}

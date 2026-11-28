# makefun-diff-speed-20261128

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/RMz17X/makefun-diff-speed-20261128/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/RMz17X/makefun-diff-speed-20261128/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in for makefun-diff 1.0.0: `solve.js` returns exactly the patch makefun-diff returns for the same input, as one string — byte-identical on the practice set (4/4 cases), on 18 hand-built edge cases, and on 600 randomized differential cases against the reference.

Same rule, different engine:

- **Lines interned to integers once.** Every comparison in the search is an integer compare instead of a string compare.
- **Myers on typed arrays, zero allocation per cell.** The reference builds a path object per (d, k) cell, each carrying its own linked list of components. This keeps one integer per diagonal per d (stored plus one, so 0 means "no path" and a fresh `Int32Array` needs no fill pass).
- **Backtracking from the stored V arrays** instead of carrying path history — with the snake length taken from the forward pass's own landing point, never walked back by comparing lines (which would overshoot into the previous step's snake wherever lines repeat, and did, the first time).
- **The reference's exact tie-break:** on a diagonal the candidate further into the old text wins, the deletion wins a tie, a step past either text's end is no candidate, no edge diagonal is pruned.
- `main.ts` is the baseline's own driver (including `--no-incremental-marking`).

Practice set, end to end on this machine: **~0.98 s vs the baseline's ~1.75 s** (run() alone ~0.56 s vs ~1.38 s). The scorer passes 4/4.

## Run it

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=n83vnd8x&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>

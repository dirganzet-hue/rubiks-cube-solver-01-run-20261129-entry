# Three-Axis Two-Phase Cube Solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/dirganzet-hue/rubiks-cube-solver-01-run-20261129-entry/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/dirganzet-hue/rubiks-cube-solver-01-run-20261129-entry/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

An entry for the make.fun bounty "Build the best Rubik's Cube solver, 29 November 2026".

`main.ts` solves a set of 10 scrambled cubes in one run (Node 22, no dependencies, no network). It is an implementation of Kociemba's two-phase algorithm written from the published description: cubie coordinates (twist, flip, slice, corner and edge permutations), pruning tables built at runtime by BFS, a single-pass phase-1 search to depth 12 with IDA* phase-2 solving at G1 nodes, tried on three cube orientations (three choices of UD axis), with per-axis node budgets that adapt to the best solution found so far. A first-solution fallback guarantees every cube gets an answer. Everything is deterministic: the work is budgeted by node counts, never by wall clock, so two runs produce byte-identical outputs.

Local results on the practice set (kit scorer): **711,750** points, all 10 cubes solved in 16–20 moves, against the house two-phase baseline's 564,967. Grade-local: two executions, 23.9 s and 24.0 s of the 60 s wall budget, L1 regrade reproduced byte for byte.

## Run

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

Reads `/input/<id>/cube.txt` (or `MAKEFUN_INPUT_DIR`), writes `/output/<id>/solution.txt` (or `MAKEFUN_OUTPUT_DIR`).

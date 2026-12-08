# NCSV-1.6 integration: Auto-Mining Solver / MemoryFabric

This repository contains an Auto-Mining Solver and MemoryFabric audit artifact.
The UI and solver flow must be inspected and separated into real computation,
visualization, and evidence persistence before being treated as production
mining.

## Integration contract

- Replace any synthetic/random nonce, hash, hashrate, or block-success values
  with outputs from the NCSV-1.6 worker API.
- Source jobs and targets from an authenticated Bitcoin node or authorized
  Stratum adapter.
- Bind every worker lane to the exact job/header identity.
- Use disjoint power-of-two stride lanes, bounded cursors, durable checkpoints,
  and full-range independent receipt replay.
- Keep visualizer and Merkle display data separate from consensus proof.
- Mark candidate results computed until independently verified; only an
  upstream node can confirm network acceptance.

The reusable NCSV-1.6 engine currently lives in
`machackabook/Acessibilities-Read-Screens/src/engine/ncsv1_6.ts`.
This document defines the integration boundary; it does not claim that the
solver UI has already been wired to a live mining pool or node.

Status: integration contract / follow-up required.

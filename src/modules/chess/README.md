# Chess Notebook module

This folder is the Learnium Chess module for permanent id `chess`. Phase 6 Batch 1 adapts the Chess Notebook entry point, manifest, challenge context, and the split between Learnium Core and chess-specific UI.

Chess-Notebook remains a separate repository and was not modified.

## Identity

- Permanent `systemId`: `chess`
- Display name: Chess
- Purpose: mount Chess Notebook study UI for one Learnium challenge

## Versions

- `version`: `1.1.0` module release
- `schemaVersion`: `1` module storage
- `platformApiVersion`: `1.0` contract

## Data

Notes are module-owned records keyed by `challengeId`. Existing Learnium `chess-notes` documents stay readable. The module reads and writes them only through `platform.storage`.

Learnium Core owns challenge records. This module receives a read-only challenge snapshot and must not rewrite `systemId` or the challenge record.

## Platform services

Uses `platform.storage`, `platform.notify`, and `platform.log`. It does not import Core internals, open IndexedDB, open `chess-notebook-local`, or access Google Drive.

## Lifecycle

Core calls `createModule(platform)`, then `mount({ root, challenge })`, and always `unmount()`. Unmount removes listeners and clears module UI.

## Batch 1 scope

Batch 1 mounts a challenge-scoped Chess Notebook workspace and keeps note persistence. Nested syllabus records, the chessboard, Train, Analyse, import, and Chess Notebook backup stay later. Those workflows are not claimed here.

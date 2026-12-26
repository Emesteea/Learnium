# Chess Notebook module

This folder is the Learnium Chess module for permanent id `chess`. Phase 6 Batch 2 adds syllabus records, forms, nested Items, and persistence mapping through `platform.storage`.

Chess-Notebook remains a separate repository and was not modified.

## Identity

- Permanent `systemId`: `chess`
- Display name: Chess
- Purpose: mount Chess Notebook study UI for one Learnium challenge

## Versions

- `version`: `1.2.0` module release
- `schemaVersion`: `1` module storage
- `platformApiVersion`: `1.0` contract

## Data

Existing Learnium `chess-notes` documents stay readable and writable. Syllabus entries are extra `chessEntries` records with kind `chess-entry`, independent `recordId` values, and the mounted Learnium `challengeId`.

`listByChallenge` pagination is followed. The module reads and writes only through `platform.storage`.

Standalone Chess Notebook browser data is not imported, converted, or deleted. This module does not open a separate Chess database.

Learnium Core owns challenge records. This module receives a read-only challenge snapshot and must not rewrite `systemId` or the challenge record.

## Platform services

Uses `platform.storage`, `platform.notify`, and `platform.log`. It does not import Core internals, open IndexedDB, or access Google Drive.

## Lifecycle

Core calls `createModule(platform)`, then `mount({ root, challenge })`, and always `unmount()`. Unmount removes listeners and clears module UI.

## Batch 2 scope

Batch 2 adds syllabus records, add/edit forms with FEN and PGN checks, nested Items, and persistence mapping. The chessboard, Train, Analyse, sessions, annotations, Excel import, and Chess Notebook backup stay later. Those workflows are not claimed here.

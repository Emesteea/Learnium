# Chess Notebook module

This folder is the Learnium Chess module for permanent id `chess`. Phase 6 Batch 3 adds the chessboard, Train, Analyse, sessions, annotations, Excel import, and export-only challenge backup through `platform.storage`.

Chess-Notebook remains a separate repository and was not modified.

## Identity

- Permanent `systemId`: `chess`
- Display name: Chess
- Purpose: mount Chess Notebook study UI for one Learnium challenge

## Versions

- `version`: `1.3.0` module release
- `schemaVersion`: `1` module storage
- `platformApiVersion`: `1.0` contract

## Data

Existing Learnium `chess-notes` documents stay readable and writable. Syllabus entries are extra `chessEntries` records with kind `chess-entry`. Sessions, annotations, and import logs use kinds `chess-session`, `chess-annotation`, and `chess-import`. Extra records use independent `recordId` values and the mounted Learnium `challengeId`.

`listByChallenge` pagination is followed. The module reads and writes only through `platform.storage`.

Standalone Chess Notebook browser data is not imported, converted, or deleted. This module does not open a separate Chess database.

Learnium Core owns challenge records. This module receives a read-only challenge snapshot and must not rewrite `systemId` or the challenge record.

## Platform services

Uses `platform.storage`, `platform.notify`, and `platform.log`. It does not import Core internals, open IndexedDB, or access Google Drive.

## Lifecycle

Core calls `createModule(platform)`, then `mount({ root, challenge })`, and always `unmount()`. Unmount removes listeners and clears module UI.

## Batch 3 scope

Batch 3 adds the interactive board, Train/Solve, Analyse with comments and marks, persisted sessions, Excel import of a user-selected workbook, and JSON export of the mounted challenge's chess records.

Chess Notebook restore, `replaceAllData`, and folder backup are not in this module. Challenge export cannot restore. Excel import is limited to a workbook the user chooses. The `xlsx` package has known SheetJS advisories with no upstream fix.

# General Learning reference module

This folder is a contract-following reference module for permanent id `general-learning`. General Learning Notebook was not migrated, copied, or modified.

## Identity

- Permanent `systemId`: `general-learning`
- Display name: General Learning
- Purpose: prove Learnium discovery, loading, and mounting for General Learning challenges

## Versions

- `version`: `0.1.0` module release
- `schemaVersion`: `1` module storage
- `platformApiVersion`: `1.0` contract

## Data

Notes are module-owned records keyed by `challengeId`. This reference module reads and writes them only through `platform.storage`.

## Platform services

Uses `platform.storage`, `platform.notify`, and `platform.log`. It does not import Core internals, open IndexedDB, or access another module.

## Lifecycle

Core calls `createModule(platform)`, then `mount({ root, challenge })`, and always `unmount()`. Unmount removes listeners and clears module UI.

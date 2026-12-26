# Learnium module integration contract

This document is the permanent contract between Learnium Core and a learning module. Phase 3 Batch 1 defined the contract. Phase 3 Batch 2 implements build-time discovery, registration, loading, mounting, and unmounting. Phase 3 Batch 3 adds a developer Module Previewer that uses that same Runtime.

Learnium remains a modular monolith: one Vite application, Learnium Core, and independently copyable modules under `src/modules/<systemId>/`. Core owns challenges, discovery, schema upgrades, backup, and sync. Each module owns its domain logic, interface, and records.

## Permanent module id

Every module has a permanent `systemId`.

- `systemId` is lowercase kebab-case, matching `^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$`.
- The installed folder name is `src/modules/<systemId>/` and must equal `systemId`.
- Display names are presentation only. Never derive, slugify, or substitute a `systemId` from a name.
- The first official ids are `chess` and `general-learning`. A future legacy import maps `general` to `general-learning`. `general` is not a Learnium `systemId`.
- Unknown or unavailable stored `systemId` values stay unchanged. Core must not replace them with a catalogue default.

## Manifest and metadata

Each module exports a manifest. Required fields:

| Field | Meaning |
| --- | --- |
| `systemId` | Permanent module id |
| `name` | Display name |
| `description` | Short module description |
| `version` | Module release in `x.y.z` form |
| `schemaVersion` | Module storage version, integer `>= 1` |
| `platformApiVersion` | Contract version; must match Core exactly |
| `entry` | Relative entry path inside the module folder, default `./index.js` |

These versions stay distinct:

- `manifest.version` is the module release.
- `schemaVersion` is module storage.
- `platformApiVersion` is the Core contract. In v1.0 it must match Core exactly (`1.0`).

The official starter uses `defineManifest()` from the SDK so those fields are validated and frozen.

A module may optionally declare `stores`. Core validates store names, `recordId` key paths, the `byChallengeId` index, ownership, duplicates, and collisions with platform stores. Modules never create or open IndexedDB stores. Official Phase 4 stores `chessEntries` and `glEntries` are created by Core even if those manifests omit `stores`.

## Name, description, and version

`name` and `description` are non-empty strings used for catalogue and module documentation. Changing them must not change `systemId`. `version` changes when the module release changes. It is not a storage or platform-contract version.

## Entry point

The entry module must export:

```js
export function createModule(platform) {
  // return { mount, unmount }
}
```

`platform` is the approved platform-services object for that module only. The entry must not open IndexedDB, import Core internals, or reach another module.

When installed, the official template imports the SDK as `../../sdk/index.js` from `src/modules/<systemId>/`.

## Lifecycle

The runtime lifecycle is:

1. Core discovers the module at Vite build time.
2. Core validates identity, manifest, and compatibility.
3. Core loads the entry and calls `createModule(platform)`.
4. Core calls `mount({ root, challenge })` with `#module-root` and a challenge-context snapshot.
5. Core always calls `unmount()`, including after a mount failure or navigation away.
6. A module failure isolates back to Learnium. The rest of the shell stays usable.

A module instance must provide `mount()` and `unmount()`. `unmount()` must remove listeners, clear module UI, and leave no module-owned DOM behind.

The module instance lifecycle is `mount()` and `unmount()`. Core creates the instance with `createModule(platform)`.

## Challenge context

Core owns challenge records. A module receives a read-only snapshot:

- `challengeId`
- `systemId`
- `title`
- `status` (`active` or `completed`)
- optional `description`

The module must not change `systemId`, rewrite the challenge record, or treat the snapshot as storage. Module records are keyed by `challengeId`.

## Approved platform-service access

`createModule(platform)` receives only approved services:

| Service | Use |
| --- | --- |
| `platform.platformApiVersion` | Contract version |
| `platform.systemId` | Bound module id |
| `platform.storage.get/put/delete/list` | Compatibility documents for this `systemId`. Production `get` / `put` / `delete` stay on the mounted challenge. `list()` is module-wide. |
| `platform.storage.getRecord/putRecord/deleteRecord/listByChallenge` | Additive record methods, mounted-challenge only |
| `platform.notify` | User-facing notice |
| `platform.log` | Diagnostic log |

Modules must not receive or open:

- Learnium Core internals (`src/core`, `src/app`, `src/platform`)
- the raw `learnium-local` database or IndexedDB
- another module's code, storage, or DOM

Storage writes stay behind the platform service. Production `platform.storage` persists module records in IndexedDB. `get`, `put`, and `delete` operate on the mounted challenge. `list()` returns that module’s compatibility documents. Journal, tombstones, integrity reporting, and JSON export remain Core responsibilities.

## Data ownership and isolation

- Challenge records are platform-owned.
- Module records belong to one module and are keyed by `challengeId`.
- Schema upgrades create missing stores and indexes by reopening IndexedDB at version + 1. They never drop another module's data.
- Unavailable or removed modules keep stored records. Their challenges show as unavailable until the module returns.
- Challenge deletion is a Core coordinator across platform stores, the owning module store, the journal, and tombstones. Confirmation copy states that specialised learning records are also deleted.
- Deleted challenge and module-record ids are tombstoned with composite identity `(entityType, entityId)` and cannot be rewritten.
- Module CSS is scoped under `.module-workspace[data-system-id]`.
- Unknown or unavailable module ids and their data are preserved. Missing modules are marked unavailable. Challenge `systemId` values are not rewritten.

Phase 4 upgrades `learnium-local` to version 3. Production modules persist notes in `chessEntries` and `glEntries`. The Module Previewer still uses in-memory storage.

Phase 5 Batch 1 adds a Core-only Drive connection. Phase 5 Batch 2 upgrades `learnium-local` to version 4 and lets Core publish and sync a dataset. Phase 5 Batch 3 adds recovery snapshots and Settings conflict resolution. After a refresh, Core may attempt GIS token-model reauthorisation; modules still must not import Drive, open IndexedDB, or call Google APIs.

Phase 6 Batch 1 mounts Chess Notebook as the `chess` module. The module receives a Learnium challenge snapshot, renders only inside `#module-root`, and persists through `platform.storage`. Learnium Core still owns challenges, IndexedDB, and Drive.

Phase 6 Batch 2 stores Chess syllabus entries as extra `chessEntries` records with kind `chess-entry`. Existing `chess-notes` documents stay readable. `listByChallenge` pagination is followed. The module still must not open IndexedDB, call Drive, or import standalone Chess Notebook data.

## Compatibility

A module is compatible when `manifest.platformApiVersion` equals Core's `platformApiVersion` exactly. v1.0 uses `1.0`. A mismatch is a contract error. Core must not load an incompatible module.

## Errors

Contract failures use `ModuleContractError` with these codes:

- `MODULE_INVALID_ID`
- `MODULE_INVALID_MANIFEST`
- `MODULE_INCOMPATIBLE_API`
- `MODULE_INVALID_LIFECYCLE`
- `MODULE_INVALID_CHALLENGE`
- `MODULE_INVALID_PLATFORM`
- `MODULE_FORBIDDEN_ACCESS`
- `MODULE_VALIDATION`

Modules should surface validation errors in their own UI. Runtime isolation, when implemented, stays a Core responsibility.

## Registration and loading expectations

- A module is installed by copying its folder to `src/modules/<systemId>/` without editing Core or existing modules.
- Discovery uses Vite `import.meta.glob` over module manifests and entries at build time. A folder added after a build is not visible until the next rebuild.
- Core registers a module only after identity, manifest, and compatibility checks pass. Duplicates, invalid manifests, and incompatible modules are rejected.
- Core loads the declared entry, calls `createModule(platform)`, and mounts into `#module-root`.
- `#module-root` uses class `module-workspace` and `data-system-id="<systemId>"`.
- Missing module ids stay unavailable. Their challenge records are kept.
- The official template lives in `templates/official-module/` so it is not treated as an installed module.
- The Module Previewer lists discovered modules and mounts a selected module through the production Runtime with an isolated test challenge context. It does not write challenge records.

## Documentation requirements

Every module must include a README that states:

- permanent `systemId`
- display name and purpose
- `version`, `schemaVersion`, and `platformApiVersion`
- data records and that they are keyed by `challengeId`
- approved platform services used
- lifecycle notes, including `unmount` cleanup
- that the module does not access Core internals, the raw database, or another module

The official template README is the starter for that documentation.

## SDK

Modules use `src/sdk` for identity, manifest, lifecycle, challenge-context, platform-service, and compatibility validation. The SDK does not discover, register, load, mount, or execute modules.

## Out of scope

- General Learning Notebook migration, copy, or integration
- Chess Notebook restore, `replaceAllData`, folder backup, and silent import of standalone Chess Notebook data
- Conflict resolution, restore UI, scheduled backup, and a backup manager
- Drive access from modules; Core owns Drive connection and sync
- Automatic integrity repair
- Runtime module installation

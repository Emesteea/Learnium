# Learnium

Learnium is a multi-learning platform. This repository is the independent Container Foundation for MVP v1.0.

Chess Notebook is mounted as the Learnium `chess` module. The Chess-Notebook repository remains separate and unchanged. General Learning Notebook remains a separate reference application and is not integrated.

## Requirements

- Node.js 22
- npm

## Local development

```bash
npm install
npm run dev
```

The app runs at [http://localhost:5173/Learnium/](http://localhost:5173/Learnium/).

Drive Connect needs a public Google client ID. Copy `.env.example` to `.env.local` and set `VITE_GOOGLE_CLIENT_ID`. Leave it empty to keep local development working without Drive. Do not put a client secret in this repository.

## Production build

```bash
npm run build
npm run preview
```

The production build is written to `dist/`. GitHub Pages is configured for the `/Learnium/` base path.

## Tests

```bash
npm test
```

## Current scope

The Phase 1 shell remains in place:

- Application shell with separate platform and module workspaces
- Hash routing and platform navigation
- Under-construction pages for Dashboard, About, and Help

Phase 2 Task 1 adds Core storage:

- IndexedDB database `learnium-local` with only the `challenges` object store
- Database access behind a Core challenge repository
- Startup opens that database; if opening fails, Learnium shows a clear error and the rest of the shell stays usable

Phase 2 Task 2 adds a Core static module catalogue:

- Permanent ids `chess` (Chess) and `general-learning` (General Learning)
- Lookup by `systemId`, the full catalogue, and whether an id is recognised
- Unknown ids stay unchanged and are identifiable as unavailable

Phase 2 Task 3 adds hash routes for challenge create, workspace, and edit:

- `#/challenges/new`, `#/challenge/:challengeId`, and `#/challenge/:challengeId/edit`
- Challenges stays the active nav item on list, create, workspace, and edit

Phase 2 Task 4 adds the Challenges list:

- `#/challenges` lists stored challenges with title, assigned module, and Active or Completed status
- Known module ids use the static catalogue names; unknown ids stay unchanged and are marked unavailable
- Empty state and Create Challenge entry to `#/challenges/new`
- Selecting a challenge opens `#/challenge/:challengeId`
- Challenge data is read only through the Core repository

Phase 2 Task 5 adds challenge creation:

- `#/challenges/new` is a create form with required title, required catalogue module, and optional description
- Invalid title or module stays on the form and does not write a record
- Create goes through the Core repository, then opens `#/challenge/:challengeId`
- Cancel returns to `#/challenges`

Phase 2 Tasks 6–8 add the challenge workspace, edit, and delete:

- `#/challenge/:challengeId` is a Core workspace with title, optional description, assigned module, Active or Completed status, and a message that the specialised module workspace is not available yet
- Unknown challenge ids show not-found and a way back to Challenges; unknown module ids stay unchanged and show unavailable
- Complete and Reopen persist through the Core repository
- `#/challenge/:challengeId/edit` updates title and optional description; the assigned module is read-only and `systemId` never changes
- Delete asks for confirmation in `#modal-root`, names the challenge, and removes only that record after explicit confirm

Phase 2 Task 9 adds the Modules catalogue page:

- `#/modules` lists Chess (`chess`) and General Learning (`general-learning`) from the static catalogue
- Each entry shows its name, id, a short description, and that the specialised module workspace is not available yet
- There are no launch controls, and `#module-root` stays hidden and unused

Phase 3 Batch 1 adds the module foundation without runtime:

- Module integration contract in `docs/module-integration-contract.md`
- Module-facing SDK in `src/sdk/` for identity, manifest, lifecycle, challenge context, platform services, and compatibility
- Official starter module in `templates/official-module/`
- Automated tests for the SDK, template, and Batch 1 boundaries

Phase 3 Batch 2 adds build-time discovery and module runtime:

- Vite `import.meta.glob` discovery of modules under `src/modules/<systemId>/`
- A central registry that rejects duplicate, invalid, and incompatible modules
- Runtime load, `createModule(platform)`, `mount`, and `unmount` using the Batch 1 lifecycle
- Challenge workspace mounting into `#module-root`, with loading, unavailable, and error states
- Reference modules for `chess` and `general-learning` while those notebook apps remain unmigrated
- Discovery is build-time only; a module copied in after a build appears only after the next rebuild

Phase 3 Batch 3 adds a developer Module Previewer:

- `#/previewer` lists discovered modules with manifest, compatibility, and availability
- A selected available module mounts through the production Runtime and platform services
- The previewer supplies an isolated test challenge that is clearly test data and does not change stored challenges
- Unload, module switching, and leaving the page unmount the previewed module
- Module notes in the previewer use in-memory platform storage and are not persistent

Phase 4 Batch 1 upgrades Core storage:

- `learnium-local` version 2 with platform stores, challenge indexes, revisions, journal, and challenge tombstones
- Challenge create, update, status, and delete journal atomically
- Create uses registered available modules
- Module notes remain in-memory; empty `chessEntries` and `glEntries` stores are created but unused

Phase 4 Batch 2 makes official module notes durable:

- `learnium-local` upgrades from version 2 to 3 and keeps challenges, journal, tombstones, settings, and `syncMeta`
- Production `platform.storage` writes `chessEntries` and `glEntries`
- `get` / `put` / `delete` stay on the mounted challenge; `list()` stays module-wide
- Challenge delete also removes that challenge’s specialised learning records
- Previewer notes stay in-memory and are not written to production stores

Phase 4 Batch 3 closes local storage for this phase:

- Tombstoned challenge and module-record ids cannot be rewritten
- Startup runs a read-only integrity scan and reports orphans, unavailable or unknown module data, and schema issues without repairing them
- The `modules` store is updated from discovery; missing modules are marked unavailable and their challenges and records stay stored
- `syncMeta` keeps a stable `deviceId`, schema version, and `journalSeq`
- Help can download a JSON export of the local stores
- Optional manifest `stores` declarations are validated; Core owns schema changes

Phase 5 Batch 1 adds Drive foundation only:

- Settings can Connect, Disconnect, and Reconnect Google Drive with the token model
- The access token stays in memory and is never written to IndexedDB or the JSON export
- Core can list the hidden Drive `appDataFolder` and report whether a Learnium dataset identity file is visible
- A missing public client ID shows a configuration-missing state and local Learnium keeps working
- Owner setup is in `docs/google-drive-setup.md`

Phase 5 Batch 2 adds dataset publish and incremental sync:

- `learnium-local` upgrades from version 3 to 4 and adds `syncOutbox`, `syncConflicts`, and `appliedRemote`
- A complete dataset is published only after snapshot, tombstone, device, and identity hashes are confirmed
- First connection never overwrites local or remote data; both-sides stops for Keep separate or Join without replacing
- Incremental sync uploads journal and tombstone packs, downloads validated remote packs, and keeps conflicts visible
- Open conflicts stay visible until the user chooses Keep local, Keep remote, or Keep both

A temporary Settings diagnostic, Google Drive Dataset Verification (Diagnostic), can list and validate the expected Drive dataset in the current authenticated browser. Local vs Remote Dataset Consistency reconstructs the current remote logical state from the snapshot and later packs, then compares it with the local database. Both checks are read-only and do not publish, restore, or join.

Phase 5 Batch 3 adds recovery and conflict resolution:

- After a successful reconcile, Learnium can write a create-only recovery snapshot and keep the latest two valid snapshots
- Snapshot retention uses journal heads, not timestamps alone, and never deletes the last known-good snapshot before a newer one is uploaded and verified
- Missing or corrupt remote history recovers from a validated snapshot plus later valid packs, or stops without erasing local data or unsynced outbox rows
- Long-offline reconnect downloads remote packs before uploading local packs, resumes interrupted transfers, and skips already applied pack hashes
- Settings conflict review offers Keep local, Keep remote, and Keep both; both original payloads stay on the conflict record
- A kept remote payload after a local delete uses a new id; the tombstoned id stays tombstoned
- Drive quota, rate-limit, network, expired auth, interrupted resumable uploads, and retry exhaustion use bounded backoff; local saves stay independent of Drive

After a refresh, Learnium initialises Google Identity Services and, if Drive was previously connected on this device, attempts token-model reauthorisation. A granted token stays in memory only, then existing sync resumes without republishing the dataset. If Google requires interaction or reauthorisation fails, Settings shows Reconnect required. Google does not guarantee silent reauthorisation in every browser. Access tokens are not stored.

Phase 6 Batch 1 mounts Chess Notebook as the `chess` module. Phase 6 Batch 2 adds syllabus records, forms, nested Items, and persistence mapping through platform storage. Phase 6 Batch 3 adds the chessboard, Train, Analyse, sessions, annotations, Excel import, and export-only challenge backup. Opening a Chess challenge shows a Chess Notebook workspace bound to that Learnium challenge. Existing `chess-notes` documents stay readable. The module does not open IndexedDB or add Drive access. Standalone Chess Notebook browser data is not imported. Chess Notebook restore and replace-all backup stay out of the module.

This repository does not yet include General Learning Notebook migration, a restore UI, or a backup manager.

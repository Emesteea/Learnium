# Official Learnium module template

This is the starter module for Learnium. It is a practical contract example, not a complete learning application.

## Identity

- Starter `systemId`: `starter`
- Display name: Starter Module
- Replace `systemId`, `name`, `description`, and `version` before installing a real module
- Never derive `systemId` from the display name
- Reserved official ids `chess` and `general-learning` stay unused here

## Install

Copy this folder to `src/modules/<systemId>/`. The copied files already import the SDK as `../../sdk/index.js`, which is correct from that location.

Do not copy this template into `src/modules/` under the starter id for production use. Discovery uses Vite `import.meta.glob` over installed modules at build time. Rebuild after copying a module into `src/modules/<systemId>/`.

## What the starter includes

- `manifest.js` — permanent id and metadata
- `index.js` — `createModule(platform)`, `mount`, and `unmount`
- `pages/` and `components/` — a small challenge workspace
- `domain/` — note validation and record updates
- `services/` — platform storage access
- `data/` — module record definition keyed by `challengeId`
- `styles/module.css` — CSS scoped under `.module-workspace[data-system-id]`
- lifecycle cleanup on `unmount`

## Challenge context and platform services

The module reads a Core challenge snapshot and stores notes through `platform.storage`. It may call `platform.notify` and `platform.log`. It must not import Core internals, open IndexedDB, or access another module.

## Versions

- `version`: `0.1.0` module release
- `schemaVersion`: `1` module storage
- `platformApiVersion`: `1.0` contract

## Testing

From the repository root:

```bash
npm test
```

Template tests copy this folder into a temporary `src/modules/starter/` layout so the installed import paths can be loaded.

See `docs/module-integration-contract.md`.

# Learnium

Learnium is a multi-learning platform. This repository is the independent Container Foundation for MVP v1.0.

Chess Notebook and General Learning Notebook remain separate reference applications. They are not part of this repository.

## Requirements

- Node.js 22
- npm

## Local development

```bash
npm install
npm run dev
```

The app runs at [http://localhost:5173/Learnium/](http://localhost:5173/Learnium/).

## Production build

```bash
npm run build
npm run preview
```

The production build is written to `dist/`. GitHub Pages is configured for the `/Learnium/` base path.

## Current scope

The Phase 1 shell remains in place:

- Application shell with separate platform and module workspaces
- Hash routing and platform navigation
- Under-construction pages for Dashboard, Challenges, Modules, Settings, About, and Help
- A reserved `#/challenge/:challengeId` placeholder route

Phase 2 Task 1 adds Core storage:

- IndexedDB database `learnium-local` with only the `challenges` object store
- Database access behind a Core challenge repository
- Startup opens that database; if opening fails, Learnium shows a clear error and the rest of the shell stays usable

This repository does not yet include challenge management UI, module discovery, Chess or General Learning integration, backup, journal, tombstones, or synchronisation.

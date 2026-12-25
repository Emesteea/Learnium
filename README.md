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

## Phase 1 scope

This phase provides:

- Application shell with separate platform and module workspaces
- Hash routing and platform navigation
- Under-construction pages for Dashboard, Challenges, Modules, Settings, About, and Help
- A reserved `#/challenge/:challengeId` placeholder route

This phase does not include challenge management, IndexedDB, module discovery, Chess or General Learning integration, backup, or synchronisation.

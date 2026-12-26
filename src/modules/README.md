# Learning modules

This directory holds installed Learnium learning modules.

Each module lives in `src/modules/<systemId>/` and follows the contract in `docs/module-integration-contract.md`. Copy a finished module folder here. Do not edit Core or existing modules to install it. Rebuild afterwards. Discovery runs at Vite build time and does not pick up a folder added after the last build.

The official starter is `templates/official-module/`. It is not an installed module.

`chess` is the Phase 6 Chess Notebook module. Batch 2 adds syllabus records, forms, and nested Items through the Learnium contract. `general-learning` remains a contract-following reference module. General Learning Notebook was not migrated.

Developers can inspect and mount installed modules from `#/previewer`. The previewer uses an isolated test challenge and the production Runtime.

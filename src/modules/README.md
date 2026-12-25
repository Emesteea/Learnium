# Learning modules

This directory holds installed Learnium learning modules.

Each module lives in `src/modules/<systemId>/` and follows the contract in `docs/module-integration-contract.md`. Copy a finished module folder here. Do not edit Core or existing modules to install it. Rebuild afterwards. Discovery runs at Vite build time and does not pick up a folder added after the last build.

The official starter is `templates/official-module/`. It is not an installed module.

`chess` and `general-learning` currently contain contract-following reference modules. Chess Notebook and General Learning Notebook were not migrated.

Developers can inspect and mount installed modules from `#/previewer`. The previewer uses an isolated test challenge and the production Runtime.

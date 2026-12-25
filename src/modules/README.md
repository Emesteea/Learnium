# Learning modules

This directory is reserved for installed Learnium learning modules.

Each module lives in `src/modules/<systemId>/` and follows the contract in `docs/module-integration-contract.md`. Copy a finished module folder here. Do not edit Core or existing modules to install it.

The official starter is `templates/official-module/`. It is not an installed module.

Chess Notebook, General Learning Notebook, discovery, and runtime are not included yet. Future discovery is expected to use Vite `import.meta.glob` at build time.

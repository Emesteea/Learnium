# Learnium Module SDK

This directory is the module-facing SDK foundation. Modules import from `src/sdk/index.js`. They must not import Learnium Core, the application shell, platform views, or another module.

The SDK provides definitions and validation for:

- permanent module identity
- manifests and metadata
- lifecycle shape
- challenge context
- approved platform services
- compatibility
- contract errors
- HTML escaping

The SDK does not discover, register, load, mount, or execute modules. Core owns Vite `import.meta.glob` discovery and the module runtime.

See `docs/module-integration-contract.md` for the full contract.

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

The SDK does not discover, register, load, mount, or execute modules. Vite `import.meta.glob` remains the intended future discovery mechanism and is not implemented here.

See `docs/module-integration-contract.md` for the full contract.

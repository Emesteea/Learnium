/**
 * Vite build-time discovery. import.meta.glob is evaluated when the app is
 * built. Modules copied into src/modules/ after a build are not visible until
 * the next rebuild.
 */
export const manifestModules = import.meta.glob("../../modules/*/manifest.js", {
  eager: true,
});

export const entryLoaders = import.meta.glob([
  "../../modules/*/index.js",
  "../../modules/*/**/*.js",
  "!../../modules/*/manifest.js",
]);

export const styleModules = import.meta.glob("../../modules/*/styles/*.css", {
  eager: true,
});

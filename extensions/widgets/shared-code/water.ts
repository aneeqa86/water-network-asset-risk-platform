// Shared-code entry point. Widgets import from 'widgets/shared-code/water'.
// Experience Builder builds each top-level .ts file in shared-code as its own chunk, so the
// logic ships once no matter how many widgets use it.
export * from './lib/water/index'

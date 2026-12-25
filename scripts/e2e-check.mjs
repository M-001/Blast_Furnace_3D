/**
 * Legacy entrypoint: the original single-flow script targeted the V1 UI labels
 * (for example the old “单块水道检视” dialog name and a single global explode
 * toggle). V2 replaced those flows, so this file now delegates to the canonical
 * acceptance suite. Use `npm run e2e` (or run this file directly) with the app
 * server from `npm run dev` / `npm run preview` listening.
 */
await import('./verify-v2.mjs');

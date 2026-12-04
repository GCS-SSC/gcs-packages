# GCS ESLint plugin

Import `@gcs-ssc-portal-portail/eslint-plugin` in an ESLint 10 flat config. Set parsers and file globs in the consumer. Use the TypeScript parser for TypeScript and the Vue parser with the TypeScript script parser for Vue.

```js
import gcs from '@gcs-ssc-portal-portail/eslint-plugin'

export default [
  {
    files: ['app/**/*.{js,ts,vue}'],
    plugins: { gcs },
    rules: { 'gcs/no-server-secrets': 'error' }
  },
  {
    files: ['nuxt.config.ts'],
    plugins: { gcs },
    rules: { 'gcs/no-server-secrets': ['error', { mode: 'nuxt-config' }] }
  }
]
```

- `no-server-secrets` checks private Nuxt runtime config reads and unapproved `import.meta.env` keys in browser code. Set `publicViteFlags` to exact additional public flag names. The `nuxt-config` mode checks names and reads directly inside inline `runtimeConfig.public`. Pair it with ESLint's `no-restricted-globals` for server runtime globals.
- `no-direct-authorize` flags calls named `authorize`. Scope it to files that must use a wrapper. File exclusions for policy implementations belong in the consumer config.
- `createAuthorizationGuard({ selectPolicy })` creates a rule for a named, imported, top-level awaited guard that receives the exported H3 handler's event before any early return. The consumer selects a policy by file and supplies the guard name and a source matcher. The factory allows exact delegated handlers through a consumer-supplied checker and accepts consumer diagnostic messages. It recognizes `defineEventHandler` and `eventHandler`, including aliases imported from H3 and Nuxt.
- `/comments` supplies the shared source comment scanner and baseline runner used for JS, TS, Vue, CSS, and JSON. Pass the source roots and baseline path to `runCommentInventory`. Run it separately from ESLint to cover source outside JavaScript and Vue scripts. `/syntax` supplies literal and property helpers for consumer rules.

Run `bun run lint:rules` from the standalone shared workspace to exercise the rules without app policy.

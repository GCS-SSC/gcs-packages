# GCS ESLint plugin

Import `@gcs-ssc-portal-portail/eslint-plugin` in an ESLint 10 flat config. Set parsers and file globs in the consumer. Use the TypeScript parser for TypeScript and the Vue parser with the TypeScript script parser for Vue.

Add reusable rule implementations and their syntax tests here. Keep application-specific policy, paths, and configuration tests with the consumer.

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
- `createAuthorizationGuard({ selectPolicy })` creates the consumer-configured `gcs/require-authorization-guard` rule. It checks that the exported H3 handler starts with an awaited imported guard and passes its own event. It recognizes `defineEventHandler` and `eventHandler`, including aliases imported from H3 and Nuxt. The consumer supplies `guard` and `matchesSource`, or `matchesGuard` to match several imported bindings.
- Keep route selection and exceptions in the application. `checkBeforeGuard` can accept specifically reviewed statements for request preparation or denial, and `checkGuardArgument` can accept specifically reviewed argument expressions such as a call to the application's route parameter parser. The default permits value expressions and deferred callbacks, and rejects work such as eager calls, assignments, and spreads. The rule checks syntax and import bindings. The application remains responsible for the behavior of its guards, accepted setup and helper functions.
- For a route backed by a known imported handler, use `matchesHandlerDelegate` to check the module and export. For a callback that forwards the request to a known delegate, `checkDelegate` can verify its exact structure. Both statement and callback predicates receive binding helpers. `checkGuard(callback, policy)` checks a delegate callback with the same guard rules and the original exported handler's event binding.
- `/comments` supplies the shared source comment scanner and baseline runner used for JS, TS, Vue, CSS, and JSON. Pass the source roots and baseline path to `runCommentInventory`. Run it separately from ESLint to cover source outside JavaScript and Vue scripts. `/syntax` supplies literal and property helpers for consumer rules.

Run `bun run lint:rules` from the standalone shared workspace to exercise the rules without app policy.

import tsParser from '@typescript-eslint/parser'
import { RuleTester } from 'eslint'
import vueParser from 'vue-eslint-parser'
import { describe, it } from 'node:test'
import gcs, { createAuthorizationGuard } from '../index.js'

RuleTester.describe = describe
RuleTester.it = it

const tester = new RuleTester({ languageOptions: { parser: tsParser } })
const vue = code => ({
  code,
  filename: 'app/components/Example.vue',
  languageOptions: { parser: vueParser, parserOptions: { parser: tsParser } }
})
const config = code => ({ code, options: [{ mode: 'nuxt-config' }] })

tester.run('no-server-secrets', gcs.rules['no-server-secrets'], {
  valid: [
    'const mode = import.meta.env.MODE; const { app, public: settings } = useRuntimeConfig()',
    vue('<template>{{ $config.public.title }}</template>'),
    {
      ...vue('<script setup lang="ts">const demo = import.meta.env.VITE_GCS_DEMO</script><template>{{ demo }}</template>'),
      options: [{ publicViteFlags: ['VITE_GCS_DEMO'] }]
    },
    config('export default defineNuxtConfig({ runtimeConfig: { privateKey: process.env.PRIVATE_KEY, public: { title: "Portal" } } })')
  ],
  invalid: [
    { code: 'const value = useRuntimeConfig().privateKey', errors: [{ messageId: 'config' }] },
    { code: 'const value = import.meta.env.VITE_GCS_DEMO', errors: [{ messageId: 'env' }] },
    { code: 'const value = import.meta.env["PRIVATE_KEY"]', errors: [{ messageId: 'env' }] },
    { ...vue('<template>{{ $config.privateKey }}</template>'), errors: [{ messageId: 'config' }] },
    {
      ...config('export default defineNuxtConfig({ runtimeConfig: { public: { title: process.env.PRIVATE_KEY } } })'),
      errors: [{ messageId: 'publicSecret' }]
    }
  ]
})

tester.run('no-direct-authorize', gcs.rules['no-direct-authorize'], {
  valid: ['await requireAccess(event)', 'const options = { authorize: true }'],
  invalid: ['await authorize(event)', 'policy["authorize"](event)'].map(code => ({
    code, errors: [{ messageId: 'direct' }]
  }))
})

const guard = createAuthorizationGuard({
  selectPolicy: filename => filename.endsWith('.get.ts') ? {
    guard: 'authorize',
    matchesSource: specifier => specifier === '~~/server/utils/authorize'
  } : undefined
})

const route = (body, source = '~~/server/utils/authorize') => ({
  filename: 'server/api/admin/audit/access/index.get.ts',
  code: `import { authorize as check } from '${source}'
    import { defineEventHandler } from 'h3'
    export default defineEventHandler(async event => { ${body} })`
})

tester.run('require-authorization-guard', guard, {
  valid: [
    route("await check(event, 'audit', 'read', resolveAuditReadAccess); return listAuditEvents(event, 'access')"),
    route('const access = await check(event); return access'),
    { filename: 'server/utils/example.ts', code: 'export default defineEventHandler(() => data())' }
  ],
  invalid: [
    route('return data()'),
    route('check(event); return data()'),
    route('await check(other); return data()'),
    route('await check(event); return data()', './fake'),
    route('if (skip) return data(); await check(event)'),
    route('const later = async () => { await check(event) }; return data()'),
    route('const check = async () => true; await check(event); return data()')
  ].map(example => ({ ...example, errors: [{ messageId: 'missing' }] }))
})

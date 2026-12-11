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
    route("const access = await check(event, { id: event.context.id, resolve: () => writeData() }); return access"),
    { filename: 'server/utils/example.ts', code: 'export default defineEventHandler(() => data())' }
  ],
  invalid: [
    route('return data()'),
    route('check(event); return data()'),
    route('await check(other); return data()'),
    route('await check(event); return data()', './fake'),
    route('if (skip) return data(); await check(event)'),
    route('await readData(); await check(event); return data()'),
    route('const early = writeData(); await check(event); return early'),
    route('await check(event, writeData()); return data()'),
    route('await check(event, { id: readData() }); return data()'),
    route('await check(event, ({ get id() { return readData() } }).id); return data()'),
    route('await check(event, { ...requestOptions }); return data()'),
    route('await check(event, ...requestOptions); return data()'),
    route('await check(event, delete event.context.record); return data()'),
    route('await check(event, event = replacement); return data()'),
    route('const later = async () => { await check(event) }; return data()'),
    route('const check = async () => true; await check(event); return data()'),
    {
      filename: 'server/api/test.get.ts',
      code: "import { authorize } from '~~/server/utils/authorize'; export default defineEventHandler(async (event, input = writeData()) => { await authorize(event) })"
    },
    {
      filename: 'server/api/test.get.ts',
      code: "import { authorize } from '~~/server/utils/authorize'; export default defineEventHandler(async function* (event) { await authorize(event); yield data() })"
    }
  ].map(example => ({ ...example, errors: [{ messageId: 'missing' }] }))
})

const callFrom = (name, source, call, handler, { importDefinition, isHandlerEvent }) => {
  if (call?.type !== 'CallExpression' || call.optional || call.arguments.length !== 1) return false
  const binding = importDefinition(call.callee)
  return binding?.name === name && binding.source === source && isHandlerEvent(call.arguments[0], handler)
}

const withSetup = {
  matchesGuard: ({ name, source }) => name === 'authorize' && source === '~~/server/utils/authorize',
  checkBeforeGuard: (statement, handler, helpers) => statement.type === 'ExpressionStatement'
    && callFrom('requireSameOrigin', './input', statement.expression, handler, helpers),
  checkGuardArgument: (node, handler, helpers) => callFrom('requireId', './input', node, handler, helpers)
}

const setupImports = "import { authorize } from '~~/server/utils/authorize'; import { requireId, requireSameOrigin } from './input'; "
const withHandler = body => `${setupImports}export default defineEventHandler(async event => { ${body} })`

tester.run('require-authorization-guard setup', createAuthorizationGuard({ selectPolicy: () => withSetup }), {
  valid: [
    withHandler('requireSameOrigin(event); await authorize(event, { id: requireId(event) }); return data()')
  ],
  invalid: [
    withHandler('requireSameOrigin(other); await authorize(event); return data()'),
    withHandler('requireSameOrigin(event); await readData(); await authorize(event)'),
    withHandler('await authorize(event, requireId(other))'),
    withHandler('await authorize(event, requireId(event, writeData()))'),
    withHandler('const requireId = () => 1; await authorize(event, requireId(event))'),
    withHandler('return data(); await authorize(event)')
  ].map(code => ({ code, errors: [{ messageId: 'missing' }] }))
})

tester.run('require-authorization-guard event reassignment', createAuthorizationGuard({
  selectPolicy: () => ({ ...withSetup, checkBeforeGuard: () => true })
}), {
  valid: [withHandler('await authorize(event); event = replacement')],
  invalid: [{
    code: withHandler('event = replacement; await authorize(event)'),
    errors: [{ messageId: 'missing' }]
  }]
})

const delegated = createAuthorizationGuard({
  selectPolicy: () => ({
    matchesHandlerDelegate: ({ name, source }) => name === 'readRecord' && source === './records'
  })
})

tester.run('require-authorization-guard imported delegate', delegated, {
  valid: ["import { readRecord as handler } from './records'; export default defineEventHandler(handler)"],
  invalid: [
    "import { readRecord as handler } from './untrusted'; export default defineEventHandler(handler)",
    "import { readRecord as handler } from './records'; export default defineEventHandler(handler, sideEffect())",
    "import { readRecord as handler } from './records'; export default defineEventHandler(() => handler(other))"
  ].map(code => ({ code, errors: [{ messageId: 'missing' }] }))
})

const snapshot = createAuthorizationGuard({
  selectPolicy: () => ({
    checkDelegate: (handler, { checkGuard, importDefinition, isHandlerEvent }) => {
      const statement = handler.body.type === 'BlockStatement' && handler.body.body.length === 1 && handler.body.body[0]
      const call = statement?.type === 'ReturnStatement' && statement.argument
      if (call?.type !== 'CallExpression' || call.optional || call.arguments.length !== 2) return false
      const binding = importDefinition(call.callee)
      return binding?.name === 'snapshot' && binding.source === './snapshot' && isHandlerEvent(call.arguments[0], handler)
        && checkGuard(call.arguments[1], withSetup)
    }
  })
})

const withSnapshot = body => `import { snapshot } from './snapshot'; ${withHandler(body)}`
tester.run('require-authorization-guard callback delegate', snapshot, {
  valid: [
    withSnapshot('return snapshot(event, async db => { await authorize(event, db); return readData() })')
  ],
  invalid: [
    withSnapshot('return snapshot(other, async db => { await authorize(event, db); return readData() })'),
    withSnapshot('return snapshot(event, async event => { await authorize(event); return readData() })'),
    withSnapshot('return snapshot(event, async db => { const record = await readData(); await authorize(event); return record })'),
    withSnapshot('return snapshot(event, async (db = writeData()) => { await authorize(event, db) })'),
    withSnapshot('return snapshot(event, async function* (db) { await authorize(event, db); yield readData() })')
  ].map(code => ({ code, errors: [{ messageId: 'missing' }] }))
})

const forwarded = createAuthorizationGuard({
  selectPolicy: () => ({
    checkDelegate: (handler, { importDefinition, isHandlerEvent, checkGuard }) => {
      const call = handler.body
      if (call.type !== 'CallExpression' || call.optional || call.arguments.length !== 2) return false
      const binding = importDefinition(call.callee)
      const [event, callback] = call.arguments
      return binding?.name === 'forwardEvent' && binding.source === './forward'
        && isHandlerEvent(event, handler) && checkGuard(callback, withSetup, callback)
    }
  })
})

const withForward = body => `${setupImports}import { forwardEvent } from './forward';
  export default defineEventHandler(event => ${body})`
tester.run('require-authorization-guard event-forwarding delegate', forwarded, {
  valid: [
    withForward('forwardEvent(event, async forwardedEvent => { await authorize(forwardedEvent); return readData() })')
  ],
  invalid: [
    withForward('forwardEvent(other, async forwardedEvent => { await authorize(forwardedEvent); return readData() })'),
    withForward('forwardEvent(event, async forwardedEvent => { await authorize(event); return readData() })'),
    withForward('forwardEvent(event, async forwardedEvent => { await readData(); await authorize(forwardedEvent) })')
  ].map(code => ({ code, errors: [{ messageId: 'missing' }] }))
})

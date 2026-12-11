import assert from 'node:assert/strict'
import { test } from 'node:test'
import { baselineFor, compareBaseline, inspectComments } from '../comment-inventory.js'

test('finds Vue script, template and style prose without treating strings as comments', () => {
  const input = [
    '<script setup lang="ts">',
    'const value = "// literal" // prose',
    '</script>',
    '<template><!-- prose --><p>{{ value }}</p></template>',
    '<style>.example { content: "/* literal */"; } /* prose */</style>'
  ].join('\n')
  const result = inspectComments('app/example.vue', input)
  assert.deepEqual(result.comments.map(comment => comment.kind), ['prose', 'prose', 'prose'])
  assert.equal(result.removableLines, 0)
})

test('the baseline rejects additions and edits, and detects removals', () => {
  const inspect = value => inspectComments('app/example.ts', value).comments
  const original = inspect('// original\nconst value = 1')
  const baseline = baselineFor(original)
  assert.deepEqual(compareBaseline(original, baseline), { added: [], stale: [] })
  assert.equal(compareBaseline(inspect('// changed'), baseline).added.length, 1)
  assert.deepEqual(compareBaseline([], baseline).stale, ['app/example.ts'])
  assert.equal(compareBaseline(inspect('// original\n// original'), baseline).added.length, 1)
})

test('preserves functional directives and required attribution', () => {
  const input = [
    '/// <reference types="node" />',
    '/* SPDX-License-Identifier: MIT */',
    'const value = /* @__PURE__ */ makeValue()',
    '// Descriptive prose'
  ].join('\n')
  const result = inspectComments('app/example.ts', input)
  assert.deepEqual(result.comments.map(comment => comment.kind), ['directive', 'directive', 'directive', 'prose'])
  assert.equal(result.removableLines, 1)
})

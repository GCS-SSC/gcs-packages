import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import vueParser from 'vue-eslint-parser'
import scriptParser from '@typescript-eslint/parser'

const scriptExtensions = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'])
const otherExtensions = new Set(['.vue', '.css', '.json', '.jsonc'])
const obsoleteRules = new Set(['jsdoc/require-jsdoc', 'jsdoc/require-param', 'jsdoc/require-returns', 'jsdoc/require-param-description'])

const scanStyle = (source, offset = 0) =>
  Array.from(source.matchAll(/\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\burl\((?!\s*["'])(?:\\[\s\S]|[^)\\])*\)|\\[\s\S]/gi))
    .filter(match => match[0].startsWith('/*'))
    .map(match => [offset + match.index, offset + match.index + match[0].length])

const scanJson = source =>
  Array.from(source.matchAll(/"(?:\\[\s\S]|[^"\\])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g))
    .filter(match => match[0].startsWith('/'))
    .map(match => [match.index, match.index + match[0].length])

const commentRanges = (path, source) => {
  const options = { filePath: path, range: true, loc: true, sourceType: 'module', loggerFn: false }
  const extension = extname(path)
  if (extension === '.css') return scanStyle(source)
  if (extension === '.json' || extension === '.jsonc') return scanJson(source)
  if (extension !== '.vue') {
    const { ast } = scriptParser.parseForESLint(source, options)
    const shebang = /^#![^\n]*/.exec(source)
    return [...(shebang ? [[0, shebang[0].length]] : []), ...ast.comments.map(comment => comment.range)]
  }

  const { ast, services } = vueParser.parseForESLint(source, { ...options, parser: scriptParser })
  const fragment = services.getDocumentFragment()
  const styles = fragment.children.filter(node => node.type === 'VElement' && node.name === 'style')
  return [
    ...ast.comments.map(comment => comment.range),
    ...fragment.comments.map(comment => comment.range),
    ...styles.flatMap(node => {
      const start = node.startTag.range[1]
      return scanStyle(source.slice(start, node.endTag?.range[0] ?? node.range[1]), start)
    })
  ]
}

const commentKind = raw => {
  if (raw.startsWith('#!')) return 'directive'
  if (/^\/\/\/\s*<(?:reference|amd-module|amd-dependency)\b[^>]*\/\s*>\s*$/.test(raw)) return 'directive'
  const body = raw.replace(/^(?:\/\/|\/\*+|<!--)|(?:\*\/|-->)$/g, '').trim()
  const lint = /^(?:eslint-(?:disable(?:-next-line|-line)?|enable)|stylelint-(?:disable(?:-next-line|-line)?|enable))(?:\s|$)/.exec(body)
  if (lint) {
    const rules = body.slice(lint[0].length).split(/\s+--(?:\s|$)/, 1)[0].trim()
    return rules && rules.split(/\s*,\s*/).every(rule => obsoleteRules.has(rule)) ? 'obsolete-directive' : 'directive'
  }
  if (/^(?:eslint|global|globals|exported)\s+\S/.test(body)) return 'directive'
  if (/^@ts-(?:check|nocheck|ignore|expect-error)(?:\s|:|$)/.test(body)) return 'directive'
  if (/^@vue-(?:ignore|skip|expect-error)(?:\s+\S.*)?$|^@vue-generic\s+\{[\s\S]+\}$/.test(body) && raw.startsWith('<!--')) return 'directive'
  if (/^(?:[#@]__(?:PURE|NO_SIDE_EFFECTS)__|@vite-ignore|prettier-ignore(?:-start|-end)?|(?:istanbul|c8|v8) ignore (?:next|file|start|stop)(?: \d+)?)$/.test(body)) return 'directive'
  if (/^[#@] source(?:Mapping)?URL=\S+$/.test(body)) return 'directive'
  const doc = body.replace(/^!\s*/, '').replace(/^[ \t]*\*[ \t]?/gm, '')
  if (/^(?:@(?:license|preserve)\b[ \t]+\S|SPDX-License-Identifier:[ \t]+\S)/.test(doc)) return 'directive'
  const semanticTag = /^@(?:type|typedef|callback|satisfies|implements|extends|template|import|deprecated)\b/
  if (raw.startsWith('/**') && doc.split('\n').some(line => semanticTag.test(line.trim()))) {
    return doc.split('\n').filter(line => line.trim()).every(line => semanticTag.test(line.trim()))
      ? 'directive'
      : 'protected-prose'
  }
  return 'prose'
}

export const inspectComments = (path, input) => {
  const source = input.replace(/\r\n?/g, '\n')
  const lines = source.split('\n')
  const lineStarts = [0]
  for (const match of source.matchAll(/\n/g)) lineStarts.push(match.index + 1)
  const comments = []
  const removable = new Map()
  let line = 0
  for (const [start, end] of commentRanges(path, source).sort(([left], [right]) => left - right)) {
    while (lineStarts[line + 1] <= start) line++
    const raw = source.slice(start, end)
    const parts = raw.split('\n')
    const kind = commentKind(raw)
    comments.push({ path, line: line + 1, column: start - lineStarts[line] + 1, endLine: line + parts.length, kind, text: raw })

    if (kind === 'directive' || kind === 'protected-prose') continue
    for (const [offset, part] of parts.entries()) {
      const row = line + offset
      const column = offset === 0 ? start - lineStarts[line] : 0
      const remaining = removable.get(row) ?? lines[row]
      removable.set(row, remaining.slice(0, column) + ' '.repeat(part.length) + remaining.slice(column + part.length))
    }
  }
  return { comments, removableLines: [...removable.values()].filter(line => !line.trim()).length }
}

const sourceFiles = function* (root, directory) {
  const entries = readdirSync(join(root, directory), { withFileTypes: true }).sort((left, right) => left.name < right.name ? -1 : Number(left.name > right.name))
  for (const entry of entries) {
    const path = directory + '/' + entry.name
    if (entry.isDirectory() && !['node_modules', 'vendor'].includes(entry.name)) yield* sourceFiles(root, path)
    if (entry.isFile() && (scriptExtensions.has(extname(path)) || otherExtensions.has(extname(path)))) yield path
  }
}

export const collectComments = (root, sourceRoots) => {
  const comments = []
  let files = 0
  let removableLines = 0
  for (const directory of sourceRoots) {
    if (!lstatSync(join(root, directory)).isDirectory()) throw new Error(`Expected a host source directory at ${directory}`)
    for (const path of sourceFiles(root, directory)) {
      try {
        const result = inspectComments(path, readFileSync(join(root, path), 'utf8'))
        comments.push(...result.comments)
        removableLines += result.removableLines
        files++
      } catch (error) {
        throw new Error(`Could not inventory ${path}: ${error.message}`, { cause: error })
      }
    }
  }
  const directives = comments.filter(comment => comment.kind === 'directive').length
  const protectedProse = comments.filter(comment => comment.kind === 'protected-prose').length
  return { files, totalComments: comments.length, directives, protectedProse, proseCandidates: comments.length - directives - protectedProse, removableLines, comments }
}

const identity = comment => createHash('sha256').update(comment.text).digest('hex')

export const baselineFor = comments => {
  const baseline = {}
  for (const comment of comments) {
    if (comment.kind === 'directive') continue
    const entries = baseline[comment.path] ??= []
    entries.push(identity(comment))
  }
  return Object.fromEntries(Object.entries(baseline).sort().map(([path, entries]) => [path, entries.sort()]))
}

export const formatBaseline = baseline => {
  const rows = Object.entries(baseline).map(([path, entries]) => `  ${JSON.stringify(path)}: ${JSON.stringify(entries)}`)
  return rows.length ? `{\n${rows.join(',\n')}\n}\n` : '{}\n'
}

export const compareBaseline = (comments, baseline) => {
  const remaining = new Map(Object.entries(baseline).map(([path, entries]) => {
    const counts = new Map()
    for (const entry of entries) counts.set(entry, (counts.get(entry) ?? 0) + 1)
    return [path, counts]
  }))
  const added = []
  for (const comment of comments) {
    if (comment.kind === 'directive') continue
    const counts = remaining.get(comment.path)
    const key = identity(comment)
    const count = counts?.get(key) ?? 0
    if (!count) added.push(comment)
    else if (count === 1) counts.delete(key)
    else counts.set(key, count - 1)
  }
  const stale = [...remaining].filter(([, counts]) => counts.size).map(([path]) => path)
  return { added, stale }
}

export const runCommentInventory = ({ root, sourceRoots, baselinePath, args = process.argv.slice(2) }) => {
  const [mode = 'inventory', extra] = args
  if (extra || !['inventory', 'check', 'prune'].includes(mode)) throw new Error('Usage: comment-inventory.mjs [inventory|check|prune]')
  const inventory = collectComments(root, sourceRoots)
  if (mode === 'inventory') {
    console.log(JSON.stringify(inventory, null, 2))
  } else {
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'))
    const { added, stale } = compareBaseline(inventory.comments, baseline)
    for (const comment of added) {
      console.error(`${comment.path}:${comment.line}:${comment.column}: New or changed prose comment: ${comment.text.split('\n')[0]}`)
    }
    if (added.length) {
      process.exitCode = 1
    } else if (mode === 'prune' && stale.length) {
      const temporaryPath = baselinePath + '.' + process.pid + '.tmp'
      writeFileSync(temporaryPath, formatBaseline(baselineFor(inventory.comments)), { flag: 'wx' })
      renameSync(temporaryPath, baselinePath)
    } else if (stale.length) {
      console.error(`Removed comments in ${stale.length} file(s). Run bun run comments:prune to remove their baseline entries.`)
      process.exitCode = 1
    } else {
      console.log(`Comment lint passed (${inventory.proseCandidates + inventory.protectedProse} grandfathered comments, ${inventory.directives} directives).`)
    }
  }
}

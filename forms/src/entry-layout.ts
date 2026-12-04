import { resolveSurvey } from './vendor/flow'
import { baseQuestionId, parseList, sourceKey } from './vendor/advanced'
import type { ListItem, ResolvedAdvancedGroup } from './vendor/advanced'
import type { SurveyAnswers, removeRepeatItem } from './vendor/answers'
import type { SurveyDefinition } from './vendor/model'

type Route = ReturnType<typeof resolveSurvey>
export type EntryOwner = Readonly<Pick<Parameters<typeof removeRepeatItem>[0], 'questionId' | 'rowId'>>
type Row = Readonly<{ owner: EntryOwner; kind: 'repeat' | 'list'; ordinal: number; domKey: string; value: ListItem['value'] }>
export type EntryRow = Row & Readonly<{ destination: { kind: 'entry'; key: string } | { kind: 'source-row'; key: string } }>
export type QuestionNode = Readonly<{ kind: 'field'; id: string }>
  | Readonly<{ kind: 'repeat-source'; id: string; orphanRows: readonly EntryRow[] }>
  | Readonly<{ kind: 'list-source'; id: string; rows: readonly EntryRow[] }>
export type EntryNode = Readonly<{ kind: 'entry'; key: string; group: ResolvedAdvancedGroup; row: EntryRow;
  action: { kind: 'primary' } | { kind: 'continuation' }; children: readonly EntryRenderNode[] }>
export type SectionNode = Readonly<{ kind: 'section'; key: string; group: ResolvedAdvancedGroup; depth: number; children: readonly EntryRenderNode[] }>
export type EntryRenderNode = QuestionNode | EntryNode | SectionNode
export type EntryLayout = Readonly<{ route: Route;
  pages: readonly Readonly<{ page: Route['pages'][number]; nodes: readonly EntryRenderNode[] }>[];
  rows: readonly EntryRow[] }>
type Draft = Readonly<{ kind: 'field' | 'repeat-source' | 'list-source'; id: string }>
  | Readonly<{ kind: 'section'; key: string; group: ResolvedAdvancedGroup; depth: number; children: readonly Draft[] }>
  | Readonly<{ kind: 'entry'; key: string; group: ResolvedAdvancedGroup; row: Row; children: readonly Draft[] }>

export function projectEntryLayout(input: { definition: SurveyDefinition; answers: SurveyAnswers }): EntryLayout {
  const route = resolveSurvey(input.definition, input.answers)
  const questions = new Map(input.definition.questions.map(question => [question.id, question]))
  const visited = new Set<string>()
  const sourceRows = new Map<string, readonly Row[]>()
  const primary = new Map<string, string>()
  function field(id: string): Draft {
    visited.add(id)
    const question = questions.get(baseQuestionId(id))
    if (question?.type !== 'repeat' && question?.type !== 'list') return { kind: 'field', id }
    sourceRows.set(id, parseList(input.answers[id]).map((row, index) => ({
      owner: { questionId: id, rowId: row.id }, kind: question.type, ordinal: index + 1,
      domKey: JSON.stringify(['source-row', id, row.id]), value: row.value,
    })))
    return { kind: question.type === 'repeat' ? 'repeat-source' : 'list-source', id }
  }
  function groups(items: readonly ResolvedAdvancedGroup[], pageId: string, path: string[], trail: readonly (readonly [string, string | null])[]): Draft[] {
    return items.flatMap<Draft>(group => {
      const source = group.repeatFor ? sourceKey(group.repeatFor, path, visited) : undefined
      const row = source && group.instanceId ? sourceRows.get(source)?.find(item => item.owner.rowId === group.instanceId) : undefined
      const currentPath = group.repeatFor && group.instanceId ? [...path, group.instanceId] : path
      const currentTrail = [...trail, [group.id, group.instanceId ?? null] satisfies readonly [string, string | null]]
      const children = [...group.questionIds.map(field), ...groups(group.groups, pageId, currentPath, currentTrail)]
      if (!children.length) return children
      if (!row) {
        if (group.repeatFor || !input.definition.designer) return children
        return [{ kind: 'section', key: JSON.stringify(['section', pageId, currentTrail]), group, depth: trail.length, children }]
      }
      const key = JSON.stringify(['entry', pageId, currentTrail])
      if (row.kind === 'repeat' && !primary.has(row.domKey)) primary.set(row.domKey, key)
      return [{ kind: 'entry', key, group, row, children } satisfies Draft]
    })
  }
  const pages = route.pages.map(page => ({ page,
    nodes: [...page.questionIds.map(field), ...groups(page.groups, page.id, [], [])] }))
  function placed(row: Row): EntryRow {
    const key = primary.get(row.domKey)
    return { ...row, destination: key ? { kind: 'entry', key } : { kind: 'source-row', key: row.domKey } }
  }
  function finish(nodes: readonly Draft[]): EntryRenderNode[] {
    return nodes.map<EntryRenderNode>(node => {
      if (node.kind === 'section') return { ...node, children: finish(node.children) }
      if (node.kind === 'entry') return { ...node, row: placed(node.row),
        action: primary.get(node.row.domKey) === node.key ? { kind: 'primary' } : { kind: 'continuation' }, children: finish(node.children) }
      if (node.kind === 'repeat-source') return { kind: 'repeat-source', id: node.id, orphanRows: (sourceRows.get(node.id) ?? []).filter(row => !primary.has(row.domKey)).map(placed) }
      if (node.kind === 'list-source') return { kind: 'list-source', id: node.id, rows: (sourceRows.get(node.id) ?? []).map(placed) }
      return { kind: 'field', id: node.id }
    })
  }
  return { route, pages: pages.map(part => ({ ...part, nodes: finish(part.nodes) })), rows: [...sourceRows.values()].flatMap(rows => rows.map(placed)) }
}

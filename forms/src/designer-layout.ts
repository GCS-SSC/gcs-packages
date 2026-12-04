import type { AdvancedGroup, SurveyDefinition, SurveyQuestion } from './index'

type LocatedQuestion = { id: string; repeatPath: string[] }
type LayoutNode = { id: string; questionIds: string[] }

export function designerLayout(definition: SurveyDefinition) {
  const locations: LocatedQuestion[] = []
  const starts = new Map<string, number>()
  const ends = new Map<string, number>()
  const repeatPaths = new Map<string, string[]>()

  function addQuestions(node: LayoutNode, repeatPath: string[]) {
    starts.set(node.id, locations.length)
    repeatPaths.set(node.id, repeatPath)
    for (const id of node.questionIds) {
      repeatPaths.set(id, repeatPath)
      starts.set(id, locations.length)
      locations.push({ id, repeatPath })
    }
  }
  function visit(group: AdvancedGroup, ancestors: string[]) {
    const repeatPath = group.repeatFor ? [...ancestors, group.repeatFor] : ancestors
    addQuestions(group, repeatPath)
    group.groups.forEach(child => visit(child, repeatPath))
  }

  for (const page of definition.pages) {
    addQuestions(page, [])
    page.groups.forEach(group => visit(group, []))
    ends.set(page.id, locations.length)
  }

  const questions = new Map(definition.questions.map(question => [question.id, question]))
  function sources(id: string, afterPage = false): SurveyQuestion[] {
    const repeatPath = repeatPaths.get(id) ?? []
    const boundary = (afterPage ? ends : starts).get(id) ?? 0
    return locations.slice(0, boundary).flatMap(location => {
      const question = questions.get(location.id)
      return question && location.repeatPath.every((repeat, index) => repeatPath[index] === repeat) ? [question] : []
    })
  }

  return { locations, sources }
}

export function designerContainers(definition: SurveyDefinition) {
  const containers: {
    id: string
    title: { en: string; fr: string }
    questionIds: string[]
    repeating: boolean
    pageId: string
  }[] = []

  function visit(group: AdvancedGroup, pageId: string, repeating: boolean, parent: { en: string; fr: string }) {
    const title = { en: `${parent.en} / ${group.title.en}`, fr: `${parent.fr} / ${group.title.fr}` }
    const insideRepeat = repeating || Boolean(group.repeatFor)
    containers.push({ id: group.id, questionIds: group.questionIds, title, repeating: insideRepeat, pageId })
    group.groups.forEach(child => visit(child, pageId, insideRepeat, title))
  }
  for (const page of definition.pages) {
    containers.push({ id: page.id, questionIds: page.questionIds, title: page.title, repeating: false, pageId: page.id })
    page.groups.forEach(group => visit(group, page.id, false, page.title))
  }
  return containers
}

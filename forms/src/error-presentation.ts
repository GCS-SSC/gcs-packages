import type { FieldRuleFeedback, SurveyError } from './vendor/answers'
import type { FinancialConfig, FinancialIssue } from './vendor/financial'
import { presentFinancialMessage } from './respondent-presentation'

export type FinancialControlIdentity =
  | { kind: 'claim-period'; question: string }
  | { kind: 'claim-row'; question: string; row: string; part: 'budget' | 'line' | 'description' | 'amount' }
  | { kind: 'forecast'; question: string; category: string; subsection: string; cadence: 'monthly' | 'quarterly'; period: string }
export type FinancialProjection = Readonly<{ message: string; local: readonly FinancialIssue[]; matching: readonly FinancialIssue[] }>
export type ControlBinding =
  | Readonly<{ kind: 'ordinary'; question: string }>
  | Readonly<{ kind: 'financial'; identity: FinancialControlIdentity; raw: string; configuration: string
      context: readonly string[]; budget: { key: string; label: string } | null; projection: FinancialProjection }>
export type GroupBinding =
  | Readonly<{ kind: 'group'; question: string; label: string }>
  | Readonly<{ kind: 'financial'; question: string; label: string; raw: string; configuration: string
      currency: FinancialConfig['currency']; issues: readonly FinancialIssue[] }>
export type ControlObservation = Readonly<{ target: string; question: string; label: string; message: string; binding: ControlBinding }>
export type GroupObservation = Readonly<{ target: string; members: readonly string[]; binding: GroupBinding }>
export type QuestionProblem = Readonly<{
  question: string; label: string; kind: 'ordinary' | 'group' | 'financial' | 'unsupported'
  code: SurveyError; message: string; feedback: FieldRuleFeedback | undefined
  raw: string; configuration: string; groupMembers: readonly string[]
}>
export type ErrorTarget = { kind: 'control'; key: string } | { kind: 'group'; key: string } | { kind: 'heading' }
type Cause = { kind: 'question'; problem: QuestionProblem } | { kind: 'financial'; issue: FinancialIssue }
export type Correction = Readonly<{
  key: string; question: string; questionLabel: string; context: readonly string[]; label: string; message: string
  target: ErrorTarget; fallback: Exclude<ErrorTarget, { kind: 'control' }>; causes: readonly Cause[]
  period: { budget: string; budgetLabel: string; cadence: 'monthly' | 'quarterly'; value: string } | null
}>
type ClaimRow = Readonly<Pick<Extract<FinancialControlIdentity, { kind: 'claim-row' }>, 'question' | 'row'>>
export type ErrorBlock =
  | Readonly<{ kind: 'single'; key: string; entries: readonly Correction[] }>
  | Readonly<{ kind: 'claim-row'; key: string; identity: ClaimRow; entries: readonly Correction[] }>
  | Readonly<{ kind: 'periods'; key: string; questionLabel: string; budgetLabel: string; message: string; entries: readonly Correction[] }>
export type ErrorPresentation = Readonly<{ entries: readonly Correction[]; blocks: readonly ErrorBlock[] }>

function sameIssue(a: FinancialIssue, b: FinancialIssue): boolean {
  return a.path === b.path && a.code === b.code && ('limit' in a ? 'limit' in b && a.limit === b.limit : !('limit' in b))
}

export function projectLocalErrors(input: {
  problems: readonly QuestionProblem[]; controls: readonly ControlObservation[]
  groups: readonly GroupObservation[]; locale: 'en' | 'fr'
}): ErrorPresentation {
  const entries: Correction[] = []
  const claimRows = new Map<Correction['key'], ClaimRow>()
  for (const problem of input.problems) {
    const controls = input.controls.filter(control => control.question === problem.question)
    const group = input.groups.find(item => item.binding.question === problem.question && (item.binding.kind !== 'financial'
      || item.binding.raw === problem.raw && item.binding.configuration === problem.configuration))
    const fallback: Correction['fallback'] = group ? { kind: 'group', key: group.target } : { kind: 'heading' }
    const questionCause: Cause = { kind: 'question', problem }
    const composite = (key: readonly string[], message = problem.message, context: readonly string[] = [], causes: readonly Cause[] = [questionCause], target = fallback): Correction => ({
      key: JSON.stringify([problem.question, ...key]), question: problem.question, questionLabel: problem.label,
      context, label: '', message, target, fallback, causes, period: null,
    })
    const source = problem.feedback?.source
    if (source?.kind === 'rule' && source.failure.rule.kind === 'group') {
      const enclosing = problem.groupMembers.length ? input.groups.find(item => problem.groupMembers.every(member => item.members.includes(member))) : undefined
      const destination: Correction['fallback'] = enclosing ? { kind: 'group', key: enclosing.target } : { kind: 'heading' }
      entries.push({ ...composite(['rule-group'], problem.message, [], [questionCause], destination), fallback: destination })
      continue
    }
    if (problem.kind !== 'financial') {
      const control = problem.kind === 'ordinary' && (problem.code !== 'rule' || source?.kind === 'rule')
        ? controls.find(item => item.binding.kind === 'ordinary' && item.message !== '' && item.message === problem.message) : undefined
      entries.push(control ? {
        ...composite(['ordinary']), label: control.label, target: { kind: 'control', key: control.target },
      } : composite(['question']))
      continue
    }
    if (!group || group.binding.kind !== 'financial' || group.binding.raw !== problem.raw || group.binding.configuration !== problem.configuration) {
      entries.push(composite(['unavailable']))
      continue
    }
    const financial = group.binding
    const current = controls.filter(control => control.binding.kind === 'financial'
      && control.binding.raw === problem.raw && control.binding.configuration === problem.configuration)
    const local: Correction[] = []
    const residual: Correction[] = []
    const consumed: FinancialIssue[] = []
    const append = (list: Correction[], correction: Correction) => {
      const index = list.findIndex(item => item.key === correction.key && item.message === correction.message)
      const previous = list[index]
      if (previous) list[index] = { ...previous, causes: [...previous.causes, ...correction.causes] }
      else list.push(correction)
    }
    for (const control of current) {
      const binding = control.binding
      if (binding.kind !== 'financial' || !control.message || control.message !== binding.projection.message) continue
      for (const issue of binding.projection.local) {
        if (!financial.issues.some(value => sameIssue(value, issue))) continue
        consumed.push(issue)
        const message = presentFinancialMessage({ issue, locale: input.locale, currency: financial.currency })
        const identity = binding.identity
        const correction: Correction = {
          ...composite(['control', control.target, issue.code], message, binding.context, [{ kind: 'financial', issue }]),
          label: control.label, target: { kind: 'control', key: control.target },
          period: identity.kind === 'forecast' && binding.budget ? {
            budget: binding.budget.key, budgetLabel: binding.budget.label, cadence: identity.cadence, value: identity.period,
          } : null,
        }
        if (identity.kind === 'claim-row') claimRows.set(correction.key, { question: identity.question, row: identity.row })
        append(local, correction)
      }
    }
    for (const issue of financial.issues) {
      if (consumed.some(value => sameIssue(value, issue))) continue
      const associated = current.find(control => control.binding.kind === 'financial'
        && control.binding.projection.matching.some(value => sameIssue(value, issue)))
      const budget = associated?.binding.kind === 'financial' ? associated.binding.budget : null
      const scope = issue.code === 'overAgreement' ? [] : issue.code === 'overSubsection' && budget ? [budget.key] : [issue.path]
      const key = ['residual', issue.code, ...scope, ...('limit' in issue ? [issue.limit] : [])]
      append(residual, composite(key, presentFinancialMessage({ issue, locale: input.locale, currency: financial.currency }),
        issue.code === 'overSubsection' && budget ? [budget.label] : [], [{ kind: 'financial', issue }]))
    }
    if (source?.kind !== 'financial' || !financial.issues.some(issue => sameIssue(issue, source.issue))) {
      residual.push(composite(['baseline']))
    }
    entries.push(...residual, ...local)
  }
  const blocks: ErrorBlock[] = []
  for (const entry of entries) {
    const previous = blocks.at(-1)
    const earlier = previous?.entries[0]
    const row = claimRows.get(entry.key)
    if (row) {
      if (previous?.kind === 'claim-row' && earlier
        && previous.identity.question === row.question && previous.identity.row === row.row
        && row.question === entry.question && previous.identity.question === earlier.question
        && earlier.context.length === entry.context.length && earlier.context.every((value, index) => value === entry.context[index])) {
        blocks[blocks.length - 1] = { ...previous, entries: [...previous.entries, entry] }
      } else blocks.push({ kind: 'claim-row', key: entry.key, identity: row, entries: [entry] })
      continue
    }
    if (entry.period && earlier?.period && previous && earlier.question === entry.question
      && earlier.period.budget === entry.period.budget && earlier.period.cadence === entry.period.cadence && earlier.message === entry.message) {
      blocks[blocks.length - 1] = { kind: 'periods', key: previous.key, questionLabel: entry.questionLabel,
        budgetLabel: entry.period.budgetLabel, message: entry.message, entries: [...previous.entries, entry] }
    } else blocks.push({ kind: 'single', key: entry.key, entries: [entry] })
  }
  return { entries, blocks }
}

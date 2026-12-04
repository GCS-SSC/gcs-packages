<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, toRaw, watch } from 'vue'
import { addFormField, fieldKinds, maximumFields, moveFormField, nestedGroups, removeFormField, validateDefinition } from '../builder'
import { formatMoney } from '../money'
import type { DefinitionIssue, FieldKind } from '../builder'
import { conditionPredicates, designerCurrencies, uploadDefaults } from '../vendor/index'
import type { FinancialConfig, SurveyDefinition, SurveyQuestion } from '../index'
import DesignerStructure from './DesignerStructure.vue'
import DesignerQuestionRules from './DesignerQuestionRules.vue'
import DesignerSettings from './DesignerSettings.vue'
import { formsCopy } from '../forms-copy'

const props = defineProps<{
  locale: 'en' | 'fr'
  definition: SurveyDefinition
  nextQuestionSequence: number
  issues?: DefinitionIssue[]
  saving?: boolean
  publish?: { enabled: boolean }
  financial?: FinancialConfig
  financialReference?: string
  makeQuestionId?: () => string
  configureBudget?: (options: { scope: 'all' | 'staff' | 'supplies'; cadence: 'monthly' | 'quarterly'; balanceEnforcement: 'mandatory' | 'advisory' }) => FinancialConfig
}>()
const issues = computed(() => props.issues ?? [])
const emit = defineEmits<{
  'update:definition': [definition: SurveyDefinition]
  'update:nextQuestionSequence': [sequence: number]
  save: []
  publish: [event: Event]
  preview: []
}>()
const locale = computed(() => props.locale)
const copy = computed(() => formsCopy[locale.value])
const selected = ref('settings')
const addType = ref<FieldKind>('text')
const limitDrafts = ref<Record<string, string>>({})
const status = ref<'referenced' | 'lastField' | 'choiceReferenced' | 'keepChoice' | 'moveReferenced' | null>(null)
const summary = ref<HTMLElement | null>(null)
const editorForm = ref<HTMLFormElement | null>(null)
const removeDialog = ref<HTMLDialogElement | null>(null)
const removeCancel = ref<HTMLElement | null>(null)
const removeTarget = ref<{ id: string; label: { en: string; fr: string } } | null>(null)
let removeOpener: HTMLElement | null = null
let pendingSummaryFocus: AbortController | null = null
const kinds = computed(() => !props.financial
  ? fieldKinds.filter(kind => kind !== 'claim' && kind !== 'forecast') : fieldKinds)
const selectedQuestion = computed(() => props.definition.questions.find(question => question.id === selected.value))
const orderedQuestions = computed(() => props.definition.pages.flatMap(page => [
  ...page.questionIds,
  ...nestedGroups(page.groups).flatMap(group => group.questionIds),
]).flatMap(id => {
  const question = props.definition.questions.find(item => item.id === id)
  return question ? [question] : []
}))
const budgetScope = computed(() => {
  const question = selectedQuestion.value
  if (question?.type !== 'claim' && question?.type !== 'forecast') return 'staff'
  const subsections = question.config.categories.flatMap(category => category.subsections)
  return subsections.length > 1 ? 'all' : subsections[0]?.id === 'supplies' ? 'supplies' : 'staff'
})
const errorLinks = computed(() => Object.fromEntries(issues.value.map((issue, index) => {
  const question = issue.path[0] === 'questions' && typeof issue.path[1] === 'number' ? props.definition.questions[issue.path[1]] : null
  const context = question ? `${question.label[locale.value] || question.id} · ${question.id}: ` : ''
  return [`#forms-config-issue-${index}`, `${context}${issueText(issue)}`]
})))

function value(event: Event) {
  const target = event.target
  return target && 'value' in target && typeof target.value === 'string' ? target.value : ''
}
function kindLabel(question: SurveyQuestion) {
  const kind = fieldKinds.find(item => item === question.type)
  return kind ? copy.value[kind === 'currency' ? 'currencyAmount' : kind] : copy.value.selectedField
}
function cloneDefinition() { return structuredClone(toRaw(props.definition)) }
function change(update: (definition: SurveyDefinition) => void) {
  const definition = cloneDefinition()
  update(definition)
  status.value = null
  emit('update:definition', definition)
}
function changeQuestion(update: (question: SurveyQuestion) => void) {
  change(definition => {
    const question = definition.questions.find(item => item.id === selected.value)
    if (question) update(question)
  })
}
function title(language: 'en' | 'fr', next: string) { change(definition => { definition.title[language] = next }) }
function label(language: 'en' | 'fr', next: string) { changeQuestion(question => { question.label[language] = next }) }
function hint(language: 'en' | 'fr', next: string) {
  changeQuestion(question => {
    const hints = { en: question.hint?.en ?? '', fr: question.hint?.fr ?? '', [language]: next }
    if (!hints.en && !hints.fr) delete question.hint
    else question.hint = hints
  })
}
function limit(next: string) {
  const question = selectedQuestion.value
  if (!question) return
  limitDrafts.value[question.id] = next
  changeQuestion(item => {
    const parsed = /^\d+$/.test(next) ? Number(next) : Number.NaN
    if (item.type === 'text' || item.type === 'textarea') item.maxLength = parsed
    if (item.type === 'repeat') item.maxItems = parsed
  })
}
function selectKind(event: Event) {
  const next = value(event)
  const kind = kinds.value.find(item => item === next)
  if (kind) addType.value = kind
}
async function selectField(id: string) {
  selected.value = id
  status.value = null
  await nextTick()
  document.getElementById('forms-inspector-heading')?.focus()
}
async function add() {
  if (!kinds.value.some(kind => kind === addType.value)) return
  if (props.definition.questions.length + (addType.value === 'repeat' ? 2 : 1) > maximumFields) return
  const result = addFormField({
    definition: toRaw(props.definition), nextQuestionSequence: props.nextQuestionSequence, type: addType.value,
    financialConfig: props.financial ? toRaw(props.financial) : undefined,
    makeQuestionId: props.makeQuestionId,
  })
  emit('update:definition', result.definition)
  emit('update:nextQuestionSequence', result.nextQuestionSequence)
  await selectField(result.questionId)
}
function move(direction: 'up' | 'down') {
  if (!selectedQuestion.value) return
  const moved = moveFormField({ definition: toRaw(props.definition), questionId: selectedQuestion.value.id, direction })
  if (validateDefinition(props.definition, props.configureBudget ? props.financial : undefined).kind === 'valid' && validateDefinition(moved, props.configureBudget ? props.financial : undefined).kind === 'invalid') { status.value = 'moveReferenced'; return }
  emit('update:definition', moved)
}
function groupFor(id: string) { return props.definition.pages.flatMap(page => nestedGroups(page.groups)).find(group => group.questionIds.includes(id)) }
function sourceLabel(id: string) {
  const sourceId = groupFor(id)?.repeatFor
  return props.definition.questions.find(question => question.id === sourceId)?.label[locale.value] ?? ''
}
const financialSource = computed(() => {
  if (props.configureBudget && props.financial) return { ...props.financial, reference: props.financialReference ?? props.financial.periodStart }
  const question = selectedQuestion.value
  return question?.type === 'claim' || question?.type === 'forecast'
    ? { ...question.config, reference: props.financialReference ?? question.config.periodStart } : undefined
})
function sourceAmount(amount: string) {
  if (!props.configureBudget) return formatMoney(amount, locale.value, financialSource.value?.currency)
  return new Intl.NumberFormat(locale.value === 'fr' ? 'fr-CA' : 'en-CA', { style: 'currency', currency: financialSource.value?.currency ?? 'CAD' }).format(Number(amount))
}
const sourceDate = computed(() => financialSource.value && new Intl.DateTimeFormat(locale.value === 'fr' ? 'fr-CA' : 'en-CA', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(financialSource.value.asOf)))
function isChoice(question: SurveyQuestion | undefined): question is Extract<SurveyQuestion, { type: 'select' | 'multiselect' | 'checkboxes' }> {
  return question?.type === 'select' || question?.type === 'multiselect' || question?.type === 'checkboxes'
}
function choiceLabel(index: number, language: 'en' | 'fr', next: string) {
  changeQuestion(question => {
    if (isChoice(question) && question.options[index]) question.options[index].label[language] = next
  })
}
function addChoice() {
  changeQuestion(question => {
    if (!isChoice(question) || question.options.length >= 50) return
    let sequence = question.options.length + 1
    while (question.options.some(option => option.value === `choice_${sequence}`)) sequence++
    question.options.push({ value: `choice_${sequence}`, label: { en: `Choice ${sequence}`, fr: `Choix ${sequence}` } })
  })
}
function removeChoice(choiceValue: string) {
  const question = selectedQuestion.value
  if (!isChoice(question)) return
  if (question.options.length === 1) { status.value = 'keepChoice'; return }
  const referenced = props.definition.questions.some(item => conditionPredicates(item.visibleWhen).some(predicate => predicate.questionId === question.id && 'value' in predicate && predicate.value === choiceValue))
  if (referenced) { status.value = 'choiceReferenced'; return }
  const candidate = cloneDefinition()
  const item = candidate.questions.find(entry => entry.id === question.id)
  if (!isChoice(item)) return
  item.options = item.options.filter(option => option.value !== choiceValue)
  if (validateDefinition(props.definition, props.configureBudget ? props.financial : undefined).kind === 'valid' && validateDefinition(candidate, props.configureBudget ? props.financial : undefined).kind === 'invalid') {
    status.value = 'choiceReferenced'
    return
  }
  emit('update:definition', candidate)
}
function changeCurrency(event: Event) {
  const currency = designerCurrencies.find(item => item === value(event))
  if (currency) changeQuestion(question => { if (question.type === 'currency') question.currency = currency })
}
function changePresentation(event: Event) {
  const presentation = value(event)
  changeQuestion(question => {
    if (question.type !== 'select') return
    if (presentation === 'dropdown' || presentation === 'radio') question.presentation = presentation
    else delete question.presentation
  })
}
function changeUpload(key: 'maxFiles' | 'maxBytes' | 'accept', next: string) {
  changeQuestion(question => {
    if (question.type !== 'upload') return
    if (key === 'accept') {
      const accept = next.split(',').map(item => item.trim()).filter(Boolean)
      if (accept.length) question.accept = accept
      else delete question.accept
    } else if (next.trim()) question[key] = Number(next) * (key === 'maxBytes' ? 1048576 : 1)
    else delete question[key]
  })
}
function changeFinancial(input: { scope?: 'all' | 'staff' | 'supplies'; cadence?: 'monthly' | 'quarterly'; balanceEnforcement?: 'mandatory' | 'advisory' }) {
  changeQuestion(question => {
    if (question.type !== 'claim' && question.type !== 'forecast') return
    if (!props.configureBudget) {
      if (input.cadence) question.config.cadence = input.cadence
      if (input.balanceEnforcement) question.config.balanceEnforcement = input.balanceEnforcement
      return
    }
    question.config = props.configureBudget({
      scope: input.scope ?? budgetScope.value,
      cadence: input.cadence ?? question.config.cadence ?? 'monthly',
      balanceEnforcement: input.balanceEnforcement ?? question.config.balanceEnforcement ?? 'mandatory',
    })
  })
}
function scopeChanged(event: Event) {
  const next = value(event)
  if (next === 'all' || next === 'staff' || next === 'supplies') changeFinancial({ scope: next })
}
function balanceChanged(event: Event) {
  const next = value(event)
  if (next === 'mandatory' || next === 'advisory') changeFinancial({ balanceEnforcement: next })
}
function cadenceChanged(event: Event) {
  const next = value(event)
  if (next === 'monthly' || next === 'quarterly') changeFinancial({ cadence: next })
}
function issueText(issue: DefinitionIssue) {
  const path = issue.path.join('.')
  if (path === 'designer.closesOn' && issue.message.includes('Closing date'))
    return locale.value === 'en' ? 'The closing date must be on or after the opening date.' : 'La date de fermeture doit suivre ou être égale à la date d’ouverture.'
  if (path.includes('.rules.') && path.includes('.message'))
    return locale.value === 'en' ? 'Enter the validation message in both languages, or leave both blank.' : 'Saisissez le message de validation dans les deux langues ou laissez les deux champs vides.'
  if (path.startsWith('title')) return copy.value.invalidTitle
  if (path.includes('.label')) return copy.value.invalidLabel
  if (path.includes('.hint')) return copy.value.invalidHint
  if (path.endsWith('maxLength') || path.endsWith('maxItems')) return copy.value.invalidNumber
  return copy.value.invalidConfig
}
function issueSelection(issue: DefinitionIssue) {
  return issue.path[0] === 'questions' && typeof issue.path[1] === 'number' ? props.definition.questions[issue.path[1]]?.id ?? 'settings' : 'settings'
}
function issueControl(issue: DefinitionIssue) {
  const path = issue.path
  const language = path.includes('fr') ? 'fr' : 'en'
  if (path[0] === 'title') return `forms-title-${language}`
  if (path[0] === 'questions' && typeof path[1] === 'number' && path[2] === 'options' && typeof path[3] === 'number') {
    const question = props.definition.questions[path[1]]
    const option = isChoice(question) ? question.options[path[3]] : undefined
    if (option) return `forms-choice-${option.value}-${language}`
  }
  if (path[2] === 'rules' && typeof path[3] === 'number' && path[4] === 'message')
    return `question-rule-${path[3]}-message-${language}`
  if (path.includes('label')) return `forms-question-label-${language}`
  if (path.includes('hint')) return `forms-question-hint-${language}`
  if (path.includes('maxLength') || path.includes('maxItems')) return 'forms-question-limit'
  return 'forms-inspector-heading'
}
function controlError(id: string) {
  const issue = issues.value.find(item => issueSelection(item) === selected.value && issueControl(item) === id)
  return issue ? issueText(issue) : ''
}
function cancelSummaryFocus() {
  pendingSummaryFocus?.abort()
  pendingSummaryFocus = null
}
function nextRenderFrame() {
  return new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
}
async function followIssue(event: MouseEvent) {
  const anchor = event.composedPath().find((node): node is HTMLAnchorElement => node instanceof HTMLAnchorElement)
  const match = /^#forms-config-issue-(0|[1-9]\d*)$/.exec(anchor?.getAttribute('href') ?? '')
  const issue = match ? issues.value[Number(match[1])] : undefined
  if (!issue) return
  event.stopPropagation()
  cancelSummaryFocus()
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
  event.preventDefault()

  const selection = issueSelection(issue)
  const controlId = issueControl(issue)
  selected.value = selection
  const definition = props.definition
  const issueSnapshot = props.issues
  const language = locale.value
  const controller = new AbortController()
  pendingSummaryFocus = controller
  const signal = controller.signal
  for (const name of ['focusin', 'pointerdown', 'keydown'])
    document.addEventListener(name, cancelSummaryFocus, { capture: true, signal })
  window.addEventListener('blur', cancelSummaryFocus, { signal })
  window.addEventListener('pagehide', cancelSummaryFocus, { signal })
  const current = () => !signal.aborted && pendingSummaryFocus === controller
    && props.definition === definition && props.issues === issueSnapshot && locale.value === language
    && selected.value === selection && Boolean(editorForm.value?.isConnected && editorForm.value.getClientRects().length)

  try {
    await nextTick()
    if (!current()) return
    await nextRenderFrame()
    if (!current()) return
    await nextRenderFrame()
    if (!current()) return
    const control = document.getElementById(controlId)
    if (!control?.isConnected || !editorForm.value?.contains(control) || !control.getClientRects().length
      || 'disabled' in control && control.disabled === true) return
    cancelSummaryFocus()
    control.focus()
  } finally {
    if (pendingSummaryFocus === controller) cancelSummaryFocus()
  }
}
async function focusErrors() {
  if (issues.value[0]) selected.value = issueSelection(issues.value[0])
  await nextTick()
  summary.value?.focus()
}
async function openRemove(event: Event) {
  const question = selectedQuestion.value
  if (!question) return
  const result = removeFormField({ definition: toRaw(props.definition), questionId: question.id })
  if (result.kind !== 'removed') { status.value = result.kind; return }
  removeTarget.value = { id: question.id, label: { ...question.label } }
  removeOpener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  removeDialog.value?.showModal()
  await customElements.whenDefined('gcds-button')
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  if (removeDialog.value?.open) removeCancel.value?.focus()
}
async function closeRemove() {
  removeDialog.value?.close()
  await nextTick()
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  if (removeOpener?.isConnected) removeOpener.focus()
  removeTarget.value = null
}
async function confirmRemove() {
  if (!removeTarget.value) return
  const result = removeFormField({ definition: toRaw(props.definition), questionId: removeTarget.value.id })
  await closeRemove()
  if (result.kind !== 'removed') { status.value = result.kind; return }
  emit('update:definition', result.definition)
  await selectField('settings')
}
watch(issues, issues => { if (issues[0]) selected.value = issueSelection(issues[0]) })
watch([() => props.definition, issues, locale, selected], cancelSummaryFocus, { flush: 'sync' })
onBeforeUnmount(cancelSummaryFocus)
defineExpose({ focusErrors })
</script>

<template>
  <form ref="editorForm" novalidate class="form-editor" @submit.prevent.stop="emit('save')">
    <h2 id="forms-mode-heading" tabindex="-1">{{ copy.configure }}</h2>
    <gcds-error-summary v-if="issues.length" ref="summary" tabindex="-1" :heading="copy.configErrors" :error-links="JSON.stringify(errorLinks)" :listen="false" :lang="locale" @click.capture="followIssue" />
    <div v-if="issues.length" class="configuration-issues"><p v-for="(issue, index) in issues" :id="`forms-config-issue-${index}`" :key="index" tabindex="-1">{{ issueText(issue) }}</p></div>
    <p v-if="status" role="status">{{ copy[status] }}</p>
    <div class="editor-grid">
      <nav :aria-label="copy.questionList" class="field-navigation">
        <a href="#forms-inspector-heading" :aria-current="selected === 'settings' ? 'true' : undefined" @click.prevent="selectField('settings')">{{ copy.settings }}</a>
        <ol>
          <li v-for="question in orderedQuestions" :key="question.id">
            <a href="#forms-inspector-heading" :aria-current="selected === question.id ? 'true' : undefined" @click.prevent="selectField(question.id)">
              {{ question.label[locale] || copy.selectedField }}<small>{{ kindLabel(question) }} · {{ question.id }}<span v-if="sourceLabel(question.id)"> · {{ sourceLabel(question.id) }}</span></small>
            </a>
          </li>
        </ol>
        <gcds-select select-id="forms-add-type" name="forms-add-type" :label="copy.addType" :value="addType" validate-on="other" :lang="locale" @gcdsChange="selectKind"><option v-for="kind in kinds" :key="kind" :value="kind">{{ copy[kind === 'currency' ? 'currencyAmount' : kind] }}</option></gcds-select>
        <gcds-button type="button" button-role="secondary" :disabled="definition.questions.length + (addType === 'repeat' ? 2 : 1) > maximumFields" @click="add">{{ copy.add }}</gcds-button>
        <p v-if="definition.questions.length + (addType === 'repeat' ? 2 : 1) > maximumFields">{{ copy.fieldLimit }}</p>
      </nav>
      <section class="inspector" aria-labelledby="forms-inspector-heading">
        <template v-if="selected === 'settings' || !selectedQuestion">
          <h3 id="forms-inspector-heading" tabindex="-1">{{ copy.settings }}</h3>
          <gcds-input id="forms-title-en" :error-message="controlError('forms-title-en')" input-id="forms-title-en" name="forms-title-en" :label="copy.englishTitle" :value="definition.title.en" :lang="locale" required maxlength="200" validate-on="other" @gcdsInput="title('en', value($event))" />
          <gcds-input id="forms-title-fr" :error-message="controlError('forms-title-fr')" input-id="forms-title-fr" name="forms-title-fr" :label="copy.frenchTitle" :value="definition.title.fr" :lang="locale" required maxlength="200" validate-on="other" @gcdsInput="title('fr', value($event))" />
          <gcds-select v-if="definition.attachments || !definition.designer" select-id="forms-attachments" name="forms-attachments" :label="copy.attachmentPolicy" :hint="copy.attachmentsHelp" :value="definition.attachments?.enabled ? 'yes' : 'no'" validate-on="other" :lang="locale" @gcdsChange="change(item => { item.attachments = { enabled: value($event) === 'yes' } })"><option value="yes">{{ copy.yes }}</option><option value="no">{{ copy.no }}</option></gcds-select>
          <slot name="settings">
            <DesignerSettings :definition="definition" :locale="locale" @update:definition="emit('update:definition', $event)" />
          </slot>
          <DesignerStructure :definition="definition" :locale="locale" @update:definition="emit('update:definition', $event)" />
        </template>
        <template v-else>
          <h3 id="forms-inspector-heading" tabindex="-1">{{ selectedQuestion.label[locale] || copy.selectedField }}</h3>
          <p class="metadata">{{ kindLabel(selectedQuestion) }} · {{ selectedQuestion.id }}<span v-if="sourceLabel(selectedQuestion.id)"> · {{ sourceLabel(selectedQuestion.id) }}</span></p>
          <gcds-input id="forms-question-label-en" :error-message="controlError('forms-question-label-en')" input-id="forms-question-label-en" name="forms-question-label-en" :label="copy.englishLabel" :value="selectedQuestion.label.en" :lang="locale" required maxlength="200" validate-on="other" @gcdsInput="label('en', value($event))" />
          <gcds-input id="forms-question-label-fr" :error-message="controlError('forms-question-label-fr')" input-id="forms-question-label-fr" name="forms-question-label-fr" :label="copy.frenchLabel" :value="selectedQuestion.label.fr" :lang="locale" required maxlength="200" validate-on="other" @gcdsInput="label('fr', value($event))" />
          <gcds-input id="forms-question-hint-en" :error-message="controlError('forms-question-hint-en')" input-id="forms-question-hint-en" name="forms-question-hint-en" :label="copy.englishHint" :hint="copy.hintHelp" :value="selectedQuestion.hint?.en ?? ''" :lang="locale" maxlength="500" validate-on="other" @gcdsInput="hint('en', value($event))" />
          <gcds-input id="forms-question-hint-fr" :error-message="controlError('forms-question-hint-fr')" input-id="forms-question-hint-fr" name="forms-question-hint-fr" :label="copy.frenchHint" :hint="copy.hintHelp" :value="selectedQuestion.hint?.fr ?? ''" :lang="locale" maxlength="500" validate-on="other" @gcdsInput="hint('fr', value($event))" />
          <gcds-select select-id="forms-required" name="forms-required" :label="copy.required" :value="selectedQuestion.required ? 'yes' : 'no'" validate-on="other" :lang="locale" @gcdsChange="changeQuestion(item => { item.required = value($event) === 'yes' })"><option value="yes">{{ copy.yes }}</option><option value="no">{{ copy.no }}</option></gcds-select>
          <gcds-input v-if="selectedQuestion.type === 'text' || selectedQuestion.type === 'textarea'" id="forms-question-limit" :error-message="controlError('forms-question-limit')" input-id="forms-question-limit" name="forms-question-limit" :label="copy.length" :hint="copy.lengthHint" :value="limitDrafts[selectedQuestion.id] ?? String(selectedQuestion.maxLength)" inputmode="numeric" validate-on="other" :lang="locale" @gcdsInput="limit(value($event))" />
          <template v-if="selectedQuestion.type === 'repeat'">
            <p>{{ copy.repeatHelp }}</p><gcds-input id="forms-question-limit" :error-message="controlError('forms-question-limit')" input-id="forms-question-limit" name="forms-question-limit" :label="copy.repeatLimit" :hint="copy.repeatLimitHint" :value="limitDrafts[selectedQuestion.id] ?? String(selectedQuestion.maxItems)" inputmode="numeric" validate-on="other" :lang="locale" @gcdsInput="limit(value($event))" />
          </template>
          <section v-if="isChoice(selectedQuestion)" class="subsection">
            <h4>{{ copy.choices }}</h4>
            <div v-for="(option, index) in selectedQuestion.options" :key="option.value" class="choice">
              <p>{{ copy.choiceId }}: <strong>{{ option.value }}</strong></p>
              <gcds-input :id="`forms-choice-${option.value}-en`" :error-message="controlError(`forms-choice-${option.value}-en`)" :input-id="`forms-choice-${option.value}-en`" :name="`forms-choice-${option.value}-en`" :label="`${copy.choice} ${index + 1} · ${copy.englishLabel}`" :value="option.label.en" :lang="locale" required maxlength="200" validate-on="other" @gcdsInput="choiceLabel(index, 'en', value($event))" />
              <gcds-input :id="`forms-choice-${option.value}-fr`" :error-message="controlError(`forms-choice-${option.value}-fr`)" :input-id="`forms-choice-${option.value}-fr`" :name="`forms-choice-${option.value}-fr`" :label="`${copy.choice} ${index + 1} · ${copy.frenchLabel}`" :value="option.label.fr" :lang="locale" required maxlength="200" validate-on="other" @gcdsInput="choiceLabel(index, 'fr', value($event))" />
              <gcds-button type="button" button-role="secondary" size="small" @click="removeChoice(option.value)">{{ copy.removeChoice }}: {{ option.label[locale] }} · {{ option.value }}</gcds-button>
            </div>
            <gcds-button type="button" button-role="secondary" :disabled="selectedQuestion.options.length >= 50" @click="addChoice">{{ copy.addChoice }}</gcds-button>
          </section>
          <DesignerQuestionRules :definition="definition" :question-id="selectedQuestion.id" :locale="locale" @update:definition="emit('update:definition', $event)" />
          <gcds-select v-if="selectedQuestion.type === 'select'" select-id="forms-choice-presentation" :label="copy.presentation" :lang="locale" :value="selectedQuestion.presentation ?? 'auto'" validate-on="other" @gcdsChange="changePresentation">
            <option value="auto">{{ copy.automatic }}</option><option value="dropdown">{{ copy.dropdown }}</option><option value="radio">{{ copy.radios }}</option>
          </gcds-select>
          <gcds-select v-if="selectedQuestion.type === 'currency'" select-id="forms-currency" :label="copy.currency" :lang="locale" :value="selectedQuestion.currency" validate-on="other" @gcdsChange="changeCurrency">
            <option v-for="currency in designerCurrencies" :key="currency" :value="currency">{{ currency }}</option>
          </gcds-select>
          <template v-if="selectedQuestion.type === 'upload'">
            <gcds-input input-id="forms-upload-count" :label="copy.uploadCount" :lang="locale" inputmode="numeric" :value="String(selectedQuestion.maxFiles ?? uploadDefaults.maxFiles)" validate-on="other" @gcdsInput="changeUpload('maxFiles', value($event))" />
            <gcds-input input-id="forms-upload-size" :label="copy.uploadSize" :lang="locale" inputmode="numeric" :value="String((selectedQuestion.maxBytes ?? uploadDefaults.maxBytes) / 1048576)" validate-on="other" @gcdsInput="changeUpload('maxBytes', value($event))" />
            <gcds-input input-id="forms-upload-types" :label="copy.uploadTypes" :hint="copy.uploadTypesHint" :lang="locale" :value="selectedQuestion.accept?.join(',') ?? ''" validate-on="other" @gcdsInput="changeUpload('accept', value($event))" />
          </template>
          <section v-if="financialSource && (selectedQuestion.type === 'claim' || selectedQuestion.type === 'forecast')" class="subsection">
            <h4>{{ copy.finance }}</h4><p>{{ copy.sourceContext }}: <strong>{{ financialSource.reference }}</strong></p>
            <dl><dt>{{ copy.currency }}</dt><dd>{{ financialSource.currency }}</dd><dt>{{ copy.agreementValue }}</dt><dd>{{ sourceAmount(financialSource.agreementValue) }}</dd><dt>{{ copy.alreadyClaimed }}</dt><dd>{{ sourceAmount(financialSource.alreadyClaimed) }}</dd><dt>{{ copy.sourceSnapshot }}</dt><dd>{{ sourceDate }}</dd></dl>
            <gcds-select v-if="configureBudget" select-id="forms-budget-scope" name="forms-budget-scope" :label="copy.budget" :value="budgetScope" validate-on="other" :lang="locale" @gcdsChange="scopeChanged"><option value="staff">{{ copy.staff }}</option><option value="supplies">{{ copy.supplies }}</option><option value="all">{{ copy.allBudgets }}</option></gcds-select>
            <gcds-select select-id="forms-balance" name="forms-balance" :label="copy.balance" :value="selectedQuestion.config.balanceEnforcement ?? 'mandatory'" validate-on="other" :lang="locale" @gcdsChange="balanceChanged"><option value="mandatory">{{ copy.mandatoryBalance }}</option><option value="advisory">{{ copy.advisoryBalance }}</option></gcds-select>
            <gcds-select v-if="selectedQuestion.type === 'forecast'" select-id="forms-cadence" name="forms-cadence" :label="copy.cadence" :value="selectedQuestion.config.cadence ?? 'monthly'" validate-on="other" :lang="locale" @gcdsChange="cadenceChanged"><option value="monthly">{{ copy.monthly }}</option><option value="quarterly">{{ copy.quarterly }}</option></gcds-select>
          </section>
          <div class="actions"><gcds-button type="button" button-role="secondary" size="small" @click="move('up')">{{ copy.up }}</gcds-button><gcds-button type="button" button-role="secondary" size="small" @click="move('down')">{{ copy.down }}</gcds-button><gcds-button type="button" button-role="danger" size="small" @click="openRemove">{{ copy.remove }}</gcds-button></div>
        </template>
      </section>
    </div>
    <p>{{ copy.saveHint }}</p>
    <div class="actions"><gcds-button type="submit" :disabled="saving">{{ copy.save }}</gcds-button><gcds-button type="button" button-role="secondary" @click="emit('preview')">{{ copy.preview }}</gcds-button><gcds-button v-if="publish" type="button" button-role="secondary" :disabled="!publish.enabled" @click="emit('publish', $event)">{{ copy.publish }}</gcds-button></div><p v-if="publish && !publish.enabled">{{ copy.versionLimit }}</p>
    <dialog ref="removeDialog" aria-labelledby="forms-remove-title" aria-describedby="forms-remove-description" @cancel.prevent="closeRemove">
      <h2 id="forms-remove-title">{{ copy.removeTitle }}</h2><p v-if="removeTarget"><strong>{{ removeTarget.label[locale] }}</strong> · {{ removeTarget.id }}</p><p id="forms-remove-description">{{ copy.removeBody }}</p>
      <div class="actions"><gcds-button ref="removeCancel" type="button" button-role="secondary" autofocus @click="closeRemove">{{ copy.cancel }}</gcds-button><gcds-button type="button" button-role="danger" @click="confirmRemove">{{ copy.remove }}</gcds-button></div>
    </dialog>
  </form>
</template>

<style scoped>
p { max-inline-size: var(--gcds-text-character-limit, 65ch); }
h2 { font: var(--gcds-heading-h3-desktop); } h3 { font: var(--gcds-heading-h5-desktop); } h4 { font: var(--gcds-heading-h6-desktop); }
.editor-grid { display: grid; grid-template-columns: minmax(12rem, 17rem) minmax(0, 1fr); gap: 2.5rem; align-items: start; }
.field-navigation, .inspector { border-top: 1px solid #b8bfc5; padding-top: 1rem; min-width: 0; }
.field-navigation ol { padding-left: 1.4rem; }
.field-navigation a { display: block; padding: .75rem .5rem; min-height: 44px; overflow-wrap: anywhere; }
.field-navigation a[aria-current] { border-left: 4px solid #26374a; background: #f1f2f3; font-weight: 700; }
.field-navigation small { display: block; margin-top: .35rem; font-size: .8rem; color: #555; font-weight: 400; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 1rem; margin-block: 1.5rem; }
gcds-input, gcds-select { display: block; max-width: 100%; margin-block: 1.25rem; }
gcds-button { max-width: 100%; }
.metadata { color: #555; overflow-wrap: anywhere; }
.subsection, .choice { margin-block: 1.75rem; }
.choice { border-top: 1px solid #b8bfc5; padding-top: .5rem; }
dl { display: grid; grid-template-columns: minmax(8rem, 1fr) minmax(0, 2fr); gap: .5rem 1rem; }
dt { font-weight: 700; } dd { margin: 0; overflow-wrap: anywhere; }
.configuration-issues { color: #a62a1e; }
dialog { border: 0; max-width: min(42rem, calc(100vw - 2rem)); max-height: calc(100dvh - 2rem); overflow: auto; padding: 2rem; color: #333; }
dialog::backdrop { background: rgb(0 0 0 / .45); }
a:focus-visible { outline: 3px solid #0535d2; outline-offset: 3px; }
@media (width < 44em) { .editor-grid { grid-template-columns: minmax(0, 1fr); } .field-navigation { max-height: 19rem; overflow: auto; } dl { grid-template-columns: minmax(0, 1fr); } dd { margin-bottom: .5rem; } h2 { font: var(--gcds-heading-h3-mobile); } h3 { font: var(--gcds-heading-h5-mobile); } dialog { padding: 1.25rem; } }
</style>

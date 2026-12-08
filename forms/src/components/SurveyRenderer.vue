<script setup lang="ts">
import SurveyAttachments from './SurveyAttachments.vue'
import SurveyCurrencyInput from './SurveyCurrencyInput.vue'
import SurveyDateInput from './SurveyDateInput.vue'
import SurveyGrant from './SurveyGrant.vue'
import SurveyTable from './SurveyTable.vue'
import { currencyInputError, displayCurrencyInput, invalidCurrencyInput } from '../money'
import { computed, nextTick, onScopeDispose, ref, useId, watch } from 'vue'
import { validateAnswers, fieldRuleFeedback, isFieldRequired, baseQuestionId, parseList, parseChoices, computedValue, sourceKey, presentFinancialMessage, presentOrdinaryMessage, readUploadAnswer, removeRepeatItem, repeatInstanceOrdinals } from '../index'
import type { SurveyDefinition, SurveyAnswers, SurveyQuestion } from '../index'
import { useLocalErrorIndex } from '../useLocalErrorIndex'
import type { EditorErrorContext } from '../useLocalErrorIndex'
import type { Correction, QuestionProblem } from '../error-presentation'
import SurveyFinancial from './SurveyFinancial.vue'
import SurveyEntryNodes from './SurveyEntryNodes.vue'
import SurveyStructuredInput from './SurveyStructuredInput.vue'
import SurveyMultiSelect from './SurveyMultiSelect.vue'
import { projectEntryLayout } from '../entry-layout'
import type { EntryNode, EntryOwner, EntryRenderNode, EntryRow, QuestionNode } from '../entry-layout'
const props = defineProps<{ definition: SurveyDefinition; modelValue: SurveyAnswers; locale: 'en' | 'fr'; readonly?: boolean; claimEditor?: boolean; forecastEditor?: boolean; pageId?: string; currencyQuestionId?: string; showErrors?: boolean; errorContext?: () => EditorErrorContext | null }>()
const emit = defineEmits<{ 'update:modelValue': [value: SurveyAnswers] }>()
const t = (en: string, fr: string) => props.locale === 'fr' ? fr : en
const layout = computed(() => projectEntryLayout({ definition: props.definition, answers: props.modelValue }))
const route = computed(() => layout.value.route)
const displayedPages = computed(() => props.pageId
  ? layout.value.pages.filter(part => part.page.id === props.pageId) : layout.value.pages)
const activePageIds = computed(() => displayedPages.value.flatMap(part => part.page.activeQuestionIds))
const errors = computed(() => props.showErrors ? validateAnswers(props.definition, props.modelValue) : {})
const details = computed(() => props.showErrors ? fieldRuleFeedback(props.definition, props.modelValue, 'submit', props.locale) : {})
const questions = computed(() => new Map(props.definition.questions.map(question => [question.id, question])))
const activeQuestions = computed(() => new Set(route.value.questionIds))
function questionFor(id: string) {
  const question = questions.value.get(baseQuestionId(id))
  if (!props.definition.designer || !question || question.required) return question
  return isFieldRequired(question, id, props.modelValue, activeQuestions.value, questions.value) ? { ...question, required: true } : question
}
function update(id: string, next: string) {
  if (!props.readonly) emit('update:modelValue', { ...props.modelValue, [id]: next })
}
function value(event: Event): string {
  const target = event.target
  return target && 'value' in target && typeof target.value === 'string' ? target.value : ''
}
function errorFor(id: string) {
  const code = errors.value[id]
  if (!code) return ''
  const detail = details.value[id], question = questionFor(id)
  if (question?.type === 'currency' && code === 'number') return currencyInputError(props.locale, question.currency)
  if (question?.id === props.currencyQuestionId && invalidCurrencyInput(props.modelValue[id] ?? '')) return currencyInputError(props.locale)
  if (detail?.source.kind === 'financial' && (question?.type === 'claim' || question?.type === 'forecast'))
    return presentFinancialMessage({ issue: detail.source.issue, locale: props.locale, currency: question.config.currency })
  return detail?.message ?? presentOrdinaryMessage({ code, locale: props.locale, question })
}
function label(question: SurveyQuestion, id: string) {
  const row = repeatInstanceOrdinals({ definition: props.definition, answers: props.modelValue, questionId: id })?.join('.')
  const repeatedLabel = props.definition.designer ? t('entry', 'entrée') : t('contact', 'personne-ressource')
  return `${question.label[props.locale]}${row ? ` (${repeatedLabel} ${row})` : ''}`
}
function options(question: Extract<SurveyQuestion, { type: 'select' }>, id: string) {
  return question.options.map(option => ({ id: `${id}-${option.value}`, label: option.label[props.locale], value: option.value, checked: props.modelValue[id] === option.value }))
}
function addItem(id: string, event: MouseEvent) {
  if (props.readonly) return
  const rows = parseList(props.modelValue[id])
  let next = rows.length + 1
  while (rows.some(row => row.id === `r_${next}`)) next++
  const rowId = `r_${next}`
  const answers = { ...props.modelValue, [id]: JSON.stringify([...rows, { id: rowId, value: '' }]) }
  const handoff = prepareEntryFocus({ source: id, rowId, mode: 'entry', event, expected: answers, mutation: 'add' })
  emit('update:modelValue', answers)
  handoff?.()
}
function removeItem(owner: EntryOwner, event: MouseEvent) {
  if (props.readonly) return
  const rows = parseList(props.modelValue[owner.questionId]), index = rows.findIndex(row => row.id === owner.rowId)
  const answers = removeRepeatItem({ definition: props.definition, answers: props.modelValue, ...owner })
  const retained = rows.filter(row => row.id !== owner.rowId)
  const rowId = (retained[index] ?? retained[index - 1])?.id ?? null
  const handoff = index < 0 ? null : prepareEntryFocus({ source: owner.questionId, rowId, mode: 'entry', event, expected: answers, mutation: 'remove' })
  emit('update:modelValue', answers)
  handoff?.()
}
function updateItem(id: string, rowId: string, next: string) {
  update(id, JSON.stringify(parseList(props.modelValue[id]).map(row => row.id === rowId ? { ...row, value: next } : row)))
}
function readonlyValue(question: SurveyQuestion, id: string) {
  const raw = props.modelValue[id] ?? ''
  if (question.type === 'attestation' && raw === 'yes') return t('Confirmed', 'Confirmé')
  if (question.type === 'currency' && raw) return displayCurrencyInput(raw, props.locale, question.currency)
  if (question.type === 'number' && question.id === props.currencyQuestionId && raw) return displayCurrencyInput(raw, props.locale)
  if (question.type === 'select') return question.options.find(option => option.value === raw)?.label[props.locale] ?? t('Not answered', 'Sans réponse')
  if (question.type === 'checkboxes' || question.type === 'multiselect') {
    const selected = parseChoices(raw)
    return question.options.filter(option => selected.includes(option.value)).map(option => option.label[props.locale]).join(', ') || t('Not answered', 'Sans réponse')
  }
  if (question.type === 'computed') return computedValue(question, id.split('@').slice(1), props.modelValue, new Set(route.value.questionIds), questions.value)
  return raw || t('Not answered', 'Sans réponse')
}
const root = ref<HTMLElement | null>(null)
const problems = computed<QuestionProblem[]>(() => {
  const active = new Set(route.value.questionIds)
  const order = props.pageId ? activePageIds.value
    : [...activePageIds.value, ...Object.keys(errors.value).filter(id => !active.has(id))]
  return order.flatMap(id => {
    const code = errors.value[id]
    if (!code) return []
    const question = questionFor(id), feedback = details.value[id], rule = feedback?.source.kind === 'rule' ? feedback.source.failure.rule : null
    const kind = question?.type === 'claim' || question?.type === 'forecast' ? 'financial'
      : question && ['repeat', 'list', 'address', 'contact', 'upload', 'date', 'attestation', 'checkboxes', 'multiselect'].includes(question.type) ? 'group'
      : question && ['text', 'email', 'number', 'currency', 'textarea', 'select'].includes(question.type) ? 'ordinary' : 'unsupported'
    return [{ question: id, label: question ? label(question, id) : `${t('Unrecognized saved answer', 'Réponse enregistrée non reconnue')} « ${id} »`,
      kind, code, message: errorFor(id), feedback, raw: props.modelValue[id] ?? '',
      configuration: question?.type === 'claim' || question?.type === 'forecast' ? JSON.stringify(question.config) : '',
      groupMembers: rule?.kind === 'group' ? rule.questionIds.flatMap(member => {
        const key = sourceKey(member, id.split('@').slice(1), active)
        return key ? [key] : []
      }) : [] }]
  })
})
const { boundary, index, notice, titleId, fullLabel, activate } = useLocalErrorIndex({ root,
  readContext: () => props.errorContext?.() ?? null, readProblems: () => problems.value,
  enabled: () => !!props.showErrors && !props.readonly, locale: () => props.locale })
const { control: vErrorControl, group: vErrorGroup } = boundary
const completeName = (entry: Correction) => `${fullLabel(entry)} — ${entry.message}`
const scopeName = (entry: Correction) => fullLabel({ ...entry, label: '' })

const entryPrefix = `survey-entry-${Array.from(useId()).map(value => value.codePointAt(0)?.toString(16)).join('-')}`
const opaqueId = (kind: string, key: string) => `${entryPrefix}-${kind}-${Array.from(key).map(value => value.codePointAt(0)?.toString(16)).join('-')}`
const entryId = (key: string) => opaqueId('group', key)
const actionId = (key: string) => opaqueId('actions', key)
function rowLabel(row: EntryRow) {
  const question = questionFor(row.owner.questionId)
  const source = question ? label(question, row.owner.questionId) : t('Entry', 'Entrée')
  const ordinal = `${row.kind === 'repeat' && !props.definition.designer ? t('Contact', 'Personne-ressource') : t('Entry', 'Entrée')} ${row.ordinal}`
  return [...new Set([source, ordinal])].join(' · ')
}
function entryLegend(node: EntryNode) {
  const question = questionFor(node.row.owner.questionId)
  const source = question ? label(question, node.row.owner.questionId) : t('Entry', 'Entrée')
  const ordinal = `${node.row.kind === 'repeat' && !props.definition.designer ? t('Contact', 'Personne-ressource') : t('Entry', 'Entrée')} ${node.row.ordinal}`
  return [...new Set([source, ordinal, node.group.title[props.locale]])].filter(Boolean).join(' · ')
}
function sourceRows(node: QuestionNode): readonly EntryRow[] {
  return node.kind === 'repeat-source' ? node.orphanRows : node.kind === 'list-source' ? node.rows : []
}
function findEntry(nodes: readonly EntryRenderNode[], key: string): EntryNode | undefined {
  for (const node of nodes) {
    if (node.kind === 'entry' && node.key === key) return node
    if ('children' in node) {
      const nested = findEntry(node.children, key)
      if (nested) return nested
    }
  }
}
function continueEntry(row: EntryRow, event: MouseEvent) {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = event.currentTarget
  if (!(link instanceof HTMLAnchorElement) || (link.target && link.target !== '_self') || link.hasAttribute('download')) return
  const url = new URL(link.href), current = new URL(window.location.href)
  if (url.origin !== current.origin || url.pathname !== current.pathname || url.search !== current.search || url.hash !== `#${actionId(row.domKey)}`) return
  event.preventDefault()
  prepareEntryFocus({ source: row.owner.questionId, rowId: row.owner.rowId, mode: 'action', event, expected: props.modelValue, mutation: null })?.()
}
const entryNotice = ref('')
let entryAttempt: AbortController | null = null
const entryStateStamp = () => {
  const context = props.errorContext?.()
  return JSON.stringify([props.readonly, props.locale, props.definition, props.modelValue,
    context?.identity, context?.definition, context?.answers])
}
watch(entryStateStamp, () => { entryNotice.value = '' }, { flush: 'sync' })
onScopeDispose(() => entryAttempt?.abort())
function deepActiveElement(): Element | null {
  let node = document.activeElement
  while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement
  return node
}
function entryVisible(node: HTMLElement) {
  return node.isConnected && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden'
}
function prepareEntryFocus(input: { source: string; rowId: string | null; mode: 'entry' | 'action'; event: MouseEvent; expected: SurveyAnswers; mutation: 'add' | 'remove' | null }): (() => void) | null {
  entryAttempt?.abort()
  entryNotice.value = ''
  const rootCandidate = root.value, context = props.errorContext?.()
  const sourceCandidate = Array.from(rootCandidate?.querySelectorAll('fieldset[data-entry-source]') ?? [])
    .find(node => node instanceof HTMLFieldSetElement && node.getAttribute('data-entry-source') === input.source)
  if (props.readonly || !rootCandidate || !context?.identity.editable || !(sourceCandidate instanceof HTMLFieldSetElement)
    || sourceCandidate.disabled || !entryVisible(rootCandidate) || !entryVisible(sourceCandidate) || document.hidden || !document.hasFocus()) return null
  const container = rootCandidate, source = sourceCandidate
  const identity = JSON.stringify(context.identity), definition = JSON.stringify([props.definition, context.definition]), locale = props.locale
  const oldAnswers = JSON.stringify(props.modelValue), expected = JSON.stringify(input.expected)
  if (JSON.stringify(context.answers) !== oldAnswers) return null
  const controller = new AbortController(); entryAttempt = controller
  const origin = deepActiveElement(), initiatingHost = input.event.currentTarget
  const sourceQuestion = questionFor(input.source)
  const expectsOriginLoss = input.mutation === 'remove' || (input.mutation === 'add'
    && (sourceQuestion?.type === 'repeat' || sourceQuestion?.type === 'list')
    && parseList(props.modelValue[input.source]).length < sourceQuestion.maxItems
    && parseList(input.expected[input.source]).length >= sourceQuestion.maxItems)
  function ownOriginLost(active: Element | null) {
    return expectsOriginLoss && origin instanceof HTMLElement && !origin.isConnected
      && initiatingHost instanceof HTMLElement && !initiatingHost.isConnected
      && (active === document.body || active === document.documentElement)
  }
  let propExpected = false, contextExpected = false, planned: HTMLElement | null = null
  let registeredHost: HTMLElement | null = null, frame = 0, deadline = 0, stopWatch: (() => void) | null = null
  let finished = false
  const end = () => {
    if (finished) return
    finished = true; cancelAnimationFrame(frame); clearTimeout(deadline); stopWatch?.()
    controller.abort()
    if (entryAttempt === controller) entryAttempt = null
  }
  controller.signal.addEventListener('abort', end, { once: true })
  function state(): 'pending' | 'current' | null {
    const current = props.errorContext?.()
    if (finished || props.readonly || root.value !== container || !container.isConnected || !entryVisible(container)
      || !source.isConnected || source.disabled || !container.contains(source) || !entryVisible(source) || source.getAttribute('data-entry-source') !== input.source
      || !current?.identity.editable || JSON.stringify(current.identity) !== identity || props.locale !== locale
      || JSON.stringify([props.definition, current.definition]) !== definition || document.hidden || !document.hasFocus()) return null
    const propRaw = JSON.stringify(props.modelValue), contextRaw = JSON.stringify(current.answers)
    if ((propRaw !== oldAnswers && propRaw !== expected) || (contextRaw !== oldAnswers && contextRaw !== expected)
      || (propExpected && propRaw !== expected) || (contextExpected && contextRaw !== expected)) return null
    propExpected ||= propRaw === expected; contextExpected ||= contextRaw === expected
    if (registeredHost && (!registeredHost.isConnected || !container.contains(registeredHost))) return null
    const active = deepActiveElement()
    const allowedLoss = propRaw === expected && contextRaw === expected && ownOriginLost(active)
    if (active !== origin && active !== planned && !allowedLoss) return null
    return propRaw === expected && contextRaw === expected ? 'current' : 'pending'
  }
  const departed = () => end()
  const focusChanged = (event: FocusEvent) => {
    const active = deepActiveElement()
    if (planned && active === planned) return
    if ((event.target === document.body || event.target === document.documentElement)
      && ownOriginLost(active) && state() === 'current') return
    end()
  }
  for (const name of ['pointerdown', 'keydown', 'wheel'] as const) document.addEventListener(name, departed, { capture: true, signal: controller.signal })
  document.addEventListener('focusin', focusChanged, { capture: true, signal: controller.signal })
  document.addEventListener('visibilitychange', departed, { signal: controller.signal })
  window.addEventListener('blur', departed, { signal: controller.signal })
  window.addEventListener('pagehide', departed, { signal: controller.signal })
  stopWatch = watch(entryStateStamp, () => { if (!state()) end() }, { flush: 'sync' })
  function target(): { host: HTMLElement; node: HTMLElement | null } | null {
    if (input.rowId === null) return { host: source, node: source }
    const row = layout.value.rows.find(item => item.owner.questionId === input.source && item.owner.rowId === input.rowId)
    if (!row) { end(); return null }
    const action = input.mode === 'action' || row.destination.kind === 'source-row'
    const id = action ? actionId(row.domKey) : entryId(row.destination.key)
    const host = Array.from(container.querySelectorAll<HTMLElement>('[id]')).find(element => element.id === id)
    if (!host) { if (registeredHost) end(); return null }
    const place = row.destination.kind === 'entry' ? row.destination.key : row.domKey
    if ((registeredHost && host !== registeredHost) || host.getAttribute('data-entry-row') !== row.domKey
      || (action ? host.getAttribute('data-entry-place') !== place : host.getAttribute('data-entry-key') !== place)
      || !entryVisible(host) || getComputedStyle(host).display === 'none') { end(); return null }
    registeredHost = host
    const entry = row.destination.kind === 'entry' ? layout.value.pages.flatMap(part => {
      const found = findEntry(part.nodes, place)
      return found ? [found] : []
    })[0] : undefined
    if (row.destination.kind === 'entry' && !entry) { end(); return null }
    const expectedLabel = entry ? entryLegend(entry) : rowLabel(row)
    if (action) {
      if (host.getAttribute('role') !== 'group' || host.getAttribute('aria-label') !== expectedLabel || host.tabIndex !== -1) { end(); return null }
      return { host, node: host }
    }
    if (host.localName !== 'gcds-fieldset') { end(); return null }
    const publicLegend: unknown = Reflect.get(host, 'legend')
    if (typeof publicLegend === 'string' && publicLegend !== expectedLabel) { end(); return null }
    const native = host.shadowRoot?.querySelector('fieldset')
    if (native instanceof HTMLFieldSetElement && native.disabled) { end(); return null }
    const node = publicLegend === expectedLabel && native instanceof HTMLFieldSetElement
      && native.querySelector('legend')?.textContent === expectedLabel && native.tabIndex === -1 && !native.disabled && entryVisible(native) ? native : null
    return { host, node }
  }
  function commit(candidate: { host: HTMLElement; node: HTMLElement | null }): boolean {
    if (!candidate.node || state() !== 'current') return false
    const latest = target()
    if (latest?.host !== candidate.host || latest.node !== candidate.node || state() !== 'current') return false
    planned = candidate.node
    candidate.node.focus({ preventScroll: true })
    const focused = !finished && state() === 'current' && deepActiveElement() === candidate.node
    planned = null
    if (!focused) { if (!finished) end(); return false }
    candidate.host.scrollIntoView({ block: 'nearest' }); end(); return true
  }
  function unavailable() {
    if (state() !== 'current' || !registeredHost) { end(); return }
    const latest = target()
    if (finished || latest?.host !== registeredHost) { end(); return }
    if (latest.node) { commit(latest); return }
    const heading = props.errorContext?.()?.heading
    const candidates = [source, ...(heading?.tagName === 'H2' && entryVisible(heading) && container.closest('form')?.contains(heading) ? [heading] : [])]
    for (const node of candidates) {
      if (state() !== 'current') break
      planned = node; node.focus({ preventScroll: true })
      const focused = !finished && state() === 'current' && deepActiveElement() === node
      planned = null
      if (focused) {
        node.scrollIntoView({ block: 'nearest' })
        entryNotice.value = node === source ? t('The entry is unavailable. Continue from this group.', 'L’entrée est indisponible. Continuez à partir de ce groupe.')
          : t('The entry is unavailable. Continue from the heading of the form.', 'L’entrée est indisponible. Continuez à partir du titre du formulaire.')
        break
      }
    }
    end()
  }
  function step() {
    const current = state()
    if (!current) { end(); return }
    if (current === 'current') { const candidate = target(); if (candidate?.node && commit(candidate)) return }
    if (!finished) frame = requestAnimationFrame(step)
  }
  return () => {
    if (finished) return
    deadline = window.setTimeout(unavailable, 1000)
    if (input.mutation) void nextTick().then(step)
    else step()
  }
}

</script>

<template>
  <div ref="root" class="survey-renderer" :class="{ 'claim-expense-renderer': claimEditor, 'forecast-amount-renderer': forecastEditor }" :lang="locale">
    <section v-if="!readonly && showErrors && index.entries.length" class="local-error-index" :aria-labelledby="titleId">
      <h3 :id="titleId" tabindex="-1">{{ t('Correct these answers', 'Corrigez les réponses suivantes') }}</h3>
      <ol role="list" class="local-error-blocks">
        <li v-for="block in index.blocks" :key="block.key">
          <template v-if="block.kind === 'claim-row' && block.entries.length > 1 && block.entries[0]">
            <p>{{ scopeName(block.entries[0]) }}</p>
            <ul role="list" class="local-error-claim"><li v-for="entry in block.entries" :key="entry.key">
              <a v-if="entry.href" :href="entry.href" :aria-label="completeName(entry)" @click="activate(entry.key, $event)"><span><span :id="entry.id">{{ entry.label }}</span> — {{ entry.message }}</span></a>
              <span v-else :id="entry.id">{{ completeName(entry) }}</span>
            </li></ul>
          </template>
          <template v-else-if="block.kind === 'periods' && block.entries[0]">
            <p><span :id="`${block.entries[0].id}-question`">{{ block.questionLabel }}</span> · <span :id="`${block.entries[0].id}-budget`">{{ block.budgetLabel }}</span> — <span :id="`${block.entries[0].id}-message`">{{ block.message }}</span></p>
            <ul class="local-error-periods"><li v-for="entry in block.entries" :key="entry.key">
              <a v-if="entry.href" :href="entry.href" :aria-labelledby="`${block.entries[0].id}-question ${block.entries[0].id}-budget ${entry.id} ${block.entries[0].id}-message`" @click="activate(entry.key, $event)"><span :id="entry.id">{{ entry.label }}</span></a>
              <span v-else>{{ fullLabel(entry) }} — {{ entry.message }}</span>
            </li></ul>
          </template>
          <template v-else><template v-for="entry in block.entries" :key="entry.key">
            <a v-if="entry.href" :href="entry.href" @click="activate(entry.key, $event)">{{ fullLabel(entry) }} — {{ entry.message }}</a>
            <span v-else>{{ fullLabel(entry) }} — {{ entry.message }}</span>
            <span v-if="entry.causes.length > 1 && entry.target.kind !== 'control'"> ({{ entry.causes.length }} {{ t('reported issues', 'erreurs signalées') }})</span>
          </template></template>
        </li>
      </ol>
    </section>
    <div role="status"><p v-if="notice">{{ notice }}</p></div>
    <div role="status"><p v-if="entryNotice">{{ entryNotice }}</p></div>
    <section v-for="part in displayedPages" :key="part.page.id" class="survey-page" :aria-label="part.page.title[locale]">
      <h3 v-if="!pageId && (definition.pages.length > 1 || definition.designer)" class="survey-page-heading">{{ part.page.title[locale] }}</h3>
      <p v-if="part.page.description">{{ part.page.description[locale] }}</p>
      <SurveyEntryNodes :nodes="part.nodes" :locale="locale" :readonly="readonly" :section-level="pageId ? 3 : 4" :entry-id="entryId" :action-id="actionId" :entry-legend="entryLegend" :row-label="rowLabel" @remove="removeItem" @continuation="continueEntry">
      <template #question="{ node }"><template v-for="id in [node.id]" :key="id">
        <div v-if="questionFor(id)" class="survey-field">
          <template v-for="question in [questionFor(id)]" :key="question?.id">
            <template v-if="question">
              <SurveyFinancial v-if="question.type === 'claim' || question.type === 'forecast'" :error-boundary="boundary" :claim-editor="claimEditor" :forecast-editor="forecastEditor" :question="question" :field-id="id" :model-value="modelValue[id] ?? ''" :locale="locale" :readonly="readonly" :show-errors="showErrors" @update:model-value="update(id, $event)" />
              <fieldset v-else-if="question.type === 'repeat' || question.type === 'list'" v-error-group="{ kind: 'group', question: id, label: label(question, id) }" tabindex="-1" :data-entry-source="id" class="survey-repeat" :aria-describedby="errorFor(id) ? `${id}-group-error` : undefined">
                <legend>{{ label(question, id) }} {{ question.required && !readonly ? t('(required)', '(obligatoire)') : '' }}</legend>
                <gcds-error-message v-if="errorFor(id)" :id="`${id}-group-error`" :message-id="`${id}-group-error`" :lang="locale">{{ errorFor(id) }}</gcds-error-message>
                <p v-if="!parseList(modelValue[id]).length">{{ t('No entries added.', 'Aucune entrée ajoutée.') }}</p>
                <div v-for="row in sourceRows(node)" :key="row.domKey" :id="actionId(row.domKey)" :data-entry-row="row.domKey" :data-entry-place="row.domKey" role="group" tabindex="-1" :aria-label="rowLabel(row)" class="survey-repeat-item">
                  <span v-if="question.type === 'repeat'">{{ rowLabel(row) }}</span>
                  <p v-else-if="readonly">{{ row.value || t('Not answered', 'Sans réponse') }}</p>
                  <gcds-input validate-on="other" v-else :input-id="`${id}-${row.owner.rowId}`" :name="`${id}-${row.owner.rowId}`" :label="`${question.label[locale]} ${row.ordinal}`" :value="row.value" @gcdsInput="updateItem(id, row.owner.rowId, value($event))" />
                  <gcds-button v-if="!readonly" type="button" button-role="secondary" size="small" @click="removeItem(row.owner, $event)">{{ t('Remove entry', 'Retirer l’entrée') }} {{ row.ordinal }}</gcds-button>
                </div>
                <gcds-button v-if="!readonly && parseList(modelValue[id]).length < question.maxItems" type="button" button-role="secondary" size="small" @click="addItem(id, $event)">{{ t('Add entry', 'Ajouter une entrée') }}</gcds-button>
              </fieldset>
              <SurveyTable v-else-if="question.type === 'table'" :question="question" :field-id="id" :model-value="modelValue[id] ?? ''" :locale="locale" :readonly="readonly" :error="errorFor(id)" @update:model-value="update(id, $event)" />
              <SurveyGrant v-else-if="question.type === 'budget' || question.type === 'activities'" :question="question" :field-id="id" :model-value="modelValue[id] ?? ''" :locale="locale" :readonly="readonly" :error="errorFor(id)" @update:model-value="update(id, $event)" />
              <div v-else-if="question.type === 'address' || question.type === 'contact'" v-error-group="{ kind: 'group', question: id, label: label(question, id) }" tabindex="-1">
                <SurveyStructuredInput :kind="question.type" :field-id="id" :label="label(question, id)" :hint="question.hint?.[locale]" :locale="locale" :raw="modelValue[id] ?? ''" :required="question.required" :readonly="readonly" :error="errorFor(id)" @change="update(id, $event)" />
              </div>
              <div v-else-if="question.type === 'upload'" v-error-group="{ kind: 'group', question: id, label: label(question, id) }" tabindex="-1">
                <h3 v-if="claimEditor || forecastEditor">{{ forecastEditor ? t('Attachments', 'Pièces jointes') : question.label[locale] }}</h3>
                <SurveyAttachments :financial-editor="claimEditor || forecastEditor" :field="question" :field-label="label(question, id)" :model-value="readUploadAnswer(modelValue[id] ?? '') ?? []" :locale="locale" :readonly="readonly" :error="errorFor(id)" @update:model-value="update(id, $event.length ? JSON.stringify($event) : '')" />
              </div>
              <dl v-else-if="readonly || question.type === 'computed'" class="survey-answer"><dt>{{ label(question, id) }}</dt><dd>{{ readonlyValue(question, id) }}</dd></dl>
              <div v-else-if="question.type === 'date'" v-error-group="{ kind: 'group', question: id, label: label(question, id) }" tabindex="-1">
                <SurveyDateInput :locale="locale" :name="id" :label="label(question, id)" :hint="question.hint?.[locale]" :value="modelValue[id] ?? ''" :required="question.required" :error="errorFor(id)" @change="update(id, $event)" />
              </div>
              <div v-else-if="question.type === 'attestation'" v-error-group="{ kind: 'group', question: id, label: label(question, id) }" tabindex="-1">
                <gcds-checkboxes validate-on="other" :lang="locale" :name="id" :legend="label(question, id)" :hint="question.hint?.[locale]"
                  :value.prop="modelValue[id] === 'yes' ? ['yes'] : []"
                  :options="JSON.stringify([{ id: id + '-yes', label: t('I confirm', 'Je confirme'), value: 'yes' }])"
                  :required="question.required" :error-message="errorFor(id)" @gcdsChange="update(id, $event.detail?.includes('yes') ? 'yes' : '')" />
              </div>
              <div v-else-if="question.type === 'multiselect' && definition.designer" v-error-group="{ kind: 'group', question: id, label: label(question, id) }" tabindex="-1">
                <SurveyMultiSelect :field-id="id" :locale="locale" :label="label(question, id)" :hint="question.hint?.[locale]"
                  :options="question.options" :selected="parseChoices(modelValue[id])" :required="question.required" :error="errorFor(id)" @change="update(id, JSON.stringify($event))" />
              </div>
              <div v-else-if="question.type === 'checkboxes' || question.type === 'multiselect'" v-error-group="{ kind: 'group', question: id, label: label(question, id) }" tabindex="-1">
                <gcds-checkboxes validate-on="other" :lang="locale" :name="id" :legend="label(question, id)" :hint="question.hint?.[locale]" :value.prop="parseChoices(modelValue[id])" :options="JSON.stringify(question.options.map(option => ({ id: id + '-' + option.value, value: option.value, label: option.label[locale] })))" :required="question.required" :error-message="errorFor(id)" @gcdsChange="update(id, JSON.stringify($event.detail))" />
              </div>
              <gcds-textarea v-error-control="{ kind: 'ordinary', question: id }" validate-on="other" v-else-if="question.type === 'textarea'" :lang="locale" :textarea-id="id" :name="id" :label="label(question, id)" :hint="question.hint?.[locale]" :value="modelValue[id] ?? ''" :required="question.required" :error-message="errorFor(id)" :maxlength="question.maxLength" rows="5" @gcdsInput="update(id, value($event))" />
              <gcds-radios v-error-control="{ kind: 'ordinary', question: id }" validate-on="other" v-else-if="question.type === 'select' && (question.presentation === 'radio' || !question.presentation && question.options.length <= 7)" :lang="locale" :name="id" :legend="label(question, id)" :hint="question.hint?.[locale]" :value="modelValue[id] ?? ''" :options="JSON.stringify(options(question, id))" :required="question.required" :error-message="errorFor(id)" @gcdsChange="update(id, value($event))" />
              <gcds-select v-error-control="{ kind: 'ordinary', question: id }" validate-on="other" v-else-if="question.type === 'select'" :lang="locale" :select-id="id" :name="id" :label="label(question, id)" :hint="question.hint?.[locale]" :value="modelValue[id] ?? ''" :required="question.required" :error-message="errorFor(id)" @gcdsChange="update(id, value($event))"><option value="">{{ t('Choose an option', 'Choisissez une option') }}</option><option v-for="option in question.options" :key="option.value" :value="option.value">{{ option.label[locale] }}</option></gcds-select>
              <SurveyCurrencyInput v-else-if="question.type === 'currency' || question.type === 'number' && question.id === currencyQuestionId" :currency="question.type === 'currency' ? question.currency : undefined" v-error-control="{ kind: 'ordinary', question: id }" :field-id="id" :label="label(question, id)" :locale="locale" :value="modelValue[id] ?? ''" :required="question.required" :hint="question.hint?.[locale]" :error="errorFor(id)" @change="update(id, $event)" />
              <gcds-input v-error-control="{ kind: 'ordinary', question: id }" validate-on="other" v-else-if="question.type === 'text' || question.type === 'email' || question.type === 'number'" :lang="locale" :input-id="id" :name="id" :label="label(question, id)" :hint="question.hint?.[locale]" :type="question.type === 'email' ? 'email' : 'text'" :inputmode="question.type === 'number' ? 'decimal' : undefined" :value="modelValue[id] ?? ''" :required="question.required" :error-message="errorFor(id)" @gcdsInput="update(id, value($event))" />
              <p v-else>{{ t('This field type is outside the representative demo templates.', 'Ce type de champ ne fait pas partie des modèles représentatifs de la démonstration.') }}</p>
            </template>
          </template>
        </div>
      </template></template>
      </SurveyEntryNodes>
    </section>
  </div>
</template>

<style scoped>
.local-error-index { border-inline-start: 4px solid var(--gcds-error-summary-border-color); padding-inline-start: 1rem; margin-block: 1rem 2rem; }
.local-error-index h3 { font: var(--gcds-heading-h5-desktop); margin-block: 0 .5rem; }
.local-error-index p { margin-block: .25rem; }
.local-error-index a { display: inline-flex; align-items: center; min-block-size: 44px; max-inline-size: 100%; overflow-wrap: anywhere; }
.local-error-index > ol > li { margin-block: .5rem; }
.local-error-periods { list-style: none; display: flex; flex-wrap: wrap; gap: .25rem 1rem; padding: 0; }
.local-error-blocks, .local-error-claim { list-style: none; padding-inline: 0; margin-inline: 0; }
@media (width < 40em) { .local-error-index { padding-inline-start: .5rem; } }
@media (width < 40em) { .local-error-periods { display: block; } }
.survey-renderer { max-width: 100%; min-width: 0; }
.survey-field { margin: 1.75rem 0; }
.survey-page > .survey-field:first-of-type { margin-top: var(--gcds-spacing-100); }
.survey-page-heading { font: var(--gcds-heading-h5-desktop); }
.survey-page > p, .survey-answer dd, .survey-repeat-item > p { max-inline-size: var(--gcds-text-character-limit); }
.survey-repeat { border: 1px solid #b8bfc5; padding: 1rem; min-width: 0; }
.survey-repeat legend, .survey-answer dt { font-weight: 700; }
.survey-repeat-item { display: flex; align-items: center; gap: 1rem; margin-bottom: 1rem; flex-wrap: wrap; }
.survey-answer dd { margin: .5rem 0 1.5rem; white-space: pre-wrap; overflow-wrap: anywhere; }
.survey-page { min-width: 0; }
gcds-input, gcds-textarea, gcds-radios, gcds-select { display: block; max-width: 100%; }
@media (width < 48em) { .survey-page-heading { font: var(--gcds-heading-h5-mobile); } }
</style>

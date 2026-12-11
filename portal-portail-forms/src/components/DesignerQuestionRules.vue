<script setup lang="ts">
import { computed, toRaw } from 'vue'
import { designerLayout } from '../designer-layout'
import { comparisonOperators } from '../index'
import type { FieldRule, SurveyCondition, SurveyDefinition } from '../index'
import DesignerCondition from './DesignerCondition.vue'
import DesignerSelect from './DesignerSelect.vue'

const props = defineProps<{ definition: SurveyDefinition; questionId: string; locale: 'en' | 'fr' }>()
const emit = defineEmits<{ 'update:definition': [definition: SurveyDefinition] }>()
const question = computed(() => props.definition.questions.find(item => item.id === props.questionId))
const prior = computed(() => designerLayout(props.definition).sources(props.questionId))
const rules = computed(() => question.value && 'rules' in question.value ? question.value.rules ?? [] : [])
const words = (en: string, fr: string) => props.locale === 'fr' ? fr : en
const opLabels = {
  equals: ['Equals', 'Est égal à'],
  notEquals: ['Does not equal', 'Est différent de'],
  greaterThan: ['Greater than', 'Est supérieur à'],
  greaterThanOrEqual: ['At least', 'Au moins'],
  lessThan: ['Less than', 'Est inférieur à'],
  lessThanOrEqual: ['At most', 'Au plus'],
} satisfies Record<Extract<FieldRule, { kind: 'compare' }>['operator'], [string, string]>
type Compare = Extract<FieldRule, { kind: 'compare' }>
type Format = Extract<FieldRule, { kind: 'format' }>['format']
const formats: { value: Format; en: string; fr: string }[] = [
  { value: 'url', en: 'Web address', fr: 'Adresse Web' },
  { value: 'postalCode', en: 'Canadian postal code', fr: 'Code postal canadien' },
  { value: 'phone', en: 'Phone number', fr: 'Numéro de téléphone' },
  { value: 'identifier', en: 'Identifier', fr: 'Identifiant' },
]
const kind = computed<string>(() => question.value?.type ?? '')
const text = (type: string) => ['text', 'textarea', 'email'].includes(type)
const numeric = computed(() => kind.value === 'number' || kind.value === 'currency')
const typeOptions = computed(() => [
  ...(prior.value.length ? [{ value: 'required', label: words('Required when', 'Obligatoire si') }] : []),
  ...(text(kind.value) && kind.value !== 'email' ? [
    { value: 'length', label: words('Text length', 'Longueur du texte') },
    { value: 'format', label: words('Text format', 'Format du texte') },
  ] : []),
  ...(['checkboxes', 'multiselect', 'repeat'].includes(kind.value) ? [
    { value: 'count', label: words('Number of selections or entries', 'Nombre de choix ou d’entrées') },
  ] : []),
  ...(numeric.value || kind.value === 'date' || text(kind.value)
    ? [{ value: 'compare', label: words('Compare answers or values', 'Comparer les réponses ou les valeurs') }] : []),
  ...(numeric.value ? [{ value: 'precision', label: words('Decimal precision', 'Précision décimale') }] : []),
])
const comparisonSources = computed(() => prior.value.filter(item => item.type === kind.value || text(item.type) && text(kind.value)))
const comparisonOptions = computed(() => [
  { value: '@value', label: words('Entered value', 'Valeur saisie') },
  ...(kind.value === 'date' ? [{ value: '@today', label: words('Today', 'Aujourd’hui') }] : []),
  ...comparisonSources.value.map(item => ({ value: item.id, label: item.label[props.locale] })),
])
const literal = () => kind.value === 'date' ? '2026-01-01' : numeric.value ? '0' : kind.value === 'email' ? 'demo@example.com' : 'yes'

function plainCondition(condition: SurveyCondition): SurveyCondition {
  return { match: condition.match, conditions: condition.conditions.map(item => 'conditions' in item ? plainCondition(item) : { ...item }) }
}
function setCondition(next: SurveyCondition | undefined) {
  const definition = structuredClone(toRaw(props.definition))
  definition.designer ??= {}
  const item = definition.questions.find(entry => entry.id === props.questionId)
  if (!item) return
  if (next) item.visibleWhen = plainCondition(next)
  else delete item.visibleWhen
  emit('update:definition', definition)
}
function setRules(next: FieldRule[]) {
  const definition = structuredClone(toRaw(props.definition))
  definition.designer ??= {}
  const item = definition.questions.find(entry => entry.id === props.questionId)
  if (!item || item.type === 'computed') return
  if (next.length) item.rules = next.map(rule => {
    const message = rule.message ? { ...rule.message } : undefined
    if (rule.kind === 'required') return { ...rule, message, when: plainCondition(rule.when) }
    if (rule.kind === 'compare') return { ...rule, message, target: { ...rule.target } }
    return structuredClone({ ...toRaw(rule), message })
  })
  else delete item.rules
  emit('update:definition', definition)
}
function changeRule(index: number, next: FieldRule) {
  setRules(rules.value.map((rule, i) => i === index ? next : rule))
}
function addRule(kind: string) {
  if (!kind || rules.value.length >= 20) return
  const earlier = prior.value[0]
  switch (kind) {
    case 'required':
      if (earlier) setRules([...rules.value, { kind, when: { match: 'all', conditions: [{ questionId: earlier.id, operator: 'answered' }] } }])
      break
    case 'length':
    case 'count':
      setRules([...rules.value, { kind, min: 1 }])
      break
    case 'format':
      setRules([...rules.value, { kind, format: 'url' }])
      break
    case 'compare':
      setRules([...rules.value, { kind, operator: 'equals', target: { kind: 'value', value: literal() } }])
      break
    case 'precision':
      setRules([...rules.value, { kind, decimalPlaces: 2 }])
      break
  }
}
function typeLabel(kind: string) {
  return typeOptions.value.find(option => option.value === kind)?.label ?? words('Existing rule', 'Règle existante')
}
function typeValue(event: Event) {
  const target = event.target
  return target && 'value' in target && typeof target.value === 'string' ? target.value : ''
}
function changeBound(index: number, rule: Extract<FieldRule, { kind: 'length' | 'count' }>, bound: 'min' | 'max', raw: string) {
  const next = { ...rule }
  if (raw === '') delete next[bound]
  else next[bound] = /^\d+$/.test(raw) ? Number(raw) : Number.NaN
  changeRule(index, next)
}
function changeTarget(index: number, rule: Compare, value: string) {
  if (value === '@value') changeRule(index, { ...rule, target: { kind: 'value', value: literal() } })
  else if (value === '@today' && kind.value === 'date') changeRule(index, { ...rule, target: { kind: 'today' } })
  else if (comparisonSources.value.some(item => item.id === value))
    changeRule(index, { ...rule, target: { kind: 'question', questionId: value } })
}
function targetId(target: Compare['target']) {
  return target.kind === 'question' ? target.questionId : `@${target.kind}`
}
function compareOperators() {
  return Object.entries(opLabels).filter(([key]) => numeric.value || kind.value === 'date' || key === 'equals' || key === 'notEquals')
    .map(([value, labels]) => ({ value, label: words(...labels) }))
}
function changeComparison(index: number, rule: Compare, value: string) {
  const operator = comparisonOperators.find(key => key === value)
  if (operator) changeRule(index, { ...rule, operator })
}
function changeFormat(index: number, value: string) {
  const format = formats.find(item => item.value === value)
  const rule = rules.value[index]
  if (format && rule?.kind === 'format') changeRule(index, { ...rule, format: format.value })
}
function changeMessage(index: number, rule: FieldRule, language: 'en' | 'fr', value: string) {
  const message = { en: rule.message?.en ?? '', fr: rule.message?.fr ?? '', [language]: value }
  const next = { ...rule }
  if (message.en.trim() || message.fr.trim()) next.message = message
  else delete next.message
  changeRule(index, next)
}
</script>

<template>
  <DesignerCondition id="forms-condition" :legend="words('Show this question when', 'Afficher cette question si')"
    :locale="locale" :condition="question?.visibleWhen" :sources="prior" @change="setCondition" />
  <section v-if="typeOptions.length || rules.length" aria-labelledby="designer-validation-heading">
    <h4 id="designer-validation-heading">{{ words('Validation rules', 'Règles de validation') }}</h4>
    <fieldset v-for="(rule, index) in rules" :key="index" class="rule">
      <legend>{{ typeLabel(rule.kind) }} {{ index + 1 }}</legend>
      <DesignerCondition v-if="rule.kind === 'required'" :id="`question-rule-${index}`"
        :legend="words('Conditions', 'Conditions')" :locale="locale" :condition="rule.when" :sources="prior" required
        @change="next => next && changeRule(index, { ...rule, when: next })" />
      <template v-if="rule.kind === 'length' || rule.kind === 'count'">
        <gcds-input v-for="bound in (['min', 'max'] as const)" :key="bound" :input-id="`question-rule-${index}-${bound}`"
          :name="`question-rule-${index}-${bound}`" :label="bound === 'min' ? words('Minimum', 'Minimum') : words('Maximum', 'Maximum')"
          :lang="locale" :value="Number.isFinite(rule[bound]) ? String(rule[bound]) : ''" inputmode="numeric" validate-on="other"
          @gcdsInput="changeBound(index, rule, bound, typeValue($event))" />
      </template>
      <template v-if="rule.kind === 'compare'">
        <DesignerSelect :id="`question-rule-${index}-operator`" :locale="locale" :label="words('Operator', 'Opérateur')"
          :value="rule.operator" :options="compareOperators()" @change="next => changeComparison(index, rule, next)" />
        <DesignerSelect :id="`question-rule-${index}-target`" :locale="locale" :label="words('Compare with', 'Comparer avec')"
          :value="targetId(rule.target)" :options="comparisonOptions" @change="next => changeTarget(index, rule, next)" />
        <gcds-input v-if="rule.target.kind === 'value'" :input-id="`question-rule-${index}-literal`" :name="`question-rule-${index}-literal`"
          :lang="locale" :value="rule.target.value" :label="words('Comparison value', 'Valeur de comparaison')"
          :hint="kind === 'date' ? 'YYYY-MM-DD / AAAA-MM-JJ' : undefined" validate-on="other"
          @gcdsInput="changeRule(index, { ...rule, target: { kind: 'value', value: typeValue($event) } })" />
      </template>
      <DesignerSelect v-if="rule.kind === 'format'" :id="`question-rule-${index}-format`" :locale="locale" :label="words('Format', 'Format')"
        :value="rule.format" :options="formats.map(item => ({ value: item.value, label: item[locale] }))"
        @change="next => changeFormat(index, next)" />
      <gcds-input v-if="rule.kind === 'precision'" :input-id="`question-rule-${index}-precision`" :name="`question-rule-${index}-precision`"
        :lang="locale" :label="words('Decimal places', 'Décimales')" :value="Number.isFinite(rule.decimalPlaces) ? String(rule.decimalPlaces) : ''"
        inputmode="numeric" validate-on="other"
        @gcdsInput="changeRule(index, { kind: 'precision', decimalPlaces: /^\d+$/.test(typeValue($event)) ? Number(typeValue($event)) : Number.NaN })" />
      <gcds-textarea v-for="language in (['en', 'fr'] as const)" :key="language"
        :textarea-id="`question-rule-${index}-message-${language}`" :name="`question-rule-${index}-message-${language}`"
        :label="language === 'en' ? words('Error message in English', 'Message d’erreur en anglais') : words('Error message in French', 'Message d’erreur en français')"
        :hint="words('Enter both languages or leave both blank to use the default message.', 'Saisissez les deux langues ou laissez les deux champs vides pour utiliser le message par défaut.')"
        :value="rule.message?.[language] ?? ''" :lang="locale" rows="2" maxlength="2000" validate-on="other"
        @gcdsInput="changeMessage(index, rule, language, typeValue($event))" />
      <gcds-button type="button" button-role="secondary" size="small" :lang="locale"
        @click="setRules(rules.filter((_, i) => i !== index))">{{ words('Remove rule', 'Supprimer la règle') }} {{ index + 1 }}</gcds-button>
    </fieldset>
    <DesignerSelect v-if="typeOptions.length && rules.length < 20" :key="rules.length" id="question-add-rule" :locale="locale"
      :label="words('Add validation rule', 'Ajouter une règle de validation')" value=""
      :options="[{ value: '', label: words('Choose a rule', 'Choisir une règle') }, ...typeOptions]" @change="addRule" />
  </section>
</template>

<style scoped>
.rule { min-width: 0; margin-block: .75rem; padding: .65rem; border: 1px solid var(--gcds-border-default, #b8bec4); }
</style>

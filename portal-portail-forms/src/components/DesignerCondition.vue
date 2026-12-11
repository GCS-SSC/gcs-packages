<script setup lang="ts">
import { computed } from 'vue'
import { maxConditionDepth } from '../index'
import type { SurveyCondition, SurveyPredicate, SurveyQuestion } from '../index'
import DesignerSelect from './DesignerSelect.vue'

const props = defineProps<{
  id: string
  legend: string
  locale: 'en' | 'fr'
  condition?: SurveyCondition
  sources: SurveyQuestion[]
  required?: boolean
  depth?: number
}>()
const emit = defineEmits<{ change: [condition: SurveyCondition | undefined] }>()
type Predicate = SurveyPredicate
type Operator = Predicate['operator']
const french = computed(() => props.locale === 'fr')
const operators = {
  equals: ['Equals', 'Est égal à'],
  notEquals: ['Does not equal', 'Est différent de'],
  contains: ['Contains', 'Contient'],
  greaterThan: ['Greater than', 'Est supérieur à'],
  lessThan: ['Less than', 'Est inférieur à'],
  answered: ['Is answered', 'A une réponse'],
  notAnswered: ['Is unanswered', 'Est sans réponse'],
} satisfies Record<Operator, [string, string]>
const words = (en: string, fr: string) => french.value ? fr : en
function source(id: string) { return props.sources.find(question => question.id === id) }
function choices(question?: SurveyQuestion) {
  return question?.type === 'select' || question?.type === 'checkboxes' || question?.type === 'multiselect' ? question.options : undefined
}
function operatorOptions(question?: SurveyQuestion): { value: Operator; label: string }[] {
  let values: Operator[] = ['answered', 'notAnswered']
  const kind: string | undefined = question?.type
  if (kind === 'number' || kind === 'currency') values = ['equals', 'notEquals', 'greaterThan', 'lessThan', ...values]
  if (kind === 'select' || kind === 'date' || kind === 'email' || kind === 'attestation') values = ['equals', 'notEquals', ...values]
  if (kind === 'text' || kind === 'textarea') values = ['equals', 'notEquals', 'contains', ...values]
  if (kind === 'list' || kind === 'checkboxes' || kind === 'multiselect') values = ['contains', ...values]
  return values.map(value => ({ value, label: words(...operators[value]) }))
}
function predicate(question: SurveyQuestion, operator: Operator, value?: string): Predicate {
  if (operator === 'answered' || operator === 'notAnswered') return { questionId: question.id, operator }
  const kind: string = question.type
  return { questionId: question.id, operator, value: value ?? choices(question)?.[0]?.value
    ?? (kind === 'number' || kind === 'currency' ? '0' : kind === 'date' ? '2026-01-01' : 'yes') }
}
function changeAt(index: number, next: Predicate | SurveyCondition) {
  const condition = props.condition
  if (condition) emit('change', { ...condition, conditions: condition.conditions.map((item, i) => i === index ? next : item) })
}
function changeSource(index: number, id: string) {
  const question = source(id)
  if (question) changeAt(index, predicate(question, question.type === 'select' ? 'equals' : 'answered'))
}
function changeOperator(index: number, id: string, next: string) {
  const question = source(id)
  const operator = operatorOptions(question).find(item => item.value === next)?.value
  if (question && operator) changeAt(index, predicate(question, operator))
}
function add(group = false) {
  const question = props.sources[0]
  if (!question) return
  const entry = predicate(question, question.type === 'select' ? 'equals' : 'answered')
  emit('change', { match: props.condition?.match ?? 'all', conditions: [...props.condition?.conditions ?? [], group ? { match: 'any', conditions: [entry] } : entry] })
}
function remove(index: number) {
  const condition = props.condition
  if (!condition) return
  const conditions = condition.conditions.filter((_, i) => i !== index)
  emit('change', conditions.length ? { ...condition, conditions } : undefined)
}
function typed(event: Event) {
  const target = event.target
  return target && 'value' in target && typeof target.value === 'string' ? target.value : ''
}
</script>

<template>
  <fieldset class="condition">
    <legend>{{ legend }}</legend>
    <p v-if="!condition && !sources.length">{{ words('Add an earlier question to use conditions here.', 'Ajoutez une question précédente pour utiliser des conditions ici.') }}</p>
    <p v-else-if="!condition">{{ words('Always shown.', 'Toujours affiché.') }}</p>
    <DesignerSelect v-if="condition"
      :id="`${id}-match`" :label="words('Match', 'Correspondance')" :locale="locale" :value="condition.match"
      :options="[{ value: 'all', label: words('All conditions (AND)', 'Toutes les conditions (ET)') }, { value: 'any', label: words('Any condition (OR)', 'Une des conditions (OU)') }]"
      @change="next => condition && emit('change', { ...condition, match: next === 'any' ? 'any' : 'all' })"
    />
    <div v-for="(entry, index) in condition?.conditions ?? []" :key="index" class="predicate">
      <DesignerCondition v-if="'conditions' in entry" :id="`${id}-group-${index}`"
        :legend="`${words('Condition group', 'Groupe de conditions')} ${index + 1}`" :locale="locale"
        :condition="entry" :sources="sources" :depth="(depth ?? 1) + 1" required
        @change="next => next && changeAt(index, next)" />
      <template v-else>
      <DesignerSelect :id="`${id}-source${index ? `-${index}` : ''}`" :label="`${words('Source question', 'Question source')} ${index + 1}`"
        :locale="locale" :value="entry.questionId"
        :options="sources.map(question => ({ value: question.id, label: `${question.label[locale]} · ${question.id}` }))"
        @change="next => changeSource(index, next)"
      />
      <DesignerSelect :id="`${id}-operator-${index}`" :label="words('Operator', 'Opérateur')"
        :locale="locale" :value="entry.operator" :options="operatorOptions(source(entry.questionId))"
        @change="next => changeOperator(index, entry.questionId, next)"
      />
      <template v-if="'value' in entry">
        <DesignerSelect v-if="choices(source(entry.questionId))" :id="`${id}-value${index ? `-${index}` : ''}`"
          :label="words('Choice', 'Choix')" :locale="locale" :value="entry.value"
          :options="(choices(source(entry.questionId)) ?? []).map(choice => ({ value: choice.value, label: choice.label[locale] }))"
          @change="next => changeAt(index, { ...entry, value: next })"
        />
        <gcds-input v-else :input-id="`${id}-value${index ? `-${index}` : ''}`" :name="`${id}-value${index ? `-${index}` : ''}`" :lang="locale"
          :label="words('Comparison value', 'Valeur de comparaison')" :value="entry.value" validate-on="other"
          @gcdsInput="changeAt(index, { ...entry, value: typed($event) })"
        />
      </template>
      </template>
      <gcds-button v-if="!required || (condition?.conditions.length ?? 0) > 1" type="button" button-role="secondary" size="small" :lang="locale" @click="remove(index)">
        {{ 'conditions' in entry ? words('Remove group', 'Supprimer le groupe') : words('Remove condition', 'Supprimer la condition') }} {{ index + 1 }}
      </gcds-button>
    </div>
    <gcds-button v-if="sources.length && (condition?.conditions.length ?? 0) < 20" type="button" button-role="secondary" :lang="locale" @click="add()">
      {{ words('Add condition', 'Ajouter une condition') }}
    </gcds-button>
    <gcds-button v-if="sources.length && (condition?.conditions.length ?? 0) < 20 && (depth ?? 1) < maxConditionDepth"
      type="button" button-role="secondary" :lang="locale" @click="add(true)">
      {{ words('Add condition group', 'Ajouter un groupe de conditions') }}
    </gcds-button>
  </fieldset>
</template>

<style scoped>
.condition { min-width: 0; margin-block: 1rem; padding: .65rem; border: 1px solid var(--gcds-border-default, #b8bec4); }
.predicate { padding-block: .5rem; }
</style>

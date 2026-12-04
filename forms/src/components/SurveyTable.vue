<script setup lang="ts">
import SurveyDateInput from './SurveyDateInput.vue'
import { computed } from 'vue'
import { parseTable, tableTotals, tableTotalsMode } from '../index'
import type { SurveyQuestion, TableRow } from '../index'

const props = defineProps<{
  question: Extract<SurveyQuestion, { type: 'table' }>
  fieldId: string
  modelValue: string
  locale: 'en' | 'fr'
  readonly?: boolean
  error: string
}>()
const legend = computed(() => {
  const required = props.locale === 'fr' ? 'obligatoire' : 'required'
  return props.question.label[props.locale] + (!props.readonly && props.question.required ? ` (${required})` : '')
})
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const rows = computed(() => parseTable(props.modelValue))
const t = (en: string, fr: string) => props.locale === 'fr' ? fr : en
const totals = computed(() => tableTotals(props.question, rows.value))
const totalsMode = computed(() => tableTotalsMode(props.question))
const showRows = computed(() => totalsMode.value === 'rows' || totalsMode.value === 'both')
const showColumns = computed(() => totalsMode.value === 'columns' || totalsMode.value === 'both')

function write(next: TableRow[]) {
  emit('update:modelValue', JSON.stringify(next))
}
function add() {
  if (rows.value.length >= props.question.maxRows) return
  let sequence = rows.value.length + 1
  while (rows.value.some(row => row.id === `r_${sequence}`)) sequence++
  write([...rows.value, { id: `r_${sequence}`, cells: {} }])
}
function update(id: string, column: string, value: string) {
  write(rows.value.map(row => row.id === id ? { ...row, cells: { ...row.cells, [column]: value } } : row))
}
</script>

<template>
  <gcds-fieldset legend-size="h4" :id="fieldId" :legend="legend" :hint="question.hint?.[locale]" :lang="locale">
    <gcds-error-message v-if="error" :message-id="`${fieldId}-error`" :lang="locale">{{ error }}</gcds-error-message>
    <p v-if="!rows.length">{{ t('No rows added.', 'Aucune ligne ajoutée.') }}</p>
    <gcds-fieldset legend-size="h5" v-for="(row, index) in rows" :key="row.id" :id="`${fieldId}-${row.id}`" :legend="`${t('Row', 'Ligne')} ${index + 1}`" :lang="locale">
      <div class="survey-cells">
        <template v-for="column in question.columns" :key="column.id">
          <dl v-if="readonly"><dt>{{ column.label[locale] }}</dt><dd>{{ row.cells[column.id] || '—' }}</dd></dl>
          <SurveyDateInput v-else-if="column.type === 'date'" :locale="locale" :name="`${fieldId}-${row.id}-${column.id}`" :label="column.label[locale]" :required="column.required" :value="row.cells[column.id] ?? ''" @change="update(row.id, column.id, $event)" />
          <gcds-input v-else :input-id="`${fieldId}-${row.id}-${column.id}`" :name="`${fieldId}-${row.id}-${column.id}`" :label="column.label[locale]" :lang="locale" :required="column.required" :inputmode="column.type === 'number' ? 'decimal' : undefined" :value="row.cells[column.id] ?? ''" validate-on="other" @gcdsInput="update(row.id, column.id, $event.detail)" />
        </template>
      </div>
      <p v-if="showRows">{{ t('Row total', 'Total de la ligne') }} {{ totals.rows[row.id] }}</p>
      <gcds-button v-if="!readonly" type="button" button-role="secondary" size="small" @click="write(rows.filter(item => item.id !== row.id))">{{ t('Remove row', 'Retirer la ligne') }} {{ index + 1 }}</gcds-button>
    </gcds-fieldset>
    <dl v-if="showColumns && rows.length">
      <template v-for="column in question.columns.filter(item => item.type === 'number')" :key="column.id">
        <dt>{{ t('Total', 'Total') }} · {{ column.label[locale] }}</dt>
        <dd>{{ totals.columns[column.id] }}</dd>
      </template>
    </dl>
    <gcds-button v-if="!readonly && rows.length < question.maxRows" type="button" button-role="secondary" size="small" @click="add">{{ t('Add row', 'Ajouter une ligne') }}</gcds-button>
  </gcds-fieldset>
</template>

<style scoped>
.survey-cells { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr)); gap: .75rem; }
</style>

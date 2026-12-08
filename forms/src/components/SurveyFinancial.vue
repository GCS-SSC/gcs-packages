<script setup lang="ts">
import SurveyCurrencyInput from './SurveyCurrencyInput.vue'
import SurveyColumnFilters from './SurveyColumnFilters.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { emptyClaimAnswer, emptyForecastAnswer, readClaimAnswer, readForecastAnswer, financialPeriods, financialAdvisories, financialIssues, presentFinancialMessage, financialTotal, parseMoneyDraft, centsText } from '../index'
import type { ClaimQuestion, ForecastQuestion, ClaimAnswer, ForecastAnswer } from '../index'
import { displayCurrencyInput, formatMoney } from '../money'
import type { ErrorBoundary } from '../useLocalErrorIndex'
import type { ControlBinding, FinancialProjection, GroupBinding } from '../error-presentation'
const props = defineProps<{ question: ClaimQuestion | ForecastQuestion; modelValue: string; locale: 'en' | 'fr'; readonly?: boolean; claimEditor?: boolean; forecastEditor?: boolean; showErrors?: boolean; fieldId: string; errorBoundary?: ErrorBoundary }>()
const financialRoot = ref<HTMLElement | null>(null)
const vErrorControl = props.errorBoundary?.control ?? {}
const vErrorGroup = props.errorBoundary?.group ?? {}
const addButton = ref<HTMLElement | null>(null)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const t = (en: string, fr: string) => props.locale === 'fr' ? fr : en
const claim = computed(() => readClaimAnswer(props.modelValue) ?? emptyClaimAnswer())
const forecast = computed(() => readForecastAnswer(props.modelValue) ?? emptyForecastAnswer(props.question.config))
const periods = computed(() => financialPeriods(props.question.config))
const claimPeriods = computed(() => financialPeriods({ ...props.question.config, cadence: 'monthly' }))
const monthFormatter = computed(() => new Intl.DateTimeFormat(props.locale === 'fr' ? 'fr-CA' : 'en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' }))
const monthLabel = (period: string | undefined) => period
  ? monthFormatter.value.format(new Date(`${period}-01T00:00:00Z`))
  : t('Not answered', 'Sans réponse')
function periodLabel(period: string, index: number) {
  if (props.question.config.cadence !== 'quarterly') return monthLabel(period)
  const start = new Date(`${period}-01T00:00:00Z`)
  const end = new Date(start)
  end.setUTCMonth(end.getUTCMonth() + 2)
  return `${t('Quarter', 'Trimestre')} ${index + 1} (${monthFormatter.value.formatRange(start, end)})`
}
function amountLabel(raw: string | undefined) {
  const amount = parseMoneyDraft(raw ?? '')
  if (amount.kind === 'blank') return t('Not answered', 'Sans réponse')
  if (amount.kind === 'invalid') return `${t('Invalid amount', 'Montant invalide')}: ${displayCurrencyInput(raw ?? '', props.locale)}`
  return formatMoney(centsText(amount.cents), props.locale, props.question.config.currency)
}
const combinations = computed(() => props.question.config.categories.flatMap(category => category.subsections.map(subsection => ({
  value: `${category.id}:${subsection.id}`, categoryId: category.id, subsectionId: subsection.id, subsectionLabel: subsection.label[props.locale],
  label: `${category.label[props.locale]} / ${subsection.label[props.locale]}`,
  lineItems: subsection.lineItems ?? []
}))))
const selectedCombination = (categoryId: string, subsectionId: string) => combinations.value.find(item => item.categoryId === categoryId && item.subsectionId === subsectionId)
const comboLabel = (categoryId: string, subsectionId: string) => selectedCombination(categoryId, subsectionId)?.label ?? t('Choose a budget combination', 'Choisissez une combinaison budgétaire')
const lineItemLabel = (row: ClaimAnswer['rows'][number]) => selectedCombination(row.categoryId, row.subsectionId)?.lineItems.find(item => item.id === row.lineItemId)?.label[props.locale]
const selectedClaim = ref<string>()
const selectedForecast = ref<number>()
const quarter = ref<number>()
const filters = ref({ category: '', subsection: '', line: '', keyword: '' })
watch(() => props.locale, () => { filters.value = { category: '', subsection: '', line: '', keyword: '' } })
const filterOptions = computed(() => [
  ...(props.claimEditor || props.forecastEditor ? [{ key: 'keyword', label: t('Keyword', 'Mot-clé'), values: undefined }] : []),
  { key: 'category', label: t('Category', 'Catégorie'), values: props.question.config.categories.map(item => item.label[props.locale]) },
  { key: 'subsection', label: t('Subsection', 'Sous-section'), values: [...new Set(props.question.config.categories.flatMap(item => item.subsections.map(entry => entry.label[props.locale])))] },
  ...(props.question.type === 'claim' ? [{ key: 'line', label: t('Line item', 'Poste budgétaire'), values: [...new Set(props.question.config.categories.flatMap(item =>
    item.subsections.flatMap(entry => (entry.lineItems ?? []).map(line => line.label[props.locale]))))] }] : []),
].filter(option => !option.values || option.values.length))
function budgetLabels(row: { categoryId: string; subsectionId: string }) {
  const category = props.question.config.categories.find(item => item.id === row.categoryId)
  const subsection = category?.subsections.find(item => item.id === row.subsectionId)
  return { category: category?.label[props.locale] ?? '', subsection: subsection?.label[props.locale] ?? '' }
}
function matchesFilters(row: { category: string; subsection: string; line?: string; description?: string }) {
  const keyword = filters.value.keyword.toLocaleLowerCase(props.locale)
  return (!keyword || [row.category, row.subsection, row.line, row.description].some(text => text?.toLocaleLowerCase(props.locale).includes(keyword)))
    && (!filters.value.category || filters.value.category === row.category)
    && (!filters.value.subsection || filters.value.subsection === row.subsection)
    && (props.question.type === 'forecast' || !filters.value.line || filters.value.line === row.line)
}
const amountColumn = computed(() => t('Amount', 'Montant') + ' (' + props.question.config.currency + ')')
const baseline = computed(() => {
  const config = props.question.config
  const budget = parseMoneyDraft(config.agreementValue)
  const claimed = parseMoneyDraft(config.alreadyClaimed)
  return [
    { label: props.forecastEditor ? t('Total budget', 'Budget total') : t('Budget', 'Budget'), value: amountLabel(config.agreementValue) },
    { label: t('Already claimed', 'Déjà réclamé'), value: amountLabel(config.alreadyClaimed) },
    { label: props.forecastEditor ? t('Remaining before this entry', 'Solde avant cette saisie') : t('Remaining balance', 'Solde disponible'), value: budget.kind === 'valid' && claimed.kind === 'valid'
      ? amountLabel(centsText(budget.cents - claimed.cents)) : '—' },
    { label: props.claimEditor ? t('Baseline as of', 'Au') : t('Baseline as of', 'Référence au'), value: new Date(config.asOf).toLocaleDateString(props.locale, { dateStyle: props.forecastEditor ? 'medium' : 'long', timeZone: 'UTC' }) },
  ]
})
const remainingAfterEntry = computed(() => {
  const budget = parseMoneyDraft(props.question.config.agreementValue)
  const paid = parseMoneyDraft(props.question.config.alreadyClaimed)
  const entered = parseMoneyDraft(total.value ?? '')
  return budget.kind === 'valid' && paid.kind === 'valid' && entered.kind === 'valid'
    ? amountLabel(centsText(budget.cents - paid.cents - entered.cents)) : undefined
})
const budgetColumns = computed(() => [
  { field: 'category', header: t('Category', 'Catégorie'), rowHeader: true },
  { field: 'subcategory', header: t('Subsection / line item', 'Sous-section / poste') },
])
const actionColumn = computed(() => ({ field: 'actions', header: t('Actions', 'Actions'), slotted: true }))
const claimColumns = computed(() => [
  ...budgetColumns.value,
  { field: 'description', header: props.claimEditor ? t('Description', 'Description') : t('Expense description', 'Description de la dépense') },
  { field: 'amount', header: amountColumn.value }, actionColumn.value,
])
const claimRows = computed(() => claim.value.rows.map(row => {
  const labels = budgetLabels(row)
  const line = lineItemLabel(row) ?? ''
  return { id: row.id, ...labels, line, subcategory: [labels.subsection, line].filter(Boolean).join(' / '),
    description: row.description, amount: amountLabel(row.amount) }
}).filter(matchesFilters))
const periodsPerQuarter = computed(() => props.question.config.cadence === 'quarterly' ? 1 : 3)
const quarterIndexes = [0, 1, 2, 3]
function quarterLabel(index: number) { return t('Quarter', 'Trimestre') + ' ' + (index + 1) }
const shortMonth = computed(() => new Intl.DateTimeFormat(props.locale === 'fr' ? 'fr-CA' : 'en-CA', { month: 'short', timeZone: 'UTC' }))
function forecastQuarterLabel(index: number) {
  const period = claimPeriods.value[index * 3]
  const last = claimPeriods.value[index * 3 + 2]
  if (!props.forecastEditor || !period || !last) return quarterLabel(index)
  const range = shortMonth.value.formatRange(new Date(period + '-01T00:00:00Z'), new Date(last + '-01T00:00:00Z'))
  return `${t('Q', 'T')}${index + 1} · ${range}`
}
const forecastPeriodSummary = computed(() => {
  const first = claimPeriods.value[0]
  const last = claimPeriods.value.at(-1)
  if (!first || !last) return ''
  const range = monthFormatter.value.formatRange(new Date(first + '-01T00:00:00Z'), new Date(last + '-01T00:00:00Z'))
  const mode = quarter.value === undefined || periodsPerQuarter.value === 1
    ? t('Quarterly totals', 'Totaux trimestriels') : t('Monthly forecast', 'Prévisions mensuelles')
  return `${mode} · ${range} · ${t('All amounts in', 'Montants en')} ${props.question.config.currency}`
})
function quarterTotal(amounts: string[], index: number) {
  const start = index * periodsPerQuarter.value
  const entries = amounts.slice(start, start + periodsPerQuarter.value).map(parseMoneyDraft)
  let amount = 0n
  for (const entry of entries) {
    if (entry.kind !== 'valid') return amountLabel(undefined)
    amount += entry.cents
  }
  return amountLabel(centsText(amount))
}
function forecastLineFacts(row: ForecastAnswer['rows'][number]) {
  const budgetLine = props.question.config.categories.find(category => category.id === row.categoryId)
    ?.subsections.find(subsection => subsection.id === row.subsectionId)
  const budgeted = parseMoneyDraft(budgetLine?.allocatedAmount ?? '')
  const alreadyClaimed = parseMoneyDraft(budgetLine?.alreadyClaimed ?? '')
  const amounts = row.amounts.map(parseMoneyDraft)
  const total = amounts.every(amount => amount.kind === 'valid')
    ? amounts.reduce((sum, amount) => sum + amount.cents, 0n) : undefined
  return [
    { label: t('Budgeted amount', 'Montant budgété'), value: amountLabel(budgetLine?.allocatedAmount) },
    { label: t('Remaining balance', 'Solde disponible'), value: budgeted.kind === 'valid' && alreadyClaimed.kind === 'valid' && total !== undefined
      ? amountLabel(centsText(budgeted.cents - alreadyClaimed.cents - total)) : amountLabel(undefined) },
    { label: t('Forecast total', 'Total prévu'), value: amountLabel(total === undefined ? undefined : centsText(total)) },
  ]
}
const forecastColumns = computed(() => {
  const selected = quarter.value
  const totals = quarterIndexes
    .filter(index => selected === undefined || index <= selected)
    .map(index => ({ field: `quarter${index}`, header: props.forecastEditor ? t('Q', 'T') + (index + 1) : quarterLabel(index) }))
  if (selected !== undefined && periodsPerQuarter.value > 1) {
    const months = periods.value.flatMap((period, index) => Math.floor(index / periodsPerQuarter.value) === selected
      ? [{ field: `period${index}`, header: props.forecastEditor ? monthFormatter.value.formatToParts(new Date(period + '-01T00:00:00Z')).find(part => part.type === 'month')?.value ?? period : periodLabel(period, index) }] : [])
    totals.splice(selected, 0, ...months)
  }
  return [...budgetColumns.value, ...totals, actionColumn.value]
})
const forecastRows = computed(() => forecast.value.rows.map((row, index) => {
  const labels = budgetLabels(row)
  return {
    index, ...labels, subcategory: labels.subsection,
    ...Object.fromEntries(quarterIndexes.map(period => [`quarter${period}`, quarterTotal(row.amounts, period)])),
    ...Object.fromEntries(periods.value.map((_, period) => [`period${period}`, amountLabel(row.amounts[period])])),
  }
}).filter(matchesFilters))
async function openClaim(id: string) {
  selectedClaim.value = id
  await nextTick()
  document.getElementById(`${props.fieldId}-expense-${id}`)?.focus()
}
async function openForecast(index: number) {
  selectedForecast.value = index
  quarter.value ??= 0
  await nextTick()
  document.getElementById(`${props.fieldId}-forecast-${index}`)?.focus()
}
function revealForecast(index: number, period: number) {
  selectedForecast.value = index
  quarter.value = Math.floor(period / periodsPerQuarter.value)
}
const total = computed(() => financialTotal(props.question, props.modelValue))
const issues = computed(() => props.showErrors && !props.readonly ? financialIssues(props.question, props.modelValue) : [])
const issueMessage = (issue: typeof issues.value[number]) => presentFinancialMessage({ issue, locale: props.locale, currency: props.question.config.currency })
const messages = computed(() => [...new Set(issues.value.map(issueMessage))])
const advisories = computed(() => props.showErrors && !props.readonly
  ? [...new Set(financialAdvisories(props.question, props.modelValue).map(issueMessage))]
  : [])
const configuration = computed(() => JSON.stringify(props.question.config))
const financialGroup = computed<GroupBinding>(() => ({ kind: 'financial', question: props.fieldId,
  label: props.question.label[props.locale], raw: props.modelValue, configuration: configuration.value,
  currency: props.question.config.currency, issues: issues.value }))
function errorFor(...paths: string[]): FinancialProjection {
  const matching = issues.value.filter(issue => paths.includes(issue.path))
  const local = matching.filter(issue => ['required', 'money', 'negative', 'choice', 'period'].includes(issue.code))
  return { message: local[0] ? issueMessage(local[0]) : '', local, matching }
}
const reportingLabel = computed(() => `${monthLabel(claimPeriods.value[claim.value.periodStart])} – ${monthLabel(claimPeriods.value[claim.value.periodEnd])}`)
type FinancialControl = Extract<ControlBinding, { kind: 'financial' }>
const periodControl = computed<FinancialControl>(() => ({ kind: 'financial', identity: { kind: 'claim-period', question: props.fieldId },
  raw: props.modelValue, configuration: configuration.value, context: [reportingLabel.value], budget: null, projection: errorFor('periodEnd') }))
function rowControl(input: { row: ClaimAnswer['rows'][number]; index: number; part: 'budget' | 'line' | 'description' | 'amount'; paths: string[] }): FinancialControl {
  const budget = { key: JSON.stringify([input.row.categoryId, input.row.subsectionId]), label: comboLabel(input.row.categoryId, input.row.subsectionId) }
  return { kind: 'financial', identity: { kind: 'claim-row', question: props.fieldId, row: input.row.id, part: input.part },
    raw: props.modelValue, configuration: configuration.value, context: [budget.label, `${t('Expense', 'Dépense')} ${input.index + 1}`, reportingLabel.value],
    budget, projection: errorFor(...input.paths) }
}
function forecastControl(row: ForecastAnswer['rows'][number], period: string, rowIndex: number, index: number): FinancialControl {
  const budget = { key: JSON.stringify([row.categoryId, row.subsectionId]), label: comboLabel(row.categoryId, row.subsectionId) }
  return { kind: 'financial', identity: { kind: 'forecast', question: props.fieldId, category: row.categoryId,
    subsection: row.subsectionId, cadence: props.question.config.cadence === 'quarterly' ? 'quarterly' : 'monthly', period },
    raw: props.modelValue, configuration: configuration.value, context: [budget.label], budget,
    projection: errorFor(`rows.${rowIndex}.amounts.${index}`) }
}
function value(event: Event): string {
  const target = event.target
  return target && 'value' in target && typeof target.value === 'string' ? target.value : ''
}
function saveClaim(answer: ClaimAnswer) { emit('update:modelValue', JSON.stringify(answer)) }
function saveForecast(answer: ForecastAnswer) { emit('update:modelValue', JSON.stringify(answer)) }
function updateClaim(index: number, property: 'description' | 'amount' | 'lineItemId', next: string) {
  saveClaim({ ...claim.value, rows: claim.value.rows.map((row, rowIndex) => rowIndex === index ? { ...row, [property]: next } : row) })
}
function updateCombination(index: number, next: string) {
  const combination = combinations.value.find(item => item.value === next)
  saveClaim({ ...claim.value, rows: claim.value.rows.map((row, rowIndex) => rowIndex === index
    ? { ...row, categoryId: combination?.categoryId ?? '', subsectionId: combination?.subsectionId ?? '', lineItemId: '' } : row) })
}
async function addClaim() {
  let next = claim.value.rows.length + 1
  while (claim.value.rows.some(row => row.id === `r_${next}`)) next++
  selectedClaim.value = `r_${next}`
  saveClaim({ ...claim.value, rows: [...claim.value.rows, { id: `r_${next}`, categoryId: '', subsectionId: '', description: '', amount: '' }] })
  await nextTick()
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  if (props.claimEditor) {
    document.getElementById(`${props.fieldId}-expense-r_${next}`)?.focus()
    return
  }
  const host = Array.from(financialRoot.value?.querySelectorAll('gcds-select') ?? []).find(element => element.getAttribute('select-id') === `${props.fieldId}-r_${next}-budget`)
  host?.shadowRoot?.querySelector('select')?.focus()
}
async function removeClaim(id: string) {
  if (selectedClaim.value === id) selectedClaim.value = undefined
  saveClaim({ ...claim.value, rows: claim.value.rows.filter(row => row.id !== id) })
  await nextTick()
  addButton.value?.shadowRoot?.querySelector('button')?.focus()
}
function updateForecast(rowIndex: number, periodIndex: number, next: string) {
  saveForecast({ ...forecast.value, rows: forecast.value.rows.map((row, index) => index === rowIndex
    ? { ...row, amounts: row.amounts.map((amount, period) => period === periodIndex ? next : amount) } : row) })
}
</script>

<template>
  <fieldset v-error-group="financialGroup" tabindex="-1" ref="financialRoot" class="survey-financial" :aria-describedby="[!readonly && !claimEditor && !forecastEditor ? `${fieldId}-financial-help` : '', messages.length ? `${fieldId}-financial-error` : '', advisories.length ? `${fieldId}-financial-advisories` : ''].filter(Boolean).join(' ') || undefined">
    <legend :class="{ 'claim-sr-only': claimEditor || forecastEditor }">{{ question.label[locale] }} <span v-if="question.required && !readonly">{{ t('(required)', '(obligatoire)') }}</span></legend>
    <p v-if="!readonly && !claimEditor && !forecastEditor" :id="`${fieldId}-financial-help`">{{ t('Amounts in', 'Montants en') }} {{ question.config.currency }}. {{ t('Use a period for cents, for example 1,234.56.', 'Utilisez une virgule pour les cents, par exemple 1 234,56.') }} {{ t('Enter 0 for no expenditure. Leave unfinished amounts blank; blanks are not zero.', 'Saisissez 0 en l’absence de dépense. Laissez les montants incomplets vides; une case vide ne vaut pas zéro.') }}</p>
    <gcds-error-message v-if="messages.length" :id="`${fieldId}-financial-error`" :message-id="`${fieldId}-financial-errors`" :lang="locale"><ul><li v-for="message in messages" :key="message">{{ message }}</li></ul></gcds-error-message>
    <p v-if="question.hint" :lang="locale">{{ question.hint[locale] }}</p>
    <template v-if="forecastEditor">
      <h3>{{ t('Expected expenditures', 'Dépenses prévues') }}</h3>
      <p class="claim-prose">{{ periodsPerQuarter === 1
        ? t('Enter the forecast for the configured fiscal year. Enter an amount for every quarter, even if the amount is zero.', 'Saisissez les prévisions pour l’exercice configuré. Entrez un montant pour chaque trimestre, même si le montant est nul.')
        : t('Enter the forecast for the configured fiscal year. Enter an amount for every month, even if the monthly amount is zero.', 'Saisissez les prévisions pour l’exercice configuré. Entrez un montant pour chaque mois, même si le montant est nul.') }}</p>
    </template>
    <dl v-if="!claimEditor" class="financial-baseline">
      <div v-for="item in baseline" :key="item.label"><dt>{{ item.label }}</dt><dd>{{ item.value }}</dd></div>
    </dl>
    <gcds-notice v-if="advisories.length" :id="`${fieldId}-financial-advisories`" notice-role="warning"
      :notice-title="t('Budget balance advisory', 'Avis sur le solde budgétaire')" notice-title-tag="h3" :lang="locale" role="status">
      <ul><li v-for="advisory in advisories" :key="advisory">{{ advisory }}</li></ul>
    </gcds-notice>
    <template v-if="question.type === 'claim'">
      <h3 v-if="claimEditor">{{ t('Reporting period', 'Période de déclaration') }}</h3>
      <div v-if="!readonly" :class="claimEditor ? 'claim-fields' : 'survey-periods'">
        <gcds-select validate-on="other" :lang="locale" :required="claimEditor" :select-id="`${fieldId}-start`" :name="`${fieldId}-start`" :label="t('Reporting period starts', 'Début de la période de déclaration')" :value="String(claim.periodStart)" @gcdsChange="saveClaim({ ...claim, periodStart: Number(value($event)) })">
          <option v-for="(period, index) in claimPeriods" :key="period" :value="index">{{ monthLabel(period) }}</option>
        </gcds-select>
        <gcds-select v-error-control="periodControl" validate-on="other" :required="claimEditor" :lang="locale" :select-id="`${fieldId}-end`" :name="`${fieldId}-end`" :label="t('Reporting period ends', 'Fin de la période de déclaration')" :error-message="periodControl.projection.message" :value="String(claim.periodEnd)" @gcdsChange="saveClaim({ ...claim, periodEnd: Number(value($event)) })">
          <option v-for="(period, index) in claimPeriods" :key="period" :value="index">{{ monthLabel(period) }}</option>
        </gcds-select>
        <gcds-select v-if="claimEditor" validate-on="other" :lang="locale" :select-id="`${fieldId}-final`" :name="`${fieldId}-final`" :label="t('Is this the final claim?', 'S’agit-il de la demande finale?')" :value="String(claim.isFinal)" required @gcdsChange="saveClaim({ ...claim, isFinal: value($event) === 'true' })">
          <option value="false">{{ t('No', 'Non') }}</option>
          <option value="true">{{ t('Yes', 'Oui') }}</option>
        </gcds-select>
      </div>
      <p v-else>{{ t('Reporting period', 'Période de déclaration') }}: {{ monthLabel(claimPeriods[claim.periodStart]) }} – {{ monthLabel(claimPeriods[claim.periodEnd]) }}</p>
      <h3 :class="{ 'claim-expenses-heading': claimEditor }">{{ claimEditor && question.required ? t('Eligible expenditures (required)', 'Dépenses admissibles (obligatoire)') : t('Eligible expenditures', 'Dépenses admissibles') }}</h3>
      <template v-if="claimEditor">
        <p class="claim-small">{{ t('Captured budget', 'Budget enregistré') }}: {{ baseline[0]?.value }} · {{ baseline[1]?.label }}: {{ baseline[1]?.value }}<br>
          {{ t('Available before this claim', 'Disponible avant cette demande') }}: {{ baseline[2]?.value }} · {{ baseline[3]?.label }} {{ baseline[3]?.value }}</p>
        <p><strong>{{ claim.rows.length ? t(`Claim items · ${claim.rows.length} expenses`, `Postes de la demande · ${claim.rows.length} dépenses`) : t('Eligible expenditures', 'Dépenses admissibles') + ' (' + question.config.currency + ')' }}</strong></p>
      </template>
      <SurveyColumnFilters v-if="claim.rows.length" v-model="filters" :lang="locale" :options="filterOptions" />
      <gcds-table v-if="claimRows.length" :lang="locale" :columns.prop="claimColumns" :data.prop="claimRows">
        <div v-for="(row, index) in claimRows" :key="row.id" :slot="`cell-${index}-actions`" class="financial-row-actions">
          <gcds-button type="button" button-role="secondary" size="small" :lang="locale"
            @gcdsClick="openClaim(row.id)">{{ readonly ? t('View', 'Voir') : t('Edit', 'Modifier') }}</gcds-button>
          <gcds-button v-if="!readonly" type="button" button-role="danger" size="small" :lang="locale"
            @gcdsClick="removeClaim(row.id)">{{ t('Remove', 'Retirer') }}</gcds-button>
        </div>
      </gcds-table>
      <p v-else-if="claim.rows.length" :class="{ 'claim-empty claim-small': claimEditor }" role="status">{{ t('No expenses match your filters.', 'Aucune dépense ne correspond à vos filtres.') }}</p>
      <template v-if="claimEditor && !claim.rows.length">
        <div class="claim-empty-columns" aria-hidden="true">
          <span v-for="column in claimColumns" :key="column.field">{{ column.header }}</span>
        </div>
        <p class="claim-empty claim-small" role="status">{{ t('No expenses added yet.', 'Aucune dépense ajoutée.') }}</p>
      </template>
      <gcds-button v-if="claimEditor && !readonly && claim.rows.length < 200" ref="addButton" type="button" button-role="secondary" size="small" @click="addClaim">{{ t('Add expense', 'Ajouter une dépense') }}</gcds-button>
      <fieldset v-for="(row, index) in claim.rows" v-show="selectedClaim === row.id" :key="row.id"
        :id="`${fieldId}-expense-${row.id}`" tabindex="-1" :class="claimEditor ? 'claim-expense-editor' : 'survey-claim-row'"
        @survey-reveal-error-control="selectedClaim = row.id">
        <legend :class="{ 'claim-sr-only': claimEditor }">{{ t('Expense', 'Dépense') }} {{ index + 1 }}</legend>
        <h4 v-if="claimEditor">{{ t('Edit expense', 'Modifier la dépense') }} {{ index + 1 }}</h4>
        <template v-if="readonly"><dl><dt>{{ t('Budget combination', 'Combinaison budgétaire') }}</dt><dd>{{ comboLabel(row.categoryId, row.subsectionId) }}</dd><template v-if="lineItemLabel(row)"><dt>{{ t('Line item', 'Poste budgétaire') }}</dt><dd>{{ lineItemLabel(row) }}</dd></template><dt>{{ t('Description', 'Description') }}</dt><dd>{{ row.description }}</dd><dt>{{ t('Amount', 'Montant') }}</dt><dd>{{ amountLabel(row.amount) }}</dd></dl></template>
        <div v-else :class="{ 'claim-fields': claimEditor }">
          <template v-for="control in [rowControl({ row, index, part: 'budget', paths: claimEditor ? [`rows.${index}.subsectionId`] : [`rows.${index}.categoryId`, `rows.${index}.subsectionId`] })]" :key="`${row.id}-budget`">
          <template v-if="claimEditor">
            <gcds-select v-error-control="rowControl({ row, index, part: 'budget', paths: [`rows.${index}.categoryId`] })" validate-on="other" :lang="locale"
              :select-id="`${fieldId}-${row.id}-category`" :name="`${fieldId}-${row.id}-category`" :label="t('Category', 'Catégorie')"
              :error-message="errorFor(`rows.${index}.categoryId`).message" :value="row.categoryId" required
              @gcdsChange="updateCombination(index, combinations.find(item => item.categoryId === value($event))?.value ?? '')">
              <option value="">{{ t('Choose a category', 'Choisissez une catégorie') }}</option>
              <option v-for="category in question.config.categories.filter(item => item.subsections.length)" :key="category.id" :value="category.id">{{ category.label[locale] }}</option>
            </gcds-select>
            <gcds-select v-if="row.categoryId" v-error-control="control" validate-on="other" :lang="locale"
              :select-id="`${fieldId}-${row.id}-subsection`" :name="`${fieldId}-${row.id}-subsection`" :label="t('Subsection', 'Sous-section')"
              :error-message="control.projection.message" :value="row.subsectionId" required
              @gcdsChange="updateCombination(index, `${row.categoryId}:${value($event)}`)">
              <option v-for="item in combinations.filter(item => item.categoryId === row.categoryId)" :key="item.value" :value="item.subsectionId">{{ item.subsectionLabel }}</option>
            </gcds-select>
          </template>
          <gcds-select v-else v-error-control="control" validate-on="other" :lang="locale" :select-id="`${fieldId}-${row.id}-budget`" :name="`${fieldId}-${row.id}-budget`" :label="t('Budget combination', 'Combinaison budgétaire')" :hint="selectedCombination(row.categoryId, row.subsectionId)?.label" :error-message="control.projection.message" required :value="`${row.categoryId}:${row.subsectionId}`" @gcdsChange="updateCombination(index, value($event))">
            <option value=":">{{ t('Choose a budget combination', 'Choisissez une combinaison budgétaire') }}</option>
            <option v-for="combination in combinations" :key="combination.value" :value="combination.value">{{ combination.label }}</option>
          </gcds-select>
          </template>
          <template v-for="control in [rowControl({ row, index, part: 'line', paths: [`rows.${index}.lineItemId`] })]" :key="`${row.id}-line`">
          <gcds-select v-error-control="control" validate-on="other" v-if="combinations.find(item => item.categoryId === row.categoryId && item.subsectionId === row.subsectionId)?.lineItems.length" :lang="locale" :select-id="`${fieldId}-${row.id}-line`" :name="`${fieldId}-${row.id}-line`" :label="t('Line item', 'Poste budgétaire')" :error-message="control.projection.message" :value="row.lineItemId ?? ''" required @gcdsChange="updateClaim(index, 'lineItemId', value($event))"><option value="">{{ t('Choose a line item', 'Choisissez un poste budgétaire') }}</option><option v-for="item in combinations.find(item => item.categoryId === row.categoryId && item.subsectionId === row.subsectionId)?.lineItems" :key="item.id" :value="item.id">{{ item.label[locale] }}</option></gcds-select>
          </template>
          <template v-for="control in [rowControl({ row, index, part: 'description', paths: [`rows.${index}.description`] })]" :key="`${row.id}-description`">
          <gcds-textarea v-if="claimEditor" v-error-control="control" class="claim-wide-field" validate-on="other" :lang="locale"
            :textarea-id="`${fieldId}-${row.id}-description`" :name="`${fieldId}-${row.id}-description`" :label="t('Description', 'Description')"
            :error-message="control.projection.message" :value.prop="row.description" :rows="3" :maxlength="2000" required
            @gcdsInput="updateClaim(index, 'description', value($event))" />
          <gcds-input v-else v-error-control="control" validate-on="other" :lang="locale" :input-id="`${fieldId}-${row.id}-description`" :name="`${fieldId}-${row.id}-description`" :label="t('Expense description', 'Description de la dépense')" :error-message="control.projection.message" :value="row.description" required @gcdsInput="updateClaim(index, 'description', value($event))" />
          </template>
          <template v-for="control in [rowControl({ row, index, part: 'amount', paths: [`rows.${index}.amount`] })]" :key="`${row.id}-amount`">
          <SurveyCurrencyInput v-error-control="control" :class="{ 'claim-amount': claimEditor }" :locale="locale" :field-id="`${fieldId}-${row.id}-amount`" :label="`${t('Amount', 'Montant')} (${question.config.currency})`" :currency="question.config.currency" :error="control.projection.message" :maxlength="30" :value="row.amount" required @change="updateClaim(index, 'amount', $event)" />
          </template>
        </div>
      </fieldset>
      <p v-if="!claimEditor && !claim.rows.length">{{ t('No expenses added.', 'Aucune dépense ajoutée.') }}</p>
      <gcds-button v-if="!claimEditor && !readonly && claim.rows.length < 200" ref="addButton" type="button" button-role="secondary" size="small" @click="addClaim">{{ t('Add expense', 'Ajouter une dépense') }}</gcds-button>
      <gcds-radios validate-on="other" v-if="!readonly && !claimEditor" :lang="locale" :name="`${fieldId}-final`" :legend="t('Is this the final claim?', 'S’agit-il de la demande finale?')" :value="String(claim.isFinal)" :options="JSON.stringify([{ id: `${fieldId}-final-yes`, value: 'true', label: t('Yes', 'Oui'), checked: claim.isFinal }, { id: `${fieldId}-final-no`, value: 'false', label: t('No', 'Non'), checked: !claim.isFinal }])" @gcdsChange="saveClaim({ ...claim, isFinal: value($event) === 'true' })" />
      <p v-else-if="readonly">{{ t('Final claim', 'Demande finale') }}: {{ claim.isFinal ? t('Yes', 'Oui') : t('No', 'Non') }}</p>
    </template>
    <template v-else>
      <h3 :class="{ 'forecast-breakdown': forecastEditor }">{{ t('Forecast breakdown', 'Ventilation des prévisions') }}</h3>
      <div :class="forecastEditor ? 'claim-actions' : 'financial-row-actions'" role="group" :aria-label="t('Forecast periods', 'Périodes de prévision')">
        <gcds-button type="button" size="small" :lang="locale" :button-role="quarter === undefined ? 'primary' : 'secondary'"
          :aria-pressed="quarter === undefined" @gcdsClick="quarter = undefined">{{ t('Quarterly', 'Trimestriel') }}</gcds-button>
        <gcds-button v-for="index in quarterIndexes" :key="index" type="button" size="small" :lang="locale"
          :button-role="quarter === index ? 'primary' : 'secondary'" :aria-pressed="quarter === index" @gcdsClick="quarter = index">
          {{ forecastQuarterLabel(index) }}
        </gcds-button>
      </div>
      <p v-if="forecastEditor" class="claim-small forecast-period-summary">{{ forecastPeriodSummary }}</p>
      <SurveyColumnFilters v-if="forecast.rows.length" v-model="filters" :lang="locale" :options="filterOptions" />
      <gcds-table v-if="forecastRows.length" :lang="locale" :columns.prop="forecastColumns" :data.prop="forecastRows">
        <div v-for="(row, index) in forecastRows" :key="row.index" :slot="`cell-${index}-actions`">
          <gcds-button type="button" button-role="secondary" size="small" :lang="locale" @gcdsClick="openForecast(row.index)">
            {{ readonly ? t('View', 'Voir') : t('Edit', 'Modifier') }}
          </gcds-button>
        </div>
      </gcds-table>
      <p v-else role="status">{{ t('No forecast lines match your filters.', 'Aucun poste de prévision ne correspond à vos filtres.') }}</p>
      <fieldset v-for="(row, rowIndex) in forecast.rows" v-show="selectedForecast === rowIndex && quarter !== undefined"
        :key="`${row.categoryId}:${row.subsectionId}`" :id="`${fieldId}-forecast-${rowIndex}`" tabindex="-1" class="survey-forecast-row">
        <legend :class="{ 'claim-sr-only': forecastEditor }">{{ comboLabel(row.categoryId, row.subsectionId) }}</legend>
        <template v-if="forecastEditor">
          <h4>{{ budgetLabels(row).subsection }}</h4>
          <dl class="claim-facts">
            <dt>{{ t('Cost category', 'Catégorie de coûts') }}</dt><dd>{{ budgetLabels(row).category }}</dd>
            <dt>{{ t('Cost subsection', 'Sous-section des coûts') }}</dt><dd>{{ budgetLabels(row).subsection }}</dd>
          </dl>
          <h4>{{ t('Forecast breakdown', 'Ventilation des prévisions') }} · {{ forecastQuarterLabel(quarter ?? 0) }}</h4>
        </template>
        <div :class="forecastEditor ? 'forecast-period-fields' : 'survey-forecast-grid'">
          <div v-for="(period, index) in periods" v-show="Math.floor(index / periodsPerQuarter) === quarter"
            :key="period" @survey-reveal-error-control="revealForecast(rowIndex, index)">
            <dl v-if="readonly"><dt>{{ periodLabel(period, index) }}</dt><dd>{{ amountLabel(row.amounts[index]) }}</dd></dl>
            <template v-else>
              <template v-for="control in [forecastControl(row, period, rowIndex, index)]" :key="period">
                <SurveyCurrencyInput v-error-control="control" :locale="locale" :field-id="`${fieldId}-${rowIndex}-${index}`"
                  :label="`${periodLabel(period, index)} (${question.config.currency})`" :currency="question.config.currency"
                  :error="control.projection.message" :maxlength="30" :value="row.amounts[index] ?? ''" required
                  @change="updateForecast(rowIndex, index, $event)" />
              </template>
            </template>
          </div>
        </div>
        <dl v-if="forecastEditor && selectedForecast === rowIndex && quarter !== undefined" class="claim-facts">
          <template v-for="fact in forecastLineFacts(row)" :key="fact.label"><dt>{{ fact.label }}</dt><dd>{{ fact.value }}</dd></template>
        </dl>
      </fieldset>
    </template>
    <p v-if="claimEditor" class="claim-small claim-editor-total" aria-live="polite">
      {{ t('Claim total', 'Total de la demande') }}: {{ claim.rows.length && total !== null ? amountLabel(total) : t('Not available', 'Non disponible') }}<br>
      <template v-if="claim.rows.length && remainingAfterEntry">{{ t('Remaining after this claim', 'Solde après cette demande') }}: {{ remainingAfterEntry }}</template>
      <template v-else-if="!claim.rows.length">{{ t('Add expenses to calculate a total.', 'Ajoutez des dépenses pour calculer un total.') }}</template>
    </p>
    <p v-else-if="forecastEditor" class="claim-small forecast-total" aria-live="polite">
      <strong>{{ t('Forecast total', 'Total des prévisions') }}: {{ amountLabel(total ?? undefined) }}</strong><br>
      {{ t('Remaining after this forecast', 'Solde après ces prévisions') }}: {{ remainingAfterEntry ?? t('Not available', 'Non disponible') }}
    </p>
    <p v-else class="survey-total" aria-live="polite">Total: <strong>{{ total === null ? (readonly ? t('Total unavailable', 'Total indisponible') : t('Complete all amounts to calculate', 'Remplissez tous les montants pour calculer')) : amountLabel(total) }}</strong></p>
  </fieldset>
</template>

<style scoped>
.financial-row-actions { display: flex; flex-wrap: wrap; gap: var(--gcds-spacing-100); }
.financial-baseline { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr)); gap: .75rem; padding-block: .65rem; border-block: 1px solid #d6d9dc; }
.financial-baseline dd { margin: 0; }
.survey-financial gcds-table { display: block; max-inline-size: 100%; }
.survey-claim-row,.survey-forecast-row { border-inline-start: 3px solid #507293; }
.survey-financial{border:0;padding:0;min-width:0}.survey-financial>legend{font-size:1.25rem;font-weight:700}.survey-financial p{max-width:70ch}.survey-periods{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.5rem}.survey-claim-row,.survey-forecast-row{border:1px solid #b8bfc5;padding:1.25rem;margin:1.5rem 0;min-width:0}.survey-claim-row legend,.survey-forecast-row legend{font-weight:700;padding:0 .5rem}.survey-forecast-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:1rem;align-items:end}.survey-total{border-top:2px solid #26374a;padding-top:1rem}dt{font-weight:700}dd{margin:0 0 1rem;overflow-wrap:anywhere}gcds-input,gcds-select,gcds-radios{display:block;margin-bottom:1rem;min-width:0}@media(max-width:700px){.survey-forecast-grid,.survey-periods{grid-template-columns:1fr}.survey-claim-row,.survey-forecast-row{padding:1rem}}
</style>

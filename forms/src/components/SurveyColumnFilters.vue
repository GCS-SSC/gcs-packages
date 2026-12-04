<script setup lang="ts" generic="FilterKey extends string">
import { computed, nextTick, ref, useId, useTemplateRef } from 'vue'
import SurveyTextAction from './SurveyTextAction.vue'

const props = defineProps<{
  lang: 'en' | 'fr'
  options: readonly { key: FilterKey; label: string; values?: readonly string[] }[]
}>()
const filters = defineModel<Record<FilterKey, string>>({ required: true })
const draft = ref({ ...filters.value })
const dialogTitle = useId()
const dialog = useTemplateRef('dialog')
const trigger = useTemplateRef<HTMLElement>('trigger')
const applied = computed(() => props.options.filter(option => filters.value[option.key]))
const count = computed(() => applied.value.length)
const announcement = computed(() => {
  if (!count.value) return t('No filters applied.', 'Aucun filtre appliqué.')
  if (count.value === 1) return t('1 filter applied.', '1 filtre appliqué.')
  return t(`${count.value} filters applied.`, `${count.value} filtres appliqués.`)
})
function t(en: string, fr: string) { return props.lang === 'fr' ? fr : en }
function openFilters() {
  draft.value = { ...filters.value }
  dialog.value?.showModal()
}
function applyFilters() {
  const next = { ...draft.value }
  for (const option of props.options) {
    if (!option.values) next[option.key] = next[option.key].trim()
  }
  filters.value = next
  dialog.value?.close()
}
async function clearFilters(key?: FilterKey) {
  const next = { ...filters.value }
  for (const option of props.options) {
    if (!key || option.key === key) next[option.key] = ''
  }
  filters.value = next
  await nextTick()
  trigger.value?.focus()
}
</script>

<template>
  <div class="column-filter-actions">
    <gcds-button ref="trigger" type="button" size="small" button-role="secondary" @gcdsClick="openFilters">
      {{ t('Filter', 'Filtrer') }}<template v-if="count"> ({{ t(`${count} applied`, `${count} appliqué${count === 1 ? '' : 's'}`) }})</template>
    </gcds-button>
    <SurveyTextAction v-if="count" @activate="clearFilters()">{{ t('Clear filters', 'Effacer les filtres') }}</SurveyTextAction>
  </div>
  <span class="filter-announcement" role="status" aria-atomic="true">{{ announcement }}</span>
  <ul v-if="applied.length" class="applied-filters" :aria-label="t('Applied filters', 'Filtres appliqués')">
    <li v-for="option in applied" :key="option.key">
      <button type="button" class="filter-chip"
        :aria-label="t(`Remove filter: ${option.label}, ${filters[option.key]}`, `Retirer le filtre : ${option.label}, ${filters[option.key]}`)"
        @click="clearFilters(option.key)">
        {{ option.label }}: {{ filters[option.key] }} <span aria-hidden="true">×</span>
      </button>
    </li>
  </ul>
  <Teleport to="body">
    <dialog ref="dialog" :aria-labelledby="dialogTitle">
      <gcds-heading :id="dialogTitle" tag="h3" margin-top="0">{{ options.some(option => !option.values) ? t('Filter results', 'Filtrer les résultats') : t('Filter by column', 'Filtrer par colonne') }}</gcds-heading>
      <form class="column-filter-form" novalidate @submit.prevent.stop="applyFilters">
        <template v-for="option in options" :key="option.key">
          <gcds-select v-if="option.values" :lang="lang"
            :select-id="`${dialogTitle}-${option.key}`" :name="option.key" :label="option.label"
            :value="draft[option.key]" validate-on="other" @gcdsChange="draft[option.key] = $event.detail">
            <option value="">{{ t('All', 'Tout') }}</option>
            <option v-for="value in option.values" :key="value" :value="value">{{ value }}</option>
          </gcds-select>
          <gcds-input v-else :lang="lang" :input-id="`${dialogTitle}-${option.key}`"
            :name="option.key" :label="option.label" :value="draft[option.key]"
            validate-on="other" @gcdsInput="draft[option.key] = $event.detail" />
        </template>
        <div class="column-filter-actions">
          <gcds-button type="button" size="small" button-role="secondary" @gcdsClick="dialog?.close()">{{ t('Cancel', 'Annuler') }}</gcds-button>
          <gcds-button size="small" type="submit">{{ t('Apply filters', 'Appliquer les filtres') }}</gcds-button>
        </div>
      </form>
    </dialog>
  </Teleport>
</template>

<style scoped>
.column-filter-actions { display: flex; align-items: center; flex-wrap: wrap; gap: var(--gcds-spacing-200); margin-block: var(--gcds-spacing-200); }
.column-filter-form { display: grid; gap: var(--gcds-spacing-200); min-width: min(21rem, 65vw); }
.filter-announcement { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.applied-filters { display: flex; flex-wrap: wrap; gap: var(--gcds-spacing-100); list-style: none; padding: 0; margin: 0 0 var(--gcds-spacing-200); }
.applied-filters li { min-width: 0; max-width: 100%; }
.filter-chip {
  min-height: 44px;
  padding: .25rem .75rem;
  border-radius: 999px;
  border: 1px solid var(--gcds-nav-link-active-border-color);
  background: var(--gcds-nav-link-active-background);
  color: var(--gcds-nav-link-active-text);
  font: var(--gcds-nav-link-font);
  text-align: start;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.filter-chip span { margin-inline-start: var(--gcds-spacing-50); }
</style>

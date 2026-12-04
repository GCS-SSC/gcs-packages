<script setup lang="ts">
import type { EntryNode, EntryOwner, EntryRenderNode, EntryRow, QuestionNode } from '../entry-layout'
defineProps<{ nodes: readonly EntryRenderNode[]; locale: 'en' | 'fr'; readonly?: boolean; sectionLevel: 3 | 4;
  entryId: (key: string) => string; actionId: (key: string) => string;
  entryLegend: (node: EntryNode) => string; rowLabel: (row: EntryRow) => string }>()
const emit = defineEmits<{ remove: [owner: EntryOwner, event: MouseEvent]; continuation: [row: EntryRow, event: MouseEvent] }>()
defineSlots<{ question(props: { node: QuestionNode }): unknown }>()
</script>

<template>
  <template v-for="node in nodes" :key="'key' in node ? node.key : node.id">
    <section v-if="node.kind === 'section'" class="survey-section" :aria-labelledby="entryId(node.key)">
      <component :is="'h' + Math.min(sectionLevel + node.depth, 6)" class="section-heading" :id="entryId(node.key)">{{ node.group.title[locale] }}</component>
      <p v-if="node.group.description">{{ node.group.description[locale] }}</p>
      <SurveyEntryNodes :nodes="node.children" :locale="locale" :readonly="readonly" :section-level="sectionLevel" :entry-id="entryId" :action-id="actionId" :entry-legend="entryLegend" :row-label="rowLabel"
        @remove="(owner, event) => emit('remove', owner, event)" @continuation="(row, event) => emit('continuation', row, event)">
        <template #question="scope"><slot name="question" v-bind="scope" /></template>
      </SurveyEntryNodes>
    </section>
    <gcds-fieldset v-else-if="node.kind === 'entry'" :id="entryId(node.key)" :data-entry-key="node.key" :data-entry-row="node.row.domKey" class="survey-entry"
      :legend="entryLegend(node)" :hint="node.group.description?.[locale]" legend-size="h5" :lang="locale">
      <p v-if="node.action.kind === 'continuation'" class="entry-continuation">
        {{ locale === 'fr' ? 'Suite de l’entrée.' : 'Continued entry.' }}
        <a v-if="!readonly" :href="`#${actionId(node.row.domKey)}`" @click="emit('continuation', node.row, $event)">{{ rowLabel(node.row) }}: {{ locale === 'fr' ? 'Actions de l’entrée' : 'Entry actions' }}</a>
      </p>
      <SurveyEntryNodes :nodes="node.children" :locale="locale" :readonly="readonly" :section-level="sectionLevel" :entry-id="entryId" :action-id="actionId" :entry-legend="entryLegend" :row-label="rowLabel"
        @remove="(owner, event) => emit('remove', owner, event)" @continuation="(row, event) => emit('continuation', row, event)">
        <template #question="scope"><slot name="question" v-bind="scope" /></template>
      </SurveyEntryNodes>
      <div v-if="!readonly && node.action.kind === 'primary'" :id="actionId(node.row.domKey)" :data-entry-row="node.row.domKey" :data-entry-place="node.key"
        class="entry-actions" role="group" tabindex="-1" :aria-label="entryLegend(node)">
        <gcds-button type="button" button-role="secondary" size="small" @click="emit('remove', node.row.owner, $event)">{{ locale === 'fr' ? 'Retirer l’entrée' : 'Remove entry' }} {{ node.row.ordinal }}</gcds-button>
      </div>
    </gcds-fieldset>
    <slot v-else name="question" :node="node" />
  </template>
</template>

<style scoped>
.survey-section { margin-block: 1.5rem; }
.section-heading { font: var(--gcds-heading-h5-desktop); }
.survey-section .survey-section .section-heading { font: var(--gcds-heading-h6-desktop); }
.survey-section p { max-width: var(--gcds-text-character-limit); }
.survey-entry { display: block; min-inline-size: 0; margin-block: 1rem; }
.survey-entry:focus-within, .entry-actions:focus { outline: 3px solid #303fc5; outline-offset: 4px; }
.entry-continuation { max-inline-size: var(--gcds-text-character-limit); }
.entry-continuation a { display: inline-flex; align-items: center; min-block-size: 44px; max-inline-size: 100%; overflow-wrap: anywhere; }
.entry-actions { margin-block: .5rem; }
</style>

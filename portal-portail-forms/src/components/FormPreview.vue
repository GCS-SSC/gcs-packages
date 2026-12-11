<script setup lang="ts">
import SurveyAttachments from './SurveyAttachments.vue'
import SurveyRenderer from './SurveyRenderer.vue'
import { computed, nextTick, ref, useId, watch } from 'vue'
import { resolveAdvancedSurvey, validateAnswers } from '../index'
import type { AttachmentMetadata, SurveyAnswers, SurveyDefinition } from '../index'
import type { EditorErrorContext } from '../useLocalErrorIndex'
import { formsCopy } from '../forms-copy'

const props = defineProps<{ definition: SurveyDefinition; revisionNumber: number | null; language: 'en' | 'fr' }>()
const locale = computed(() => props.language)
const copy = computed(() => formsCopy[locale.value])
const answers = ref<SurveyAnswers>({})
const attempted = ref(false)
const heading = ref<HTMLElement | null>(null)
const success = ref<HTMLElement | null>(null)
const preview = ref<HTMLElement | null>(null)
const instance = useId()
const attachments = ref<AttachmentMetadata[]>([])
const route = computed(() => resolveAdvancedSurvey(props.definition, answers.value))
const pageIndex = ref(0)
const finished = ref(false)
const page = computed(() => route.value.pages[Math.min(pageIndex.value, route.value.pages.length - 1)])
const paged = computed(() => Boolean(props.definition.designer))
const lastPage = computed(() => page.value?.id === route.value.pages.at(-1)?.id)
const hasErrors = computed(() => attempted.value && Object.keys(validateAnswers(props.definition, answers.value))
  .some(id => !paged.value || page.value?.activeQuestionIds.includes(id)))
const t = (en: string, fr: string) => locale.value === 'en' ? en : fr

function errorContext(): EditorErrorContext {
  return {
    identity: {
      organizationId: 'admin-preview', personId: instance, bundleId: instance,
      revision: String(props.revisionNumber ?? 'draft'), formId: instance, access: 'edit', editable: true,
    },
    definition: props.definition, answers: answers.value, heading: heading.value,
  }
}

async function check() {
  attempted.value = true
  await nextTick()
  if (hasErrors.value) {
    const index = preview.value?.querySelector<HTMLElement>('.local-error-index h3')
    index?.focus()
    if (!index) heading.value?.focus()
  } else if (paged.value) {
    attempted.value = false
    if (!lastPage.value) pageIndex.value++
    else finished.value = true
    await nextTick()
    if (finished.value) success.value?.focus()
    else heading.value?.focus()
  } else success.value?.focus()
}

async function back() {
  if (finished.value) finished.value = false
  else pageIndex.value = Math.max(0, pageIndex.value - 1)
  attempted.value = false
  await nextTick()
  heading.value?.focus()
}
function clear() {
  pageIndex.value = 0
  finished.value = false
  answers.value = {}
  attempted.value = false
  attachments.value = []
}
async function restart() {
  clear()
  await nextTick()
  heading.value?.focus()
}
watch(() => props.definition, clear)
</script>

<template>
  <form ref="preview" novalidate class="form-preview" :lang="locale" @submit.prevent.stop="check">
    <h2 ref="heading" tabindex="-1">{{ definition.title[locale] }}</h2>
    <p>{{ revisionNumber === null ? copy.previewDraft : `${copy.previewVersion} ${revisionNumber}` }}</p>
    <p>{{ copy.previewHint }}</p>
    <template v-if="paged && !pageIndex && !finished">
      <p v-if="definition.designer?.intro">{{ definition.designer.intro[locale] }}</p>
      <h3 v-if="definition.designer?.privacy">{{ t('Privacy notice', 'Avis de confidentialité') }}</h3>
      <p v-if="definition.designer?.privacy">{{ definition.designer.privacy[locale] }}</p>
    </template>
    <SurveyRenderer v-if="!finished" v-model="answers" :definition="definition" :page-id="paged ? page?.id : undefined" :locale="locale" :show-errors="attempted" :error-context="errorContext" />
    <section v-else ref="success" tabindex="-1">
      <h3>{{ route.ending ? t('End of form', 'Fin du formulaire') : t('Preview confirmation', 'Confirmation de l’aperçu') }}</h3>
      <p>{{ route.ending?.[locale] ?? definition.designer?.confirmation?.[locale] ?? copy.previewSuccess }}</p>
    </section>
    <section v-if="definition.attachments?.enabled && !finished && (!paged || lastPage)" class="attachments" aria-labelledby="forms-preview-attachments-heading">
      <h3 id="forms-preview-attachments-heading">{{ copy.attachments }}</h3>
      <SurveyAttachments v-model="attachments" :locale="locale" :max-files="10" />
    </section>
    <div class="actions">
      <gcds-button v-if="paged && (pageIndex || finished)" type="button" button-role="secondary" @click="back">{{ t('Back', 'Retour') }}</gcds-button>
      <gcds-button v-if="!finished" type="submit">{{ !paged ? copy.checkAnswers : lastPage ? t('Finish preview', 'Terminer l’aperçu') : t('Next page', 'Page suivante') }}</gcds-button><gcds-button type="button" button-role="secondary" @click="restart">{{ copy.restart }}</gcds-button></div>
    <p v-if="attempted && !hasErrors" ref="success" role="status" tabindex="-1">{{ copy.previewSuccess }}</p>
  </form>
</template>

<style scoped>
h2 { font: var(--gcds-heading-h3-desktop); }
h3 { font: var(--gcds-heading-h5-desktop); }
p { max-inline-size: var(--gcds-text-character-limit, 65ch); }
.attachments { margin-block: 2rem; }
.actions { display: flex; flex-wrap: wrap; gap: 1rem; margin-block: 1rem; }
@media (width < 44em) { h2 { font: var(--gcds-heading-h3-mobile); } h3 { font: var(--gcds-heading-h5-mobile); } }
</style>

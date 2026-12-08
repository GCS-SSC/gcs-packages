<script setup lang="ts">
import { computed, nextTick, ref, useId } from 'vue'
import { uploadDefaults, uploadFileAllowed } from '../index'
import type { AttachmentMetadata, SurveyQuestion } from '../index'
const props = defineProps<{ modelValue: AttachmentMetadata[]; locale: 'en' | 'fr'; readonly?: boolean; financialEditor?: boolean; maxFiles?: number; field?: Extract<SurveyQuestion, { type: 'upload' }>; fieldLabel?: string; error?: string }>()
const emit = defineEmits<{ 'update:modelValue': [value: AttachmentMetadata[]] }>()
const maximum = computed(() => props.maxFiles ?? (props.field ? props.field.maxFiles ?? uploadDefaults.maxFiles : undefined))
const atLimit = computed(() => props.modelValue.length >= (maximum.value ?? Infinity))
const selectionRejected = ref(false)
const uploaderKey = ref(0)
const instanceId = useId()
const uploaderId = `${instanceId}-uploader`
const hostId = `${instanceId}-host`
const t = (en: string, fr: string) => props.locale === 'fr' ? fr : en
async function select(event: Event) {
  const target = event.target
  if (!(target instanceof HTMLElement) || !('files' in target) || !(target.files instanceof FileList)) return
  let next = props.modelValue.length + 1
  const candidates = Array.from(target.files).map(file => {
    while (props.modelValue.some(item => item.id === `attachment-${next}`)) next++
    return { id: `attachment-${next++}`, name: file.name, size: file.size, type: file.type }
  })
  const field = props.field
  const allowed = field ? candidates.filter(file => uploadFileAllowed(file, field)) : candidates
  const additions = allowed.slice(0, maximum.value === undefined ? undefined : Math.max(0, maximum.value - props.modelValue.length))
  selectionRejected.value = Boolean(field && candidates.length > additions.length)
  if (additions.length) emit('update:modelValue', [...props.modelValue, ...additions])
  uploaderKey.value++
  await focusUploader()
}
async function focusUploader() {
  await nextTick()
  const host = document.getElementById(hostId)
  if (atLimit.value) { document.getElementById(`${hostId}-limit`)?.focus(); return }
  await customElements.whenDefined('gcds-file-uploader')
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()))
  host?.shadowRoot?.querySelector('input')?.focus()
}
async function remove(id: string) {
  selectionRejected.value = false
  emit('update:modelValue', props.modelValue.filter(item => item.id !== id))
  await focusUploader()
}
</script>

<template>
  <div class="survey-attachments" :class="{ 'survey-attachments-field': field }">
    <p v-if="readonly && field"><strong>{{ fieldLabel ?? field.label[locale] }}</strong></p>
    <p v-if="field?.hint && !readonly">{{ field.hint[locale] }}</p>
    <gcds-file-uploader v-if="!readonly" :id="hostId" :key="uploaderKey" :uploader-id="uploaderId" :name="uploaderId"
      :hint="financialEditor
        ? t('Only the file name, size and media type are saved.', 'Seuls le nom, la taille et le type de média du fichier sont enregistrés.')
        : t('Simulated attachments. Only file names, sizes and types are saved in this browser. Files are not uploaded or retained. Do not select sensitive documents.', 'Pièces jointes simulées. Seuls les noms, tailles et types sont enregistrés dans ce navigateur. Les fichiers ne sont ni téléversés ni conservés. Ne sélectionnez aucun document sensible.')"
      :lang="locale" :label="fieldLabel ?? field?.label[locale] ?? t('Select files to simulate an attachment', 'Sélectionnez des fichiers pour simuler une pièce jointe')"
      :disabled="atLimit" :required="field?.required" :multiple="maximum !== 1" :accept="field?.accept?.join(',')"
      :error-message="error" validate-on="other" @gcdsInput="select" />
    <gcds-error-message v-if="selectionRejected && !readonly" :message-id="hostId + '-selection-error'" :lang="locale" role="status">
      {{ t('Some files were skipped because they exceed the allowed size or count, or their type is unavailable.', 'Certains fichiers ont été ignorés en raison de leur taille, de leur type ou du nombre maximal de fichiers.') }}
    </gcds-error-message>
    <p v-if="field && !readonly && !financialEditor">{{ t('Maximum files:', 'Nombre maximal de fichiers :') }} {{ maximum }} · {{ t('Maximum bytes per file:', 'Nombre maximal d’octets par fichier :') }} {{ (field.maxBytes ?? uploadDefaults.maxBytes).toLocaleString(locale + '-CA') }}<template v-if="field.accept?.length"> · {{ field.accept.join(', ') }}</template></p>
    <p v-if="atLimit && !readonly" :id="`${hostId}-limit`" role="status" tabindex="-1">{{ t('Attachment limit reached.', 'Limite de pièces jointes atteinte.') }}</p>
    <p v-if="!modelValue.length" :class="{ 'claim-small': financialEditor }">{{ financialEditor ? t('No attachment metadata recorded.', 'Aucune métadonnée de pièce jointe enregistrée.') : t('No documents attached.', 'Aucun document joint.') }}<template v-if="financialEditor"><br>{{ t('Metadata only. File contents are never uploaded.', 'Métadonnées seulement. Le contenu des fichiers n’est jamais téléversé.') }}</template></p>
    <ul v-else><li v-for="file in modelValue" :key="file.id"><span>{{ file.name }} · {{ file.size }} {{ t('bytes', 'octets') }}</span> <gcds-button v-if="!readonly" type="button" button-role="secondary" size="small" @click="remove(file.id)">{{ t('Remove', 'Retirer') }} {{ file.name }}</gcds-button></li></ul>
    <p v-if="financialEditor && modelValue.length" class="claim-small">{{ t('Metadata only. File contents are never uploaded.', 'Métadonnées seulement. Le contenu des fichiers n’est jamais téléversé.') }}</p>
  </div>
</template>

<style scoped>
.survey-attachments{border-top:1px solid #b8bfc5;margin-top:2rem;padding-top:1rem}.survey-attachments p{max-width:72ch}.survey-attachments label{display:block;font-weight:700;margin-bottom:.5rem}.survey-attachments input{font:inherit;max-width:100%}.survey-attachments input:focus-visible{outline:3px solid #0535d2;outline-offset:4px}.survey-attachments li{margin:.75rem 0;overflow-wrap:anywhere}.survey-attachments li span{margin-right:1rem}
.survey-attachments-field{margin:0;padding:0;border:0}
</style>

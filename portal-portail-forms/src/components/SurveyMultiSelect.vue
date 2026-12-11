<script setup lang="ts">
const props = defineProps<{
  fieldId: string
  label: string
  locale: 'en' | 'fr'
  options: readonly { value: string; label: { en: string; fr: string } }[]
  selected: string[]
  required: boolean
  hint?: string
  error?: string
}>()
const emit = defineEmits<{ change: [options: string[]] }>()
const t = (en: string, fr: string) => props.locale === 'fr' ? fr : en
function update(event: Event) {
  if (event.target instanceof HTMLSelectElement)
    emit('change', Array.from(event.target.selectedOptions, option => option.value))
}
</script>

<template>
  <div class="survey-multiselect">
    <label :for="fieldId">{{ label }} {{ required ? t('(required)', '(obligatoire)') : '' }}</label>
    <p :id="fieldId + '-instructions'">{{ hint }} {{ t('Select one or more options. On a desktop, hold Ctrl or Command to select separate options.', 'Sélectionnez une ou plusieurs options. Sur un ordinateur, maintenez Ctrl ou Commande pour sélectionner des options séparées.') }}</p>
    <gcds-error-message v-if="error" :id="fieldId + '-error'" :message-id="fieldId + '-error'" :lang="locale">{{ error }}</gcds-error-message>
    <select :id="fieldId" :name="fieldId" multiple :size="Math.min(Math.max(options.length, 2), 6)"
      :required="required" :aria-invalid="!!error"
      :aria-describedby="fieldId + '-instructions' + (error ? ' ' + fieldId + '-error' : '')" @change="update">
      <option v-for="item in options" :key="item.value" :value="item.value" :selected="selected.includes(item.value)">{{ item.label[locale] }}</option>
    </select>
  </div>
</template>

<style scoped>
label, select { display: block; }
label { font-weight: 700; }
p { margin-block: .25rem; max-width: var(--gcds-text-character-limit); }
select { max-width: 100%; width: min(100%, 28rem); font: inherit; border: 2px solid var(--gcds-color-grayscale-800); padding: .25rem; }
select:focus-visible { outline: 3px solid #303fc5; outline-offset: 4px; }
option { padding: .375rem; }
</style>

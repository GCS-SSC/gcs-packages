<script setup lang="ts">
import { computed } from 'vue'
import { addressCountryCodes, canadianSubdivisions, readStructuredAnswer, structuredPartError, structuredParts } from '../index'
import type { StructuredKind } from '../index'

const props = defineProps<{
  kind: StructuredKind
  fieldId: string
  label: string
  hint?: string
  locale: 'en' | 'fr'
  raw: string
  required: boolean
  readonly?: boolean
  error?: string
}>()
const emit = defineEmits<{ change: [value: string] }>()
const t = (en: string, fr: string) => props.locale === 'fr' ? fr : en
const answer = computed(() => readStructuredAnswer(props.kind, props.raw) ?? {})
const parts = computed(() => structuredParts[props.kind])
const populated = computed(() => Object.values(answer.value).some(value => value.trim()))
const canada = computed(() => answer.value.country?.trim().toUpperCase() === 'CA')
const countryOptions = computed(() => {
  const english = new Intl.DisplayNames(['en-CA'], { type: 'region' })
  const french = new Intl.DisplayNames(['fr-CA'], { type: 'region' })
  return addressCountryCodes.map(value => ({ value, en: english.of(value) ?? value, fr: french.of(value) ?? value }))
    .sort((a, b) => a[props.locale].localeCompare(b[props.locale], props.locale))
})
const languageOptions = [{ value: 'eng', en: 'English', fr: 'Anglais' }, { value: 'fra', en: 'French', fr: 'Français' }]
const yesNoOptions = [{ value: 'yes', en: 'Yes', fr: 'Oui' }, { value: 'no', en: 'No', fr: 'Non' }]
const partRequired = (part: { required: boolean }) => part.required && (props.required || populated.value)
function optionsFor(key: string) {
  if (key === 'country') return countryOptions.value
  if (key === 'language') return languageOptions
  if (key === 'primaryAccount') return yesNoOptions
  if (key === 'subdivision' && canada.value) return canadianSubdivisions.map(value => ({ value, en: value, fr: value }))
  return []
}
function valueFor(key: string) {
  const value = answer.value[key] ?? ''
  if (key === 'country' || key === 'subdivision' && canada.value) return value.trim().toUpperCase()
  return value
}
function display(key: string) {
  const value = valueFor(key)
  return optionsFor(key).find(option => option.value === value)?.[props.locale] ?? value
}
function update(key: string, event: Event) {
  const target = event.target
  if (!target || !('value' in target) || typeof target.value !== 'string') return
  const changed = { ...answer.value, [key]: target.value }
  if (!target.value) delete changed[key]
  emit('change', Object.keys(changed).length ? JSON.stringify(changed) : '')
}
function errorFor(part: { key: string; required: boolean }) {
  if (!props.error) return ''
  const raw = valueFor(part.key)
  if (partRequired(part) && !raw.trim()) return t('Complete this field.', 'Remplissez ce champ.')
  const error = structuredPartError(props.kind, part.key, raw)
  if (error === 'email') return t('Enter an email address such as name@example.com.', 'Saisissez une adresse courriel comme nom@example.com.')
  if (error || part.key === 'subdivision' && canada.value && raw && !canadianSubdivisions.includes(raw))
    return t('Check the value entered.', 'Vérifiez la valeur saisie.')
  return ''
}
</script>

<template>
  <fieldset class="survey-structured" :aria-describedby="error ? fieldId + '-problem' : undefined">
    <legend>{{ label }} {{ required && !readonly ? t('(required)', '(obligatoire)') : '' }}</legend>
    <p v-if="hint">{{ hint }}</p>
    <gcds-error-message v-if="error && !readonly" :id="fieldId + '-problem'" :message-id="fieldId + '-problem'" :lang="locale">{{ error }}</gcds-error-message>
    <dl v-if="readonly">
      <template v-for="part in parts" :key="part.key">
        <template v-if="valueFor(part.key)"><dt>{{ part[locale] }}</dt><dd>{{ display(part.key) }}</dd></template>
      </template>
      <dd v-if="!populated">{{ t('Not answered', 'Sans réponse') }}</dd>
    </dl>
    <template v-else>
      <template v-for="part in parts" :key="part.key">
        <gcds-select v-if="optionsFor(part.key).length" :select-id="fieldId + '-' + part.key" :name="fieldId + '-' + part.key"
          :label="part[locale]" :lang="locale" :value="valueFor(part.key)" :required="partRequired(part)"
          :error-message="errorFor(part)" validate-on="other" @gcdsChange="update(part.key, $event)">
          <option value="">{{ t('Choose an option', 'Choisissez une option') }}</option>
          <option v-for="option in optionsFor(part.key)" :key="option.value" :value="option.value">{{ option[locale] }}</option>
        </gcds-select>
        <gcds-input v-else :input-id="fieldId + '-' + part.key" :name="fieldId + '-' + part.key" :label="part[locale]"
          :type="part.key === 'email' ? 'email' : part.key === 'mainPhone' || part.key === 'businessPhone' ? 'tel' : 'text'"
          :lang="locale" :value="valueFor(part.key)" :required="partRequired(part)" :maxlength="255"
          :error-message="errorFor(part)" validate-on="other" @gcdsInput="update(part.key, $event)" />
      </template>
    </template>
  </fieldset>
</template>

<style scoped>
.survey-structured { margin: 0; padding: 1rem; border: 1px solid #b8bfc5; min-inline-size: 0; }
legend { font: var(--gcds-heading-h6-desktop); }
gcds-input, gcds-select { display: block; margin-block: .75rem; }
dd { margin-inline-start: 0; margin-block-end: .5rem; overflow-wrap: anywhere; }
</style>

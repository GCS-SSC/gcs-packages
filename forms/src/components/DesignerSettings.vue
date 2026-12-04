<script setup lang="ts">
import SurveyDateInput from './SurveyDateInput.vue'
import { computed, toRaw } from 'vue'
import type { SurveyDefinition } from '../index'

const props = defineProps<{ definition: SurveyDefinition; locale: 'en' | 'fr'; audienceOptions?: Partial<Record<AudienceList, Option[]>> }>()
const emit = defineEmits<{ 'update:definition': [SurveyDefinition] }>()
type Settings = NonNullable<SurveyDefinition['designer']>
type Audience = NonNullable<Settings['audience']>
type AudienceList = Exclude<keyof Audience, 'agreementStatus'>
type Message = 'intro' | 'privacy' | 'confirmation'
const messages = ['intro', 'privacy', 'confirmation'] as const
const languages = ['en', 'fr'] as const
const t = (en: string, fr: string) => props.locale === 'en' ? en : fr
const bilingual = (id: string, en: string, fr: string) => ({ id, name: { en, fr } })
type Option = ReturnType<typeof bilingual>
type Criterion = { key: AudienceList; label: string; options: Option[] }
const optionsFor = (key: AudienceList) => props.audienceOptions?.[key] ?? []
const criteria = computed(() => ([
  { key: 'organizationIds', label: t('Organizations', 'Organisations'), options: optionsFor('organizationIds') },
  { key: 'organizationTypeIds', label: t('Organization types', 'Types d’organisation'), options: optionsFor('organizationTypeIds') },
  { key: 'programIds', label: t('Programs', 'Programmes'), options: optionsFor('programIds') },
  { key: 'streamIds', label: t('Streams', 'Volets'), options: optionsFor('streamIds') },
  { key: 'agreementOrganizationIds', label: t('Agreement counterpart organizations', 'Organisations partenaires aux ententes'), options: optionsFor('agreementOrganizationIds') },
  { key: 'agreementOrganizationTypeIds', label: t('Agreement counterpart types', 'Types de partenaires aux ententes'), options: optionsFor('agreementOrganizationTypeIds') },
] satisfies Criterion[]).map(entry => ({
  ...entry,
  options: [...entry.options, ...(props.definition.designer?.audience?.[entry.key]?.filter(id => !entry.options.some(option => option.id === id))
    .map(id => bilingual(id, id, id)) ?? [])],
})))

function value(event: Event) {
  const target = event.target
  return target && 'value' in target && typeof target.value === 'string' ? target.value : ''
}
function update(change: (settings: Settings) => void) {
  const definition = structuredClone(toRaw(props.definition))
  definition.designer ??= {}
  change(definition.designer)
  emit('update:definition', definition)
}
function setMessage(key: Message, lang: 'en' | 'fr', next: string) {
  update(settings => {
    const message = { en: settings[key]?.en ?? '', fr: settings[key]?.fr ?? '', [lang]: next }
    if (message.en || message.fr) settings[key] = message
    else delete settings[key]
  })
}
function setDate(key: 'opensOn' | 'closesOn', next: string) {
  update(settings => { if (next) settings[key] = next; else delete settings[key] })
}
function setStatus(next: string) {
  update(settings => {
    settings.audience ??= {}
    if (next === 'active' || next === 'inactive' || next === 'none') settings.audience.agreementStatus = next
    else delete settings.audience.agreementStatus
  })
}
function updateAudience(key: AudienceList, event: Event) {
  if (!(event instanceof CustomEvent) || !Array.isArray(event.detail)) return
  const values: unknown[] = event.detail
  const ids = criteria.value.find(item => item.key === key)?.options
    .filter(option => values.includes(option.id)).map(option => option.id) ?? []
  update(settings => {
    settings.audience ??= {}
    settings.audience[key] = ids
  })
}
function messageLabel(key: Message) {
  if (key === 'intro') return t('Introduction', 'Introduction')
  if (key === 'privacy') return t('Privacy notice', 'Avis de confidentialité')
  return t('Confirmation message', 'Message de confirmation')
}
</script>

<template>
  <details class="design-options">
    <summary>{{ t('Respondent messages and availability', 'Messages et disponibilité du formulaire') }}</summary>
    <template v-for="message in messages" :key="message">
      <gcds-textarea v-for="language in languages" :key="language" :textarea-id="'designer-' + message + '-' + language" :label="messageLabel(message) + ' (' + language.toUpperCase() + ')'" :lang="locale" :value="definition.designer?.[message]?.[language] ?? ''" rows="2" maxlength="1500" validate-on="other" @gcdsInput="setMessage(message, language, value($event))" />
    </template>
    <gcds-select select-id="designer-save-resume" :label="t('Allow save and resume', 'Permettre l’enregistrement et la reprise')" :lang="locale" :value="definition.designer?.saveAndResume ? 'yes' : 'no'" validate-on="other" @gcdsChange="update(settings => { settings.saveAndResume = value($event) === 'yes' })">
      <option value="no">{{ t('No', 'Non') }}</option><option value="yes">{{ t('Yes', 'Oui') }}</option>
    </gcds-select>
    <SurveyDateInput name="designer-opens" :label="t('Opens on (UTC)', 'Ouverture (UTC)')" :locale="locale" :value="definition.designer?.opensOn ?? ''" :required="false" @change="setDate('opensOn', $event)" />
    <SurveyDateInput name="designer-closes" :label="t('Closes on (UTC)', 'Fermeture (UTC)')" :locale="locale" :value="definition.designer?.closesOn ?? ''" :required="false" @change="setDate('closesOn', $event)" />
  </details>
  <details class="design-options">
    <summary>{{ t('Audience and agreement rules', 'Règles de public et d’entente') }}</summary>
    <p>{{ t('An empty list allows any value. When you select options in several lists, the organization must match each list.', 'Une liste vide accepte toute valeur. Si vous choisissez des options dans plusieurs listes, l’organisation doit correspondre à chaque liste.') }}</p>
    <gcds-select select-id="designer-agreement-status" :label="t('Matching agreement status', 'État de l’entente correspondante')" :lang="locale" :value="definition.designer?.audience?.agreementStatus ?? ''" validate-on="other" @gcdsChange="setStatus(value($event))">
      <option value="">{{ t('Any', 'Tous') }}</option>
      <option value="active">{{ t('Active', 'Active') }}</option>
      <option value="inactive">{{ t('Inactive', 'Inactive') }}</option>
      <option value="none">{{ t('No matching agreement', 'Aucune entente correspondante') }}</option>
    </gcds-select>
    <template v-for="{ key, label, options } in criteria" :key="key">
      <gcds-checkboxes v-if="options.length" :name="'designer-' + key" :legend="label" :lang="locale"
        :options="JSON.stringify(options.map(option => ({ id: key + '-' + option.id, value: option.id, label: option.name[locale] })))"
        :value.prop="definition.designer?.audience?.[key] ?? []" validate-on="other" @gcdsChange="updateAudience(key, $event)" />
    </template>
    <slot name="audience-actions" />
  </details>
</template>

<style scoped>
.design-options { margin-block: 1rem; }
summary { cursor: pointer; padding-block: .5rem; font-weight: 600; }
gcds-checkboxes { display: block; margin-block: .75rem; }
</style>

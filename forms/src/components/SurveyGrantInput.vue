<script setup lang="ts">
import SurveyCurrencyInput from './SurveyCurrencyInput.vue'
import SurveyDateInput from './SurveyDateInput.vue'
import type { GrantInput } from '../index'
defineProps<{ input: GrantInput; label: string; name: string; locale: 'en' | 'fr'; readonly?: boolean; error?: string; currency?: string }>()
const emit = defineEmits<{ change: [value: string] }>()
function update(event: Event) {
  const target = event.target
  if (target && 'value' in target && typeof target.value === 'string') emit('change', target.value)
}
</script>

<template>
  <dl v-if="readonly || input.readonly">
    <dt>{{ label }}</dt>
    <dd>{{ input.options?.find(option => option.value === input.value)?.label ?? (input.value || '—') }}</dd>
  </dl>
  <SurveyDateInput v-else-if="input.type === 'date'" :locale="locale" :name="name" :label="label" :value="input.value" :required="input.required" :error="error" @change="emit('change', $event)" />
  <gcds-select v-else-if="input.type === 'select'" validate-on="other" :lang="locale" :select-id="name" :name="name" :label="label" :value="input.value" :required="input.required" :error-message="error" @gcdsChange="update">
    <option value="">{{ locale === 'fr' ? 'Choisissez une option' : 'Choose an option' }}</option>
    <option v-for="option in input.options" :key="option.value" :value="option.value">{{ option.label }}</option>
  </gcds-select>
  <gcds-textarea v-else-if="input.type === 'textarea'" validate-on="other" :lang="locale" :textarea-id="name" :name="name" :label="label" :value="input.value" :maxlength="input.maxLength" :required="input.required" :error-message="error" @gcdsInput="update" />
  <SurveyCurrencyInput v-else-if="input.type === 'money'" :field-id="name" :locale="locale" :label="label" :currency="currency" :value="input.value" :required="input.required" :error="error" :maxlength="30" @change="emit('change', $event)" />
  <gcds-input v-else validate-on="other" :lang="locale" :input-id="name" :name="name" :label="label" :value="input.value" :maxlength="input.maxLength ?? (input.type === 'percentage' ? 6 : undefined)" :inputmode="input.type === 'text' ? undefined : 'decimal'" :required="input.required" :error-message="error" @gcdsInput="update" />
</template>

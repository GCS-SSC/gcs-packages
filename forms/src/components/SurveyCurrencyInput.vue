<script setup lang="ts">
import { computed, ref } from 'vue'
import { canonicalCurrencyInput, currencyInputError, displayCurrencyInput, invalidCurrencyInput } from '../money'

const props = defineProps<{
  fieldId: string
  label: string
  locale: 'en' | 'fr'
  value: string
  required: boolean
  hint?: string
  error?: string
  currency?: string
  maxlength?: number
}>()
const emit = defineEmits<{ change: [value: string] }>()
const typing = ref<string | null>(null)
const display = computed(() => typing.value ?? displayCurrencyInput(props.value, props.locale, props.currency))
const inlineError = computed(() => props.error || (typing.value === null && invalidCurrencyInput(props.value)
  ? currencyInputError(props.locale, props.currency)
  : ''))

function update(event: Event) {
  const target = event.target
  if (!target || !('value' in target) || typeof target.value !== 'string') return
  typing.value = target.value
  emit('change', canonicalCurrencyInput(target.value, props.locale, props.currency))
}

function formatOnBlur(event: FocusEvent) {
  typing.value = null
  const input = event.composedPath()[0]
  if (input instanceof HTMLInputElement) input.value = display.value
}
</script>

<template>
  <gcds-input :input-id="fieldId" :name="fieldId" :label="label" :lang="locale" :value="display" :required="required" :maxlength="maxlength" :hint="hint" :error-message="inlineError" inputmode="decimal" validate-on="other" @gcdsInput="update" @blur="formatOnBlur" />
</template>

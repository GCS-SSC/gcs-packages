<script setup lang="ts">
import { useTemplateRef } from 'vue'
defineProps<{ name: string; label: string; locale: 'en' | 'fr'; value: string; required: boolean; hint?: string; error?: string }>()
const emit = defineEmits<{ change: [value: string] }>()
const control = useTemplateRef('control')

function update() {
  const input = control.value
  if (input && 'value' in input && typeof input.value === 'string') {
    emit('change', input.value === '--' ? '' : input.value)
  }
}
</script>

<template>
  <gcds-date-input ref="control" format="full" validate-on="other" :lang="locale" :name="name" :legend="label" :hint="hint" :value="value" :required="required" :error-message="error" @input="update" @change="update" />
</template>

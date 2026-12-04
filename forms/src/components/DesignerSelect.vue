<script setup lang="ts">
defineProps<{
  id: string
  label: string
  locale: 'en' | 'fr'
  value: string
  options: { value: string; label: string }[]
}>()
const emit = defineEmits<{ change: [value: string] }>()
function changed(event: Event) {
  const target = event.target
  if (target && 'value' in target && typeof target.value === 'string') emit('change', target.value)
}
</script>

<template>
  <gcds-select :select-id="id" :name="id" :label="label" :lang="locale" :value="value" validate-on="other" @gcdsChange="changed">
    <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
  </gcds-select>
</template>

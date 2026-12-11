<script setup lang="ts">
defineEmits<{ activate: [] }>()
</script>

<template>
  <button class="text-action" type="button" @click="$emit('activate')"><slot /></button>
</template>

<style scoped>
.text-action {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--gcds-link-default, #1f497a);
  font: inherit;
  font-weight: 700;
  text-align: start;
  text-decoration: underline;
  text-underline-offset: .12em;
  cursor: pointer;
}
.text-action:hover { color: var(--gcds-link-hover, #0535d2); }
</style>

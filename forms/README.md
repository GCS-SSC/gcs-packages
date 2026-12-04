# GCS form builder and renderer

`@gcs-ssc-portal-portail/forms` is a browser-safe Vue 3 package for building, previewing, rendering, and validating bilingual schema-v6 forms. It includes conditional rules and branching, repeat groups, structured fields, attachment metadata, and Claim and Forecast controls. The host application owns form IDs, persistence, permissions, publication, and submitted snapshots.

## Install in another app

Run `bun pm pack` in this directory and install the resulting archive in a Vue app. The package ships TypeScript and Vue single-file component source. Use a bundler with Vue SFC support, such as Vite or Nuxt, with peer versions from [package.json](package.json). Configure Vue's template compiler with `isCustomElement: tag => tag.startsWith('gcds-')`.

Load the GCDS stylesheet and register the form elements from a client entry or client-only plugin.

```ts
import '@gcds-core/components/dist/gcds/gcds.css'
import { registerFormElements } from '@gcs-ssc-portal-portail/forms/register'

registerFormElements()
```

## Embed the components

```vue
<script setup lang="ts">
import { ref, shallowRef } from 'vue'
import { createFormDefinition } from '@gcs-ssc-portal-portail/forms'
import type { SurveyAnswers } from '@gcs-ssc-portal-portail/forms'
import { FormEditor, SurveyRenderer } from '@gcs-ssc-portal-portail/forms/components'

const definition = shallowRef(createFormDefinition())
const nextSequence = ref(2)
const answers = ref<SurveyAnswers>({})
</script>

<template>
  <FormEditor v-model:definition="definition" v-model:next-question-sequence="nextSequence" locale="en" />
  <SurveyRenderer v-model="answers" :definition="definition" locale="en" />
</template>
```

- Mount one `FormEditor` per document. Pass validation issues to its `issues` prop and use its `save`, `preview`, or `publish` events to connect host actions. A `financial` configuration enables Claim and Forecast fields. The `settings` slot can embed `DesignerSettings` with host-supplied audience options.
- Use `FormPreview` for guided author testing or `SurveyRenderer` for respondent entry and read-only answers. Pass `page-id` for one resolved page and `readonly` for submitted answers.
- Import `validateDefinition`, `validateSurveyAnswers`, `importDefinitionJson`, and `exportDefinitionJson` from the package root, including in Bun or bundler-backed server code. JSON transfers definitions. Import distinguishes unreadable or oversized JSON from structurally invalid definitions. The host owns file selection and downloads.

## Schema and provenance

The authoring API supports the existing builder field catalogue. The renderer also handles previously supported configured tables, budgets, and activities. Amount validation preserves exact cents, localized draft text, and explicit zero. Financial period arrays follow the definition's monthly or quarterly cadence. File selection retains metadata.

The [vendored runtime](src/vendor) comes from `@stakeholder/survey` 1.0.0 at upstream commit `7021ab6d192539b0dabc5dd4f9a72f24039823c3`. The [MIT license](src/vendor/LICENSE) and [capture hashes](src/source-provenance.json) travel with the package. The package has no sibling checkout dependency.

Entry layout follows resolved order without changing the caller's raw answers. The source-row layout retains existing rows independently of the resolver's configured cap. Error presentation consumes values and leaves DOM ownership to the mounted adapter. Preview feedback keeps the first authoritative issue, and financial totals require valid values for every displayed amount, including explicit zero. Currency rendering accepts previously saved decimal-comma drafts.

# Form definitions and validation

`@gcs-ssc-portal-portail/forms` provides browser-safe TypeScript for bilingual schema-v6 forms. Zod is the only dependency. A host can create and edit definitions, resolve pages, validate answers and transfer definitions as JSON. The host owns rendering, interface translations, file selection, permissions, persistence, publication and immutable snapshots.

## Use the package

Run `bun pm pack` in this directory and install the archive in a project that can load TypeScript source. The [manifest](package.json) defines the public entry points.

```ts
import { createFormDefinition, exportDefinitionJson, importDefinitionJson } from '@gcs-ssc-portal-portail/forms'
import { parseMoney } from '@gcs-ssc-portal-portail/forms/money'

const result = exportDefinitionJson(createFormDefinition())
if (result.kind === 'exported') {
  const imported = importDefinitionJson(result.json)
  console.log(imported.kind)
}

const amount = parseMoney('0.00')
```

- Use `validateDefinition` for the working definition and `validateSurveyAnswers` for respondent answers. The runtime supports branching, repeat groups, structured answers and attachment metadata.
- JSON import distinguishes unreadable or oversized files from structurally invalid definitions. Export validates the definition before serialization.
- `addFormField` includes email, number, tables, activities, budgets and calculated text. Table columns accept text, number and date. `defaultGrantConfig` creates editable activity or budget settings. Required activity choices need corresponding options. A budget needs a fiscal year and a cost item linked to a category.
- The Calculated text contract requires a bilingual `template`, for example `{ en: "Region: {{region}}", fr: "Région : {{region}}" }`. Each language allows up to 500 characters. Use the same set of 1–20 distinct `{{questionId}}` references in both languages and list each ID once in `sourceIds`. Pass the form language to `computedValue` to render choice labels while preserving option IDs in answers. The sources must be earlier, accessible answers accepted by `computedSourceAllowed`. With no eligible source, the new field needs configuration before save. Respondents cannot supply a calculated answer.
- Claim and Forecast are configurable fields. Amounts preserve exact cents and distinguish blank, invalid and explicit zero. Forecast period counts follow the configured monthly or quarterly cadence.

## Provenance

The [vendored runtime](src/vendor) comes from `@stakeholder/survey` 1.0.0 at upstream commit `7021ab6d192539b0dabc5dd4f9a72f24039823c3`. The [MIT license](src/vendor/LICENSE) and [capture hashes](src/source-provenance.json) travel with the package. The hashes describe the original capture. The budget calculations from `vendor/grant-fields.ts` now live in [grant-totals.ts](src/vendor/grant-totals.ts). No sibling checkout is required.

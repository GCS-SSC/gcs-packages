import {
  defineCustomElementGcdsButton, defineCustomElementGcdsCheckboxes, defineCustomElementGcdsDateInput,
  defineCustomElementGcdsErrorMessage, defineCustomElementGcdsErrorSummary, defineCustomElementGcdsFieldset,
  defineCustomElementGcdsFileUploader, defineCustomElementGcdsInput, defineCustomElementGcdsNotice,
  defineCustomElementGcdsRadios, defineCustomElementGcdsSelect, defineCustomElementGcdsTextarea,
} from '@gcds-core/components/dist/components/index.js'

export function registerFormElements() {
  for (const register of [
    defineCustomElementGcdsButton, defineCustomElementGcdsCheckboxes, defineCustomElementGcdsDateInput,
    defineCustomElementGcdsErrorMessage, defineCustomElementGcdsErrorSummary, defineCustomElementGcdsFieldset,
    defineCustomElementGcdsFileUploader, defineCustomElementGcdsInput, defineCustomElementGcdsNotice,
    defineCustomElementGcdsRadios, defineCustomElementGcdsSelect, defineCustomElementGcdsTextarea,
  ]) register()
}

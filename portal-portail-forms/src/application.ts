import { fieldKinds } from './builder'
import { grantConfigurationReady } from './vendor/grants'
import { questionSchema } from './vendor/model'

export function yesNoOptions() {
  return [
    { value: 'yes', label: { en: 'Yes', fr: 'Oui' } },
    { value: 'no', label: { en: 'No', fr: 'Non' } },
  ]
}

const applicationTypes = new Set<string>(fieldKinds.filter(type => type !== 'claim' && type !== 'forecast'))

export const workingApplicationQuestionSchema = questionSchema.refine(question =>
  applicationTypes.has(question.type) && !(question.type === 'select' && question.dependsOn),
'Unsupported application field').refine(question =>
  question.type !== 'activities' && question.type !== 'budget' || grantConfigurationReady(question),
'Incomplete grant configuration')

export const applicationQuestionSchema = workingApplicationQuestionSchema.refine(question => {
  switch (question.type) {
    case 'text':
    case 'textarea':
      return question.wordLimit !== undefined
    case 'select':
    case 'checkboxes':
    case 'multiselect':
      return question.options.length >= 2 && (['en', 'fr'] as const).every(locale =>
        new Set(question.options.map(option => option.label[locale].normalize().toLocaleLowerCase(locale))).size === question.options.length)
    case 'upload':
      return Boolean(question.accept?.length)
    default:
      return true
  }
}, 'Invalid application question settings')

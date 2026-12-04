import type { SurveyDefinition } from './model.js'
import type { SurveyAnswers } from './answers.js'
import { resolveAdvancedSurvey } from './advanced.js'
import type { ResolvedAdvancedPage } from './advanced.js'
export type SurveyResolvedPage = ResolvedAdvancedPage
/** Deterministic forward-only route shared by the renderer and submission boundary. */
export const resolveSurvey = (definition: SurveyDefinition, answers: SurveyAnswers) => resolveAdvancedSurvey(definition, answers)
export const pruneAnswers = (definition: SurveyDefinition, answers: SurveyAnswers): SurveyAnswers =>
  resolveSurvey(definition, answers).answers

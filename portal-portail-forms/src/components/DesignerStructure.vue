<script setup lang="ts">
import { computed, ref, toRaw } from 'vue'
import { designerContainers, designerLayout } from '../designer-layout'
import { designerSurveySchema } from '../index'
import type { AdvancedGroup, SurveyCondition, SurveyDefinition, SurveyDestination, SurveyPage } from '../index'
import DesignerCondition from './DesignerCondition.vue'
import DesignerSelect from './DesignerSelect.vue'

const props = defineProps<{ definition: SurveyDefinition; locale: 'en' | 'fr' }>()
const emit = defineEmits<{ 'update:definition': [definition: SurveyDefinition] }>()
const pageId = ref('')
const groupId = ref('')
const questionId = ref('')
const destinationId = ref('')
const blocked = ref(false)
const words = (en: string, fr: string) => props.locale === 'fr' ? fr : en
const page = computed(() => props.definition.pages.find(item => item.id === pageId.value) ?? props.definition.pages[0])
const containers = computed(() => designerContainers(props.definition))
const layout = computed(() => designerLayout(props.definition))
const pageContainers = computed(() => containers.value.filter(item => item.pageId === page.value?.id && item.id !== page.value.id))
const group = computed(() => findGroup(page.value?.groups ?? [], groupId.value))
const selectedQuestion = computed(() => props.definition.questions.find(item => item.id === questionId.value))
const currentContainer = computed(() => containers.value.find(item => item.questionIds.includes(questionId.value)))
const groupTitle = computed(() => group.value?.repeatFor
  ? words('Repeat set', 'Ensemble répétitif')
  : page.value?.groups.some(item => item.id === group.value?.id)
    ? words('Section', 'Section')
    : words('Subsection', 'Sous-section'))
const destinations = computed(() => [
  { value: '', label: words('Continue in order', 'Continuer dans l’ordre') },
  ...props.definition.pages.slice(props.definition.pages.findIndex(item => item.id === page.value?.id) + 1)
    .map(item => ({ value: item.id, label: item.title[props.locale] })),
  { value: '@review', label: words('Go to review', 'Passer à la vérification') },
  { value: '@exit', label: words('End with a message', 'Terminer avec un message') },
])

function findGroup(groups: AdvancedGroup[], id: string): AdvancedGroup | undefined {
  for (const item of groups) {
    if (item.id === id) return item
    const nested = findGroup(item.groups, id)
    if (nested) return nested
  }
}
function groupList(groups: AdvancedGroup[], id: string): AdvancedGroup[] | undefined {
  if (groups.some(item => item.id === id)) return groups
  for (const item of groups) {
    const list = groupList(item.groups, id)
    if (list) return list
  }
}
function uniqueId(definition: SurveyDefinition, prefix: string) {
  const used = new Set([...designerContainers(definition).map(item => item.id), ...definition.questions.map(item => item.id)])
  let index = 1
  while (used.has(`${prefix}_${index}`)) index++
  return `${prefix}_${index}`
}
function update(mutate: (definition: SurveyDefinition) => void, structural = false) {
  const definition = structuredClone(toRaw(props.definition))
  definition.designer ??= {}
  mutate(definition)
  if (structural && designerSurveySchema.safeParse(props.definition).success && !designerSurveySchema.safeParse(definition).success) {
    blocked.value = true
    return false
  }
  blocked.value = false
  emit('update:definition', definition)
  return true
}
function updatePage(mutate: (item: SurveyPage) => void, structural = false) {
  return update(definition => {
    const item = definition.pages.find(item => item.id === page.value?.id)
    if (item) mutate(item)
  }, structural)
}
function selectPage(id: string) {
  pageId.value = id
  groupId.value = ''
  blocked.value = false
}
function addPage() {
  if (props.definition.pages.length >= 30) return
  const id = uniqueId(props.definition, 'page')
  const index = props.definition.pages.length + 1
  if (update(definition => definition.pages.push({ id, title: { en: `Page ${index}`, fr: `Page ${index}` }, questionIds: [], groups: [], branches: [] })))
    selectPage(id)
}
function reorder<T>(items: T[], index: number, offset: number) {
  const current = items[index]
  const adjacent = items[index + offset]
  if (current !== undefined && adjacent !== undefined) {
    items[index] = adjacent
    items[index + offset] = current
  }
}
function movePage(offset: number) {
  update(definition => reorder(definition.pages, definition.pages.findIndex(item => item.id === page.value?.id), offset), true)
}
function removePage() {
  const selected = page.value
  if (!selected || selected.questionIds.length || selected.groups.length || props.definition.pages.length <= 1) return
  if (update(definition => { definition.pages = definition.pages.filter(item => item.id !== selected.id) }, true)) selectPage('')
}
function addGroup(nested: boolean) {
  const id = uniqueId(props.definition, 'section')
  if (updatePage(item => {
    const parent = nested ? item.groups.find(section => section.id === groupId.value && !section.repeatFor) : undefined
    const list = parent?.groups ?? item.groups
    if (list.length < 20) list.push({
      id,
      title: nested ? { en: 'New subsection', fr: 'Nouvelle sous-section' } : { en: 'New section', fr: 'Nouvelle section' },
      questionIds: [], groups: [],
    })
  })) groupId.value = id
}
function moveGroup(offset: number) {
  updatePage(item => {
    const list = groupList(item.groups, groupId.value)
    if (list) reorder(list, list.findIndex(entry => entry.id === groupId.value), offset)
  }, true)
}
function removeGroup() {
  const current = group.value
  if (!current || current.repeatFor || current.groups.length || current.questionIds.length) return
  if (updatePage(item => {
    const list = groupList(item.groups, current.id)
    if (list) list.splice(list.findIndex(entry => entry.id === current.id), 1)
  }, true)) groupId.value = ''
}
function title(language: 'en' | 'fr', value: string, target: 'page' | 'group') {
  updatePage(item => {
    const node = target === 'group' ? findGroup(item.groups, groupId.value) : item
    if (node) node.title[language] = value
  })
}
function typeValue(event: Event) {
  const target = event.target
  return target && 'value' in target && typeof target.value === 'string' ? target.value : ''
}
function plainCondition(condition: SurveyCondition): SurveyCondition {
  return { match: condition.match, conditions: condition.conditions.map(item => 'conditions' in item ? plainCondition(item) : { ...item }) }
}
function setGroupVisibility(next: SurveyCondition | undefined) {
  updatePage(item => {
    const selected = findGroup(item.groups, groupId.value)
    if (!selected) return
    if (next) selected.visibleWhen = plainCondition(next)
    else delete selected.visibleWhen
  })
}
function pickQuestion(id: string) {
  questionId.value = id
  destinationId.value = ''
  blocked.value = false
}
const placementOptions = computed(() => {
  const question = selectedQuestion.value
  if (!question) return []
  return containers.value
    .filter(item => item.id !== currentContainer.value?.id && (!item.repeating || !['claim', 'forecast', 'repeat'].includes(question.type)))
    .map(item => ({ value: item.id, label: item.title[props.locale] }))
})
function moveQuestion() {
  const id = questionId.value
  if (!placementOptions.value.some(item => item.value === destinationId.value)) return
  if (currentContainer.value?.repeating && currentContainer.value.questionIds.length === 1) {
    blocked.value = true
    return
  }
  const didMove = update(definition => {
    const choices = designerContainers(definition)
    const before = choices.find(item => item.questionIds.includes(id))
    const after = choices.find(item => item.id === destinationId.value)
    if (!before || !after) return
    before.questionIds.splice(before.questionIds.indexOf(id), 1)
    after.questionIds.push(id)
    if (selectedQuestion.value?.type === 'repeat' && before.pageId !== after.pageId) {
      const oldPage = definition.pages.find(item => item.id === before.pageId)
      const newPage = definition.pages.find(item => item.id === after.pageId)
      const groupIndex = oldPage?.groups.findIndex(item => item.repeatFor === id) ?? -1
      const moved = groupIndex >= 0 ? oldPage?.groups.splice(groupIndex, 1)[0] : undefined
      if (moved) newPage?.groups.push(moved)
    }
  }, true)
  if (didMove) destinationId.value = ''
}
const branchSources = computed(() => page.value ? layout.value.sources(page.value.id, true) : [])
function addBranch() {
  const source = branchSources.value[0]
  if (!source) return
  updatePage(item => {
    if (item.branches.length < 20) item.branches.push({
      when: { match: 'all', conditions: [{ questionId: source.id, operator: 'answered' }] },
      destination: { kind: 'end' },
    })
  })
}
function setBranchCondition(index: number, next: SurveyCondition | undefined) {
  if (next) updatePage(item => {
    const branch = item.branches[index]
    if (branch) branch.when = plainCondition(next)
  })
}
function destinationValue(destination: SurveyDestination | undefined) {
  if (!destination) return ''
  if (destination.kind === 'page') return destination.pageId
  return destination.message ? '@exit' : '@review'
}
function setDestination(value: string, index?: number) {
  const destination: SurveyDestination | undefined = !value ? undefined
    : value === '@review' ? { kind: 'end' }
      : value === '@exit' ? { kind: 'end', message: { en: 'This form ends here.', fr: 'Ce formulaire se termine ici.' } }
        : { kind: 'page', pageId: value }
  updatePage(item => {
    if (index === undefined) {
      if (destination) item.next = destination
      else delete item.next
    } else {
      const branch = item.branches[index]
      if (branch && destination) branch.destination = destination
    }
  })
}
function editExitMessage(language: 'en' | 'fr', value: string, index?: number) {
  updatePage(item => {
    const destination = index === undefined ? item.next : item.branches[index]?.destination
    if (destination?.kind === 'end' && destination.message) destination.message[language] = value
  })
}
</script>

<template>
  <section class="structure" aria-labelledby="designer-structure">
    <h4 id="designer-structure">{{ words('Form layout and flow', 'Structure et cheminement du formulaire') }}</h4>
    <p v-if="blocked" role="status">{{ words('This change would break question placement or a rule reference.', 'Ce changement rendrait invalide le placement d’une question ou une référence dans une règle.') }}</p>
    <DesignerSelect id="designer-page" :locale="locale" :label="words('Page', 'Page')" :value="page?.id ?? ''"
      :options="definition.pages.map(item => ({ value: item.id, label: item.title[locale] }))" @change="selectPage" />
    <div class="actions">
      <gcds-button type="button" button-role="secondary" :lang="locale" :disabled="definition.pages.length >= 30" @click="addPage">{{ words('Add page', 'Ajouter une page') }}</gcds-button>
      <gcds-button type="button" button-role="secondary" :lang="locale" :disabled="page === definition.pages[0]" @click="movePage(-1)">{{ words('Move page up', 'Monter la page') }}</gcds-button>
      <gcds-button type="button" button-role="secondary" :lang="locale" :disabled="page === definition.pages.at(-1)" @click="movePage(1)">{{ words('Move page down', 'Descendre la page') }}</gcds-button>
      <gcds-button v-if="page && !page.questionIds.length && !page.groups.length && definition.pages.length > 1"
        type="button" button-role="danger" :lang="locale" @click="removePage">{{ words('Remove empty page', 'Supprimer la page vide') }}</gcds-button>
    </div>
    <template v-if="page">
      <gcds-input v-for="language in (['en', 'fr'] as const)" :key="language" :input-id="`designer-page-title-${language}`"
        :name="`designer-page-title-${language}`" :lang="locale" :value="page.title[language]" required maxlength="200"
        :label="language === 'en' ? words('Page title in English', 'Titre de la page en anglais') : words('Page title in French', 'Titre de la page en français')"
        validate-on="other" @gcdsInput="title(language, typeValue($event), 'page')" />
      <fieldset class="layout-fieldset">
        <legend>{{ words('Sections and subsections', 'Sections et sous-sections') }}</legend>
        <DesignerSelect v-if="pageContainers.length" id="designer-group" :locale="locale" :label="words('Section or repeat set', 'Section ou ensemble répétitif')"
          :value="groupId"
          :options="[{ value: '', label: words('Choose a section', 'Choisir une section') }, ...pageContainers.map(item => ({ value: item.id, label: item.title[locale] }))]"
          @change="next => groupId = next" />
        <div class="actions">
          <gcds-button type="button" button-role="secondary" :lang="locale" :disabled="page.groups.length >= 20" @click="addGroup(false)">{{ words('Add section', 'Ajouter une section') }}</gcds-button>
          <gcds-button v-if="group && !group.repeatFor && page.groups.some(item => item.id === group?.id)"
            type="button" button-role="secondary" :lang="locale" :disabled="group.groups.length >= 20"
            @click="addGroup(true)">{{ words('Add subsection', 'Ajouter une sous-section') }}</gcds-button>
        </div>
        <template v-if="group">
          <gcds-input v-for="language in (['en', 'fr'] as const)" :key="language" :input-id="`designer-group-title-${language}`"
            :name="`designer-group-title-${language}`" :lang="locale" :value="group.title[language]" required maxlength="200"
            :label="`${groupTitle} (${language.toUpperCase()})`" validate-on="other"
            @gcdsInput="title(language, typeValue($event), 'group')" />
          <div class="actions">
            <gcds-button type="button" button-role="secondary" :lang="locale" @click="moveGroup(-1)">{{ words('Move group up', 'Monter le groupe') }}</gcds-button>
            <gcds-button type="button" button-role="secondary" :lang="locale" @click="moveGroup(1)">{{ words('Move group down', 'Descendre le groupe') }}</gcds-button>
            <gcds-button v-if="!group.repeatFor && !group.questionIds.length && !group.groups.length"
              type="button" button-role="danger" :lang="locale" @click="removeGroup">{{ words('Remove empty group', 'Supprimer le groupe vide') }}</gcds-button>
          </div>
          <DesignerCondition :key="group.id" id="designer-group-condition" :locale="locale"
            :legend="words('Show this group when', 'Afficher ce groupe si')" :condition="group.visibleWhen"
            :sources="layout.sources(group.id)" @change="setGroupVisibility" />
        </template>
      </fieldset>
      <fieldset class="layout-fieldset">
        <legend>{{ words('Question placement', 'Placement des questions') }}</legend>
        <DesignerSelect id="designer-placement-question" :locale="locale" :label="words('Question to move', 'Question à déplacer')"
          :value="questionId" :options="[
            { value: '', label: words('Choose a question', 'Choisir une question') },
            ...definition.questions.map(item => ({ value: item.id, label: item.label[locale] })),
          ]" @change="pickQuestion" />
        <template v-if="selectedQuestion">
          <p v-if="currentContainer">{{ words('Current location', 'Emplacement actuel') }} · {{ currentContainer.title[locale] }}</p>
          <DesignerSelect id="designer-placement-destination" :locale="locale" :label="words('Move to', 'Déplacer vers')"
            :value="destinationId"
            :options="[{ value: '', label: words('Choose a destination', 'Choisir une destination') }, ...placementOptions]"
            @change="next => destinationId = next" />
          <gcds-button type="button" button-role="secondary" :lang="locale" :disabled="!destinationId" @click="moveQuestion">{{ words('Move question', 'Déplacer la question') }}</gcds-button>
        </template>
      </fieldset>
      <fieldset class="layout-fieldset">
        <legend>{{ words('After this page', 'Après cette page') }}</legend>
        <p>{{ words('The first matching branch wins. If none match, use the default destination.', 'La première branche correspondante s’applique. Si aucune ne correspond, la destination par défaut s’applique.') }}</p>
        <fieldset v-for="(branch, index) in page.branches" :key="index" class="layout-fieldset">
          <legend>{{ words('Branch', 'Branche') }} {{ index + 1 }}</legend>
          <DesignerCondition :id="`designer-branch-${index}`" :locale="locale" :legend="words('Take this branch when', 'Suivre cette branche si')"
            :condition="branch.when" :sources="branchSources" required @change="next => setBranchCondition(index, next)" />
          <DesignerSelect :id="`designer-branch-${index}-destination`" :locale="locale" :label="words('Destination', 'Destination')"
            :value="destinationValue(branch.destination)" :options="destinations.slice(1)" @change="next => setDestination(next, index)" />
          <template v-if="branch.destination.kind === 'end' && branch.destination.message">
            <gcds-input v-for="language in (['en', 'fr'] as const)" :key="language"
              :input-id="`designer-branch-${index}-message-${language}`" :name="`designer-branch-${index}-message-${language}`"
              :lang="locale" :label="`${words('Exit message', 'Message de fin')} (${language.toUpperCase()})`" :value="branch.destination.message[language]"
              required maxlength="200" validate-on="other" @gcdsInput="editExitMessage(language, typeValue($event), index)" />
          </template>
          <div class="actions">
            <gcds-button type="button" button-role="secondary" :lang="locale" :disabled="index === 0"
              @click="updatePage(item => reorder(item.branches, index, -1))">{{ words('Move branch up', 'Monter la branche') }}</gcds-button>
            <gcds-button type="button" button-role="secondary" :lang="locale" :disabled="index === page.branches.length - 1"
              @click="updatePage(item => reorder(item.branches, index, 1))">{{ words('Move branch down', 'Descendre la branche') }}</gcds-button>
            <gcds-button type="button" button-role="danger" :lang="locale"
              @click="updatePage(item => item.branches.splice(index, 1))">{{ words('Remove branch', 'Supprimer la branche') }} {{ index + 1 }}</gcds-button>
          </div>
        </fieldset>
        <gcds-button type="button" button-role="secondary" :lang="locale" :disabled="!branchSources.length || page.branches.length >= 20"
          @click="addBranch">{{ words('Add branch', 'Ajouter une branche') }}</gcds-button>
        <DesignerSelect id="designer-page-next" :locale="locale" :label="words('Default destination', 'Destination par défaut')"
          :value="destinationValue(page.next)" :options="destinations" @change="setDestination" />
        <template v-if="page.next?.kind === 'end' && page.next.message">
          <gcds-input v-for="language in (['en', 'fr'] as const)" :key="language"
            :input-id="`designer-next-message-${language}`" :name="`designer-next-message-${language}`"
            :lang="locale" :label="`${words('Exit message', 'Message de fin')} (${language.toUpperCase()})`" :value="page.next.message[language]"
            required maxlength="200" validate-on="other" @gcdsInput="editExitMessage(language, typeValue($event))" />
        </template>
      </fieldset>
    </template>
  </section>
</template>

<style scoped>
.structure { min-width: 0; margin-block: 1rem; }
.layout-fieldset { min-width: 0; margin-block: .75rem; padding: .65rem; border: 1px solid var(--gcds-border-default, #b8bec4); }
.actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-block: .5rem; }
</style>

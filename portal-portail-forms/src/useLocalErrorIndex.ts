import { computed, onScopeDispose, ref, shallowRef, useId, watch } from 'vue'
import type { Directive, Ref } from 'vue'
import type { SurveyAnswers, SurveyDefinition } from './index'
import { projectLocalErrors } from './error-presentation'
import type { ControlBinding, ControlObservation, Correction, ErrorBlock, ErrorTarget, GroupBinding, GroupObservation, QuestionProblem } from './error-presentation'

export type EditorErrorContext = Readonly<{
  identity: { organizationId: string; personId: string
    bundleId: string; revision: string; formId: string; access: 'edit' | null; editable: boolean }
  definition: SurveyDefinition; answers: SurveyAnswers; heading: HTMLElement | null
}>
export type ErrorBoundary = Readonly<{ control: Directive<HTMLElement, ControlBinding>; group: Directive<HTMLElement, GroupBinding> }>
type PublicControl = { kind: 'input' | 'textarea' | 'select' | 'radios'; nativeKey: string; label: string; message: string }
type Registration = { kind: 'control'; binding: ControlBinding; public: PublicControl; key: string; anchor: string; stamp: string }
  | { kind: 'group'; binding: GroupBinding; key: string; anchor: string; stamp: string }
type LinkedCorrection = Correction & { href: string | null; id: string }
type LinkedBlock = (Omit<Extract<ErrorBlock, { kind: 'single' }>, 'entries'>
  | Omit<Extract<ErrorBlock, { kind: 'periods' }>, 'entries'>
  | Omit<Extract<ErrorBlock, { kind: 'claim-row' }>, 'entries'>) & { entries: readonly LinkedCorrection[] }

function stringProperty(host: HTMLElement, name: string): string | null {
  const value: unknown = Reflect.get(host, name)
  return typeof value === 'string' ? value : null
}
function publicControl(host: HTMLElement): PublicControl | null {
  const message = stringProperty(host, 'errorMessage')
  if (message === null) return null
  switch (host.localName) {
    case 'gcds-input': {
      const nativeKey = stringProperty(host, 'inputId'), label = stringProperty(host, 'label')
      return nativeKey && label ? { kind: 'input', nativeKey, label, message } : null
    }
    case 'gcds-textarea': {
      const nativeKey = stringProperty(host, 'textareaId'), label = stringProperty(host, 'label')
      return nativeKey && label ? { kind: 'textarea', nativeKey, label, message } : null
    }
    case 'gcds-select': {
      const nativeKey = stringProperty(host, 'selectId'), label = stringProperty(host, 'label')
      return nativeKey && label ? { kind: 'select', nativeKey, label, message } : null
    }
    case 'gcds-radios': {
      const nativeKey = stringProperty(host, 'name'), label = stringProperty(host, 'legend')
      return nativeKey && label ? { kind: 'radios', nativeKey, label, message } : null
    }
    default: return null
  }
}
function activeElement(): Element | null {
  let node = document.activeElement
  while (node?.shadowRoot?.activeElement) node = node.shadowRoot.activeElement
  return node
}
function visible(node: HTMLElement): boolean {
  return node.isConnected && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden'
}
function nativeControl(host: HTMLElement, control: PublicControl): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  const shadow = host.shadowRoot
  if (!shadow) return null
  const node = control.kind === 'radios'
    ? Array.from(shadow.querySelectorAll('input[type="radio"]')).find(input => input instanceof HTMLInputElement && input.name === control.nativeKey && !input.disabled)
    : shadow.getElementById(control.nativeKey)
  if (node instanceof HTMLInputElement && (control.kind === 'input' || control.kind === 'radios')) return !node.disabled && !node.readOnly && visible(node) ? node : null
  if (node instanceof HTMLTextAreaElement && control.kind === 'textarea') return !node.disabled && !node.readOnly && visible(node) ? node : null
  if (node instanceof HTMLSelectElement && control.kind === 'select') return !node.disabled && visible(node) ? node : null
  return null
}

export function useLocalErrorIndex(input: {
  root: Ref<HTMLElement | null>; readContext: () => EditorErrorContext | null
  readProblems: () => readonly QuestionProblem[]; enabled: () => boolean; locale: () => 'en' | 'fr'
}) {
  const prefix = `local-error-${Array.from(useId()).map(value => value.codePointAt(0)?.toString(16)).join('-')}`
  let sequence = 0, pendingPublish = false, disposed = false
  let attempt: AbortController | null = null
  const registrations = new Map<HTMLElement, Registration>()
  const nameIds = new Map<string, string>()
  const index = shallowRef<{ entries: readonly LinkedCorrection[]; blocks: readonly LinkedBlock[] }>({ entries: [], blocks: [] })
  const notice = ref('')
  let published = ''
  const titleId = `${prefix}-title`
  const contextStamp = () => {
    const context = input.readContext()
    return context ? JSON.stringify([context.identity, context.definition, context.answers, input.locale()]) : ''
  }
  function forget(host: HTMLElement) {
    const previous = registrations.get(host)
    if (!previous) return
    registrations.delete(host)
    if (host.id === previous.anchor) host.removeAttribute('id')
    schedulePublish()
  }
  function register(host: HTMLElement, binding: ControlBinding | GroupBinding, kind: 'control' | 'group') {
    if (!input.enabled()) { forget(host); return }
    const key = JSON.stringify(kind === 'group' ? ['group', 'question' in binding ? binding.question : '']
      : binding.kind === 'ordinary' ? ['ordinary', binding.question] : 'identity' in binding ? binding.identity : [])
    const previous = registrations.get(host)
    const anchor = previous?.key === key ? previous.anchor : `${prefix}-target-${sequence++}`
    if (kind === 'group') {
      if (!(host instanceof HTMLFieldSetElement) || binding.kind === 'ordinary' || 'identity' in binding) return
      const stamp = JSON.stringify(binding)
      if (previous?.kind === kind && previous.key === key && previous.stamp === stamp) return
      registrations.set(host, { kind, key, anchor, binding, stamp })
    } else {
      if (binding.kind === 'group' || !('identity' in binding) && binding.kind !== 'ordinary') return
      const control = publicControl(host)
      if (!control || binding.kind === 'ordinary' && stringProperty(host, 'name') !== binding.question) { forget(host); return }
      const stamp = JSON.stringify([binding, control])
      if (previous?.kind === kind && previous.key === key && previous.stamp === stamp) return
      registrations.set(host, { kind, key, anchor, binding, public: control, stamp })
    }
    host.id = anchor
    schedulePublish()
  }
  const boundary: ErrorBoundary = {
    control: { mounted: (host, value) => register(host, value.value, 'control'), updated: (host, value) => register(host, value.value, 'control'), unmounted: forget },
    group: { mounted: (host, value) => register(host, value.value, 'group'), updated: (host, value) => register(host, value.value, 'group'), unmounted: forget },
  }
  function targetNode(target: ErrorTarget): { node: HTMLElement; host: HTMLElement; registration: Registration | null } | null {
    const root = input.root.value
    if (!root) return null
    if (target.kind === 'heading') {
      const heading = input.readContext()?.heading
      return heading && heading.tagName === 'H2' && visible(heading) && root.closest('form')?.contains(heading)
        ? { node: heading, host: heading, registration: null } : null
    }
    const item = Array.from(registrations).find(([host, value]) => value.key === target.key && root.contains(host) && host.isConnected)
    return item ? { node: item[0], host: item[0], registration: item[1] } : null
  }
  function publish() {
    if (disposed) return
    const root = input.root.value
    const controls: ControlObservation[] = [], groups: GroupObservation[] = []
    const mounted = Array.from(registrations).filter(([host]) => root?.contains(host) && host.isConnected)
      .sort(([left], [right]) => left === right ? 0 : left.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)
    for (const [host, item] of mounted) {
      if (item.kind !== 'control') continue
      const control = publicControl(host)
      if (control) controls.push({ target: item.key, question: item.binding.kind === 'ordinary' ? item.binding.question : item.binding.identity.question,
        label: control.label, message: control.message, binding: item.binding })
    }
    for (const [host, item] of mounted) if (item.kind === 'group') groups.push({ target: item.key, binding: item.binding,
      members: [item.binding.question, ...mounted.flatMap(([child, value]) => value.kind === 'control' && host.contains(child)
        ? [value.binding.kind === 'ordinary' ? value.binding.question : value.binding.identity.question] : [])] })
    const view = input.enabled() ? projectLocalErrors({ problems: input.readProblems(), controls, groups, locale: input.locale() }) : { entries: [], blocks: [] }
    const entries: LinkedCorrection[] = view.entries.map(entry => {
      const target = targetNode(entry.target)
      let id = nameIds.get(entry.key)
      if (!id) { id = `${prefix}-name-${sequence++}`; nameIds.set(entry.key, id) }
      return { ...entry, href: target?.host.id ? `#${target.host.id}` : null, id }
    })
    const byKey = new Map(entries.map(entry => [entry.key, entry]))
    const blocks: LinkedBlock[] = view.blocks.map(block => ({ ...block, entries: block.entries.flatMap(entry => {
      const linked = byKey.get(entry.key)
      return linked ? [linked] : []
    }) }))
      .filter(block => block.entries.length > 0)
    const stamp = JSON.stringify([entries, blocks])
    if (stamp !== published) { published = stamp; index.value = { entries, blocks } }
    for (const key of nameIds.keys()) if (!byKey.has(key)) nameIds.delete(key)
  }
  function schedulePublish() {
    if (pendingPublish || disposed) return
    pendingPublish = true
    queueMicrotask(() => { pendingPublish = false; publish() })
  }
  watch([input.readProblems, input.enabled, input.locale, contextStamp], schedulePublish, { flush: 'post', deep: true })
  watch(input.locale, () => { notice.value = '' })
  const fullLabel = (entry: Correction) => [entry.questionLabel, ...entry.context, entry.label].filter((value, position, all) => value && all.indexOf(value) === position).join(' · ')

  async function activate(key: string, event: MouseEvent) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    attempt?.abort()
    publish()
    const entry = index.value.entries.find(item => item.key === key)
    const context = input.readContext(), root = input.root.value
    if (!entry || !context?.identity.editable || !root) return
    const abort = new AbortController()
    attempt = abort
    notice.value = ''
    const stamp = contextStamp(), origin = activeElement(), source = JSON.stringify([entry.causes, entry.target])
    const initial = targetNode(entry.target)
    let planned: HTMLElement | null = null
    const valid = () => !abort.signal.aborted && input.enabled() && root === input.root.value && root.isConnected
      && stamp === contextStamp() && JSON.stringify([index.value.entries.find(item => item.key === key)?.causes, index.value.entries.find(item => item.key === key)?.target]) === source
      && (!initial || initial.host.isConnected && (entry.target.kind === 'heading' || root.contains(initial.host)))
    const cancel = () => abort.abort()
    const focusChanged = (focus: FocusEvent) => {
      if (planned && focus.composedPath().includes(planned) && activeElement() === planned) return
      if (activeElement() !== origin) cancel()
    }
    const visibilityChanged = () => { if (document.hidden) cancel() }
    const stopContext = watch(contextStamp, cancel, { flush: 'sync' })
    const stopProblems = watch(input.readProblems, cancel, { flush: 'sync', deep: true })
    document.addEventListener('focusin', focusChanged, true)
    document.addEventListener('pointerdown', cancel, true)
    document.addEventListener('keydown', cancel, true)
    document.addEventListener('wheel', cancel, { passive: true, capture: true })
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('blur', cancel)
    window.addEventListener('pagehide', cancel)
    const commit = (node: HTMLElement, host: HTMLElement) => {
      if (!valid() || !visible(node) || !visible(host)) return false
      if (node !== host && initial?.registration?.kind === 'control') {
        const current = publicControl(host), expected = initial.registration.public
        if (!current || current.kind !== expected.kind || current.message !== expected.message || current.message === ''
          || current.nativeKey !== expected.nativeKey || Reflect.get(host, 'disabled') === true
          || nativeControl(host, current) !== node || node.getAttribute('aria-invalid') !== 'true') {
          cancel()
          return false
        }
      }
      planned = node
      node.focus({ preventScroll: true })
      const succeeded = valid() && activeElement() === node
      if (succeeded) host.scrollIntoView({ block: 'start' })
      planned = null
      return succeeded
    }
    try {
      if (!initial || !valid()) return
      if (initial.registration?.kind !== 'control') { commit(initial.node, initial.host); return }
      const item = initial.registration
      if (item.binding.kind === 'financial') initial.host.dispatchEvent(new Event('survey-reveal-error-control', { bubbles: true }))
      const deadline = performance.now() + 1000
      const native = await new Promise<HTMLElement | null>(resolve => {
        let frame = 0, observer: MutationObserver | null = null, observed: ShadowRoot | null = null, finished = false
        const finish = (node: HTMLElement | null) => {
          if (finished) return
          finished = true; cancelAnimationFrame(frame); clearTimeout(timer); observer?.disconnect()
          abort.signal.removeEventListener('abort', cancelled); resolve(node)
        }
        const cancelled = () => finish(null)
        const inspect = () => {
          if (!valid() || activeElement() !== origin) { cancel(); finish(null); return }
          const current = publicControl(initial.host)
          if (current && current.message === item.public.message && current.message !== '' && current.nativeKey === item.public.nativeKey) {
            const node = nativeControl(initial.host, current)
            if (node?.getAttribute('aria-invalid') === 'true') { finish(node); return }
          }
          if (performance.now() >= deadline) { finish(null); return }
          if (initial.host.shadowRoot !== observed) {
            observer?.disconnect(); observed = initial.host.shadowRoot
            if (observed) { observer = new MutationObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(inspect) }); observer.observe(observed, { subtree: true, childList: true, attributes: true }) }
          }
          cancelAnimationFrame(frame); frame = requestAnimationFrame(inspect)
        }
        const timer = setTimeout(() => finish(null), 1000)
        abort.signal.addEventListener('abort', cancelled, { once: true })
        inspect()
      })
      if (!valid()) return
      if (native && commit(native, initial.host)) return
      if (!valid() || activeElement() !== origin) return
      const fallback = targetNode(entry.fallback) ?? targetNode({ kind: 'heading' })
      if (fallback && commit(fallback.node, fallback.host)) notice.value = input.locale() === 'fr'
        ? 'Le contrôle est indisponible. Vérifiez cette erreur dans le groupe ou le formulaire indiqué.'
        : 'The control is unavailable. Review this error in the indicated group or form.'
    } finally {
      stopContext(); stopProblems()
      document.removeEventListener('focusin', focusChanged, true)
      document.removeEventListener('pointerdown', cancel, true)
      document.removeEventListener('keydown', cancel, true)
      document.removeEventListener('wheel', cancel, true)
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('blur', cancel); window.removeEventListener('pagehide', cancel)
      if (attempt === abort) attempt = null
    }
  }
  onScopeDispose(() => { disposed = true; attempt?.abort(); registrations.clear() })
  return { boundary, index, notice, titleId, fullLabel, activate, hasErrors: computed(() => index.value.entries.length > 0) }
}

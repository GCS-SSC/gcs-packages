const functionTypes = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])
const handlerNames = new Set(['defineEventHandler', 'eventHandler'])
const inertStatements = new Set(['EmptyStatement', 'FunctionDeclaration', 'TSInterfaceDeclaration', 'TSTypeAliasDeclaration'])
const setupStatements = new Set(['ExpressionStatement', 'IfStatement', 'VariableDeclaration'])
const valueExpressions = new Set([
  'ArrayExpression', 'BinaryExpression', 'ChainExpression', 'ConditionalExpression', 'Identifier',
  'Literal', 'LogicalExpression', 'MemberExpression', 'ObjectExpression', 'Property',
  'TemplateElement', 'TemplateLiteral', 'UnaryExpression'
])
const typeWrappers = new Set(['TSAsExpression', 'TSInstantiationExpression', 'TSNonNullExpression', 'TSSatisfiesExpression', 'TSTypeAssertion'])

const awaitedCall = expression => expression?.type === 'AwaitExpression' &&
  expression.argument.type === 'CallExpression' ? expression.argument : undefined

const statementGuard = statement => {
  if (statement.type === 'ExpressionStatement') return awaitedCall(statement.expression)
  if (statement.type === 'VariableDeclaration' && statement.declarations.length === 1) {
    return awaitedCall(statement.declarations[0].init)
  }
}

export const createAuthorizationGuard = ({ selectPolicy, messages = {}, handlerSources = ['h3', '#imports'] }) => ({
  meta: {
    type: 'problem',
    docs: { description: 'Require an explicit, awaited authorization guard in the exported request handler' },
    schema: [],
    messages: {
      missing: 'Await {{guard}} with the handler event before other work in the exported handler.',
      ...messages
    }
  },
  create: context => {
    const policy = selectPolicy(context.physicalFilename)
    if (!policy) return {}
    if (policy.report) return { Program: node => context.report({ node, messageId: policy.report }) }

    const { sourceCode } = context
    let defaultExport

    const variableFor = identifier => {
      if (identifier?.type !== 'Identifier') return
      for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name)
        if (variable) return variable
      }
    }

    const definition = identifier => {
      const variable = variableFor(identifier)
      return variable?.defs.length === 1 ? variable.defs[0] : undefined
    }

    const importDefinition = identifier => {
      const binding = definition(identifier)
      if (binding?.type !== 'ImportBinding' || binding.node.type !== 'ImportSpecifier' ||
        binding.node.importKind === 'type' || binding.parent.importKind === 'type') return
      return { name: binding.node.imported.name ?? binding.node.imported.value, source: binding.parent.source.value }
    }

    const isHandlerFactory = node => {
      const imported = importDefinition(node)
      if (imported) return handlerNames.has(imported.name) && handlerSources.includes(imported.source)
      return node.type === 'Identifier' && handlerNames.has(node.name) && !variableFor(node)?.defs.length
    }

    const acceptsHandler = handler => functionTypes.has(handler?.type) && !handler.generator &&
      handler.params.every(parameter => parameter.type === 'Identifier')

    const checkHandler = handler => {
      const isEventBinding = (node, origin) => {
        const variable = variableFor(node)
        const binding = variable?.defs.length === 1 && variable.defs[0]
        return binding?.type === 'Parameter' && binding.node === origin && binding.name === origin.params[0]
          && !variable.references.some(reference => reference.isWrite() && reference.identifier.range[0] < node.range[0])
      }

      const checkGuard = (callback, guardPolicy, origin = handler) => {
        if (!acceptsHandler(callback) || (origin !== handler && origin !== callback) || !origin.params.length) return false
        const helpers = helpersFor(origin)
        const matchesGuard = guardPolicy.matchesGuard ??
          (binding => binding.name === guardPolicy.guard && guardPolicy.matchesSource(binding.source))
        const isValue = value => {
          if (functionTypes.has(value.type)) return true
          if (typeWrappers.has(value.type)) return isValue(value.expression)
          if (!valueExpressions.has(value.type)
            || (value.type === 'Property' && (value.kind !== 'init' || value.method))
            || (value.type === 'UnaryExpression' && value.operator === 'delete')) {
            return guardPolicy.checkGuardArgument?.(value, origin, helpers) === true
          }
          return (sourceCode.visitorKeys[value.type] ?? []).every(key => {
            const child = value[key]
            return Array.isArray(child) ? child.every(item => !item || isValue(item)) : !child || isValue(child)
          })
        }

        const isGuard = call => {
          const binding = call && !call.optional && importDefinition(call.callee)
          return Boolean(binding && matchesGuard(binding) && helpers.isHandlerEvent(call.arguments[0])
            && call.arguments.slice(1).every(isValue))
        }

        if (callback.body.type !== 'BlockStatement') return isGuard(awaitedCall(callback.body))
        for (const statement of callback.body.body) {
          if (isGuard(statementGuard(statement))) return true
          if (inertStatements.has(statement.type) || statement.directive) continue
          if (!setupStatements.has(statement.type) || !guardPolicy.checkBeforeGuard?.(statement, origin, helpers)) return false
        }
        return false
      }

      const helpersFor = origin => ({
        importDefinition,
        isHandlerEvent: (node, expected = origin) => expected === origin && isEventBinding(node, origin),
        checkGuard,
        sourceCode
      })
      if (policy.checkDelegate) return policy.checkDelegate(handler, helpersFor(handler))
      return (policy.matchesGuard || policy.guard) && checkGuard(handler, policy)
    }

    return {
      ExportDefaultDeclaration: node => { defaultExport = node },
      'Program:exit': node => {
        const factory = defaultExport?.declaration
        const handler = factory?.type === 'CallExpression' && !factory.optional && factory.arguments.length === 1
          && isHandlerFactory(factory.callee) && factory.arguments[0]
        const binding = policy.matchesHandlerDelegate && importDefinition(handler)
        if (binding && policy.matchesHandlerDelegate(binding)) return
        if (acceptsHandler(handler) && handler.params.length && checkHandler(handler)) return

        context.report({
          node: defaultExport ?? node,
          messageId: policy.messageId ?? 'missing',
          data: { guard: policy.guard ?? 'an approved authorization guard' }
        })
      }
    }
  }
})

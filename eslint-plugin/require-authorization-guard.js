const functionTypes = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration'])
const handlerNames = new Set(['defineEventHandler', 'eventHandler'])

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
      missing: 'Await {{guard}} in the exported handler body before returning a response. Pass the handler event.',
      ...messages
    }
  },
  create: context => {
    const policy = selectPolicy(context.physicalFilename)
    if (!policy) return {}
    if (policy.report) return { Program: node => context.report({ node, messageId: policy.report }) }

    const returns = []
    const { sourceCode } = context
    let defaultExport

    const definition = identifier => {
      if (identifier?.type !== 'Identifier') return
      for (let scope = sourceCode.getScope(identifier); scope; scope = scope.upper) {
        const variable = scope.set.get(identifier.name)
        if (variable) return variable.defs[0]
      }
    }

    const importDefinition = identifier => {
      const binding = definition(identifier)
      if (binding?.type !== 'ImportBinding' || binding.node.type !== 'ImportSpecifier' ||
        binding.node.importKind === 'type' || binding.parent.importKind === 'type') return
      return { name: binding.node.imported.name, source: binding.parent.source.value }
    }

    const isHandlerFactory = node => {
      const imported = importDefinition(node)
      if (imported) return handlerNames.has(imported.name) && handlerSources.includes(imported.source)
      return node.type === 'Identifier' && handlerNames.has(node.name) && !definition(node)
    }

    const isHandlerEvent = (node, handler) => {
      const binding = definition(node)
      return binding?.type === 'Parameter' && binding.node === handler && binding.name === handler.params[0]
    }

    return {
      ExportDefaultDeclaration: node => { defaultExport = node },
      ReturnStatement: node => returns.push(node),
      'Program:exit': node => {
        const factory = defaultExport?.declaration
        const handler = factory?.type === 'CallExpression' && !factory.optional && isHandlerFactory(factory.callee) && factory.arguments[0]
        if (handler && functionTypes.has(handler.type) && handler.params[0]?.type === 'Identifier') {
          if (policy.checkDelegate) {
            if (policy.checkDelegate(handler, { importDefinition, isHandlerEvent })) return
          } else if (handler.body.type === 'BlockStatement') {
            const statement = handler.body.body.find(statement => {
              const call = statementGuard(statement)
              const imported = call && !call.optional && importDefinition(call.callee)
              return imported?.name === policy.guard && policy.matchesSource(imported.source) && isHandlerEvent(call.arguments[0], handler)
            })
            const earlyReturn = statement && returns.some(returned => returned.range[0] < statement.range[0] &&
              sourceCode.getAncestors(returned).findLast(ancestor => functionTypes.has(ancestor.type)) === handler)
            if (statement && !earlyReturn) return
          }
        }

        context.report({
          node: defaultExport ?? node,
          messageId: policy.checkDelegate ? policy.messageId : 'missing',
          data: { guard: policy.guard }
        })
      }
    }
  }
})

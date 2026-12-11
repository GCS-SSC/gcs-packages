import { memberName, propertyName } from './syntax.js'

const publicConfig = new Set(['app', 'public'])
const buildFlags = new Set(['BASE_URL', 'DEV', 'MODE', 'PROD', 'SSR'])
const secretName = /(?:secret|password|passphrase|credentials?|private[_-]?key|api[_-]?key|access[_-]?token|(?:db|database)[_-]?url)$/i

const readsPublicConfig = node => {
  const { parent } = node
  if (parent.type === 'MemberExpression' && parent.object === node) return publicConfig.has(memberName(parent))
  if (parent.type !== 'VariableDeclarator' || parent.init !== node || parent.id.type !== 'ObjectPattern') return false
  return parent.id.properties.every(property => property.type === 'Property' &&
    publicConfig.has(propertyName(property.key, property.computed)))
}

const isNamedProperty = (node, name) => node.type === 'Property' && propertyName(node.key, node.computed) === name

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Keep server environment and private runtime config out of browser source' },
    schema: [{
      type: 'object',
      properties: {
        mode: { enum: ['browser', 'nuxt-config'] },
        publicViteFlags: {
          type: 'array',
          items: { type: 'string', pattern: '^VITE_[A-Z0-9_]+$' },
          uniqueItems: true
        }
      },
      additionalProperties: false
    }],
    messages: {
      config: 'Read the public or app namespace explicitly. Private runtime config belongs in server code.',
      env: 'Use public Nuxt runtime config for browser settings. Only approved Vite build flags can be read from import.meta.env.',
      publicSecret: 'Keep credentials and connection strings out of runtimeConfig.public.'
    }
  },
  create: context => {
    if (context.options[0]?.mode === 'nuxt-config') {
      const isRuntimePublic = node => context.sourceCode.getAncestors(node).some((ancestor, index, ancestors) =>
        isNamedProperty(ancestor, 'public') && index >= 2 && isNamedProperty(ancestors[index - 2], 'runtimeConfig'))
      return {
        Property: node => {
          const name = propertyName(node.key, node.computed)
          if (name && secretName.test(name) && isRuntimePublic(node)) context.report({ node, messageId: 'publicSecret' })
        },
        MemberExpression: node => {
          const name = memberName(node)
          if (name && secretName.test(name) && isRuntimePublic(node)) context.report({ node, messageId: 'publicSecret' })
        },
        Identifier: node => {
          const { parent } = node
          if (parent.type === 'Property' && parent.value === node && !parent.shorthand &&
            secretName.test(node.name) && isRuntimePublic(node)) context.report({ node, messageId: 'publicSecret' })
        }
      }
    }

    const flags = new Set([...buildFlags, ...(context.options[0]?.publicViteFlags ?? [])])
    const visitors = {
      MemberExpression: node => {
        const name = memberName(node)
        if (node.object.type === 'MetaProperty' && node.object.meta.name === 'import' && name === 'env') {
          const { parent } = node
          if (parent.type !== 'MemberExpression' || parent.object !== node || !flags.has(memberName(parent))) {
            context.report({ node, messageId: 'env' })
          }
        }
        if (name === '$config' && !readsPublicConfig(node)) context.report({ node, messageId: 'config' })
      },
      'Identifier[name="$config"]': node => {
        if (node.parent.type === 'MemberExpression' && node.parent.property === node && !node.parent.computed) return
        if (!readsPublicConfig(node)) context.report({ node, messageId: 'config' })
      },
      CallExpression: node => {
        const { callee } = node
        const name = callee.type === 'MemberExpression' ? memberName(callee) : callee.name
        if (name === 'useRuntimeConfig' && !readsPublicConfig(node)) context.report({ node, messageId: 'config' })
      },
      ImportSpecifier: node => {
        if (node.imported.name === 'useRuntimeConfig' && node.local.name !== 'useRuntimeConfig') {
          context.report({ node, messageId: 'config' })
        }
      }
    }

    const templateVisitor = context.sourceCode.parserServices.defineTemplateBodyVisitor
    return templateVisitor ? templateVisitor(visitors, visitors) : visitors
  }
}

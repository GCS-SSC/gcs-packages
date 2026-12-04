import { memberName } from './syntax.js'

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Restrict direct calls to authorize in the configured files' },
    schema: [],
    messages: { direct: 'Call the app access guard here. Reserve authorize() for the configured policy owners.' }
  },
  create: context => {
    return {
      CallExpression: ({ callee }) => {
        const name = callee.type === 'MemberExpression' ? memberName(callee) : callee.name
        if (name === 'authorize') context.report({ node: callee, messageId: 'direct' })
      }
    }
  }
}

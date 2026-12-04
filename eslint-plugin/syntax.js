export const staticString = node => {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked
}

export const propertyName = (key, computed) =>
  key.type === 'Identifier' && !computed ? key.name : staticString(key)

export const memberName = node => propertyName(node.property, node.computed)

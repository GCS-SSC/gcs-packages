export const wordLimits = { text: 300, textarea: 5000 } as const

export function countWords(value: string): number {
  return value.match(/\S+/gu)?.length ?? 0
}

export type NonFunctionalBlock = { id: string; name: string }
type DamageReading = { nonFunctionalBlockCount?: number; nonFunctionalBlocks?: NonFunctionalBlock[] }

export function blockDamageReport(packet: DamageReading | null) {
  const count = Number.isSafeInteger(packet?.nonFunctionalBlockCount) && Number(packet?.nonFunctionalBlockCount) > 0 ? Number(packet?.nonFunctionalBlockCount) : 0
  const seen = new Set<string>()
  const blocks = count && Array.isArray(packet?.nonFunctionalBlocks) ? packet.nonFunctionalBlocks.filter(block => {
    if (!block || typeof block.id !== 'string' || !/^se-block--?\d{1,19}$/.test(block.id) || typeof block.name !== 'string' || !block.name.trim() || block.name.length > 160 || /[\x00-\x1f\x7f-\x9f]/.test(block.name) || seen.has(block.id)) return false
    seen.add(block.id)
    return true
  }).slice(0, Math.min(count, 64)) : []
  const missing = count - blocks.length
  const summary = `${count.toLocaleString()} non-functional block${count === 1 ? '' : 's'}`
  const names = blocks.slice(0, 3).map(block => block.name).join(', ')
  const remaining = count - Math.min(blocks.length, 3)
  const detail = !count ? '' : names ? `${summary}: ${names}${remaining ? ` (+${remaining.toLocaleString()} more)` : ''}` : `${summary} — block names not reported; update the Windows mod`
  return { count, blocks, missing, detail }
}

export const FLEET_MARKER_COLOR = '#b48aff'
export type MapLabelMode = 'hover' | 'filtered' | 'all'
export type MapPreferences = { labelMode: MapLabelMode; hiddenGpsIds: string[] }

export function normalizeMapPreferences(value: unknown): MapPreferences {
  const record = value && typeof value === 'object' ? value as Partial<MapPreferences> : {}
  return {
    labelMode: record.labelMode === 'all' || record.labelMode === 'filtered' ? record.labelMode : 'hover',
    hiddenGpsIds: Array.isArray(record.hiddenGpsIds) ? [...new Set(record.hiddenGpsIds.filter(id => typeof id === 'string' && id.length <= 512))].slice(0, 10000) : [],
  }
}

export function mapContactLabelVisible(mode: MapLabelMode, selected: boolean, pinned: boolean, filteredVisible: boolean) {
  return selected || pinned || mode === 'all' || (mode === 'filtered' && filteredVisible)
}

export function mapGpsVisible(id: string, hiddenIds: ReadonlySet<string>, masterVisible = true) {
  return masterVisible && !hiddenIds.has(id)
}

export function setGpsVisibility(preferences: MapPreferences, ids: readonly string[], visible: boolean): MapPreferences {
  const hidden = new Set(preferences.hiddenGpsIds)
  for (const id of ids) { if (visible) hidden.delete(id); else hidden.add(id) }
  return normalizeMapPreferences({ ...preferences, hiddenGpsIds: [...hidden] })
}

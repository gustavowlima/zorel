// A bounded in-memory cache: the least recently used entry goes first. Map keeps insertion order, so a read re-inserts.
export interface Lru<V> {
  get(key: string): V | undefined
  set(key: string, value: V): void
}

export const lru = <V>(max: number): Lru<V> => {
  const items = new Map<string, V>()
  return {
    get(key) {
      const value = items.get(key)
      if (value === undefined) return undefined
      items.delete(key)
      items.set(key, value)
      return value
    },
    set(key, value) {
      items.delete(key)
      items.set(key, value)
      if (items.size > max) items.delete(items.keys().next().value!)
    }
  }
}

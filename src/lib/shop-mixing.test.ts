// @ts-nocheck
import { describe, expect, test } from 'bun:test'
import { mixByShop } from './shop-mixing'

const make = (shop: string, n: number) => Array.from({ length: n }, (_, i) => ({ shop, id: `${shop}${i}` }))
const items = [...make('A', 30), ...['B', 'C', 'D', 'E', 'F'].flatMap((shop) => make(shop, 4))]
const mixed = mixByShop(items, (item) => item.shop)

describe('mixByShop', () => {
  test('a bulk upload cannot fill page one', () => {
    expect(mixed.slice(0, 20).filter((item) => item.shop === 'A')).toHaveLength(4)
  })

  test('pages lose and repeat nothing', () => {
    expect(new Set(mixed.map((item) => item.id)).size).toBe(items.length)
  })

  test('one shop keeps its own order', () => {
    expect(mixByShop(make('A', 5), (item) => item.shop)).toEqual(make('A', 5))
  })

  test('invalid per-turn values fall back safely', () => {
    expect(mixByShop(items, (item) => item.shop, 0)).toEqual(mixByShop(items, (item) => item.shop, 1))
  })
})

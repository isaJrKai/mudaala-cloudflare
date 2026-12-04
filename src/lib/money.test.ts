import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { roundUgxMedian } from './money'

describe('roundUgxMedian', () => {
  it('preserves whole-shilling values', () => {
    assert.equal(roundUgxMedian(42000), 42000)
  })

  it('rounds half-shilling medians to the nearest whole UGX', () => {
    assert.equal(roundUgxMedian(42000.5), 42001)
    assert.equal(roundUgxMedian(42000.49), 42000)
  })

  it('rejects negative and non-finite values', () => {
    assert.throws(() => roundUgxMedian(-1), RangeError)
    assert.throws(() => roundUgxMedian(Number.NaN), RangeError)
    assert.throws(() => roundUgxMedian(Number.POSITIVE_INFINITY), RangeError)
  })
})

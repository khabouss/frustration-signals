// @vitest-environment node
import { it, expect } from 'vitest'
import { watch, allDetectors } from '../src/index'

it('does nothing on the server', () => {
  const stop = watch({ detectors: allDetectors(), onSignal() {} })
  expect(() => stop()).not.toThrow()
})

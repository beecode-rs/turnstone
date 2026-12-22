// Covers: LowPowerModeService caching against a constructor-injected LowPowerModeSource, and
// ExpoBatteryLowPowerModeSource with faked expo modules.
// contract.yaml cannot express async races or vi.mock module fakes, hence this Vitest file.

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { type LowPowerModeSource } from '#src/business/model/low-power-mode-source'
import { LowPowerModeService } from '#src/business/service/low-power-mode-service'
import { ExpoBatteryLowPowerModeSource } from '#src/lib/expo-battery-low-power-mode-source'

const mockExpo = vi.hoisted(() => {
  return {
    batteryImportCount: 0,
    requireOptionalNativeModule: vi.fn<(name: string) => object | null>(),
  }
})

vi.mock('expo', () => ({
  requireOptionalNativeModule: mockExpo.requireOptionalNativeModule,
}))

vi.mock('expo-battery', () => {
  mockExpo.batteryImportCount += 1

  return {
    addLowPowerModeListener: () => ({ remove: () => {} }),
    isLowPowerModeEnabledAsync: async () => true,
  }
})

class FakeSource implements LowPowerModeSource {
  listeners = new Set<(event: { lowPowerMode: boolean }) => void>()
  isLowPowerModeEnabled = vi.fn(async () => false)

  subscribe(listener: (event: { lowPowerMode: boolean }) => void): { remove: () => void } {
    this.listeners.add(listener)

    return {
      remove: () => {
        this.listeners.delete(listener)
      },
    }
  }

  emit(lowPowerMode: boolean): void {
    this.listeners.forEach((listener) => {
      listener({ lowPowerMode })
    })
  }
}

describe('LowPowerModeService', () => {
  describe('with an injected source', () => {
    it('starts with a false cache before the first read completes', () => {
      const source = new FakeSource()
      source.isLowPowerModeEnabled.mockResolvedValue(true)

      const service = new LowPowerModeService({ source })

      expect(service.isLowPowerModeEnabled()).toBe(false)
    })

    it('caches true after a true read', async () => {
      const source = new FakeSource()
      source.isLowPowerModeEnabled.mockResolvedValue(true)
      const service = new LowPowerModeService({ source })

      expect(await service.refresh()).toBe(true)
      expect(service.isLowPowerModeEnabled()).toBe(true)
    })

    it('updates the cache on a listener event', () => {
      const source = new FakeSource()
      const service = new LowPowerModeService({ source })

      source.emit(true)

      expect(service.isLowPowerModeEnabled()).toBe(true)
    })

    it('removes the subscription on destroy', () => {
      const source = new FakeSource()
      const service = new LowPowerModeService({ source })

      service.destroy()

      expect(source.listeners.size).toBe(0)
    })

    it('keeps the cached value when a read rejects', async () => {
      const source = new FakeSource()
      const service = new LowPowerModeService({ source })
      source.emit(true)
      source.isLowPowerModeEnabled.mockRejectedValue(new Error('read failed'))

      expect(await service.refresh()).toBe(true)
      expect(service.isLowPowerModeEnabled()).toBe(true)
    })

    it('is still constructed and readable when subscribe throws', async () => {
      const source = new FakeSource()
      source.isLowPowerModeEnabled.mockResolvedValue(true)
      vi.spyOn(source, 'subscribe').mockImplementation(() => {
        throw new Error('no listener support')
      })

      const service = new LowPowerModeService({ source })

      expect(await service.refresh()).toBe(true)
      expect(() => service.destroy()).not.toThrow()
    })

    it('does not let a slow read overwrite a newer listener event', async () => {
      const source = new FakeSource()
      const service = new LowPowerModeService({ source })
      let resolveRead: (isEnabled: boolean) => void = () => {}
      source.isLowPowerModeEnabled.mockReturnValue(
        new Promise<boolean>((resolve) => {
          resolveRead = resolve
        }),
      )
      const refreshed = service.refresh()

      source.emit(true)
      resolveRead(false)

      expect(await refreshed).toBe(true)
      expect(service.isLowPowerModeEnabled()).toBe(true)
    })
  })

  describe('with the expo battery source', () => {
    beforeEach(() => {
      mockExpo.batteryImportCount = 0
      mockExpo.requireOptionalNativeModule.mockReset()
      mockExpo.requireOptionalNativeModule.mockReturnValue(null)
    })

    it('resolves false without importing expo-battery when the native module is missing', async () => {
      const source = new ExpoBatteryLowPowerModeSource()

      expect(await source.isLowPowerModeEnabled()).toBe(false)
      expect(mockExpo.requireOptionalNativeModule).toHaveBeenCalledWith('ExpoBattery')
      expect(mockExpo.batteryImportCount).toBe(0)
    })

    // control for the test above: proves the import counter does observe expo-battery being loaded
    it('reads from expo-battery when the native module is present', async () => {
      mockExpo.requireOptionalNativeModule.mockReturnValue({})
      const source = new ExpoBatteryLowPowerModeSource()

      expect(await source.isLowPowerModeEnabled()).toBe(true)
      expect(mockExpo.batteryImportCount).toBe(1)
    })
  })
})

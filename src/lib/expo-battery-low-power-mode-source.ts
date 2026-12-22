import { type LowPowerModeSource } from '#src/business/model/low-power-mode-source'
import { constant } from '#src/util/constant'

export class ExpoBatteryLowPowerModeSource implements LowPowerModeSource {
  async isLowPowerModeEnabled(): Promise<boolean> {
    const battery = await this._loadBattery()
    if (!battery) {
      return false
    }

    return battery.isLowPowerModeEnabledAsync()
  }

  subscribe(listener: (event: { lowPowerMode: boolean }) => void): { remove: () => void } {
    const subscriptionPromise = this._loadBattery()
      .then((battery) => {
        return battery?.addLowPowerModeListener(listener)
      })
      .catch(() => {
        return undefined
      })

    return {
      remove: () => {
        void subscriptionPromise.then((subscription) => {
          subscription?.remove()
        })
      },
    }
  }

  protected async _loadBattery(): Promise<typeof import('expo-battery') | undefined> {
    const { requireOptionalNativeModule } = await import('expo')
    if (!requireOptionalNativeModule(constant.lowPowerMode.nativeModuleName)) {
      return undefined
    }

    return import('expo-battery')
  }
}

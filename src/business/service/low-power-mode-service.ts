import { type LowPowerModeSource } from '#src/business/model/low-power-mode-source'

export class LowPowerModeService {
  protected readonly _source: LowPowerModeSource
  protected readonly _subscription: ReturnType<LowPowerModeSource['subscribe']> | undefined
  protected _eventCount: number
  protected _isEnabled: boolean

  constructor(params: { source: LowPowerModeSource }) {
    const { source } = params
    this._eventCount = 0
    this._isEnabled = false
    this._source = source
    this._subscription = this._subscribeToSource()
    void this.refresh()
  }

  isLowPowerModeEnabled(): boolean {
    return this._isEnabled
  }

  async refresh(): Promise<boolean> {
    const eventCountBeforeRead = this._eventCount
    try {
      const isEnabled = await this._source.isLowPowerModeEnabled()
      if (this._eventCount === eventCountBeforeRead) {
        this._isEnabled = isEnabled
      }
    } catch {
      return this._isEnabled
    }

    return this._isEnabled
  }

  destroy(): void {
    this._subscription?.remove()
  }

  protected _subscribeToSource(): ReturnType<LowPowerModeSource['subscribe']> | undefined {
    try {
      return this._source.subscribe((event) => {
        this._eventCount += 1
        this._isEnabled = event.lowPowerMode
      })
    } catch {
      return undefined
    }
  }
}

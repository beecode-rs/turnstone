export type LowPowerModeSource = {
  isLowPowerModeEnabled: () => Promise<boolean>
  subscribe: (listener: (event: { lowPowerMode: boolean }) => void) => { remove: () => void }
}

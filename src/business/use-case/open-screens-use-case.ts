import { type OpenScreensRecord } from '#src/business/model/open-screens'
import { OpenScreensDal } from '#src/dal/mmkv/open-screens-dal'

const openScreensDal = new OpenScreensDal()

export const openScreensUseCase = {
  loadOpenScreens(params: { hostId: string }): OpenScreensRecord | undefined {
    const { hostId } = params

    return openScreensDal.read({ hostId }) ?? undefined
  },

  persistOpenScreens(params: { hostId: string; record: OpenScreensRecord }): void {
    openScreensDal.write({ hostId: params.hostId, record: params.record })
  },

  removeOpenScreens(params: { hostId: string }): void {
    const { hostId } = params
    openScreensDal.remove({ hostId })
  },
}

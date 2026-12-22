import { type SshTransport } from '#src/business/model/ssh-transport'
import { CapabilityProbeService } from '#src/business/service/capability-probe-service'
import {
  type ChangeWatcherDirectoryChange,
  type ChangeWatcherFileChange,
  ChangeWatcherService,
} from '#src/business/service/change-watcher-service'
import { RemoteExecService } from '#src/business/service/remote-exec-service'
import { TreeService } from '#src/business/service/tree-service'
import { serverConnectUseCase } from '#src/business/use-case/server-connect-use-case'

const remoteExecService = new RemoteExecService()

const changeWatcherService = new ChangeWatcherService({
  capabilityProbe: new CapabilityProbeService({ remoteExec: remoteExecService }),
  isLowPowerModeEnabled: () => {
    return serverConnectUseCase.isLowPowerModeEnabled()
  },
  treeService: new TreeService(),
})

serverConnectUseCase.subscribeToReconnect((event) => {
  changeWatcherService.updateTransport(event)
})
serverConnectUseCase.subscribeToResume((event) => {
  changeWatcherService.handleResume(event)
})

export const changeWatchUseCase = {
  notifyDirectoryFocus: (params: { hostId: string; isFocused: boolean }): void => {
    changeWatcherService.notifyDirectoryFocus(params)
  },

  notifyDirectoryPathsChanged: (params: { hostId: string }): void => {
    changeWatcherService.notifyDirectoryPathsChanged(params)
  },

  notifyFileFocus: (params: { hostId: string }): void => {
    changeWatcherService.notifyFileFocus(params)
  },

  watchDirectories: (params: {
    getPaths: () => string[]
    hostId: string
    isFocused: () => boolean
    onReconcile: (change: ChangeWatcherDirectoryChange) => void
    transport: SshTransport
  }): (() => void) => {
    return changeWatcherService.watchDirectories(params)
  },

  watchFile: (params: {
    hostId: string
    isFocused: () => boolean
    onChange: (change: ChangeWatcherFileChange) => void
    path: string
    transport: SshTransport
  }): (() => void) => {
    return changeWatcherService.watchFile(params)
  },
}

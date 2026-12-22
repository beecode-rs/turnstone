import { OpenFileKindMapper } from '#src/business/enum/open-file-kind-mapper-enum'
import { remotePathUtil } from '#src/util/remote-path-util'

export type OpenScreensState = {
  activeFilePath: string | null
  isDrawerOpen: boolean
  openFilePaths: string[]
}

export const OPEN_SCREENS_INITIAL_STATE: OpenScreensState = {
  activeFilePath: null,
  isDrawerOpen: false,
  openFilePaths: [],
}

type StoredOpenScreensRecord = {
  activeFilePath: string | null
  openFilePaths: string[]
  projectId?: string
}

export const openScreensUtil = {
  activateFile(params: { path: string | null; state: OpenScreensState }): OpenScreensState {
    const { path, state } = params
    if (path !== null && !state.openFilePaths.includes(path)) {
      return state
    }

    return { ...state, activeFilePath: path }
  },

  closeDrawer(params: { state: OpenScreensState }): OpenScreensState {
    const { state } = params
    if (!state.isDrawerOpen) {
      return state
    }

    return { ...state, isDrawerOpen: false }
  },

  closeFile(params: { path: string; state: OpenScreensState }): OpenScreensState {
    const { path, state } = params
    if (!state.openFilePaths.includes(path)) {
      return state
    }
    const openFilePaths = state.openFilePaths.filter((openFilePath) => {
      return openFilePath !== path
    })
    if (state.activeFilePath !== path) {
      return { ...state, openFilePaths }
    }

    return { ...state, activeFilePath: openFilePaths.at(-1) ?? null, openFilePaths }
  },

  openDrawer(params: { state: OpenScreensState }): OpenScreensState {
    const { state } = params
    if (state.isDrawerOpen) {
      return state
    }

    return { ...state, isDrawerOpen: true }
  },

  openFile(params: { path: string; state: OpenScreensState }): OpenScreensState {
    const { path, state } = params
    const openFilePaths = [
      ...state.openFilePaths.filter((openFilePath) => {
        return openFilePath !== path
      }),
      path,
    ]

    return { ...state, activeFilePath: path, openFilePaths }
  },

  resolveKind(params: { path: string }): OpenFileKindMapper {
    const { path } = params
    const fileName = remotePathUtil.toParts({ path }).at(-1) ?? ''
    const loweredFileName = fileName.toLowerCase()
    if (loweredFileName.endsWith('.md') || loweredFileName.endsWith('.markdown')) {
      return OpenFileKindMapper.MARKDOWN
    }
    if (loweredFileName.endsWith('.html') || loweredFileName.endsWith('.htm')) {
      return OpenFileKindMapper.HTML
    }
    if (loweredFileName.endsWith('.mermaid') || loweredFileName.endsWith('.mmd')) {
      return OpenFileKindMapper.MERMAID
    }
    if (loweredFileName.endsWith('.plantuml') || loweredFileName.endsWith('.pu') || loweredFileName.endsWith('.puml')) {
      return OpenFileKindMapper.PLANTUML
    }

    return OpenFileKindMapper.FILE
  },

  resolveLivePaths(params: {
    activeFilePath: string | null
    maxLiveCount: number
    openFilePaths: string[]
    recentPaths: string[]
  }): string[] {
    const { activeFilePath, maxLiveCount, openFilePaths, recentPaths } = params
    const activePaths = activeFilePath === null ? [] : [activeFilePath]
    const candidatePaths = [...activePaths, ...[...recentPaths].reverse()]

    return candidatePaths
      .filter((candidatePath, index) => {
        return openFilePaths.includes(candidatePath) && candidatePaths.indexOf(candidatePath) === index
      })
      .slice(0, maxLiveCount)
  },

  restoreFiles(params: { projectId?: string; record?: StoredOpenScreensRecord }): OpenScreensState {
    const { projectId, record } = params
    if (!record || record.projectId !== projectId) {
      return OPEN_SCREENS_INITIAL_STATE
    }

    return {
      activeFilePath: record.activeFilePath,
      isDrawerOpen: false,
      openFilePaths: record.openFilePaths,
    }
  },

  toRecord(params: { projectId?: string; state: OpenScreensState }): StoredOpenScreensRecord {
    const { projectId, state } = params

    return {
      activeFilePath: state.activeFilePath,
      openFilePaths: state.openFilePaths,
      projectId,
    }
  },

  touchRecentPaths(params: { openFilePaths: string[]; path: string | null; recentPaths: string[] }): string[] {
    const { openFilePaths, path, recentPaths } = params
    const keptPaths = recentPaths.filter((recentPath) => {
      return recentPath !== path && openFilePaths.includes(recentPath)
    })
    const touchedPaths = path !== null && openFilePaths.includes(path) ? [...keptPaths, path] : keptPaths
    const isUnchanged =
      touchedPaths.length === recentPaths.length &&
      touchedPaths.every((touchedPath, index) => {
        return touchedPath === recentPaths[index]
      })
    if (isUnchanged) {
      return recentPaths
    }

    return touchedPaths
  },
}

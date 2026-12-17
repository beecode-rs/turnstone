import {
  type JSX,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { openScreensUseCase } from '#src/business/use-case/open-screens-use-case'
import { OPEN_SCREENS_INITIAL_STATE, type OpenScreensState, openScreensUtil } from '#src/util/open-screens-util'

type OpenScreensProject = {
  hostId: string
  projectId: string | undefined
}

type OpenScreensContextValue = {
  activeFilePath: string | null
  activateFile: (params: { path: string | null }) => void
  closeDrawer: () => void
  closeFile: (params: { path: string }) => void
  enterProject: (params: OpenScreensProject) => void
  exitProject: () => void
  isDrawerOpen: boolean
  openDrawer: () => void
  openFile: (params: { path: string }) => void
  openFilePaths: string[]
  reset: () => void
}

const OpenScreensContext = createContext<OpenScreensContextValue | undefined>(undefined)

export const OpenScreensProvider = (props: { children: ReactNode }): JSX.Element => {
  const [state, setState] = useState<OpenScreensState>(OPEN_SCREENS_INITIAL_STATE)
  const projectRef = useRef<OpenScreensProject | undefined>(undefined)

  const activateFile = useCallback((params: { path: string | null }) => {
    setState((previous) => {
      return openScreensUtil.activateFile({ ...params, state: previous })
    })
  }, [])

  const closeDrawer = useCallback(() => {
    setState((previous) => {
      return openScreensUtil.closeDrawer({ state: previous })
    })
  }, [])

  const closeFile = useCallback((params: { path: string }) => {
    setState((previous) => {
      return openScreensUtil.closeFile({ ...params, state: previous })
    })
  }, [])

  const openDrawer = useCallback(() => {
    setState((previous) => {
      return openScreensUtil.openDrawer({ state: previous })
    })
  }, [])

  const openFile = useCallback((params: { path: string }) => {
    setState((previous) => {
      return openScreensUtil.openFile({ ...params, state: previous })
    })
  }, [])

  const reset = useCallback(() => {
    setState(OPEN_SCREENS_INITIAL_STATE)
  }, [])

  const enterProject = useCallback((params: OpenScreensProject) => {
    const { hostId, projectId } = params
    projectRef.current = { hostId, projectId }
    const record = openScreensUseCase.loadOpenScreens({ hostId })
    setState(openScreensUtil.restoreFiles({ projectId, record }))
  }, [])

  const exitProject = useCallback(() => {
    const project = projectRef.current
    projectRef.current = undefined
    setState(OPEN_SCREENS_INITIAL_STATE)
    if (!project) {
      return
    }
    openScreensUseCase.removeOpenScreens({ hostId: project.hostId })
  }, [])

  useEffect(() => {
    const project = projectRef.current
    if (!project) {
      return
    }
    if (state === OPEN_SCREENS_INITIAL_STATE) {
      return
    }
    openScreensUseCase.persistOpenScreens({
      hostId: project.hostId,
      record: openScreensUtil.toRecord({ projectId: project.projectId, state }),
    })
  }, [state])

  const contextValue = useMemo(() => {
    return {
      activateFile,
      activeFilePath: state.activeFilePath,
      closeDrawer,
      closeFile,
      enterProject,
      exitProject,
      isDrawerOpen: state.isDrawerOpen,
      openDrawer,
      openFile,
      openFilePaths: state.openFilePaths,
      reset,
    }
  }, [state, activateFile, closeDrawer, closeFile, enterProject, exitProject, openDrawer, openFile, reset])

  return <OpenScreensContext.Provider value={contextValue}>{props.children}</OpenScreensContext.Provider>
}

export const useOpenScreens = (): OpenScreensContextValue => {
  const contextValue = useContext(OpenScreensContext)

  if (!contextValue) {
    throw new Error('useOpenScreens requires OpenScreensProvider')
  }

  return contextValue
}

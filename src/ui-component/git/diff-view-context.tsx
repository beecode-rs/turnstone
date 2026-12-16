import { type JSX, type ReactNode, createContext, useContext, useEffect, useMemo, useState } from 'react'

import { GitDiffViewMapper } from '#src/business/enum/git-diff-view-mapper-enum'
import { GitDiffViewPreferenceService } from '#src/business/service/git-diff-view-preference-service'
import { gitDiffViewPreferenceStorage } from '#src/lib/async-storage'

interface DiffViewContextValue {
  diffView: GitDiffViewMapper
  saveDiffView: (diffView: GitDiffViewMapper) => Promise<void>
}

const DiffViewContext = createContext<DiffViewContextValue | undefined>(undefined)

export const DiffViewProvider = (props: { children: ReactNode }): JSX.Element => {
  const [diffView, setDiffView] = useState<GitDiffViewMapper>(GitDiffViewMapper.TREE)
  const gitDiffViewPreferenceService = useMemo(() => {
    return new GitDiffViewPreferenceService()
  }, [])

  useEffect(() => {
    void gitDiffViewPreferenceService
      .loadPreference({ storage: gitDiffViewPreferenceStorage })
      .then((loadedDiffView) => {
        setDiffView(loadedDiffView)
      })
  }, [gitDiffViewPreferenceService])

  const contextValue = useMemo(() => {
    return {
      diffView,
      saveDiffView: (nextDiffView: GitDiffViewMapper) => {
        return gitDiffViewPreferenceService
          .savePreference({ diffView: nextDiffView, storage: gitDiffViewPreferenceStorage })
          .then(() => {
            setDiffView(nextDiffView)
          })
      },
    }
  }, [diffView, gitDiffViewPreferenceService])

  return <DiffViewContext.Provider value={contextValue}>{props.children}</DiffViewContext.Provider>
}

export const useDiffView = (): DiffViewContextValue => {
  const contextValue = useContext(DiffViewContext)

  if (!contextValue) {
    throw new Error('useDiffView requires DiffViewProvider')
  }

  return contextValue
}

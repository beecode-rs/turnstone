import { useEffect, useRef, useState } from 'react'

import { type GitDiffModeMapper } from '#src/business/enum/git-diff-mode-mapper-enum'
import { type GitDiffScopeMapper } from '#src/business/enum/git-diff-scope-mapper-enum'
import { type GitDiffFilePatch } from '#src/business/model/git-diff'
import { type GitStatusChange } from '#src/business/model/git-status'
import { gitScreenUseCase } from '#src/business/use-case/git-screen-use-case'
import { serverConnectUseCase } from '#src/business/use-case/server-connect-use-case'
import { gitTreeStatusUtil } from '#src/util/git-tree-status-util'

export type GitFilePatchResult = {
  errorMessage: string | null
  isLoading: boolean
  patch: GitDiffFilePatch | null
}

const resolveErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message
  }

  return String(error)
}

export const useGitFilePatch = (props: {
  change: GitStatusChange
  diffMode: GitDiffModeMapper
  diffScope: GitDiffScopeMapper
  hostId: string
  refreshToken: number
  repoRoot: string
}): GitFilePatchResult => {
  const { change, diffMode, diffScope, hostId, refreshToken, repoRoot } = props
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [patch, setPatch] = useState<GitDiffFilePatch | null>(null)
  const loadedKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (gitTreeStatusUtil.isUntrackedFolder({ change })) {
      setIsLoading(false)

      return
    }
    const cancelState = { isCancelled: false }
    const patchKey = `${hostId}:${diffMode}:${diffScope}:${repoRoot}:${change.path}`
    const isSamePatch = loadedKeyRef.current === patchKey
    loadedKeyRef.current = patchKey

    setIsLoading(true)
    setErrorMessage(null)
    if (!isSamePatch) {
      setPatch(null)
    }
    void serverConnectUseCase
      .getTransport({ hostId })
      .then((transport) => {
        return gitScreenUseCase.loadFilePatch({ change, diffMode, diffScope, repoRoot, transport })
      })
      .then((nextPatch) => {
        if (cancelState.isCancelled) {
          return
        }
        setPatch(nextPatch)
      })
      .catch((error: unknown) => {
        if (cancelState.isCancelled) {
          return
        }
        setErrorMessage(resolveErrorMessage(error))
      })
      .finally(() => {
        if (cancelState.isCancelled) {
          return
        }
        setIsLoading(false)
      })

    return () => {
      cancelState.isCancelled = true
    }
  }, [change.path, change.type, diffMode, diffScope, hostId, refreshToken, repoRoot])

  return { errorMessage, isLoading, patch }
}

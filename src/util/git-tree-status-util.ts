import { GitStatusChangeTypeMapper } from '#src/business/enum/git-status-change-type-mapper-enum'
import { GitTreeStatusKindMapper } from '#src/business/enum/git-tree-status-kind-mapper-enum'
import { type GitStatusChange } from '#src/business/model/git-status'
import { remotePathUtil } from '#src/util/remote-path-util'

export type GitTreeStatusChange = {
  path: string
  type: GitStatusChangeTypeMapper
}

const gitTreeStatusUtil = {
  _toChangedDirPath(params: { absolutePath: string; change: GitTreeStatusChange }): string {
    const { absolutePath, change } = params
    if (gitTreeStatusUtil.isUntrackedFolder({ change })) {
      return absolutePath
    }

    return remotePathUtil.toParentDir({ path: absolutePath })
  },
  _toTrackedChangeKind(params: { change: GitStatusChange }): GitTreeStatusKindMapper {
    const { change } = params
    const statusLetters = `${change.indexStatus ?? ''}${change.worktreeStatus ?? ''}`
    if (statusLetters.includes('A')) {
      return GitTreeStatusKindMapper.ADDED
    }
    if (statusLetters.includes('D')) {
      return GitTreeStatusKindMapper.REMOVED
    }

    return GitTreeStatusKindMapper.CHANGED
  },
  _withChangedDirs(params: {
    map: Record<string, GitTreeStatusKindMapper>
    path: string
  }): Record<string, GitTreeStatusKindMapper> {
    const { map, path } = params

    return remotePathUtil
      .toAncestorDirPaths({ path })
      .reduce<Record<string, GitTreeStatusKindMapper>>((mapWithDirs, dirPath) => {
        if (dirPath in mapWithDirs) {
          return mapWithDirs
        }

        return { ...mapWithDirs, [dirPath]: GitTreeStatusKindMapper.CONTAINS_CHANGES }
      }, map)
  },
  isUntrackedFolder(params: { change: GitTreeStatusChange }): boolean {
    const { change } = params

    return change.type === GitStatusChangeTypeMapper.UNTRACKED && change.path.endsWith('/')
  },
  toAbsoluteTreePath(params: { path: string; repoRoot: string }): string {
    const { path, repoRoot } = params
    const trimmedRoot = repoRoot.replace(/\/+$/, '')
    const trimmedPath = path.replace(/^\/+/, '')

    return `${trimmedRoot}/${trimmedPath}`
  },
  toChangeStatusKind(params: { change: GitStatusChange | null }): GitTreeStatusKindMapper | null {
    const { change } = params
    if (change === null) {
      return null
    }
    switch (change.type) {
      case GitStatusChangeTypeMapper.CHANGED: {
        return gitTreeStatusUtil._toTrackedChangeKind({ change })
      }
      case GitStatusChangeTypeMapper.IGNORED: {
        return null
      }
      case GitStatusChangeTypeMapper.RENAMED: {
        return gitTreeStatusUtil._toTrackedChangeKind({ change })
      }
      case GitStatusChangeTypeMapper.UNMERGED: {
        return gitTreeStatusUtil._toTrackedChangeKind({ change })
      }
      case GitStatusChangeTypeMapper.UNTRACKED: {
        return GitTreeStatusKindMapper.UNTRACKED
      }
      default: {
        throw new Error('Unsupported git status change type')
      }
    }
  },
  toPathStatusMap(params: { changes: GitStatusChange[]; repoRoot: string }): Record<string, GitTreeStatusKindMapper> {
    const { changes, repoRoot } = params

    return changes.reduce<Record<string, GitTreeStatusKindMapper>>((map, change) => {
      const statusKind = gitTreeStatusUtil.toChangeStatusKind({ change })
      if (statusKind === null) {
        return map
      }
      const absolutePath = gitTreeStatusUtil.toAbsoluteTreePath({ path: change.path, repoRoot })
      const mapWithChangedDirs = gitTreeStatusUtil._withChangedDirs({
        map,
        path: gitTreeStatusUtil._toChangedDirPath({ absolutePath, change }),
      })

      return { ...mapWithChangedDirs, [absolutePath]: statusKind }
    }, {})
  },
  toRepoRelativePath(params: { path: string; repoRoot: string }): string | null {
    const { path, repoRoot } = params
    const repoRootWithoutSlashes = repoRoot.replace(/\/+$/, '')
    if (path === repoRootWithoutSlashes) {
      return null
    }
    if (!path.startsWith(`${repoRootWithoutSlashes}/`)) {
      return null
    }
    const relativePath = path.slice(repoRootWithoutSlashes.length + 1)
    if (relativePath === '') {
      return null
    }

    return relativePath
  },
}

export { gitTreeStatusUtil }

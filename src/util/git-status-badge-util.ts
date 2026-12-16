import { GitStatusChangeTypeMapper } from '#src/business/enum/git-status-change-type-mapper-enum'
import { type GitStatusChange } from '#src/business/model/git-status'

export const gitStatusBadgeUtil = {
  toBadgeText(params: { change: GitStatusChange }): string {
    const { change } = params
    switch (change.type) {
      case GitStatusChangeTypeMapper.CHANGED: {
        return `${change.indexStatus ?? ''}${change.worktreeStatus ?? ''}`.trim()
      }
      case GitStatusChangeTypeMapper.IGNORED: {
        return '!'
      }
      case GitStatusChangeTypeMapper.RENAMED: {
        return 'R'
      }
      case GitStatusChangeTypeMapper.UNMERGED: {
        return 'U'
      }
      case GitStatusChangeTypeMapper.UNTRACKED: {
        return '?'
      }
      default: {
        throw new Error('Unsupported change type')
      }
    }
  },
}

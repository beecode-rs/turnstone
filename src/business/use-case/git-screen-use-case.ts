import { GitDiffLayoutMapper } from '#src/business/enum/git-diff-layout-mapper-enum'
import { type GitDiffModeMapper } from '#src/business/enum/git-diff-mode-mapper-enum'
import { GitDiffScopeMapper } from '#src/business/enum/git-diff-scope-mapper-enum'
import { GitStatusChangeTypeMapper } from '#src/business/enum/git-status-change-type-mapper-enum'
import { type GitDiffFilePatch } from '#src/business/model/git-diff'
import { type GitStatusChange } from '#src/business/model/git-status'
import { type SshTransport } from '#src/business/model/ssh-transport'
import { FileReadService } from '#src/business/service/file-read-service'
import { GitDiffService } from '#src/business/service/git-diff-service'
import { GitUntrackedPatchService } from '#src/business/service/git-untracked-patch-service'
import { RemoteExecService } from '#src/business/service/remote-exec-service'
import { DiffLayoutDal } from '#src/dal/mmkv/diff-layout-dal'
import { DiffScopeDal } from '#src/dal/mmkv/diff-scope-dal'

const diffLayoutDal = new DiffLayoutDal()
const diffScopeDal = new DiffScopeDal()
const fileReadService = new FileReadService()
const gitDiffService = new GitDiffService({ remoteExec: new RemoteExecService() })
const gitUntrackedPatchService = new GitUntrackedPatchService({ fileRead: fileReadService })

export const gitScreenUseCase = {
  loadDiffLayout: (): GitDiffLayoutMapper => {
    return diffLayoutDal.read() ?? GitDiffLayoutMapper.UNIFIED
  },

  loadDiffScope: (): GitDiffScopeMapper => {
    return diffScopeDal.read() ?? GitDiffScopeMapper.CHANGES
  },

  loadExpandableFilePatch: (params: {
    change: GitStatusChange
    diffMode: GitDiffModeMapper
    repoRoot: string
    transport: SshTransport
  }): Promise<GitDiffFilePatch | null> => {
    const { change, diffMode, repoRoot, transport } = params
    if (change.type === GitStatusChangeTypeMapper.UNTRACKED) {
      return gitUntrackedPatchService.getPatch({ path: change.path, repoRoot, transport })
    }

    return gitDiffService.getExpandableFilePatch({ mode: diffMode, path: change.path, repoRoot, transport })
  },

  loadFilePatch: (params: {
    change: GitStatusChange
    diffMode: GitDiffModeMapper
    diffScope: GitDiffScopeMapper
    repoRoot: string
    transport: SshTransport
  }): Promise<GitDiffFilePatch | null> => {
    const { change, diffMode, diffScope, repoRoot, transport } = params
    if (change.type === GitStatusChangeTypeMapper.UNTRACKED) {
      return gitUntrackedPatchService.getPatch({ path: change.path, repoRoot, transport })
    }

    return gitDiffService.getFilePatch({ mode: diffMode, path: change.path, repoRoot, scope: diffScope, transport })
  },

  persistDiffLayout: (params: { layout: GitDiffLayoutMapper }): void => {
    diffLayoutDal.write({ layout: params.layout })
  },

  persistDiffScope: (params: { scope: GitDiffScopeMapper }): void => {
    diffScopeDal.write({ scope: params.scope })
  },
}

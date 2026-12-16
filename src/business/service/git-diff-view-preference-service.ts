import { GitDiffViewMapper } from '#src/business/enum/git-diff-view-mapper-enum'
import { type GitDiffViewPreferenceStorage } from '#src/business/model/git-diff-view-preference'

export class GitDiffViewPreferenceService {
  parsePreference(params: { value: string | null }): GitDiffViewMapper {
    const { value } = params
    switch (value) {
      case GitDiffViewMapper.LIST:
        return GitDiffViewMapper.LIST
      default:
        return GitDiffViewMapper.TREE
    }
  }

  async loadPreference(params: { storage: GitDiffViewPreferenceStorage }): Promise<GitDiffViewMapper> {
    const { storage } = params
    const storedValue = await storage.readPreference()

    return this.parsePreference({ value: storedValue })
  }

  async savePreference(params: { diffView: GitDiffViewMapper; storage: GitDiffViewPreferenceStorage }): Promise<void> {
    const { diffView, storage } = params
    await storage.writePreference({ value: diffView })
  }
}

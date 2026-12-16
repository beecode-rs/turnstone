import { FileCapReachedError, type FileOpenResult } from '#src/business/model/file-content'
import { type GitDiffFilePatch } from '#src/business/model/git-diff'
import { type SshTransport } from '#src/business/model/ssh-transport'
import { type FileReadService } from '#src/business/service/file-read-service'
import { gitDiffParseUtil } from '#src/util/git-diff-parse-util'
import { remotePathUtil } from '#src/util/remote-path-util'

type UntrackedContent = {
  isBinary: boolean
  isTruncated: boolean
  text: string
}

export class GitUntrackedPatchService {
  protected readonly _fileRead: FileReadService

  constructor(params: { fileRead: FileReadService }) {
    this._fileRead = params.fileRead
  }

  async getPatch(params: { path: string; repoRoot: string; transport: SshTransport }): Promise<GitDiffFilePatch> {
    const { path, repoRoot, transport } = params
    const openResult = await this._fileRead.openFile({
      path: remotePathUtil.join({ dir: repoRoot, name: path }),
      transport,
    })
    const content = await this._readContent({ openResult, text: '', transport })

    return this._toPatch({ content, path })
  }

  protected async _readContent(params: {
    openResult: FileOpenResult
    text: string
    transport: SshTransport
  }): Promise<UntrackedContent> {
    const { openResult, text, transport } = params
    if (openResult.content.isBinary) {
      return { isBinary: true, isTruncated: false, text: '' }
    }
    const nextText = `${text}${openResult.content.text}`
    if (openResult.state === null || openResult.content.isCapReached) {
      return { isBinary: false, isTruncated: openResult.content.hasMore, text: nextText }
    }

    try {
      const nextResult = await this._fileRead.loadMore({ state: openResult.state, transport })

      return await this._readContent({ openResult: nextResult, text: nextText, transport })
    } catch (error: unknown) {
      if (error instanceof FileCapReachedError) {
        return { isBinary: false, isTruncated: true, text: nextText }
      }

      throw error
    }
  }

  protected _toPatch(params: { content: UntrackedContent; path: string }): GitDiffFilePatch {
    const { content, path } = params
    if (content.isBinary) {
      return { additions: 0, deletions: 0, from: null, hunks: [], to: path }
    }

    return gitDiffParseUtil.toAddedPatch({ content: content.text, isTruncated: content.isTruncated, path })
  }
}

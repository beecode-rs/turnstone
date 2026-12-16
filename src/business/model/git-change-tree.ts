import { type GitStatusChange } from '#src/business/model/git-status'

export type GitChangeTreeRow = {
  change: GitStatusChange | null
  depth: number
  isDir: boolean
  isExpanded: boolean
  name: string
  path: string
  rowKey: string
}

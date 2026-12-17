import { type GitChangeTreeRow } from '#src/business/model/git-change-tree'
import { type GitStatusChange } from '#src/business/model/git-status'
import { gitTreeStatusUtil } from '#src/util/git-tree-status-util'
import { naturalSortUtil } from '#src/util/natural-sort-util'

type GitChangeTreeNode = {
  change: GitStatusChange | null
  children: GitChangeTreeNode[]
  isDir: boolean
  name: string
  path: string
}

export class GitChangeTreeService {
  buildRows(params: {
    changes: GitStatusChange[]
    expandedPaths: Record<string, boolean | undefined>
  }): GitChangeTreeRow[] {
    const root = this._toDirNode({ name: '', path: '' })
    const populatedRoot = params.changes
      .filter((change) => {
        return this._toSegments({ path: change.path }).length > 0
      })
      .reduce((node, change) => {
        return this._withInsertedChange({ change, node, segments: this._toSegments({ path: change.path }) })
      }, root)

    return this._collectRows({ depth: 0, expandedPaths: params.expandedPaths, node: populatedRoot })
  }

  toDirPaths(params: { path: string }): string[] {
    const segments = this._toSegments({ path: params.path })

    return segments.slice(0, -1).map((_segment, index) => {
      return segments.slice(0, index + 1).join('/')
    })
  }

  protected _collectRows(params: {
    depth: number
    expandedPaths: Record<string, boolean | undefined>
    node: GitChangeTreeNode
  }): GitChangeTreeRow[] {
    return this._sortNodes({ nodes: params.node.children }).reduce<GitChangeTreeRow[]>((rows, child) => {
      const node = this._toCompactedNode({ node: child })
      const row = this._toRow({ depth: params.depth, expandedPaths: params.expandedPaths, node })
      if (!row.isExpanded) {
        return [...rows, row]
      }

      return [
        ...rows,
        row,
        ...this._collectRows({ depth: params.depth + 1, expandedPaths: params.expandedPaths, node }),
      ]
    }, [])
  }

  protected _compareByKind(params: { isLeftDir: boolean }): number {
    if (params.isLeftDir) {
      return -1
    }

    return 1
  }

  protected _compareNodes(params: { left: GitChangeTreeNode; right: GitChangeTreeNode }): number {
    if (params.left.isDir !== params.right.isDir) {
      return this._compareByKind({ isLeftDir: params.left.isDir })
    }

    return naturalSortUtil.compare(params.left.name, params.right.name)
  }

  protected _findDirNode(params: { name: string; node: GitChangeTreeNode }): GitChangeTreeNode | undefined {
    return params.node.children.find((child) => {
      return child.isDir && child.name === params.name
    })
  }

  protected _hasSingleFolderChild(params: { node: GitChangeTreeNode }): boolean {
    const { node } = params
    const [onlyChild] = node.children

    return node.children.length === 1 && this._isFolderEntry({ node: onlyChild })
  }

  protected _isFolderEntry(params: { node: GitChangeTreeNode }): boolean {
    const { node } = params
    if (node.isDir) {
      return true
    }

    return node.change !== null && gitTreeStatusUtil.isUntrackedFolder({ change: node.change })
  }

  protected _joinPath(params: { parentPath: string; segment: string }): string {
    if (params.parentPath === '') {
      return params.segment
    }

    return `${params.parentPath}/${params.segment}`
  }

  protected _sortNodes(params: { nodes: GitChangeTreeNode[] }): GitChangeTreeNode[] {
    const sortedNodes = [...params.nodes]

    sortedNodes.sort((left, right) => {
      return this._compareNodes({ left, right })
    })

    return sortedNodes
  }

  protected _toCompactedNode(params: { node: GitChangeTreeNode }): GitChangeTreeNode {
    const { node } = params
    if (!node.isDir || !this._hasSingleFolderChild({ node })) {
      return node
    }
    const [folderChild] = node.children
    const compactedChild = this._toCompactedNode({ node: folderChild })

    return { ...compactedChild, name: this._joinPath({ parentPath: node.name, segment: compactedChild.name }) }
  }

  protected _toDirNode(params: { name: string; path: string }): GitChangeTreeNode {
    return { change: null, children: [], isDir: true, name: params.name, path: params.path }
  }

  protected _toFileName(params: { change: GitStatusChange }): string {
    const { change } = params
    const fileName = this._toLastName({ path: change.path })
    if (change.origPath !== null) {
      return this._toRenameLabel({ fileName, newFilePath: change.path, origPath: change.origPath })
    }
    if (change.path.endsWith('/')) {
      return `${fileName}/`
    }

    return fileName
  }

  protected _toFileNode(params: { change: GitStatusChange; path: string }): GitChangeTreeNode {
    return {
      change: params.change,
      children: [],
      isDir: false,
      name: this._toFileName({ change: params.change }),
      path: params.path,
    }
  }

  protected _toLastName(params: { path: string }): string {
    return this._toSegments({ path: params.path }).at(-1) ?? ''
  }

  protected _toParentPath(params: { path: string }): string {
    return this._toSegments({ path: params.path }).slice(0, -1).join('/')
  }

  protected _toRenameLabel(params: { fileName: string; newFilePath: string; origPath: string }): string {
    const { fileName, newFilePath, origPath } = params
    const isSameDirectory = this._toParentPath({ path: newFilePath }) === this._toParentPath({ path: origPath })
    if (!isSameDirectory) {
      return `${origPath} → ${newFilePath}`
    }

    return `${this._toLastName({ path: origPath })} → ${fileName}`
  }

  protected _toRow(params: {
    depth: number
    expandedPaths: Record<string, boolean | undefined>
    node: GitChangeTreeNode
  }): GitChangeTreeRow {
    const { node } = params

    return {
      change: node.change,
      depth: params.depth,
      isDir: node.isDir,
      isExpanded: node.isDir && (params.expandedPaths[node.path] ?? false),
      name: node.name,
      path: node.path,
      rowKey: this._toRowKey({ node }),
    }
  }

  protected _toRowKey(params: { node: GitChangeTreeNode }): string {
    if (params.node.isDir) {
      return `dir:${params.node.path}`
    }

    return `file:${params.node.path}`
  }

  protected _toSegments(params: { path: string }): string[] {
    return params.path.split('/').filter((segment) => {
      return segment !== ''
    })
  }

  protected _withChild(params: {
    child: GitChangeTreeNode
    node: GitChangeTreeNode
    previousChild: GitChangeTreeNode | null
  }): GitChangeTreeNode {
    if (params.previousChild === null) {
      return { ...params.node, children: [...params.node.children, params.child] }
    }

    return {
      ...params.node,
      children: params.node.children.map((existingChild) => {
        if (existingChild === params.previousChild) {
          return params.child
        }

        return existingChild
      }),
    }
  }

  protected _withInsertedChange(params: {
    change: GitStatusChange
    node: GitChangeTreeNode
    segments: string[]
  }): GitChangeTreeNode {
    const [segment, ...remainingSegments] = params.segments
    const childPath = this._joinPath({ parentPath: params.node.path, segment })
    if (remainingSegments.length === 0) {
      return this._withChild({
        child: this._toFileNode({ change: params.change, path: childPath }),
        node: params.node,
        previousChild: null,
      })
    }
    const existingDirNode = this._findDirNode({ name: segment, node: params.node })
    const dirNode = existingDirNode ?? this._toDirNode({ name: segment, path: childPath })
    const populatedDirNode = this._withInsertedChange({
      change: params.change,
      node: dirNode,
      segments: remainingSegments,
    })

    return this._withChild({
      child: populatedDirNode,
      node: params.node,
      previousChild: existingDirNode ?? null,
    })
  }
}

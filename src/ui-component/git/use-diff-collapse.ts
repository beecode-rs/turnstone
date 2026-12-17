import { useCallback, useMemo, useState } from 'react'

import { type GitDiffFilePatch } from '#src/business/model/git-diff'
import { type DiffViewCollapse } from '#src/ui-component/git/diff-view'
import { constant } from '#src/util/constant'
import { type DiffCollapseHunk, type DiffCollapseRevealedLines, DiffCollapseUtil } from '#src/util/diff-collapse-util'

export type DiffCollapseState = {
  expandAll: () => void
  hiddenLinesCount: number
  view: DiffViewCollapse
}

const diffCollapseUtil = new DiffCollapseUtil()

export const useDiffCollapse = (props: { patch: GitDiffFilePatch | null }): DiffCollapseState => {
  const { patch } = props
  const [revealedLinesByKey, setRevealedLinesByKey] = useState<Record<string, DiffCollapseRevealedLines | undefined>>(
    {},
  )
  const collapsedHunks = useMemo((): DiffCollapseHunk[] => {
    return diffCollapseUtil.toCollapsedHunks({
      expandLines: constant.gitDiff.gapExpandLines,
      hunks: patch?.hunks ?? [],
      revealedLinesByKey,
    })
  }, [patch, revealedLinesByKey])
  const hiddenLinesCount = useMemo((): number => {
    return diffCollapseUtil.toHiddenLinesCount({ collapsedHunks })
  }, [collapsedHunks])

  const onPressBar: DiffViewCollapse['onPressBar'] = useCallback((params) => {
    const { bar, key } = params
    setRevealedLinesByKey((previous) => {
      const revealedLines = previous[key] ?? { down: 0, up: 0 }

      return { ...previous, [key]: { ...revealedLines, [bar.direction]: bar.nextRevealedLines } }
    })
  }, [])

  const expandAll = useCallback((): void => {
    setRevealedLinesByKey((previous) => {
      return diffCollapseUtil.toExpandedLinesByKey({ collapsedHunks, revealedLinesByKey: previous })
    })
  }, [collapsedHunks])

  const view = useMemo((): DiffViewCollapse => {
    return { collapsedHunks, onPressBar }
  }, [collapsedHunks, onPressBar])

  return { expandAll, hiddenLinesCount, view }
}

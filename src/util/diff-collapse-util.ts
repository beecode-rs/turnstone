import { GitDiffChangeTypeMapper } from '#src/business/enum/git-diff-change-type-mapper-enum'
import { GitDiffExpandDirectionMapper } from '#src/business/enum/git-diff-expand-direction-mapper-enum'
import { type DiffSplitLine } from '#src/util/diff-split-util'

export type DiffCollapseBlock = DiffCollapseGap | DiffCollapseLines

export type DiffCollapseGap = {
  bars: DiffCollapseGapBar[]
  hiddenLines: number
  key: string
  type: 'gap'
}

export type DiffCollapseGapBar = {
  direction: GitDiffExpandDirectionMapper
  label: string
  nextRevealedLines: number
}

export type DiffCollapseHunk = {
  blocks: DiffCollapseBlock[]
  content: string
}

export type DiffCollapseRevealedLines = Record<GitDiffExpandDirectionMapper, number>

type DiffCollapseLines = {
  changes: DiffSplitLine[]
  type: 'lines'
}

type DiffCollapseSourceHunk = {
  changes: DiffSplitLine[]
  content: string
}

type LinesRange = {
  changes: DiffSplitLine[]
  endIndex: number
  startIndex: number
}

type RevealedLinesByKey = Record<string, DiffCollapseRevealedLines | undefined>

type RunLayout = {
  hiddenLines: number
  isChangedAfter: boolean
  isChangedBefore: boolean
  revealedLines: DiffCollapseRevealedLines
}

type RunParams = {
  changes: DiffSplitLine[]
  endIndex: number
  expandLines: number
  hunkIndex: number
  revealedLinesByKey: RevealedLinesByKey
  segmentStartIndex: number
  startIndex: number
}

type RunStep = {
  blocks: DiffCollapseBlock[]
  segmentStartIndex: number
}

export class DiffCollapseUtil {
  toCollapsedHunks(params: {
    expandLines: number
    hunks: DiffCollapseSourceHunk[]
    revealedLinesByKey: RevealedLinesByKey
  }): DiffCollapseHunk[] {
    const { expandLines, hunks, revealedLinesByKey } = params

    return hunks.map((hunk, hunkIndex): DiffCollapseHunk => {
      return {
        blocks: this._toHunkBlocks({ changes: hunk.changes, expandLines, hunkIndex, revealedLinesByKey }),
        content: hunk.content,
      }
    })
  }

  toExpandedLinesByKey(params: {
    collapsedHunks: DiffCollapseHunk[]
    revealedLinesByKey: RevealedLinesByKey
  }): RevealedLinesByKey {
    const { collapsedHunks, revealedLinesByKey } = params

    return this._toGaps({ collapsedHunks }).reduce<RevealedLinesByKey>((expandedLinesByKey, gap) => {
      return {
        ...expandedLinesByKey,
        [gap.key]: this._toExpandedLines({ gap, revealedLines: expandedLinesByKey[gap.key] }),
      }
    }, revealedLinesByKey)
  }

  toHiddenLinesCount(params: { collapsedHunks: DiffCollapseHunk[] }): number {
    const { collapsedHunks } = params

    return this._toGaps({ collapsedHunks }).reduce((count, gap) => {
      return count + gap.hiddenLines
    }, 0)
  }

  protected _isCollapsible(params: { layout: RunLayout }): boolean {
    const { layout } = params

    return layout.hiddenLines > 0 && (layout.isChangedBefore || layout.isChangedAfter)
  }

  protected _isRunStart(params: { changeIndex: number; changes: DiffSplitLine[] }): boolean {
    const { changeIndex, changes } = params
    if (changeIndex === 0) {
      return true
    }
    const change = changes[changeIndex]
    const previousChange = changes[changeIndex - 1]

    return this._isUnchanged({ change }) !== this._isUnchanged({ change: previousChange })
  }

  protected _isUnchanged(params: { change: DiffSplitLine }): boolean {
    const { change } = params

    return change.type === GitDiffChangeTypeMapper.NORMAL
  }

  protected _toBar(params: {
    direction: GitDiffExpandDirectionMapper
    expandLines: number
    layout: RunLayout
  }): DiffCollapseGapBar {
    const { direction, expandLines, layout } = params
    const revealedLines = layout.revealedLines[direction]

    return {
      direction,
      label: this._toBarLabel({ expandLines, hiddenLines: layout.hiddenLines }),
      nextRevealedLines: revealedLines + Math.min(expandLines, layout.hiddenLines),
    }
  }

  protected _toBarLabel(params: { expandLines: number; hiddenLines: number }): string {
    const { expandLines, hiddenLines } = params
    if (hiddenLines === 1) {
      return 'Show 1 hidden line'
    }
    if (hiddenLines <= expandLines) {
      return `Show ${String(hiddenLines)} hidden lines`
    }

    return `Show ${String(expandLines)} of ${String(hiddenLines)} hidden lines`
  }

  protected _toExpandedLines(params: {
    gap: DiffCollapseGap
    revealedLines: DiffCollapseRevealedLines | undefined
  }): DiffCollapseRevealedLines {
    const { gap, revealedLines } = params

    return {
      down: (revealedLines?.down ?? 0) + gap.hiddenLines,
      up: revealedLines?.up ?? 0,
    }
  }

  protected _toGap(params: RunParams & { layout: RunLayout }): DiffCollapseGap {
    const { expandLines, hunkIndex, layout, startIndex } = params

    return {
      bars: [
        ...this._toShownBars({
          direction: GitDiffExpandDirectionMapper.DOWN,
          expandLines,
          isShown: layout.isChangedBefore,
          layout,
        }),
        ...this._toShownBars({
          direction: GitDiffExpandDirectionMapper.UP,
          expandLines,
          isShown: layout.isChangedAfter,
          layout,
        }),
      ],
      hiddenLines: layout.hiddenLines,
      key: this._toGapKey({ hunkIndex, startIndex }),
      type: 'gap',
    }
  }

  protected _toGapKey(params: { hunkIndex: number; startIndex: number }): string {
    const { hunkIndex, startIndex } = params

    return `${String(hunkIndex)}:${String(startIndex)}`
  }

  protected _toGaps(params: { collapsedHunks: DiffCollapseHunk[] }): DiffCollapseGap[] {
    const { collapsedHunks } = params

    return collapsedHunks.flatMap((hunk): DiffCollapseGap[] => {
      return hunk.blocks.flatMap((block): DiffCollapseGap[] => {
        if (block.type !== 'gap') {
          return []
        }

        return [block]
      })
    })
  }

  protected _toHunkBlocks(params: {
    changes: DiffSplitLine[]
    expandLines: number
    hunkIndex: number
    revealedLinesByKey: RevealedLinesByKey
  }): DiffCollapseBlock[] {
    const { changes } = params
    const startIndices = this._toRunStartIndices({ changes })
    const blocks: DiffCollapseBlock[] = []
    const segmentStartIndex = startIndices.reduce((previousStartIndex, startIndex, runIndex): number => {
      const runStep = this._toRunStep({
        ...params,
        endIndex: startIndices[runIndex + 1] ?? changes.length,
        segmentStartIndex: previousStartIndex,
        startIndex,
      })
      blocks.push(...runStep.blocks)

      return runStep.segmentStartIndex
    }, 0)

    return [...blocks, ...this._toLinesBlocks({ changes, endIndex: changes.length, startIndex: segmentStartIndex })]
  }

  protected _toLinesBlocks(params: LinesRange): DiffCollapseBlock[] {
    const { changes, endIndex, startIndex } = params
    if (endIndex <= startIndex) {
      return []
    }

    return [{ changes: changes.slice(startIndex, endIndex), type: 'lines' }]
  }

  protected _toRunLayout(params: RunParams): RunLayout {
    const { changes, endIndex, hunkIndex, revealedLinesByKey, startIndex } = params
    const runLength = endIndex - startIndex
    const revealedLines = revealedLinesByKey[this._toGapKey({ hunkIndex, startIndex })]
    const revealedDownLines = Math.min(revealedLines?.down ?? 0, runLength)
    const revealedUpLines = Math.min(revealedLines?.up ?? 0, runLength - revealedDownLines)

    return {
      hiddenLines: runLength - revealedDownLines - revealedUpLines,
      isChangedAfter: endIndex < changes.length,
      isChangedBefore: startIndex > 0,
      revealedLines: { down: revealedDownLines, up: revealedUpLines },
    }
  }

  protected _toRunStartIndices(params: { changes: DiffSplitLine[] }): number[] {
    const { changes } = params

    return changes.flatMap((_change, changeIndex): number[] => {
      if (this._isRunStart({ changeIndex, changes })) {
        return [changeIndex]
      }

      return []
    })
  }

  protected _toRunStep(params: RunParams): RunStep {
    const { changes, endIndex, segmentStartIndex, startIndex } = params
    if (!this._isUnchanged({ change: changes[startIndex] })) {
      return { blocks: [], segmentStartIndex }
    }
    const layout = this._toRunLayout(params)
    if (!this._isCollapsible({ layout })) {
      return { blocks: [], segmentStartIndex }
    }
    const gapStartIndex = startIndex + layout.revealedLines.down

    return {
      blocks: [
        ...this._toLinesBlocks({ changes, endIndex: gapStartIndex, startIndex: segmentStartIndex }),
        this._toGap({ ...params, layout }),
      ],
      segmentStartIndex: endIndex - layout.revealedLines.up,
    }
  }

  protected _toShownBars(params: {
    direction: GitDiffExpandDirectionMapper
    expandLines: number
    isShown: boolean
    layout: RunLayout
  }): DiffCollapseGapBar[] {
    const { direction, expandLines, isShown, layout } = params
    if (!isShown) {
      return []
    }

    return [this._toBar({ direction, expandLines, layout })]
  }
}

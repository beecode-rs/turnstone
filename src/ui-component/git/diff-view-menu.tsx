import { type JSX, useState } from 'react'
import { Button, Menu } from 'react-native-paper'

import { GitDiffViewMapper } from '#src/business/enum/git-diff-view-mapper-enum'
import { useDiffView } from '#src/ui-component/git/diff-view-context'

const DIFF_VIEW_OPTIONS: { label: string; value: GitDiffViewMapper }[] = [
  { label: 'Tree', value: GitDiffViewMapper.TREE },
  { label: 'List', value: GitDiffViewMapper.LIST },
]

export const DiffViewMenu = (): JSX.Element => {
  const { diffView, saveDiffView } = useDiffView()
  const [isVisible, setIsVisible] = useState(false)

  const resolveLeadingIcon = (params: { isMatch: boolean }): string | undefined => {
    if (params.isMatch) {
      return 'check'
    }

    return undefined
  }

  const resolveSelectedLabel = (): string => {
    const selectedOption = DIFF_VIEW_OPTIONS.find((option) => {
      return option.value === diffView
    })

    return selectedOption?.label ?? DIFF_VIEW_OPTIONS[0].label
  }

  const selectDiffView = (nextDiffView: GitDiffViewMapper): void => {
    setIsVisible(false)
    void saveDiffView(nextDiffView)
  }

  return (
    <Menu
      anchor={
        <Button
          compact
          mode="outlined"
          onPress={() => {
            setIsVisible(true)
          }}
        >
          {resolveSelectedLabel()}
        </Button>
      }
      onDismiss={() => {
        setIsVisible(false)
      }}
      visible={isVisible}
    >
      {DIFF_VIEW_OPTIONS.map((option) => {
        return (
          <Menu.Item
            key={option.value}
            leadingIcon={resolveLeadingIcon({ isMatch: diffView === option.value })}
            onPress={() => {
              selectDiffView(option.value)
            }}
            title={option.label}
          />
        )
      })}
    </Menu>
  )
}

import { type JSX, useMemo, useState } from 'react'
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Button } from 'react-native-paper'

import { GitDiffLayoutMapper } from '#src/business/enum/git-diff-layout-mapper-enum'
import { type GitDiffModeMapper } from '#src/business/enum/git-diff-mode-mapper-enum'
import { type GitStatusChange } from '#src/business/model/git-status'
import { gitScreenUseCase } from '#src/business/use-case/git-screen-use-case'
import { AppBottomBar } from '#src/ui-component/app-bottom-bar'
import { type AppTopBarAction } from '#src/ui-component/app-top-bar'
import { CollapsibleTopBar } from '#src/ui-component/collapsible-top-bar'
import { CutoutSafeArea } from '#src/ui-component/cutout-safe-area'
import { DiffView } from '#src/ui-component/git/diff-view'
import { useDiffCollapse } from '#src/ui-component/git/use-diff-collapse'
import { useGitFilePatch } from '#src/ui-component/git/use-git-file-patch'
import { useThemePreference } from '#src/ui-component/theme/theme-context'
import { gitTreeStatusUtil } from '#src/util/git-tree-status-util'
import { remotePathUtil } from '#src/util/remote-path-util'

const resolveLayoutIcon = (params: { layout: GitDiffLayoutMapper }): string => {
  if (params.layout === GitDiffLayoutMapper.SPLIT) {
    return 'view-split-vertical'
  }

  return 'view-sequential'
}

const resolveLayoutTip = (params: { layout: GitDiffLayoutMapper }): string => {
  return `Show ${params.layout} view`
}

const resolveNextLayout = (params: { layout: GitDiffLayoutMapper }): GitDiffLayoutMapper => {
  if (params.layout === GitDiffLayoutMapper.SPLIT) {
    return GitDiffLayoutMapper.UNIFIED
  }

  return GitDiffLayoutMapper.SPLIT
}

export type DiffScreenProps = {
  branchName: string | null
  change: GitStatusChange
  diffMode: GitDiffModeMapper
  hostId: string
  onPressAbout: () => void
  onPressBack: () => void
  onPressSettings: () => void
  repoRoot: string
}

export const DiffScreen = (props: DiffScreenProps): JSX.Element => {
  const { branchName, change, diffMode, hostId, onPressAbout, onPressBack, onPressSettings, repoRoot } = props
  const { colors } = useThemePreference().navigationTheme
  const [layout, setLayout] = useState<GitDiffLayoutMapper>(() => {
    return gitScreenUseCase.loadDiffLayout()
  })
  const [refreshToken, setRefreshToken] = useState(0)
  const { errorMessage, isLoading, patch } = useGitFilePatch({
    change,
    diffMode,
    hostId,
    refreshToken,
    repoRoot,
  })
  const collapse = useDiffCollapse({ patch })
  const fileName = useMemo(() => {
    return remotePathUtil.toParts({ path: change.path }).at(-1) ?? change.path
  }, [change.path])
  const nextLayout = resolveNextLayout({ layout })
  const isUntrackedFolder = gitTreeStatusUtil.isUntrackedFolder({ change })

  const handleRefresh = (): void => {
    setRefreshToken((previous) => {
      return previous + 1
    })
  }

  const handleToggleLayout = (): void => {
    setLayout(nextLayout)
    gitScreenUseCase.persistDiffLayout({ layout: nextLayout })
  }

  const resolveExpandAllActions = (): AppTopBarAction[] => {
    if (collapse.hiddenLinesCount === 0) {
      return []
    }

    return [
      { icon: 'unfold-more-horizontal', key: 'expand-all', onPress: collapse.expandAll, tip: 'Show all hidden lines' },
    ]
  }

  const resolveTopBarActions = (): AppTopBarAction[] => {
    if (isUntrackedFolder) {
      return []
    }

    return [
      { icon: 'refresh', key: 'refresh', onPress: handleRefresh, tip: 'Refresh diff' },
      ...resolveExpandAllActions(),
      {
        icon: resolveLayoutIcon({ layout: nextLayout }),
        key: 'toggle-layout',
        onPress: handleToggleLayout,
        tip: resolveLayoutTip({ layout: nextLayout }),
      },
    ]
  }

  const topBarActions = resolveTopBarActions()

  const renderError = (params: { message: string }): JSX.Element => {
    return (
      <View style={styles.note}>
        <Text style={[styles.noteTitle, { color: colors.text }]}>Diff failed</Text>
        <Text style={[styles.noteText, { color: colors.text }]}>{params.message}</Text>
        <Button mode="outlined" onPress={handleRefresh}>
          Retry
        </Button>
      </View>
    )
  }

  const renderPending = (): JSX.Element => {
    return (
      <View style={styles.note}>
        <ActivityIndicator color={colors.primary} />
      </View>
    )
  }

  const renderUntrackedFolder = (): JSX.Element => {
    return (
      <View style={styles.note}>
        <Text style={[styles.noteTitle, { color: colors.text }]}>Untracked folder</Text>
        <Text style={[styles.noteText, { color: colors.text }]}>
          Git reports this folder as a single entry, so there is no file diff to show.
        </Text>
      </View>
    )
  }

  const renderPatch = (): JSX.Element => {
    return (
      <ScrollView
        refreshControl={
          <RefreshControl
            colors={[String(colors.primary)]}
            onRefresh={handleRefresh}
            refreshing={isLoading}
            tintColor={colors.primary}
          />
        }
      >
        <View style={styles.patchContent}>
          <DiffView collapse={collapse.view} layout={layout} patch={patch} />
        </View>
      </ScrollView>
    )
  }

  const renderContent = (): JSX.Element => {
    if (isUntrackedFolder) {
      return renderUntrackedFolder()
    }
    if (errorMessage !== null) {
      return renderError({ message: errorMessage })
    }
    if (patch === null && isLoading) {
      return renderPending()
    }

    return renderPatch()
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <CutoutSafeArea style={styles.safeArea}>
        <CollapsibleTopBar
          actions={topBarActions}
          onPressAbout={onPressAbout}
          onPressBack={onPressBack}
          onPressSettings={onPressSettings}
          title={fileName}
        />
        {renderContent()}
        <AppBottomBar branchName={branchName} detailText={change.path} />
      </CutoutSafeArea>
    </View>
  )
}

const styles = StyleSheet.create({
  note: {
    alignItems: 'center',
    flex: 1,
    gap: 12,
    justifyContent: 'center',
    padding: 24,
  },
  noteText: {
    fontSize: 14,
    opacity: 0.7,
    textAlign: 'center',
  },
  noteTitle: {
    fontSize: 14,
  },
  patchContent: {
    paddingBottom: 24,
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  safeArea: {
    flex: 1,
  },
  screen: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
})

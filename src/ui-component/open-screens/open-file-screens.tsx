import { type JSX, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View, type ViewStyle } from 'react-native'

import { type GitTreeStatusKindMapper } from '#src/business/enum/git-tree-status-kind-mapper-enum'
import { OpenFileKindMapper } from '#src/business/enum/open-file-kind-mapper-enum'
import { type MarkdownCodeBlock } from '#src/business/model/markdown-code-block'
import { type AppTopBarAction } from '#src/ui-component/app-top-bar'
import { FileScreen } from '#src/ui-component/open-screens/file-screen'
import { HtmlScreen } from '#src/ui-component/open-screens/html-screen'
import { MarkdownScreen } from '#src/ui-component/open-screens/markdown-screen'
import { MermaidScreen } from '#src/ui-component/open-screens/mermaid-screen'
import { useOpenScreens } from '#src/ui-component/open-screens/open-screens-context'
import { PlantumlScreen } from '#src/ui-component/open-screens/plantuml-screen'
import { ScrollOffsetProvider } from '#src/ui-component/open-screens/scroll-offset-context'
import { ViewStateProvider } from '#src/ui-component/open-screens/view-state-context'
import { useThemePreference } from '#src/ui-component/theme/theme-context'
import { constant } from '#src/util/constant'
import { openScreensUtil } from '#src/util/open-screens-util'

export type OpenFileScreensProps = {
  gitRepoRoot: string | null
  gitStatusByPath: Record<string, GitTreeStatusKindMapper>
  hostId: string
  isActiveRoute: boolean
  onCodeBlockPress: (block: MarkdownCodeBlock) => void
  onPressAbout: () => void
  onPressSettings: () => void
  onViewDiff: (params: { path: string }) => void
}

type OpenFileScreenProps = {
  hostId: string
  isActive: boolean
  isDiffAvailable: boolean
  onCodeBlockPress: (block: MarkdownCodeBlock) => void
  onPressAbout: () => void
  onPressSettings: () => void
  onViewDiff: (params: { path: string }) => void
  path: string
}

const resolveScreenStyle = (params: { isActive: boolean }): ViewStyle => {
  if (params.isActive) {
    return styles.visibleScreen
  }

  return styles.hiddenScreen
}

const toDiffActions = (params: { isDiffAvailable: boolean; onViewDiff: () => void }): AppTopBarAction[] => {
  const { isDiffAvailable, onViewDiff } = params
  if (!isDiffAvailable) {
    return []
  }

  return [{ icon: 'file-compare', key: 'view-diff', onPress: onViewDiff, tip: 'View git diff' }]
}

const OpenFileScreen = memo((props: OpenFileScreenProps): JSX.Element => {
  const { hostId, isActive, isDiffAvailable, onCodeBlockPress, onPressAbout, onPressSettings, onViewDiff, path } = props
  const kind = useMemo(() => {
    return openScreensUtil.resolveKind({ path })
  }, [path])
  const diffActions = useMemo(() => {
    return toDiffActions({
      isDiffAvailable,
      onViewDiff: () => {
        onViewDiff({ path })
      },
    })
  }, [isDiffAvailable, onViewDiff, path])

  if (kind === OpenFileKindMapper.MARKDOWN) {
    return (
      <MarkdownScreen
        diffActions={diffActions}
        hostId={hostId}
        onCodeBlockPress={onCodeBlockPress}
        path={path}
        onPressAbout={onPressAbout}
        onPressSettings={onPressSettings}
      />
    )
  }
  if (kind === OpenFileKindMapper.HTML) {
    return (
      <HtmlScreen
        diffActions={diffActions}
        hostId={hostId}
        path={path}
        onPressAbout={onPressAbout}
        onPressSettings={onPressSettings}
      />
    )
  }
  if (kind === OpenFileKindMapper.MERMAID) {
    return (
      <MermaidScreen
        diffActions={diffActions}
        hostId={hostId}
        path={path}
        onPressAbout={onPressAbout}
        onPressSettings={onPressSettings}
      />
    )
  }
  if (kind === OpenFileKindMapper.PLANTUML) {
    return (
      <PlantumlScreen
        diffActions={diffActions}
        hostId={hostId}
        path={path}
        onPressAbout={onPressAbout}
        onPressSettings={onPressSettings}
      />
    )
  }

  return (
    <FileScreen
      diffActions={diffActions}
      hostId={hostId}
      isActive={isActive}
      onPressAbout={onPressAbout}
      onPressSettings={onPressSettings}
      path={path}
    />
  )
})

export const OpenFileScreens = (props: OpenFileScreensProps): JSX.Element => {
  const { gitRepoRoot, gitStatusByPath, hostId, isActiveRoute } = props
  const { navigationTheme } = useThemePreference()
  const { activeFilePath, openFilePaths } = useOpenScreens()
  const [recentPaths, setRecentPaths] = useState<string[]>([])
  const callbacksRef = useRef({
    onCodeBlockPress: props.onCodeBlockPress,
    onPressAbout: props.onPressAbout,
    onPressSettings: props.onPressSettings,
    onViewDiff: props.onViewDiff,
  })
  const livePaths = useMemo(() => {
    return openScreensUtil.resolveLivePaths({
      activeFilePath,
      maxLiveCount: constant.openScreens.maxLiveScreenCount,
      openFilePaths,
      recentPaths,
    })
  }, [activeFilePath, openFilePaths, recentPaths])

  useEffect(() => {
    callbacksRef.current = {
      onCodeBlockPress: props.onCodeBlockPress,
      onPressAbout: props.onPressAbout,
      onPressSettings: props.onPressSettings,
      onViewDiff: props.onViewDiff,
    }
  })

  useEffect(() => {
    setRecentPaths((previous) => {
      return openScreensUtil.touchRecentPaths({ openFilePaths, path: activeFilePath, recentPaths: previous })
    })
  }, [activeFilePath, openFilePaths])

  const handleCodeBlockPress = useCallback((block: MarkdownCodeBlock): void => {
    callbacksRef.current.onCodeBlockPress(block)
  }, [])

  const handlePressAbout = useCallback((): void => {
    callbacksRef.current.onPressAbout()
  }, [])

  const handlePressSettings = useCallback((): void => {
    callbacksRef.current.onPressSettings()
  }, [])

  const handleViewDiff = useCallback((params: { path: string }): void => {
    callbacksRef.current.onViewDiff(params)
  }, [])

  if (openFilePaths.length === 0) {
    return <></>
  }

  return (
    <ScrollOffsetProvider>
      <ViewStateProvider>
        <View
          style={[
            resolveScreenStyle({ isActive: activeFilePath !== null }),
            { backgroundColor: navigationTheme.colors.background },
          ]}
        >
          {openFilePaths.map((path) => {
            return (
              <View key={path} style={resolveScreenStyle({ isActive: path === activeFilePath })}>
                {livePaths.includes(path) && (
                  <OpenFileScreen
                    hostId={hostId}
                    isActive={path === activeFilePath && isActiveRoute}
                    isDiffAvailable={gitRepoRoot !== null && path in gitStatusByPath}
                    onCodeBlockPress={handleCodeBlockPress}
                    onPressAbout={handlePressAbout}
                    onPressSettings={handlePressSettings}
                    onViewDiff={handleViewDiff}
                    path={path}
                  />
                )}
              </View>
            )
          })}
        </View>
      </ViewStateProvider>
    </ScrollOffsetProvider>
  )
}

const styles = StyleSheet.create({
  hiddenScreen: {
    display: 'none',
  },
  visibleScreen: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
})

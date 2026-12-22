import { type JSX, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  RefreshControl,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  View,
} from 'react-native'

import { EffectiveThemeSchemeMapper } from '#src/business/enum/effective-theme-scheme-mapper-enum'
import { ViewerModeMapper } from '#src/business/enum/viewer-mode-mapper-enum'
import { ViewerThemeMapper } from '#src/business/enum/viewer-theme-mapper-enum'
import { type MarkdownCodeBlock } from '#src/business/model/markdown-code-block'
import { BinaryPlaceholder } from '#src/ui-component/code-viewer/binary-placeholder'
import { CodeViewerWebview } from '#src/ui-component/code-viewer/code-viewer-webview'
import { useFontSize } from '#src/ui-component/code-viewer/font-size-context'
import { useLineNumbers } from '#src/ui-component/code-viewer/line-numbers-context'
import { useViewMargin } from '#src/ui-component/code-viewer/view-margin-context'
import { useWordWrap } from '#src/ui-component/code-viewer/word-wrap-context'
import { CutoutSafeArea } from '#src/ui-component/cutout-safe-area'
import { MarkdownWebview } from '#src/ui-component/markdown/markdown-webview'
import { useScrollRestore } from '#src/ui-component/open-screens/scroll-offset-context'
import { useThemePreference } from '#src/ui-component/theme/theme-context'
import { type RemoteFileTextResult } from '#src/ui-component/use-remote-file-text'
import { remotePathUtil } from '#src/util/remote-path-util'

const PULL_DOWN_TOP_OFFSET_MAX_PX = 1
const TRUNCATED_NOTE_TEXT = 'Large markdown file: showing the first 2 MB'

interface MarkdownViewProps {
  file: RemoteFileTextResult
  hostId: string
  onCodeBlockPress: (block: MarkdownCodeBlock) => void
  onOpenFile: (params: { path: string }) => void
  onPullToRefresh: () => void
  path: string
  viewMode: ViewerModeMapper
}

const resolveFileName = (params: { path: string }): string => {
  return remotePathUtil.toParts({ path: params.path }).at(-1) ?? ''
}

const resolveViewerTheme = (params: { scheme: EffectiveThemeSchemeMapper }): ViewerThemeMapper => {
  if (params.scheme === EffectiveThemeSchemeMapper.DARK) {
    return ViewerThemeMapper.DARK
  }

  return ViewerThemeMapper.LIGHT
}

const resolveFooterText = (params: { isTruncated: boolean }): string | null => {
  if (params.isTruncated) {
    return TRUNCATED_NOTE_TEXT
  }

  return null
}

export const MarkdownView = (props: MarkdownViewProps): JSX.Element => {
  const { file, hostId, onCodeBlockPress, onOpenFile, onPullToRefresh, path, viewMode } = props
  const { effectiveScheme, navigationTheme } = useThemePreference()
  const { isLineNumbersHidden } = useLineNumbers()
  const { isWordWrapEnabled } = useWordWrap()
  const { fontSize } = useFontSize()
  const { margin } = useViewMargin()
  const { colors } = navigationTheme
  const [isRefreshing, setIsRefreshing] = useState(false)
  const scrollOffsetRef = useRef(0)
  const scrollRef = useRef<ScrollViewInstance>(null)
  const { handleContentSizeChange, handleLayout, handleScrollBeginDrag, handleScrollOffset } = useScrollRestore({
    path,
    scrollRef,
  })
  const { binarySize, isLoading, isTruncated, text } = file

  useEffect(() => {
    if (!isLoading) {
      setIsRefreshing(false)
    }
  }, [isLoading])

  const fileName = useMemo(() => {
    return resolveFileName({ path })
  }, [path])
  const viewerTheme = useMemo(() => {
    return resolveViewerTheme({ scheme: effectiveScheme })
  }, [effectiveScheme])
  const footerText = useMemo(() => {
    return resolveFooterText({ isTruncated })
  }, [isTruncated])

  const isBinary = binarySize !== null

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>): void => {
    scrollOffsetRef.current = event.nativeEvent.contentOffset.y
    handleScrollOffset({ offset: event.nativeEvent.contentOffset.y })
  }

  const handlePullToRefresh = (): void => {
    setIsRefreshing(true)
    onPullToRefresh()
  }

  const handleViewerPullDown = (): void => {
    if (scrollOffsetRef.current > PULL_DOWN_TOP_OFFSET_MAX_PX) {
      return
    }
    handlePullToRefresh()
  }

  if (isLoading && text === '' && binarySize === null) {
    return (
      <CutoutSafeArea style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator color={String(colors.primary)} />
        </View>
      </CutoutSafeArea>
    )
  }

  if (!isBinary && viewMode === ViewerModeMapper.RENDERED) {
    return (
      <CutoutSafeArea style={[styles.safeArea, { backgroundColor: colors.background }]}>
        <MarkdownWebview
          footerText={footerText}
          hostId={hostId}
          markdown={text}
          markdownPath={path}
          onCodeBlockPress={onCodeBlockPress}
          onOpenFile={onOpenFile}
          onPullDown={handlePullToRefresh}
        />
        {isRefreshing && (
          <View pointerEvents="none" style={styles.refreshIndicator}>
            <ActivityIndicator color={String(colors.primary)} />
          </View>
        )}
      </CutoutSafeArea>
    )
  }

  return (
    <CutoutSafeArea style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        onContentSizeChange={handleContentSizeChange}
        onLayout={handleLayout}
        onScrollBeginDrag={handleScrollBeginDrag}
        onScroll={handleScroll}
        ref={scrollRef}
        refreshControl={
          <RefreshControl
            colors={[String(colors.primary)]}
            onRefresh={handlePullToRefresh}
            refreshing={isRefreshing}
            tintColor={colors.primary}
          />
        }
        scrollEventThrottle={200}
        style={styles.scroll}
      >
        {isBinary && <BinaryPlaceholder fileName={fileName} size={binarySize} />}
        {!isBinary && (
          <CodeViewerWebview
            content={text}
            fontSize={fontSize}
            isLineNumbersHidden={isLineNumbersHidden}
            language="markdown"
            margin={margin}
            onPullDown={handleViewerPullDown}
            theme={viewerTheme}
            wordWrap={isWordWrapEnabled}
          />
        )}
        {!isBinary && isTruncated && (
          <Text style={[styles.truncatedNote, { color: colors.text }]}>{TRUNCATED_NOTE_TEXT}</Text>
        )}
      </ScrollView>
    </CutoutSafeArea>
  )
}

const styles = StyleSheet.create({
  loadingContainer: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  refreshIndicator: {
    alignItems: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 16,
  },
  safeArea: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  truncatedNote: {
    fontSize: 12,
    opacity: 0.6,
    padding: 16,
  },
})

import { type JSX, useCallback, useRef } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'

import { type MarkdownCodeBlock } from '#src/business/model/markdown-code-block'
import { type MarkdownViewerMessageIn } from '#src/business/model/markdown-viewer-message'
import { MarkdownImageRequest } from '#src/ui-component/markdown/markdown-image-request'
import { MarkdownPlantumlSource } from '#src/ui-component/markdown/markdown-plantuml-source'
import { useMarkdownViewer } from '#src/ui-component/markdown/use-markdown-viewer'
import { useWebviewScrollOffset } from '#src/ui-component/open-screens/scroll-offset-context'
import { useThemePreference } from '#src/ui-component/theme/theme-context'
import { markdownViewerMessageUtil } from '#src/util/markdown-viewer-message-util'

interface MarkdownWebviewProps {
  footerText: string | null
  hostId: string
  markdown: string
  markdownPath: string
  onCodeBlockPress: (block: MarkdownCodeBlock) => void
  onOpenFile: (params: { path: string }) => void
  onPullDown: () => void
}

export const MarkdownWebview = (props: MarkdownWebviewProps): JSX.Element => {
  const { footerText, hostId, markdown, markdownPath, onCodeBlockPress, onOpenFile, onPullDown } = props
  const { colors } = useThemePreference().navigationTheme
  const webViewRef = useRef<WebView>(null)

  const sendMessage = useCallback((message: MarkdownViewerMessageIn): void => {
    webViewRef.current?.injectJavaScript(
      `window.__turnstoneMarkdownReceive && window.__turnstoneMarkdownReceive(${JSON.stringify(message)}); true;`,
    )
  }, [])

  const { initialOffset, writeOffset } = useWebviewScrollOffset({ path: markdownPath })

  const viewer = useMarkdownViewer({
    footerText,
    initialScrollOffset: initialOffset,
    markdown,
    markdownPath,
    onCodeBlockPress,
    onOpenFile,
    onPullDown,
    onScrollOffset: writeOffset,
    sendMessage,
  })

  const handleWebViewMessage = (event: WebViewMessageEvent): void => {
    viewer.handleMessage(markdownViewerMessageUtil.parseMessageOutText({ text: event.nativeEvent.data }))
  }

  if (viewer.viewerHtml === null) {
    return (
      <View style={[styles.container, styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={String(colors.primary)} />
      </View>
    )
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <WebView
        javaScriptEnabled
        onLoadEnd={viewer.handleLoadEnd}
        onMessage={handleWebViewMessage}
        originWhitelist={['*']}
        overScrollMode="never"
        ref={webViewRef}
        source={{ html: viewer.viewerHtml }}
        style={styles.webview}
      />
      {viewer.plantumlEntries.map((entry) => {
        return (
          <MarkdownPlantumlSource
            blockIndex={entry.blockIndex}
            key={`${String(viewer.generation)}:${String(entry.blockIndex)}`}
            onResolve={viewer.handlePlantumlResolve}
            source={entry.source}
          />
        )
      })}
      {viewer.imageRequests.map((request) => {
        return (
          <MarkdownImageRequest
            hostId={hostId}
            imageId={request.imageId}
            key={request.imageId}
            markdownPath={markdownPath}
            onResolve={viewer.handleImageResolve}
            src={request.src}
          />
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  webview: {
    backgroundColor: 'transparent',
    flex: 1,
  },
})

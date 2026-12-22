import { type JSX, useRef } from 'react'
import { StyleSheet, View } from 'react-native'
import { WebView, type WebViewMessageEvent } from 'react-native-webview'

import { useThemePreference } from '#src/ui-component/theme/theme-context'

interface HtmlPreviewWebviewProps {
  html: string
  initialScrollOffset?: number
  onScrollOffset?: (offset: number) => void
}

const SCROLL_REPORTER_SCRIPT = `
(function () {
  try {
    if (window.__turnstoneScrollReporter) {
      return
    }
    window.__turnstoneScrollReporter = true
    var intervalMs = 200
    var timer = null
    var lastReportAt = 0
    var report = function () {
      try {
        lastReportAt = Date.now()
        if (window.__turnstoneScrollRestorePending || !window.ReactNativeWebView || !window.innerHeight) {
          return
        }
        var message = { offset: Math.round(window.scrollY), type: 'scroll-offset' }
        window.ReactNativeWebView.postMessage(JSON.stringify(message))
      } catch (error) {}
    }
    var handleScroll = function () {
      try {
        window.clearTimeout(timer)
        var waitMs = intervalMs - (Date.now() - lastReportAt)
        if (waitMs <= 0) {
          report()
          return
        }
        timer = window.setTimeout(report, waitMs)
      } catch (error) {}
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
  } catch (error) {}
})();
true;
`

const isInitialDocumentUrl = (params: { url: string }): boolean => {
  if (params.url === 'about:blank' || params.url.startsWith('about:blank#')) {
    return true
  }

  return false
}

const composeScrollRestoreScript = (params: { offset: number }): string => {
  return `
(function () {
  try {
    var pendingOffset = ${String(params.offset)}
    window.__turnstoneScrollRestorePending = true
    var apply = function () {
      try {
        if (pendingOffset === null) {
          return
        }
        try {
          window.scrollTo({ behavior: 'instant', left: window.scrollX, top: pendingOffset })
        } catch (error) {
          window.scrollTo(window.scrollX, pendingOffset)
        }
      } catch (error) {}
    }
    var schedule = function () {
      try {
        window.requestAnimationFrame(function () {
          window.requestAnimationFrame(apply)
        })
      } catch (error) {}
    }
    var drop = function () {
      pendingOffset = null
      window.__turnstoneScrollRestorePending = false
    }
    window.addEventListener('touchstart', drop, { capture: true, passive: true })
    window.addEventListener('wheel', drop, { capture: true, passive: true })
    window.addEventListener('keydown', drop, true)
    document.addEventListener('load', schedule, true)
    window.addEventListener('load', schedule)
    schedule()
  } catch (error) {}
})();
true;
`
}

export const HtmlPreviewWebview = (props: HtmlPreviewWebviewProps): JSX.Element => {
  const { colors } = useThemePreference().navigationTheme
  const webViewRef = useRef<WebView>(null)
  const hasLoadedRef = useRef(false)
  const loadedHtmlRef = useRef<string | null>(null)

  const handleLoadEnd = (): void => {
    if (props.html === '') {
      return
    }
    if (hasLoadedRef.current) {
      if (loadedHtmlRef.current !== props.html) {
        loadedHtmlRef.current = props.html
        props.onScrollOffset?.(0)
      }

      return
    }
    hasLoadedRef.current = true
    loadedHtmlRef.current = props.html
    const offset = props.initialScrollOffset ?? 0
    if (offset <= 0) {
      return
    }
    webViewRef.current?.injectJavaScript(composeScrollRestoreScript({ offset }))
  }

  const handleMessage = (event: WebViewMessageEvent): void => {
    try {
      const message: unknown = JSON.parse(event.nativeEvent.data)
      if (typeof message !== 'object' || message === null || Object.keys(message).length !== 2) {
        return
      }
      if (!('offset' in message) || !('type' in message) || message.type !== 'scroll-offset') {
        return
      }
      const { offset } = message
      if (typeof offset !== 'number' || !Number.isFinite(offset) || offset < 0) {
        return
      }
      props.onScrollOffset?.(offset)
    } catch {
      return
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <WebView
        domStorageEnabled
        injectedJavaScript={SCROLL_REPORTER_SCRIPT}
        javaScriptEnabled
        onLoadEnd={handleLoadEnd}
        onMessage={handleMessage}
        onShouldStartLoadWithRequest={(request) => {
          return isInitialDocumentUrl({ url: request.url })
        }}
        originWhitelist={['*']}
        ref={webViewRef}
        setSupportMultipleWindows={false}
        source={{ html: props.html }}
        style={styles.webview}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  webview: {
    backgroundColor: 'transparent',
    flex: 1,
  },
})

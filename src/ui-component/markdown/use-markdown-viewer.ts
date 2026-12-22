import { createMarkdownIt } from '@ronradtke/react-native-markdown-display'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BackHandler, Linking } from 'react-native'

import { EffectiveThemeSchemeMapper } from '#src/business/enum/effective-theme-scheme-mapper-enum'
import { MarkdownFenceKindMapper } from '#src/business/enum/markdown-fence-kind-mapper-enum'
import { ViewerThemeMapper } from '#src/business/enum/viewer-theme-mapper-enum'
import { type MarkdownCodeBlock } from '#src/business/model/markdown-code-block'
import { type MarkdownFence } from '#src/business/model/markdown-fence'
import {
  type MarkdownViewerMessageIn,
  type MarkdownViewerMessageOut,
} from '#src/business/model/markdown-viewer-message'
import { useFontSize } from '#src/ui-component/code-viewer/font-size-context'
import { FONT_SIZE_METRICS } from '#src/ui-component/code-viewer/font-size-metrics'
import { useViewMargin } from '#src/ui-component/code-viewer/view-margin-context'
import { VIEW_MARGIN_METRICS } from '#src/ui-component/code-viewer/view-margin-metrics'
import { markdownViewerHtml } from '#src/ui-component/markdown/markdown-viewer-html'
import { useThemePreference } from '#src/ui-component/theme/theme-context'
import { languageUtil } from '#src/util/language-util'
import { markdownFenceUtil } from '#src/util/markdown-fence-util'
import { markdownLinkUtil } from '#src/util/markdown-link-util'
import { markdownTaskListUtil } from '#src/util/markdown-task-list-util'

type MarkdownImageRequestEntry = {
  imageId: string
  src: string
}

type MarkdownPlantumlEntry = {
  blockIndex: number
  source: string
}

type MarkdownRenderResult = {
  fences: MarkdownFence[]
  hasMermaid: boolean
  html: string
}

type UseMarkdownViewerParams = {
  footerText: string | null
  initialScrollOffset?: number
  markdown: string
  markdownPath: string
  onCodeBlockPress: (block: MarkdownCodeBlock) => void
  onOpenFile: (params: { path: string }) => void
  onPullDown: () => void
  onScrollOffset?: (params: { offset: number }) => void
  sendMessage: (message: MarkdownViewerMessageIn) => void
}

type UseMarkdownViewerResult = {
  generation: number
  handleImageResolve: (params: { imageId: string; source: string }) => void
  handleLoadEnd: () => void
  handleMessage: (message: MarkdownViewerMessageOut | undefined) => void
  handlePlantumlResolve: (params: { blockIndex: number; source: string }) => void
  imageRequests: MarkdownImageRequestEntry[]
  plantumlEntries: MarkdownPlantumlEntry[]
  viewerHtml: string | null
}

const markdownIt = createMarkdownIt({ plugins: [markdownTaskListUtil.plugin, markdownFenceUtil.plugin] }).set({
  html: true,
})

const renderMarkdown = (params: { markdown: string }): MarkdownRenderResult => {
  const { markdown } = params
  const tokens = markdownIt.parse(markdown, {})
  const fences = markdownFenceUtil.resolveFences({ tokens })

  return {
    fences,
    hasMermaid: fences.some((fence) => {
      return fence.kind === MarkdownFenceKindMapper.MERMAID
    }),
    html: markdownIt.renderer.render(tokens, markdownIt.options, {}) as string,
  }
}

const resolveBlockLanguage = (params: { info: string }): string => {
  const { info } = params
  const token = info.trim().split(/\s+/).at(0) ?? ''
  if (token === '') {
    return 'plaintext'
  }

  return languageUtil.fromExtension({ fileName: `block.${token}` }) ?? 'plaintext'
}

const resolveViewerTheme = (params: { scheme: EffectiveThemeSchemeMapper }): ViewerThemeMapper => {
  const { scheme } = params
  if (scheme === EffectiveThemeSchemeMapper.DARK) {
    return ViewerThemeMapper.DARK
  }

  return ViewerThemeMapper.LIGHT
}

const resolveIsCurrentGeneration = (params: { generation: number; imageId: string }): boolean => {
  const { generation, imageId } = params

  return imageId.startsWith(`${String(generation)}:`)
}

export const useMarkdownViewer = (params: UseMarkdownViewerParams): UseMarkdownViewerResult => {
  const {
    footerText,
    initialScrollOffset = 0,
    markdown,
    markdownPath,
    onCodeBlockPress,
    onOpenFile,
    onPullDown,
    onScrollOffset,
    sendMessage,
  } = params
  const { effectiveScheme, navigationTheme } = useThemePreference()
  const { fontSize } = useFontSize()
  const { margin } = useViewMargin()
  const [viewerHtml, setViewerHtml] = useState<string | null>(null)
  const [isViewerReady, setIsViewerReady] = useState(false)
  const [imageRequests, setImageRequests] = useState<MarkdownImageRequestEntry[]>([])
  const [generation, setGeneration] = useState(0)
  const [isSelectionActive, setIsSelectionActive] = useState(false)
  const generationRef = useRef(0)
  const pendingScrollOffsetRef = useRef(initialScrollOffset)
  const { colors } = navigationTheme

  const renderResult = useMemo(() => {
    return renderMarkdown({ markdown })
  }, [markdown])

  const plantumlEntries = useMemo(() => {
    return renderResult.fences.flatMap((fence, blockIndex) => {
      if (fence.kind !== MarkdownFenceKindMapper.PLANTUML) {
        return []
      }

      return [{ blockIndex, source: fence.text }]
    })
  }, [renderResult])

  useEffect(() => {
    const cancelState = { isCancelled: false }
    setIsViewerReady(false)
    void markdownViewerHtml
      .load({ hasMermaid: renderResult.hasMermaid })
      .then((html) => {
        if (cancelState.isCancelled) {
          return
        }
        setViewerHtml(html)
      })
      .catch(() => {
        return undefined
      })

    return () => {
      cancelState.isCancelled = true
    }
  }, [renderResult.hasMermaid])

  useEffect(() => {
    if (!isViewerReady) {
      return
    }
    const fontSizeMetrics = FONT_SIZE_METRICS[fontSize]
    const viewMarginMetrics = VIEW_MARGIN_METRICS[margin]
    sendMessage({
      colors: {
        background: String(colors.background),
        border: String(colors.border),
        card: String(colors.card),
        primary: String(colors.primary),
        text: String(colors.text),
      },
      fontSizePx: fontSizeMetrics.markdownFontSizePx,
      headingScale: fontSizeMetrics.markdownHeadingScale,
      lineHeightPx: fontSizeMetrics.markdownLineHeightPx,
      paddingHorizontal: viewMarginMetrics.markdownHorizontal,
      paddingVertical: viewMarginMetrics.markdownVertical,
      theme: resolveViewerTheme({ scheme: effectiveScheme }),
      type: 'set-appearance',
    })
  }, [colors, effectiveScheme, fontSize, isViewerReady, margin, sendMessage])

  useEffect(() => {
    if (!isViewerReady) {
      return
    }
    const nextGeneration = generationRef.current + 1
    generationRef.current = nextGeneration
    setGeneration(nextGeneration)
    setImageRequests([])
    setIsSelectionActive(false)
    sendMessage({ footerText, generation: nextGeneration, html: renderResult.html, type: 'set-content' })
    if (pendingScrollOffsetRef.current > 0) {
      sendMessage({ offset: pendingScrollOffsetRef.current, type: 'set-scroll-offset' })
      pendingScrollOffsetRef.current = 0
    }
  }, [footerText, isViewerReady, renderResult, sendMessage])

  useEffect(() => {
    if (!isSelectionActive) {
      return undefined
    }
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      sendMessage({ type: 'clear-selection' })

      return true
    })

    return () => {
      subscription.remove()
    }
  }, [isSelectionActive, sendMessage])

  const handleLinkPress = useCallback(
    (href: string): void => {
      const target = markdownLinkUtil.resolveTarget({ href, markdownPath })
      switch (target.kind) {
        case 'external': {
          void Linking.openURL(target.url)

          return
        }
        case 'file': {
          onOpenFile({ path: target.path })

          return
        }
        default: {
          return
        }
      }
    },
    [markdownPath, onOpenFile],
  )

  const handleCodeBlockPress = useCallback(
    (blockIndex: number): void => {
      const fence = renderResult.fences.at(blockIndex)
      if (fence === undefined) {
        return
      }
      onCodeBlockPress({ language: resolveBlockLanguage({ info: fence.info }), text: fence.text })
    },
    [onCodeBlockPress, renderResult],
  )

  const handleImageRequest = useCallback((request: MarkdownImageRequestEntry): void => {
    if (!resolveIsCurrentGeneration({ generation: generationRef.current, imageId: request.imageId })) {
      return
    }
    setImageRequests((previousRequests) => {
      return [...previousRequests, request]
    })
  }, [])

  const handleMessage = useCallback(
    (message: MarkdownViewerMessageOut | undefined): void => {
      if (message === undefined) {
        return
      }
      switch (message.type) {
        case 'code-block-press': {
          handleCodeBlockPress(message.blockIndex)

          return
        }
        case 'image-request': {
          handleImageRequest({ imageId: message.imageId, src: message.src })

          return
        }
        case 'link-press': {
          handleLinkPress(message.href)

          return
        }
        case 'pull-down': {
          onPullDown()

          return
        }
        case 'scroll-offset': {
          onScrollOffset?.({ offset: message.offset })

          return
        }
        case 'selection-change': {
          setIsSelectionActive(message.isActive)

          return
        }
      }
    },
    [handleCodeBlockPress, handleImageRequest, handleLinkPress, onPullDown, onScrollOffset],
  )

  const handleImageResolve = useCallback(
    (resolved: { imageId: string; source: string }): void => {
      if (!resolveIsCurrentGeneration({ generation: generationRef.current, imageId: resolved.imageId })) {
        return
      }
      sendMessage({ imageId: resolved.imageId, source: resolved.source, type: 'resolve-image' })
    },
    [sendMessage],
  )

  const handlePlantumlResolve = useCallback(
    (resolved: { blockIndex: number; source: string }): void => {
      sendMessage({ blockIndex: resolved.blockIndex, source: resolved.source, type: 'resolve-plantuml' })
    },
    [sendMessage],
  )

  const handleLoadEnd = useCallback((): void => {
    setIsViewerReady(true)
  }, [])

  return {
    generation,
    handleImageResolve,
    handleLoadEnd,
    handleMessage,
    handlePlantumlResolve,
    imageRequests,
    plantumlEntries,
    viewerHtml,
  }
}

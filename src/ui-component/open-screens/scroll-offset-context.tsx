import {
  type JSX,
  type ReactNode,
  type RefObject,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type LayoutChangeEvent, type ScrollViewInstance } from 'react-native'

import { useOpenScreens } from '#src/ui-component/open-screens/open-screens-context'

type ScrollOffsets = {
  native: number
  webview: number
}

type ScrollOffsetStore = {
  readOffsets: (params: { path: string }) => ScrollOffsets
  writeOffsets: (params: { offsets: Partial<ScrollOffsets>; path: string }) => void
}

type ScrollRestore = {
  handleContentSizeChange: (width: number, height: number) => void
  handleLayout: (event: LayoutChangeEvent) => void
  handleScrollBeginDrag: () => void
  handleScrollOffset: (params: { offset: number }) => void
}

type WebviewScrollOffset = {
  initialOffset: number
  writeOffset: (params: { offset: number }) => void
}

const SCROLL_ROUNDING_TOLERANCE_PX = 1
const SCROLL_RESTORE_SETTLE_MS = 500

const SCROLL_OFFSET_NOOP_STORE: ScrollOffsetStore = {
  readOffsets: () => {
    return { native: 0, webview: 0 }
  },
  writeOffsets: () => {
    return undefined
  },
}

const ScrollOffsetContext = createContext<ScrollOffsetStore>(SCROLL_OFFSET_NOOP_STORE)

export const ScrollOffsetProvider = (props: { children: ReactNode }): JSX.Element => {
  const { openFilePaths } = useOpenScreens()
  const offsetsRef = useRef(new Map<string, ScrollOffsets>())

  const readOffsets = useCallback((params: { path: string }): ScrollOffsets => {
    return offsetsRef.current.get(params.path) ?? { native: 0, webview: 0 }
  }, [])

  const writeOffsets = useCallback(
    (params: { offsets: Partial<ScrollOffsets>; path: string }): void => {
      offsetsRef.current.set(params.path, { ...readOffsets({ path: params.path }), ...params.offsets })
    },
    [readOffsets],
  )

  useEffect(() => {
    const offsets = offsetsRef.current
    Array.from(offsets.keys())
      .filter((storedPath) => {
        return !openFilePaths.includes(storedPath)
      })
      .forEach((closedPath) => {
        offsets.delete(closedPath)
      })
  }, [openFilePaths])

  const contextValue = useMemo(() => {
    return { readOffsets, writeOffsets }
  }, [readOffsets, writeOffsets])

  return <ScrollOffsetContext.Provider value={contextValue}>{props.children}</ScrollOffsetContext.Provider>
}

export const useScrollRestore = (props: {
  loadMoreContent?: () => boolean
  path: string
  scrollRef: RefObject<ScrollViewInstance | null>
}): ScrollRestore => {
  const { loadMoreContent, path, scrollRef } = props
  const store = useContext(ScrollOffsetContext)
  const [initialOffset] = useState(() => {
    return store.readOffsets({ path }).native
  })
  const pendingOffsetRef = useRef(initialOffset)
  const sizeRef = useRef({ content: 0, viewport: 0 })
  const loadMoreContentRef = useRef(loadMoreContent)
  const settleTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => {
    loadMoreContentRef.current = loadMoreContent
  })

  useEffect(() => {
    return () => {
      clearTimeout(settleTimerRef.current)
    }
  }, [])

  const scrollToRestoredOffset = useCallback(
    (offset: number): void => {
      pendingOffsetRef.current = 0
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          scrollRef.current?.scrollTo({ animated: false, y: offset })
        })
      })
    },
    [scrollRef],
  )

  const restoreShortContent = useCallback((): void => {
    const { content, viewport } = sizeRef.current
    if (pendingOffsetRef.current <= 0 || viewport <= 0 || content <= viewport) {
      return
    }
    if (loadMoreContentRef.current?.() === true) {
      return
    }
    scrollToRestoredOffset(content - viewport)
  }, [scrollToRestoredOffset])

  const restoreIfReachable = useCallback((): void => {
    const pendingOffset = pendingOffsetRef.current
    const { content, viewport } = sizeRef.current
    clearTimeout(settleTimerRef.current)
    if (pendingOffset <= 0 || viewport <= 0) {
      return
    }
    if (content + SCROLL_ROUNDING_TOLERANCE_PX < pendingOffset + viewport) {
      settleTimerRef.current = setTimeout(restoreShortContent, SCROLL_RESTORE_SETTLE_MS)

      return
    }
    scrollToRestoredOffset(pendingOffset)
  }, [restoreShortContent, scrollToRestoredOffset])

  const handleContentSizeChange = useCallback(
    (_width: number, height: number): void => {
      sizeRef.current = { ...sizeRef.current, content: height }
      restoreIfReachable()
    },
    [restoreIfReachable],
  )

  const handleLayout = useCallback(
    (event: LayoutChangeEvent): void => {
      sizeRef.current = { ...sizeRef.current, viewport: event.nativeEvent.layout.height }
      restoreIfReachable()
    },
    [restoreIfReachable],
  )

  const handleScrollBeginDrag = useCallback((): void => {
    pendingOffsetRef.current = 0
  }, [])

  const handleScrollOffset = useCallback(
    (params: { offset: number }): void => {
      if (params.offset > 0) {
        pendingOffsetRef.current = 0
      }
      store.writeOffsets({ offsets: { native: params.offset }, path })
    },
    [path, store],
  )

  return { handleContentSizeChange, handleLayout, handleScrollBeginDrag, handleScrollOffset }
}

export const useWebviewScrollOffset = (props: { path: string }): WebviewScrollOffset => {
  const { path } = props
  const store = useContext(ScrollOffsetContext)
  const [initialOffset] = useState(() => {
    return store.readOffsets({ path }).webview
  })

  const writeOffset = useCallback(
    (params: { offset: number }): void => {
      store.writeOffsets({ offsets: { webview: params.offset }, path })
    },
    [path, store],
  )

  return { initialOffset, writeOffset }
}

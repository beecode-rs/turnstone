import {
  type JSX,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import { useOpenScreens } from '#src/ui-component/open-screens/open-screens-context'

type ViewStateStore = {
  readValue: (params: { key: string; path: string }) => unknown
  writeValue: (params: { key: string; path: string; value: unknown }) => void
}

const VIEW_STATE_NOOP_STORE: ViewStateStore = {
  readValue: () => {
    return undefined
  },
  writeValue: () => {
    return undefined
  },
}

const ViewStateContext = createContext<ViewStateStore>(VIEW_STATE_NOOP_STORE)

export const ViewStateProvider = (props: { children: ReactNode }): JSX.Element => {
  const { openFilePaths } = useOpenScreens()
  const recordsRef = useRef(new Map<string, Record<string, unknown>>())

  const readValue = useCallback((params: { key: string; path: string }): unknown => {
    return recordsRef.current.get(params.path)?.[params.key]
  }, [])

  const writeValue = useCallback((params: { key: string; path: string; value: unknown }): void => {
    recordsRef.current.set(params.path, { ...recordsRef.current.get(params.path), [params.key]: params.value })
  }, [])

  useEffect(() => {
    const records = recordsRef.current
    Array.from(records.keys())
      .filter((storedPath) => {
        return !openFilePaths.includes(storedPath)
      })
      .forEach((closedPath) => {
        records.delete(closedPath)
      })
  }, [openFilePaths])

  const contextValue = useMemo(() => {
    return { readValue, writeValue }
  }, [readValue, writeValue])

  return <ViewStateContext.Provider value={contextValue}>{props.children}</ViewStateContext.Provider>
}

export const usePersistedViewState = <T,>(params: {
  defaultValue: T
  key: string
  path: string
}): [T, (updater: (previous: T) => T) => void] => {
  const { defaultValue, key, path } = params
  const store = useContext(ViewStateContext)
  const [value, setValue] = useState<T>(() => {
    const storedValue = store.readValue({ key, path }) as T | undefined

    return storedValue ?? defaultValue
  })

  useEffect(() => {
    store.writeValue({ key, path, value })
  }, [key, path, store, value])

  return [value, setValue]
}

import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router'
import { type JSX, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Alert, BackHandler, StyleSheet, Text, View } from 'react-native'

import { GitDiffLayoutMapper } from '#src/business/enum/git-diff-layout-mapper-enum'
import { GitDiffModeMapper } from '#src/business/enum/git-diff-mode-mapper-enum'
import { GitDiffScopeMapper } from '#src/business/enum/git-diff-scope-mapper-enum'
import { GitDiffViewMapper } from '#src/business/enum/git-diff-view-mapper-enum'
import { type GitChangeTreeRow } from '#src/business/model/git-change-tree'
import { type GitDiffFilePatch } from '#src/business/model/git-diff'
import { type GitScreenRow } from '#src/business/model/git-screen'
import { type GitStatus, type GitStatusChange } from '#src/business/model/git-status'
import { GitChangeTreeService } from '#src/business/service/git-change-tree-service'
import { GitDetectService } from '#src/business/service/git-detect-service'
import { GitStatusService } from '#src/business/service/git-status-service'
import { RemoteExecService } from '#src/business/service/remote-exec-service'
import { gitScreenUseCase } from '#src/business/use-case/git-screen-use-case'
import { serverConnectUseCase } from '#src/business/use-case/server-connect-use-case'
import { AppBottomBar } from '#src/ui-component/app-bottom-bar'
import { type AppTopBarSelect } from '#src/ui-component/app-top-bar'
import { CollapsibleTopBar } from '#src/ui-component/collapsible-top-bar'
import { CutoutSafeArea } from '#src/ui-component/cutout-safe-area'
import { BranchHeader } from '#src/ui-component/git/branch-header'
import { ChangedFileList } from '#src/ui-component/git/changed-file-list'
import { ChangedFileTree } from '#src/ui-component/git/changed-file-tree'
import { DiffScreen } from '#src/ui-component/git/diff-screen'
import { useDiffView } from '#src/ui-component/git/diff-view-context'
import { useOpenScreens } from '#src/ui-component/open-screens/open-screens-context'
import { useThemePreference } from '#src/ui-component/theme/theme-context'
import { type TopBarSelectOption } from '#src/ui-component/top-bar-select'
import { treeExpansionUtil } from '#src/util/tree-expansion-util'

const toDiffModeLabel = (mode: GitDiffModeMapper): string => {
  switch (mode) {
    case GitDiffModeMapper.HEAD: {
      return 'HEAD'
    }
    case GitDiffModeMapper.CACHED: {
      return 'Cached'
    }
    case GitDiffModeMapper.WORKTREE: {
      return 'Worktree'
    }
    default: {
      throw new Error('Unsupported diff mode')
    }
  }
}

const DIFF_MODE_OPTIONS: TopBarSelectOption[] = [
  GitDiffModeMapper.WORKTREE,
  GitDiffModeMapper.CACHED,
  GitDiffModeMapper.HEAD,
].map((mode) => {
  return { label: toDiffModeLabel(mode), value: mode }
})

const toDiffLayoutLabel = (layout: GitDiffLayoutMapper): string => {
  switch (layout) {
    case GitDiffLayoutMapper.SPLIT: {
      return 'Split'
    }
    case GitDiffLayoutMapper.UNIFIED: {
      return 'Unified'
    }
    default: {
      throw new Error('Unsupported diff layout')
    }
  }
}

const DIFF_LAYOUT_OPTIONS: TopBarSelectOption[] = [GitDiffLayoutMapper.UNIFIED, GitDiffLayoutMapper.SPLIT].map(
  (layout) => {
    return { label: toDiffLayoutLabel(layout), value: layout }
  },
)

const toDiffScopeLabel = (scope: GitDiffScopeMapper): string => {
  switch (scope) {
    case GitDiffScopeMapper.CHANGES: {
      return 'Diff'
    }
    case GitDiffScopeMapper.FULL: {
      return 'File diff'
    }
    default: {
      throw new Error('Unsupported diff scope')
    }
  }
}

const DIFF_SCOPE_OPTIONS: TopBarSelectOption[] = [GitDiffScopeMapper.CHANGES, GitDiffScopeMapper.FULL].map((scope) => {
  return { label: toDiffScopeLabel(scope), value: scope }
})

const gitChangeTreeService = new GitChangeTreeService()
const remoteExec = new RemoteExecService()

const gitDetectService = new GitDetectService({ remoteExec })
const gitStatusService = new GitStatusService({ remoteExec })

type GitRepoState = { status: 'loading' } | { status: 'not-repo' } | { repoRoot: string; status: 'ready' }

const resolveActiveChange = (params: {
  activeDiffPath: string | null
  status: GitStatus | null
}): GitStatusChange | null => {
  if (params.activeDiffPath === null || params.status === null) {
    return null
  }

  return (
    params.status.changes.find((change) => {
      return change.path === params.activeDiffPath
    }) ?? null
  )
}

const resolveOpenDiffChange = (params: {
  activeChange: GitStatusChange | null
  diffView: GitDiffViewMapper
}): GitStatusChange | null => {
  if (params.diffView !== GitDiffViewMapper.TREE) {
    return null
  }

  return params.activeChange
}

const resolveRepoRoot = (params: { repoState: GitRepoState }): string | null => {
  if (params.repoState.status === 'ready') {
    return params.repoState.repoRoot
  }

  return null
}

export const GitController = (): JSX.Element => {
  const { file, host, root } = useLocalSearchParams<{ file?: string; host: string; root?: string }>()
  const { diffView } = useDiffView()
  const { navigationTheme } = useThemePreference()
  const { openDrawer } = useOpenScreens()
  const navigation = useNavigation()
  const [repoState, setRepoState] = useState<GitRepoState>({ status: 'loading' })
  const [status, setStatus] = useState<GitStatus | null>(null)
  const [isLoadingStatus, setIsLoadingStatus] = useState(false)
  const [isRefreshingStatus, setIsRefreshingStatus] = useState(false)
  const [diffLayout, setDiffLayout] = useState<GitDiffLayoutMapper>(() => {
    return gitScreenUseCase.loadDiffLayout()
  })
  const [diffMode, setDiffMode] = useState<GitDiffModeMapper>(GitDiffModeMapper.WORKTREE)
  const [diffScope, setDiffScope] = useState<GitDiffScopeMapper>(() => {
    return gitScreenUseCase.loadDiffScope()
  })
  const [expandedByKey, setExpandedByKey] = useState<Record<string, boolean>>({})
  const [patchByKey, setPatchByKey] = useState<Record<string, GitDiffFilePatch | null | undefined>>({})
  const [statusRefreshToken, setStatusRefreshToken] = useState(0)
  const [activeDiffPath, setActiveDiffPath] = useState<string | null>(null)
  const [expandedChangeDirPaths, setExpandedChangeDirPaths] = useState<Record<string, boolean>>({})
  const autoOpenKeyRef = useRef<string | null>(null)
  const isRouteFocusedRef = useRef(false)
  const loadingRowKeysRef = useRef<Set<string>>(new Set())
  const patchLoadIdRef = useRef(0)

  useFocusEffect(
    useCallback(() => {
      isRouteFocusedRef.current = true

      return () => {
        isRouteFocusedRef.current = false
      }
    }, []),
  )

  useEffect(() => {
    setRepoState({ status: 'loading' })
    void serverConnectUseCase
      .getTransport({ hostId: host })
      .then((transport) => {
        return gitDetectService.detect({ hostId: host, path: root ?? '/', transport })
      })
      .then((detection) => {
        if (detection.status === 'repo') {
          setRepoState({ repoRoot: detection.toplevel, status: 'ready' })

          return
        }
        setRepoState({ status: 'not-repo' })
      })
      .catch((error: unknown) => {
        Alert.alert('Git detection failed', String(error))
      })
  }, [host])

  useEffect(() => {
    if (repoState.status !== 'ready') {
      return
    }
    setIsLoadingStatus(true)
    void serverConnectUseCase
      .getTransport({ hostId: host })
      .then((transport) => {
        return gitStatusService.getStatus({ repoRoot: repoState.repoRoot, transport })
      })
      .then((nextStatus) => {
        setStatus(nextStatus)
      })
      .catch((error: unknown) => {
        Alert.alert('Git status failed', String(error))
      })
      .finally(() => {
        setIsLoadingStatus(false)
        setIsRefreshingStatus(false)
      })
  }, [repoState, statusRefreshToken])

  const rows = useMemo(() => {
    return (status?.changes ?? []).map((change): GitScreenRow => {
      const rowKey = `${diffMode}::${diffScope}::${change.path}`
      const patch = patchByKey[rowKey] ?? null

      return {
        change,
        isExpanded: expandedByKey[rowKey] ?? false,
        isPatchLoaded: patchByKey[rowKey] !== undefined,
        patch,
        rowKey,
      }
    })
  }, [diffMode, diffScope, expandedByKey, patchByKey, status])

  const changeTreeRows = useMemo(() => {
    return gitChangeTreeService.buildRows({
      changes: status?.changes ?? [],
      expandedPaths: expandedChangeDirPaths,
    })
  }, [expandedChangeDirPaths, status])

  const repoRoot = useMemo(() => {
    return resolveRepoRoot({ repoState })
  }, [repoState])

  const activeChange = useMemo(() => {
    return resolveActiveChange({ activeDiffPath, status })
  }, [activeDiffPath, status])

  const openDiffChange = useMemo(() => {
    return resolveOpenDiffChange({ activeChange, diffView })
  }, [activeChange, diffView])

  const isDiffOpen = openDiffChange !== null

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!isRouteFocusedRef.current || !isDiffOpen) {
        return false
      }
      setActiveDiffPath(null)

      return true
    })

    return () => {
      subscription.remove()
    }
  }, [isDiffOpen])

  useEffect(() => {
    navigation.setOptions({ gestureEnabled: !isDiffOpen })
  }, [isDiffOpen, navigation])

  useEffect(() => {
    if (activeDiffPath !== null && status !== null && activeChange === null) {
      setActiveDiffPath(null)
    }
  }, [activeChange, activeDiffPath, status])

  const handlePressAbout = (): void => {
    router.navigate({ pathname: '/about' })
  }

  const handlePressSettings = (): void => {
    router.navigate({ pathname: '/settings' })
  }

  const loadRowPatch = (params: { repoRoot: string; row: GitScreenRow }): Promise<GitDiffFilePatch | null> => {
    const { repoRoot, row } = params

    return serverConnectUseCase.getTransport({ hostId: host }).then((transport) => {
      return gitScreenUseCase.loadFilePatch({
        change: row.change,
        diffMode,
        diffScope,
        repoRoot,
        transport,
      })
    })
  }

  const handlePressRow = (row: GitScreenRow): void => {
    const nextIsExpanded = !row.isExpanded
    setExpandedByKey((previous) => {
      return { ...previous, [row.rowKey]: nextIsExpanded }
    })
  }

  const openDiffWithExpandedDirs = (change: GitStatusChange): void => {
    setActiveDiffPath(change.path)
    setExpandedChangeDirPaths((previous) => {
      return {
        ...previous,
        ...treeExpansionUtil.toExpandedPathsMap({ paths: gitChangeTreeService.toDirPaths({ path: change.path }) }),
      }
    })
  }

  useEffect(() => {
    if (repoState.status !== 'ready' || status === null || file === undefined) {
      return
    }
    const autoOpenKey = `${host}::${file}`
    if (autoOpenKeyRef.current === autoOpenKey) {
      return
    }
    const change = status.changes.find((statusChange) => {
      return statusChange.path === file
    })
    if (change === undefined) {
      return
    }
    autoOpenKeyRef.current = autoOpenKey
    if (diffView === GitDiffViewMapper.TREE) {
      openDiffWithExpandedDirs(change)

      return
    }
    const autoOpenRowKey = `${diffMode}::${diffScope}::${change.path}`
    setExpandedByKey((previous) => {
      return { ...previous, [autoOpenRowKey]: true }
    })
  }, [repoState, status, file, diffMode, diffScope, host, diffView])

  useEffect(() => {
    if (repoState.status !== 'ready') {
      return
    }
    const loadId = patchLoadIdRef.current
    rows
      .filter((row) => {
        return row.isExpanded && !row.isPatchLoaded && !loadingRowKeysRef.current.has(row.rowKey)
      })
      .forEach((row) => {
        loadingRowKeysRef.current.add(row.rowKey)
        void loadRowPatch({ repoRoot: repoState.repoRoot, row })
          .then((patch) => {
            if (patchLoadIdRef.current !== loadId) {
              return
            }
            setPatchByKey((previous) => {
              return { ...previous, [row.rowKey]: patch }
            })
          })
          .catch((error: unknown) => {
            if (patchLoadIdRef.current !== loadId) {
              return
            }
            setExpandedByKey((previous) => {
              if (!previous[row.rowKey]) {
                return previous
              }

              return { ...previous, [row.rowKey]: false }
            })
            Alert.alert('Diff failed', String(error))
          })
          .finally(() => {
            if (patchLoadIdRef.current !== loadId) {
              return
            }
            loadingRowKeysRef.current.delete(row.rowKey)
          })
      })
  }, [repoState, rows])

  const handleChangeLayout = (layout: GitDiffLayoutMapper): void => {
    setDiffLayout(layout)
    gitScreenUseCase.persistDiffLayout({ layout })
  }

  const handleChangeScope = (scope: GitDiffScopeMapper): void => {
    setDiffScope(scope)
    gitScreenUseCase.persistDiffScope({ scope })
  }

  const handleRefresh = (): void => {
    patchLoadIdRef.current = patchLoadIdRef.current + 1
    loadingRowKeysRef.current = new Set()
    setPatchByKey({})
    setIsRefreshingStatus(repoState.status === 'ready')
    setStatusRefreshToken((previous) => {
      return previous + 1
    })
  }

  const handlePressChangeDir = (row: GitChangeTreeRow): void => {
    setExpandedChangeDirPaths((previous) => {
      return { ...previous, [row.path]: !row.isExpanded }
    })
  }

  const handlePressChangeFile = (row: GitChangeTreeRow): void => {
    if (row.change === null) {
      return
    }
    setActiveDiffPath(row.change.path)
  }

  const handleCloseDiff = (): void => {
    setActiveDiffPath(null)
  }

  const resolveLayoutSelects = (): AppTopBarSelect[] => {
    if (diffView === GitDiffViewMapper.TREE) {
      return []
    }

    return [
      {
        key: 'diff-layout',
        onChange: (value) => {
          handleChangeLayout(value as GitDiffLayoutMapper)
        },
        options: DIFF_LAYOUT_OPTIONS,
        value: diffLayout,
      },
    ]
  }

  const selects: AppTopBarSelect[] = [
    {
      key: 'diff-mode',
      onChange: (value) => {
        setDiffMode(value as GitDiffModeMapper)
      },
      options: DIFF_MODE_OPTIONS,
      value: diffMode,
    },
    {
      key: 'diff-scope',
      onChange: (value) => {
        handleChangeScope(value as GitDiffScopeMapper)
      },
      options: DIFF_SCOPE_OPTIONS,
      value: diffScope,
    },
    ...resolveLayoutSelects(),
  ]

  const renderPendingRepo = (): JSX.Element => {
    if (repoState.status === 'not-repo') {
      return (
        <View style={styles.pending}>
          <Text style={[styles.pendingText, { color: navigationTheme.colors.text }]}>Not a git repository</Text>
        </View>
      )
    }

    return (
      <View style={styles.pending}>
        <ActivityIndicator color={navigationTheme.colors.primary} />
      </View>
    )
  }

  const renderChanges = (): JSX.Element => {
    if (diffView === GitDiffViewMapper.TREE) {
      return (
        <ChangedFileTree
          isLoading={isLoadingStatus}
          isRefreshing={isRefreshingStatus}
          onPressDir={handlePressChangeDir}
          onPressFile={handlePressChangeFile}
          onRefresh={handleRefresh}
          rows={changeTreeRows}
        />
      )
    }

    return (
      <ChangedFileList diffLayout={diffLayout} isLoading={isLoadingStatus} onPressRow={handlePressRow} rows={rows} />
    )
  }

  const renderDiffScreen = (): JSX.Element | null => {
    if (openDiffChange === null || repoRoot === null) {
      return null
    }

    return (
      <DiffScreen
        branchName={status?.branch?.head ?? null}
        change={openDiffChange}
        diffMode={diffMode}
        diffScope={diffScope}
        hostId={host}
        onPressAbout={handlePressAbout}
        onPressBack={handleCloseDiff}
        onPressSettings={handlePressSettings}
        repoRoot={repoRoot}
      />
    )
  }

  return (
    <View style={[styles.root, { backgroundColor: navigationTheme.colors.background }]}>
      <CutoutSafeArea style={styles.safeArea}>
        <CollapsibleTopBar
          actions={[{ icon: 'refresh', key: 'refresh', onPress: handleRefresh, tip: 'Refresh status' }]}
          onPressMenu={openDrawer}
          onPressAbout={handlePressAbout}
          onPressSettings={handlePressSettings}
          selects={selects}
          title={status?.branch?.head ?? 'Git'}
        />
        {repoState.status === 'ready' && (
          <View style={styles.container}>
            <BranchHeader branch={status?.branch ?? null} />
            {renderChanges()}
          </View>
        )}
        {repoState.status !== 'ready' && renderPendingRepo()}
        <AppBottomBar branchName={status?.branch?.head ?? null} />
      </CutoutSafeArea>
      {renderDiffScreen()}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  pending: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  pendingText: {
    fontSize: 14,
    opacity: 0.7,
  },
  root: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
  },
})

import { type JSX, useCallback } from 'react'
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native'

import { type GitChangeTreeRow } from '#src/business/model/git-change-tree'
import { ChangedFileTreeRow } from '#src/ui-component/git/changed-file-tree-row'
import { useThemePreference } from '#src/ui-component/theme/theme-context'
import { useTreeDensity } from '#src/ui-component/tree/tree-density-context'
import { TREE_DENSITY_METRICS } from '#src/ui-component/tree/tree-density-metrics'

const toRowKey = (row: GitChangeTreeRow): string => {
  return row.rowKey
}

export type ChangedFileTreeProps = {
  isLoading: boolean
  isRefreshing: boolean
  onPressDir: (row: GitChangeTreeRow) => void
  onPressFile: (row: GitChangeTreeRow) => void
  onRefresh: () => void
  rows: GitChangeTreeRow[]
}

export const ChangedFileTree = (props: ChangedFileTreeProps): JSX.Element => {
  const { isLoading, isRefreshing, onPressDir, onPressFile, onRefresh, rows } = props
  const { colors } = useThemePreference().navigationTheme
  const { density } = useTreeDensity()
  const rowHeight = TREE_DENSITY_METRICS[density].rowHeight

  const getItemLayout = useCallback(
    (data: ArrayLike<GitChangeTreeRow> | null | undefined, index: number) => {
      return { index, length: rowHeight, offset: rowHeight * index }
    },
    [rowHeight],
  )

  const resolveOnPress = (row: GitChangeTreeRow): (() => void) => {
    if (row.isDir) {
      return () => {
        onPressDir(row)
      }
    }

    return () => {
      onPressFile(row)
    }
  }

  const renderRow = (info: { item: GitChangeTreeRow }): JSX.Element => {
    const row = info.item

    return <ChangedFileTreeRow key={row.rowKey} onPress={resolveOnPress(row)} row={row} />
  }

  const renderEmpty = (): JSX.Element => {
    if (isLoading) {
      return (
        <View style={styles.empty}>
          <ActivityIndicator color={colors.primary} />
        </View>
      )
    }

    return (
      <View style={styles.empty}>
        <Text style={[styles.emptyText, { color: colors.text }]}>No changes</Text>
      </View>
    )
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={rows}
        getItemLayout={getItemLayout}
        keyExtractor={toRowKey}
        ListEmptyComponent={renderEmpty}
        refreshControl={
          <RefreshControl
            colors={[String(colors.primary)]}
            onRefresh={onRefresh}
            refreshing={isRefreshing}
            tintColor={colors.primary}
          />
        }
        renderItem={renderRow}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  empty: {
    alignItems: 'center',
    padding: 32,
  },
  emptyText: {
    fontSize: 14,
    opacity: 0.7,
  },
})

import { MaterialCommunityIcons } from '@expo/vector-icons'
import { type JSX } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { Badge, type MD3Theme } from 'react-native-paper'

import { GitStatusChangeTypeMapper } from '#src/business/enum/git-status-change-type-mapper-enum'
import { type GitChangeTreeRow } from '#src/business/model/git-change-tree'
import { type GitStatusChange } from '#src/business/model/git-status'
import {
  type TreeStatusColors,
  type TreeStatusStyle,
  effectiveThemeUtil,
} from '#src/ui-component/theme/effective-theme'
import { useThemePreference } from '#src/ui-component/theme/theme-context'
import { FileIcon } from '#src/ui-component/tree/file-icon'
import { useTreeDensity } from '#src/ui-component/tree/tree-density-context'
import { TREE_DENSITY_METRICS } from '#src/ui-component/tree/tree-density-metrics'
import { fileIconUtil } from '#src/util/file-icon-util'
import { gitStatusBadgeUtil } from '#src/util/git-status-badge-util'

const isFolderEntry = (row: GitChangeTreeRow): boolean => {
  return row.isDir || row.name.endsWith('/')
}

const resolveNameStyle = (params: {
  change: GitStatusChange | null
  md3Theme: MD3Theme
  treeStatusColors: TreeStatusColors
}): TreeStatusStyle => {
  const { change, md3Theme, treeStatusColors } = params
  if (change === null || change.type === GitStatusChangeTypeMapper.IGNORED) {
    return { color: md3Theme.colors.onSurface, fontWeight: '400' }
  }
  if (change.type === GitStatusChangeTypeMapper.UNTRACKED) {
    return treeStatusColors.untracked
  }

  return treeStatusColors.changed
}

export type ChangedFileTreeRowProps = {
  onPress: () => void
  row: GitChangeTreeRow
}

export const ChangedFileTreeRow = (props: ChangedFileTreeRowProps): JSX.Element => {
  const { onPress, row } = props
  const { md3Theme, preference, treeStatusColors } = useThemePreference()
  const { density } = useTreeDensity()
  const metrics = TREE_DENSITY_METRICS[density]

  const renderBadge = (): JSX.Element | null => {
    if (row.change === null) {
      return null
    }
    const badgeText = gitStatusBadgeUtil.toBadgeText({ change: row.change })
    if (badgeText === '') {
      return null
    }

    return (
      <Badge style={[styles.badge, { backgroundColor: md3Theme.colors.primary, color: md3Theme.colors.onPrimary }]}>
        {badgeText}
      </Badge>
    )
  }

  const renderChevron = (): JSX.Element => {
    if (!row.isDir) {
      return <View style={{ width: metrics.chevronSize }} />
    }

    return (
      <MaterialCommunityIcons
        color={md3Theme.colors.onSurfaceVariant}
        name="chevron-right"
        size={metrics.chevronSize}
        style={row.isExpanded && styles.chevronOpen}
      />
    )
  }

  return (
    <Pressable
      onPress={onPress}
      style={[
        styles.row,
        {
          height: metrics.rowHeight,
          paddingLeft: metrics.horizontalPadding + row.depth * metrics.indentPerDepth,
          paddingRight: metrics.horizontalPadding,
        },
      ]}
    >
      {renderChevron()}
      <FileIcon
        iconKey={fileIconUtil.resolveFileIcon({
          isDir: isFolderEntry(row),
          isExpanded: row.isExpanded,
          name: row.name,
        })}
        monoColor={effectiveThemeUtil.resolveIconMonoColor({ md3Theme, style: preference.style })}
        size={metrics.entryIconSize}
        style={styles.entryIcon}
      />
      <Text
        numberOfLines={1}
        style={[
          styles.name,
          resolveNameStyle({ change: row.change, md3Theme, treeStatusColors }),
          { fontSize: metrics.fontSize },
        ]}
      >
        {row.name}
      </Text>
      {renderBadge()}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  badge: {
    fontFamily: 'jetBrainsMonoBold',
    fontSize: 12,
    minWidth: 24,
  },
  chevronOpen: {
    transform: [{ rotate: '90deg' }],
  },
  entryIcon: {
    marginLeft: 2,
    marginRight: 6,
  },
  name: {
    flex: 1,
    marginRight: 8,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
  },
})

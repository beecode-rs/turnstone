import { type JSX } from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { Icon } from 'react-native-paper'
import { SafeAreaView } from 'react-native-safe-area-context'

import { OpenFileKindMapper } from '#src/business/enum/open-file-kind-mapper-enum'
import { IconButton } from '#src/ui-component/icon-button'
import { useOpenScreens } from '#src/ui-component/open-screens/open-screens-context'
import { useThemePreference } from '#src/ui-component/theme/theme-context'
import { openScreensUtil } from '#src/util/open-screens-util'
import { remotePathUtil } from '#src/util/remote-path-util'

const DRAWER_SCRIM_COLOR = 'rgba(0, 0, 0, 0.5)'
const ROW_ICON_SIZE_PX = 22
const CLOSE_ICON_SIZE_PX = 18

export type OpenScreensDrawerProps = {
  isPersistent?: boolean
  onCloseFile: (params: { path: string }) => void
  onPressClose: () => void
  onPressFile: (params: { path: string }) => void
  onPressTree: () => void
  treeLabel: string
}

const resolveFileIconSource = (params: { path: string }): string => {
  const kind = openScreensUtil.resolveKind({ path: params.path })
  if (kind === OpenFileKindMapper.HTML) {
    return 'language-html5'
  }
  if (kind === OpenFileKindMapper.MARKDOWN) {
    return 'language-markdown'
  }
  if (kind === OpenFileKindMapper.MERMAID) {
    return 'chart-tree'
  }
  if (kind === OpenFileKindMapper.PLANTUML) {
    return 'sitemap'
  }

  return 'file-document-outline'
}

export const OpenScreensDrawer = (props: OpenScreensDrawerProps): JSX.Element => {
  const { md3Theme } = useThemePreference()
  const { activeFilePath, closeDrawer, isDrawerOpen, openFilePaths } = useOpenScreens()

  const resolveRowBackgroundColor = (params: { isActive: boolean }): string => {
    if (params.isActive) {
      return md3Theme.colors.primaryContainer
    }

    return 'transparent'
  }

  const resolveRowIconColor = (params: { isActive: boolean }): string => {
    if (params.isActive) {
      return md3Theme.colors.onPrimaryContainer
    }

    return md3Theme.colors.onSurfaceVariant
  }

  const resolveRowLabelColor = (params: { isActive: boolean }): string => {
    if (params.isActive) {
      return md3Theme.colors.onPrimaryContainer
    }

    return md3Theme.colors.onSurface
  }

  const renderTreeRow = (): JSX.Element => {
    const isActive = activeFilePath === null

    return (
      <Pressable
        onPress={props.onPressTree}
        style={[styles.row, { backgroundColor: resolveRowBackgroundColor({ isActive }) }]}
      >
        <Icon color={resolveRowIconColor({ isActive })} size={ROW_ICON_SIZE_PX} source="file-tree" />
        <Text numberOfLines={1} style={[styles.rowLabel, { color: resolveRowLabelColor({ isActive }) }]}>
          {props.treeLabel}
        </Text>
      </Pressable>
    )
  }

  const renderTreeRowSection = (): JSX.Element | null => {
    if (props.isPersistent) {
      return null
    }

    return renderTreeRow()
  }

  const renderFileRow = (path: string): JSX.Element => {
    const isActive = path === activeFilePath
    const fileName = remotePathUtil.toParts({ path }).at(-1) ?? path

    return (
      <View key={path} style={styles.fileRowWrap}>
        <Pressable
          onPress={() => {
            props.onPressFile({ path })
          }}
          style={[styles.fileRow, styles.row, { backgroundColor: resolveRowBackgroundColor({ isActive }) }]}
        >
          <Icon
            color={resolveRowIconColor({ isActive })}
            size={ROW_ICON_SIZE_PX}
            source={resolveFileIconSource({ path })}
          />
          <Text numberOfLines={1} style={[styles.rowLabel, { color: resolveRowLabelColor({ isActive }) }]}>
            {fileName}
          </Text>
        </Pressable>
        <IconButton
          icon="close"
          iconColor={md3Theme.colors.onSurfaceVariant}
          onPress={() => {
            props.onCloseFile({ path })
          }}
          size={CLOSE_ICON_SIZE_PX}
          tip="Close file"
        />
      </View>
    )
  }

  const renderCloseRow = (): JSX.Element => {
    return (
      <View style={styles.closeRowWrap}>
        <IconButton
          icon="close"
          iconColor={md3Theme.colors.onSurfaceVariant}
          onPress={props.onPressClose}
          size={CLOSE_ICON_SIZE_PX}
          tip="Close project"
        />
        <Pressable onPress={props.onPressClose} style={[styles.closeRow, styles.row]}>
          <Icon color={md3Theme.colors.onSurfaceVariant} size={ROW_ICON_SIZE_PX} source="exit-to-app" />
          <Text numberOfLines={1} style={[styles.rowLabel, { color: md3Theme.colors.onSurface }]}>
            Close
          </Text>
        </Pressable>
      </View>
    )
  }

  const renderPanelContent = (): JSX.Element => {
    return (
      <SafeAreaView edges={['bottom', 'left', 'top']} style={styles.panelContent}>
        {renderCloseRow()}
        <View style={[styles.divider, { borderTopColor: md3Theme.colors.outlineVariant }]} />
        <ScrollView style={styles.list}>
          <Text style={[styles.header, { color: md3Theme.colors.onSurfaceVariant }]}>Open screens</Text>
          {renderTreeRowSection()}
          {openFilePaths.map(renderFileRow)}
        </ScrollView>
      </SafeAreaView>
    )
  }

  if (props.isPersistent) {
    return (
      <View
        style={[
          styles.persistentPanel,
          { backgroundColor: md3Theme.colors.surface, borderRightColor: md3Theme.colors.outlineVariant },
        ]}
      >
        {renderPanelContent()}
      </View>
    )
  }

  return (
    <Modal animationType="fade" onRequestClose={closeDrawer} transparent visible={isDrawerOpen}>
      <View style={styles.scrim}>
        <Pressable onPress={closeDrawer} style={StyleSheet.absoluteFill} />
        <View
          style={[
            styles.panel,
            { backgroundColor: md3Theme.colors.surface, borderRightColor: md3Theme.colors.outlineVariant },
          ]}
        >
          {renderPanelContent()}
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  closeRow: {
    flex: 1,
    paddingHorizontal: 2,
  },
  closeRowWrap: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingLeft: 2,
    paddingTop: 8,
  },
  divider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginVertical: 8,
  },
  fileRow: {
    flex: 1,
  },
  fileRowWrap: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  header: {
    fontSize: 12,
    letterSpacing: 1,
    paddingBottom: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    textTransform: 'uppercase',
  },
  list: {
    flex: 1,
  },
  panel: {
    borderRightWidth: StyleSheet.hairlineWidth,
    maxWidth: 340,
    width: '84%',
  },
  panelContent: {
    flex: 1,
  },
  persistentPanel: {
    borderRightWidth: StyleSheet.hairlineWidth,
    width: 280,
  },
  row: {
    alignItems: 'center',
    borderRadius: 28,
    flexDirection: 'row',
    gap: 12,
    height: 48,
    paddingHorizontal: 16,
  },
  rowLabel: {
    flex: 1,
    fontSize: 15,
  },
  scrim: {
    backgroundColor: DRAWER_SCRIM_COLOR,
    flex: 1,
    flexDirection: 'row',
  },
})

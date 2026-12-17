import { MaterialCommunityIcons } from '@expo/vector-icons'
import { type ComponentProps, type JSX } from 'react'
import { Pressable, StyleSheet, Text } from 'react-native'

import { GitDiffExpandDirectionMapper } from '#src/business/enum/git-diff-expand-direction-mapper-enum'
import { useThemePreference } from '#src/ui-component/theme/theme-context'

type BarIconName = ComponentProps<typeof MaterialCommunityIcons>['name']

const BAR_PRESENTATIONS: Record<GitDiffExpandDirectionMapper, { iconName: BarIconName; sideName: string }> = {
  [GitDiffExpandDirectionMapper.DOWN]: { iconName: 'chevron-down', sideName: 'below' },
  [GitDiffExpandDirectionMapper.UP]: { iconName: 'chevron-up', sideName: 'above' },
}

export type DiffCollapseBarProps = {
  direction: GitDiffExpandDirectionMapper
  label: string
  onPress: () => void
}

export const DiffCollapseBar = (props: DiffCollapseBarProps): JSX.Element => {
  const { direction, label, onPress } = props
  const { md3Theme } = useThemePreference()
  const presentation = BAR_PRESENTATIONS[direction]
  const tintColor = md3Theme.colors.primary

  return (
    <Pressable
      accessibilityLabel={`${label} ${presentation.sideName}`}
      accessibilityRole="button"
      onPress={onPress}
      style={[styles.bar, { backgroundColor: md3Theme.colors.surfaceVariant }]}
    >
      <MaterialCommunityIcons color={tintColor} name={presentation.iconName} size={16} />
      <Text style={[styles.label, { color: tintColor }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  bar: {
    alignItems: 'center',
    borderRadius: 6,
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'center',
    marginVertical: 4,
    minHeight: 36,
  },
  label: {
    fontFamily: 'jetBrainsMonoRegular',
    fontSize: 11,
  },
})

import { type JSX } from 'react'

import { DiffViewMenu } from '#src/ui-component/git/diff-view-menu'
import { SettingsRow } from '#src/ui-component/settings/settings-row'
import { SettingsSection } from '#src/ui-component/settings/settings-section'

export const GitViewSettingsTab = (): JSX.Element => {
  return (
    <SettingsSection>
      <SettingsRow
        control={<DiffViewMenu />}
        description="Tree opens each diff in a full screen, List expands diffs inline"
        label="Diff view"
      />
    </SettingsSection>
  )
}

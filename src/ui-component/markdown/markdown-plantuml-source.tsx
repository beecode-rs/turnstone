import { useEffect } from 'react'

import { usePlantumlDiagramSource } from '#src/ui-component/plantuml/use-plantuml-diagram-source'

interface MarkdownPlantumlSourceProps {
  blockIndex: number
  onResolve: (params: { blockIndex: number; source: string }) => void
  source: string
}

export const MarkdownPlantumlSource = (props: MarkdownPlantumlSourceProps): null => {
  const { blockIndex, onResolve, source } = props
  const { result } = usePlantumlDiagramSource({ source })

  useEffect(() => {
    if (result.kind !== 'image') {
      return
    }
    onResolve({ blockIndex, source: result.source })
  }, [blockIndex, onResolve, result])

  return null
}

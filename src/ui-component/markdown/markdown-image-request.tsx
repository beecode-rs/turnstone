import { useEffect } from 'react'

import { useMarkdownImageSource } from '#src/ui-component/markdown/markdown-image-source'

interface MarkdownImageRequestProps {
  hostId: string
  imageId: string
  markdownPath: string
  onResolve: (params: { imageId: string; source: string }) => void
  src: string
}

export const MarkdownImageRequest = (props: MarkdownImageRequestProps): null => {
  const { hostId, imageId, markdownPath, onResolve, src } = props
  const source = useMarkdownImageSource({ hostId, markdownPath, src })

  useEffect(() => {
    if (source === null) {
      return
    }
    onResolve({ imageId, source })
  }, [imageId, onResolve, source])

  return null
}

import { type ViewerThemeMapper } from '#src/business/enum/viewer-theme-mapper-enum'

export type MarkdownViewerColors = {
  background: string
  border: string
  card: string
  primary: string
  text: string
}

export type MarkdownViewerSetAppearanceMessage = {
  colors: MarkdownViewerColors
  fontSizePx: number
  headingScale: number
  lineHeightPx: number
  paddingHorizontal: number
  paddingVertical: number
  theme: ViewerThemeMapper
  type: 'set-appearance'
}

export type MarkdownViewerSetContentMessage = {
  footerText: string | null
  generation: number
  html: string
  type: 'set-content'
}

export type MarkdownViewerSetScrollOffsetMessage = {
  offset: number
  type: 'set-scroll-offset'
}

export type MarkdownViewerResolveImageMessage = {
  imageId: string
  source: string
  type: 'resolve-image'
}

export type MarkdownViewerResolvePlantumlMessage = {
  blockIndex: number
  source: string
  type: 'resolve-plantuml'
}

export type MarkdownViewerClearSelectionMessage = {
  type: 'clear-selection'
}

export type MarkdownViewerMessageIn =
  | MarkdownViewerClearSelectionMessage
  | MarkdownViewerResolveImageMessage
  | MarkdownViewerResolvePlantumlMessage
  | MarkdownViewerSetAppearanceMessage
  | MarkdownViewerSetContentMessage
  | MarkdownViewerSetScrollOffsetMessage

export type MarkdownViewerCodeBlockPressMessage = {
  blockIndex: number
  type: 'code-block-press'
}

export type MarkdownViewerImageRequestMessage = {
  imageId: string
  src: string
  type: 'image-request'
}

export type MarkdownViewerLinkPressMessage = {
  href: string
  type: 'link-press'
}

export type MarkdownViewerPullDownMessage = {
  type: 'pull-down'
}

export type MarkdownViewerScrollOffsetMessage = {
  offset: number
  type: 'scroll-offset'
}

export type MarkdownViewerSelectionChangeMessage = {
  isActive: boolean
  type: 'selection-change'
}

export type MarkdownViewerMessageOut =
  | MarkdownViewerCodeBlockPressMessage
  | MarkdownViewerImageRequestMessage
  | MarkdownViewerLinkPressMessage
  | MarkdownViewerPullDownMessage
  | MarkdownViewerScrollOffsetMessage
  | MarkdownViewerSelectionChangeMessage

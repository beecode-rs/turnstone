import { type MarkdownFenceKindMapper } from '#src/business/enum/markdown-fence-kind-mapper-enum'

export type MarkdownFence = {
  info: string
  kind: MarkdownFenceKindMapper
  text: string
}

import { type MarkdownViewerMessageOut } from '#src/business/model/markdown-viewer-message'

export const markdownViewerMessageUtil = {
  isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
  },
  parseMessageOut(params: { raw: unknown }): MarkdownViewerMessageOut | undefined {
    const { raw } = params
    if (!markdownViewerMessageUtil.isRecord(raw)) {
      return undefined
    }

    return markdownViewerMessageUtil.resolveMessageOut({ fields: raw })
  },
  parseMessageOutText(params: { text: string }): MarkdownViewerMessageOut | undefined {
    const { text } = params
    try {
      return markdownViewerMessageUtil.parseMessageOut({ raw: JSON.parse(text) })
    } catch {
      return undefined
    }
  },
  resolveMessageOut(params: { fields: Record<string, unknown> }): MarkdownViewerMessageOut | undefined {
    const { fields } = params
    switch (fields.type) {
      case 'code-block-press': {
        if (typeof fields.blockIndex !== 'number' || !Number.isInteger(fields.blockIndex) || fields.blockIndex < 0) {
          return undefined
        }

        return { blockIndex: fields.blockIndex, type: 'code-block-press' }
      }
      case 'image-request': {
        if (typeof fields.imageId !== 'string' || typeof fields.src !== 'string') {
          return undefined
        }

        return { imageId: fields.imageId, src: fields.src, type: 'image-request' }
      }
      case 'link-press': {
        if (typeof fields.href !== 'string') {
          return undefined
        }

        return { href: fields.href, type: 'link-press' }
      }
      case 'pull-down': {
        return { type: 'pull-down' }
      }
      case 'scroll-offset': {
        if (typeof fields.offset !== 'number' || !Number.isFinite(fields.offset) || fields.offset < 0) {
          return undefined
        }

        return { offset: fields.offset, type: 'scroll-offset' }
      }
      case 'selection-change': {
        if (typeof fields.isActive !== 'boolean') {
          return undefined
        }

        return { isActive: fields.isActive, type: 'selection-change' }
      }
      default: {
        return undefined
      }
    }
  },
}

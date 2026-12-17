import { type MarkdownIt } from '@ronradtke/react-native-markdown-display'

import { MarkdownFenceKindMapper } from '#src/business/enum/markdown-fence-kind-mapper-enum'
import { type MarkdownFence } from '#src/business/model/markdown-fence'
import { constant } from '#src/util/constant'

interface MarkdownFenceToken {
  attrs: [string, string][] | null
  content: string
  info: string
  type: string
}

export const markdownFenceUtil = {
  applyFenceAttributes(params: { tokens: MarkdownFenceToken[] }): MarkdownFenceToken[] {
    const { tokens } = params
    tokens
      .filter((token) => {
        return token.type === 'fence'
      })
      .forEach((token, blockIndex) => {
        token.attrs = [
          ...(token.attrs ?? []),
          [constant.markdownFence.blockIndexAttribute, String(blockIndex)],
          [constant.markdownFence.kindAttribute, markdownFenceUtil.resolveFenceKind({ info: token.info })],
        ]
      })

    return tokens
  },
  plugin: (markdownIt: MarkdownIt): void => {
    markdownIt.core.ruler.push(constant.markdownFence.coreRuleName, (state: { tokens: MarkdownFenceToken[] }) => {
      markdownFenceUtil.applyFenceAttributes({ tokens: state.tokens })
    })
  },
  resolveFenceKind(params: { info: string }): MarkdownFenceKindMapper {
    const { info } = params
    const infoToken = (constant.markdownFence.infoTokenRegex.exec(info.trim())?.[0] ?? '').toLowerCase()
    if (constant.markdownFence.mermaidInfoTokens.includes(infoToken)) {
      return MarkdownFenceKindMapper.MERMAID
    }
    if (constant.markdownFence.plantumlInfoTokens.includes(infoToken)) {
      return MarkdownFenceKindMapper.PLANTUML
    }

    return MarkdownFenceKindMapper.CODE
  },
  resolveFences(params: { tokens: MarkdownFenceToken[] }): MarkdownFence[] {
    const { tokens } = params

    return tokens
      .filter((token) => {
        return token.type === 'fence'
      })
      .map((token) => {
        return {
          info: token.info,
          kind: markdownFenceUtil.resolveFenceKind({ info: token.info }),
          text: token.content,
        }
      })
  },
}

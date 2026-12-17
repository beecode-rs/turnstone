import { Inter_400Regular, Inter_400Regular_Italic, Inter_700Bold } from '@expo-google-fonts/inter'
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono'

import highlightBundleSource from '#src/asset/code-viewer/highlight.min.js.txt'
import themeDarkSource from '#src/asset/code-viewer/theme-dark.css'
import themeLightSource from '#src/asset/code-viewer/theme-light.css'
import markdownViewerHtmlSource from '#src/asset/markdown-viewer/index.html'
import mermaidBundleSource from '#src/asset/mermaid/mermaid.min.js.txt'
import { WebviewAssets } from '#src/lib/webview-assets'

type MarkdownViewerFontBase64 = {
  bodyBold: string
  bodyItalic: string
  bodyRegular: string
  mono: string
}

export const markdownViewerHtml = {
  _loadPromises: new Map<boolean, Promise<string>>(),
  _composeFontFaceCss(params: { fontBase64: MarkdownViewerFontBase64 }): string {
    const { fontBase64 } = params

    return [
      `@font-face{font-family:'TurnstoneInter';font-style:normal;font-weight:400;src:url(data:font/ttf;base64,${fontBase64.bodyRegular}) format('truetype')}`,
      `@font-face{font-family:'TurnstoneInter';font-style:normal;font-weight:700;src:url(data:font/ttf;base64,${fontBase64.bodyBold}) format('truetype')}`,
      `@font-face{font-family:'TurnstoneInter';font-style:italic;font-weight:400;src:url(data:font/ttf;base64,${fontBase64.bodyItalic}) format('truetype')}`,
      `@font-face{font-family:'TurnstoneMono';font-style:normal;font-weight:400;src:url(data:font/ttf;base64,${fontBase64.mono}) format('truetype')}`,
    ].join('')
  },
  async _read(params: { hasMermaid: boolean }): Promise<string> {
    const { hasMermaid } = params
    const webviewAssets = new WebviewAssets()
    const [htmlSource, highlightBundle, themeDarkCss, themeLightCss, mermaidBundle, fontBase64] = await Promise.all([
      webviewAssets.readAssetText({ assetModule: markdownViewerHtmlSource }),
      webviewAssets.readAssetText({ assetModule: highlightBundleSource }),
      webviewAssets.readAssetText({ assetModule: themeDarkSource }),
      webviewAssets.readAssetText({ assetModule: themeLightSource }),
      markdownViewerHtml._readMermaidBundle({ hasMermaid, webviewAssets }),
      markdownViewerHtml._readFontBase64({ webviewAssets }),
    ])

    return htmlSource
      .replace('/*__VIEWER_FONT_CSS__*/', () => {
        return markdownViewerHtml._composeFontFaceCss({ fontBase64 })
      })
      .replace('/*__THEME_DARK__*/', () => {
        return themeDarkCss
      })
      .replace('/*__THEME_LIGHT__*/', () => {
        return themeLightCss
      })
      .replace('/*__HIGHLIGHT_JS__*/', () => {
        return markdownViewerHtml._sanitizeInlineScript(highlightBundle)
      })
      .replace('/*__MERMAID_JS__*/', () => {
        return markdownViewerHtml._sanitizeInlineScript(mermaidBundle)
      })
  },
  async _readFontBase64(params: { webviewAssets: WebviewAssets }): Promise<MarkdownViewerFontBase64> {
    const { webviewAssets } = params
    const [bodyRegular, bodyBold, bodyItalic, mono] = await Promise.all([
      webviewAssets.readAssetBase64({ assetModule: Inter_400Regular }),
      webviewAssets.readAssetBase64({ assetModule: Inter_700Bold }),
      webviewAssets.readAssetBase64({ assetModule: Inter_400Regular_Italic }),
      webviewAssets.readAssetBase64({ assetModule: JetBrainsMono_400Regular }),
    ])

    return { bodyBold, bodyItalic, bodyRegular, mono }
  },
  async _readMermaidBundle(params: { hasMermaid: boolean; webviewAssets: WebviewAssets }): Promise<string> {
    const { hasMermaid, webviewAssets } = params
    if (!hasMermaid) {
      return ''
    }

    return await webviewAssets.readAssetText({ assetModule: mermaidBundleSource })
  },
  _sanitizeInlineScript(source: string): string {
    return source.replace(/<\/script/gi, '<\\/script')
  },
  load(params: { hasMermaid: boolean }): Promise<string> {
    const { hasMermaid } = params
    const cachedPromise = markdownViewerHtml._loadPromises.get(hasMermaid)
    if (cachedPromise !== undefined) {
      return cachedPromise
    }
    const loadPromise = markdownViewerHtml._read({ hasMermaid })
    loadPromise.catch(() => {
      if (markdownViewerHtml._loadPromises.get(hasMermaid) === loadPromise) {
        markdownViewerHtml._loadPromises.delete(hasMermaid)
      }
    })
    markdownViewerHtml._loadPromises.set(hasMermaid, loadPromise)

    return loadPromise
  },
}

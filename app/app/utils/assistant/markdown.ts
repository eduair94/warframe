import { Marked, type Tokens } from 'marked'
import { sitePath } from './site'

/**
 * The model's text as safe HTML. Raw HTML and images are dropped: a manipulated answer
 * could send data to another server with an image. A link stays only if it's http(s).
 */
const escapeAttr = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * The text between marks. CAREFUL: `marked` treats what follows a `<kbd>` or `<code>` as escaped, and there
 * `<img/src=x onerror=…>` came out raw. Here it is always escaped. An entity already written stays as is.
 */
const escapeText = (value: string) => value
  .replace(/&(?!(?:#\d{1,7}|#x[a-f\d]{1,6}|\w+);)/gi, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')

type Inline = { parser: { parseInline: (tokens: Tokens.Generic[]) => string } }

/** The answer without the marks, for the screen reader. */
export const plainText = (text: string): string => text
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^[ \t]*\|[ \t|:-]+(?:\n|$)/gm, '')
  .replace(/^[ \t]*\|(.*)\|[ \t]*$/gm, (_, row: string) => row.split('|').map(cell => cell.trim()).join(', '))
  .replace(/^[ \t]*(?:#{1,6}|[-*]|>)[ \t]+/gm, '')
  .replace(/\*\*|__|~~|`/g, '')
  .replace(/\*(\S[^*\n]*)\*/g, '$1')
  .replace(/<[^>]*>/g, '')
  .replace(/\n{2,}/g, '\n')
  .trim()

/** `sites`: the addresses of this site. A link to one of them opens in the same tab. */
export function createMarkdown(sites: string[]): (text: string) => string {
  const marked = new Marked({
    gfm: true,
    breaks: true,
    async: false,
    renderer: {
      html: ({ text }) => /^<br\s*\/?>$/i.test(text.trim()) ? '<br>' : '',
      text(this: Inline, token: Tokens.Text | Tokens.Escape) {
        return 'tokens' in token && token.tokens ? this.parser.parseInline(token.tokens) : escapeText(token.text)
      },
      image: () => '',
      link(this: Inline, { href, tokens }: Tokens.Link) {
        const text = this.parser.parseInline(tokens)
        // A link to this site opens in the same tab: the router picks up `data-path`.
        const path = sitePath(href, sites)
        if (path) return `<a href="${escapeAttr(path)}" data-path="${escapeAttr(path)}">${text}</a>`
        if (!/^https?:\/\//i.test(href)) return text
        return `<a href="${escapeAttr(href)}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>`
      },
      heading(this: Inline, { tokens, depth }: Tokens.Heading) {
        const level = Math.max(3, Math.min(4, depth))
        return `<h${level}>${this.parser.parseInline(tokens)}</h${level}>`
      },
    },
  })
  // The table scrolls on its own on a phone. The model's text is escaped: this replacement only touches
  // the tags written by `marked`.
  return text => (marked.parse(text) as string)
    .replaceAll('<table>', '<div class="chat-table" tabindex="0" role="group"><table>')
    .replaceAll('</table>', '</table></div>')
}

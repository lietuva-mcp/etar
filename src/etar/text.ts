/** The most of an act's text one answer holds, in characters: about ten thousand tokens. */
export const PART_SIZE = 40_000

/** A line that heads an article: "5 straipsnis.", "6.245 straipsnis. Title", the number at the line's start. */
const ARTICLE = /^(\d+(?:\.\d+)*)\s+straipsnis\b/
/** A line that heads a part, chapter or section, such as "V SKYRIUS" or "PIRMASIS SKIRSNIS": an article ends there. */
const DIVISION = /^\S+\s+(?:KNYGA|DALIS|TITULAS|SKYRIUS|SKIRSNIS|POSKYRIS)$/

/**
 * The register's text, tidied for reading: no-break spaces as spaces, a run of spaces (signatures set out to the
 * right) as one, no space at a line's ends, and at most one empty line between paragraphs.
 */
export function tidy(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]/g, ' ')
    .split('\n')
    .map((line) => line.replace(/ {2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/**
 * The text in parts of at most PART_SIZE, each ending at a paragraph where one is near the limit, so the same text
 * is always cut in the same places and part N names the same words every time.
 */
export function partsOf(text: string): string[] {
  const parts: string[] = []
  let rest = text
  while (rest.length > PART_SIZE) {
    const paragraph = rest.lastIndexOf('\n\n', PART_SIZE)
    const line = rest.lastIndexOf('\n', PART_SIZE)
    const cut = paragraph > PART_SIZE / 2 ? paragraph : line > PART_SIZE / 2 ? line : PART_SIZE
    parts.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest !== '' || parts.length === 0) parts.push(rest)
  return parts
}

/**
 * Every article numbered number: from its heading to the next article's or division's, or to the text's end. An act that adopts
 * a code holds both the act's articles and the code's, so one number can head two.
 */
export function articles(text: string, number: string): string[] {
  const lines = text.split('\n')
  const found: string[] = []
  let at = -1
  for (const [index, line] of lines.entries()) {
    const heading = ARTICLE.exec(line)?.[1]
    if (heading === undefined && !DIVISION.test(line)) continue
    if (at >= 0) found.push(lines.slice(at, index).join('\n').trim())
    at = heading === number ? index : -1
  }
  if (at >= 0) found.push(lines.slice(at).join('\n').trim())
  return found
}

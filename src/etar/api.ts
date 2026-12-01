import { UnreadableError } from '#errors/unreadable-error'
import { isRecord } from '#mcp/server'
import type { Reader } from '#site/reader'

/** The Register of Legal Acts' dataset on the open data portal, published by the Office of the Seimas. */
const DATASET = '/datasets/gov/lrsk/teises_aktai'

/** The dataset's models: an act as registered, and its consolidated versions. */
export type Model = 'Dokumentas' | 'Suvestine'

export type Row = Record<string, unknown>

/**
 * A query in the API's own language (Spinta's): filters, select(), sort(), limit(), offset() and count(), each a part
 * joined by &, and every value a quoted literal from literal().
 */
export function queryUrl(origin: URL, model: Model, parts: string[]): URL {
  return new URL(`${DATASET}/${model}?${parts.join('&')}`, origin)
}

/**
 * A value as a quoted literal, percent-encoded. The language has no escape for a quote inside one, so a quote or a
 * backslash in what someone asked for is read as the space between words it almost always is.
 */
export function literal(value: string): string {
  return `%22${encodeURIComponent(value.replace(/["\\]/g, ' '))}%22`
}

/** The rows the API answers a query with; anything else is an answer these tools cannot read. */
export async function rows(pages: Reader, url: URL, signal: AbortSignal): Promise<Row[]> {
  const { text } = await pages.get(url, signal)
  let answer: unknown
  try {
    answer = JSON.parse(text)
  } catch (error) {
    throw new UnreadableError({ cause: error })
  }
  const data = isRecord(answer) ? answer._data : undefined
  if (!Array.isArray(data) || !data.every(isRecord)) throw new UnreadableError()
  return data
}

/** How many rows match filters: the API's count(), answered as its one row. */
export async function count(
  pages: Reader,
  query: { origin: URL; model: Model; filters: string[] },
  signal: AbortSignal,
): Promise<number> {
  const [row] = await rows(
    pages,
    queryUrl(query.origin, query.model, ['count()', ...query.filters]),
    signal,
  )
  const counted = row?.['count()']
  if (typeof counted !== 'number') throw new UnreadableError()
  return counted
}

/** A row's text value, or '' where it is missing or not text. */
export function textOf(row: Row, field: string): string {
  const value = row[field]
  return typeof value === 'string' ? value : ''
}

/** A row's date as YYYY-MM-DD, whether the API wrote it as a date or a midnight timestamp, or '' where missing. */
export function dayOf(row: Row, field: string): string {
  const value = textOf(row, field)
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : ''
}

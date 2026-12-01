import type { ServerResponse } from 'node:http'

export type FakeRow = Record<string, string | number | null>

/**
 * The open data API's query language, the part these tools speak: field="value", field.lower().contains("value"),
 * field>="value", field<="value", select(), sort(), limit(), offset() and count(). Anything else is answered 400, as
 * the API answers a query it cannot parse, so a test sees a query the tools should not send.
 */
export function answerQuery(response: ServerResponse, table: FakeRow[], search: string): void {
  const query = parsed(search)
  if (typeof query === 'string') {
    json(response, { errors: [{ message: `cannot parse ${query}` }] }, 400)
    return
  }
  const found = table.filter((row) => query.filters.every((test) => test(row)))
  if (query.counting) {
    json(response, { _data: [{ 'count()': found.length }] })
    return
  }
  found.sort(comparing(query.sort))
  const page = found.slice(query.offset, query.offset + query.limit)
  const { select } = query
  json(response, { _data: page.map((row) => (select === null ? row : picked(row, select))) })
}

type Query = {
  filters: ((row: FakeRow) => boolean)[]
  select: string[] | null
  sort: string[]
  limit: number
  offset: number
  counting: boolean
}

/** What each of the language's calls sets in a query. */
const CALLS: Record<string, (query: Query, inner: string) => void> = {
  select: (query, inner) => {
    query.select = inner.split(',')
  },
  sort: (query, inner) => {
    query.sort = inner.split(',')
  },
  limit: (query, inner) => {
    query.limit = Number(inner)
  },
  offset: (query, inner) => {
    query.offset = Number(inner)
  },
  count: (query) => {
    query.counting = true
  },
}

/** A query's parts, or the first part the fake cannot parse. */
function parsed(search: string): Query | string {
  const query: Query = {
    filters: [],
    select: null,
    sort: [],
    limit: Number.POSITIVE_INFINITY,
    offset: 0,
    counting: false,
  }
  for (const raw of search.replace(/^\?/, '').split('&').filter(Boolean)) {
    const part = decodeURIComponent(raw)
    const [, name, inner = ''] = /^(select|sort|limit|offset|count)\((.*)\)$/.exec(part) ?? []
    if (name !== undefined) {
      CALLS[name]?.(query, inner)
      continue
    }
    const test = filterOf(part)
    if (test === null) return part
    query.filters.push(test)
  }
  return query
}

function filterOf(part: string): ((row: FakeRow) => boolean) | null {
  const contains = /^(\w+)\.lower\(\)\.contains\("([^"]*)"\)$/.exec(part)
  if (contains) {
    const [, field = '', value = ''] = contains
    return (row) =>
      String(row[field] ?? '')
        .toLocaleLowerCase('lt')
        .includes(value)
  }
  const compared = /^(\w+)(=|>=|<=)"([^"]*)"$/.exec(part)
  if (!compared) return null
  const [, field = '', operator, value = ''] = compared
  return (row) => {
    const have = row[field]
    if (typeof have !== 'string') return false
    if (operator === '=') return have === value
    return operator === '>=' ? have >= value : have <= value
  }
}

function comparing(keys: string[]): (a: FakeRow, b: FakeRow) => number {
  return (a, b) => {
    for (const key of keys) {
      const descending = key.startsWith('-')
      const field = key.replace(/^-/, '')
      const order = String(a[field] ?? '').localeCompare(String(b[field] ?? ''))
      if (order !== 0) return descending ? -order : order
    }
    return 0
  }
}

function picked(row: FakeRow, fields: string[]): FakeRow {
  return Object.fromEntries(fields.map((field) => [field, row[field] ?? null]))
}

export function json(response: ServerResponse, body: unknown, status = 200): void {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

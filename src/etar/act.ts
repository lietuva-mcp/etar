import { ArgumentError } from '#errors/argument-error'
import { ToolError } from '#errors/tool-error'
import { dayOf, literal, queryUrl, type Row, rows, textOf } from '#etar/api'
import { Checks, vilniusDay } from '#etar/checks'
import type { Reader } from '#site/reader'

/** The most consolidated versions an act is read with: more than any act has had. */
const MOST_VERSIONS = 1000
/** The furthest part a call may ask for; an act's own count of parts is said with its first. */
export const MOST_PARTS = 500
/** The most an article number is: such as 6.245 in the Civil Code. */
const LONGEST_ARTICLE = 12

export const EXAMPLE_LINK = 'https://www.e-tar.lt/portal/lt/legalAct/TAR.47BB952431DA/asr'

/** An act's fields this tool answers, all but its text. */
const ACT_FIELDS = [
  'dokumento_id',
  'tar_kodas',
  'pavadinimas',
  'rusis',
  'atv_dok_nr',
  'priimtas',
  'priemusi_inst',
  'parengusi_inst',
  'paskelbta_tar',
  'isigalioja',
  'isigal_sal_lt',
  'negalioja',
  'galioj_busena',
  'dok_grupe',
  'nuoroda',
]

/** How an act is named: its register document id, or its TAR code, and a version a link may name. */
type Reference = { field: 'dokumento_id' | 'tar_kodas'; value: string; version: string | null }

/** An etar_act call, believed. */
export type Ask = {
  reference: Reference
  /** The day whose consolidated version is read, YYYY-MM-DD; today in Vilnius when left out. */
  on: string | null
  /** The text as adopted, not consolidated. */
  original: boolean
  article: string | null
  part: number
}

/** A consolidated version: its id, the days it is in force from and to, and its page. */
export type Version = { id: string; from: string; to: string; link: string }

export type Read = {
  act: Row
  /** Every consolidated version, newest first. */
  versions: Version[]
  /** The version whose text is answered, or null for the text as adopted. */
  shown: Version | null
  /** Why the text is as adopted although versions exist, or '' where it is not. */
  why: string
  text: string
}

const checks = new Checks('etar_act')

export function askFrom(args: Record<string, unknown>): Ask {
  const asked = checks.text('act', args.act)
  const reference = referenceOf(asked)
  if (reference === null) {
    throw new ArgumentError(
      `act must be an act's TAR code such as 2016-23709, its document id, or its page on e-tar.lt such as ${EXAMPLE_LINK}`,
    )
  }
  const article = checks.text('article', args.article)
  if (article !== '' && !/^\d+(?:\.\d+)*$/.test(article)) {
    throw new ArgumentError('article must be an article number, such as 5 or 6.245')
  }
  if (article.length > LONGEST_ARTICLE) throw new ArgumentError('article is too long')
  const ask: Ask = {
    reference,
    on: checks.day('on', args.on),
    original: checks.yes('original', args.original),
    article: article === '' ? null : article,
    part: checks.upTo('part', args.part, MOST_PARTS) ?? 1,
  }
  if (ask.original && (ask.on !== null || reference.version !== null)) {
    throw new ArgumentError(
      'original is the text as adopted: leave out on, and link to the act rather than a version',
    )
  }
  if (ask.on !== null && reference.version !== null) {
    throw new ArgumentError(
      'the link names one version already: leave out on, or link to the act itself',
    )
  }
  return ask
}

/**
 * The act a reference names: an e-tar.lt link (to the act, or to one of its consolidated versions), a document id
 * such as TAR.47BB952431DA or a 32-letter hexadecimal one, or a TAR code such as 2016-23709 or an older one.
 */
export function referenceOf(asked: string): Reference | null {
  const linked =
    /^https?:\/\/(?:www\.)?e-tar\.lt\/portal\/[a-z]{2}\/legalAct\/([A-Za-z0-9.]+)(?:\/([A-Za-z0-9]+))?/.exec(
      asked,
    )
  if (linked) {
    const version = linked[2] === undefined || linked[2] === 'asr' ? null : linked[2]
    return { field: 'dokumento_id', value: linked[1] ?? '', version }
  }
  if (/^TAR\.[0-9A-F]{12}$/i.test(asked)) {
    return { field: 'dokumento_id', value: `TAR.${asked.slice(4).toUpperCase()}`, version: null }
  }
  if (/^[0-9a-f]{32}$/i.test(asked))
    return { field: 'dokumento_id', value: asked.toLowerCase(), version: null }
  if (/^[0-9A-Z][0-9A-Z-]{5,39}$/i.test(asked))
    return { field: 'tar_kodas', value: asked.toUpperCase(), version: null }
  return null
}

/** The act, its versions, and the text asked for: as adopted, the version a link names, or the one in force on a day. */
export async function readAct(
  pages: Reader,
  query: { origin: URL; ask: Ask; now: Date },
  signal: AbortSignal,
): Promise<Read> {
  const { origin, ask } = query
  const { field, value, version } = ask.reference
  const [act] = await rows(
    pages,
    queryUrl(origin, 'Dokumentas', [
      `${field}=${literal(value)}`,
      `select(${ACT_FIELDS.join(',')})`,
      'limit(1)',
    ]),
    signal,
  )
  if (act === undefined) {
    throw new ToolError(
      `the register has no act ${field === 'tar_kodas' ? 'with TAR code' : 'with document id'} ${value}; ` +
        'find it with etar_search. The open data is behind e-tar.lt by a day or more.',
    )
  }
  const id = textOf(act, 'dokumento_id')
  const versions = ask.original ? [] : await versionsOf(pages, { origin, id }, signal)
  const day = ask.on ?? vilniusDay(query.now)
  const shown = ask.original ? null : chosen(versions, version, day)
  const why = whyOriginal({ ask, versions, shown }, day)
  const text = shown
    ? await actText(
        pages,
        { origin, model: 'Suvestine', filter: `suvestines_id=${literal(shown.id)}` },
        signal,
      )
    : await actText(
        pages,
        { origin, model: 'Dokumentas', filter: `dokumento_id=${literal(id)}` },
        signal,
      )
  return { act, versions, shown, why, text }
}

async function versionsOf(
  pages: Reader,
  query: { origin: URL; id: string },
  signal: AbortSignal,
): Promise<Version[]> {
  const found = await rows(
    pages,
    queryUrl(query.origin, 'Suvestine', [
      `dokumento_id=${literal(query.id)}`,
      'select(suvestines_id,galioja_nuo,galioja_iki,nuoroda)',
      'sort(-galioja_nuo)',
      `limit(${MOST_VERSIONS})`,
    ]),
    signal,
  )
  return found.map((row) => ({
    id: textOf(row, 'suvestines_id'),
    from: dayOf(row, 'galioja_nuo'),
    to: dayOf(row, 'galioja_iki'),
    link: textOf(row, 'nuoroda'),
  }))
}

/** The version a link names, or else the one in force on day: from it or before, and to it or after or open. */
function chosen(versions: Version[], named: string | null, day: string): Version | null {
  if (named !== null) {
    const version = versions.find((each) => each.id === named)
    if (version === undefined) {
      throw new ToolError(
        `the act has no consolidated version ${named} in the open data; link to the act itself to read the one in force`,
      )
    }
    return version
  }
  return (
    versions.find(
      (each) => each.from !== '' && each.from <= day && (each.to === '' || each.to >= day),
    ) ?? null
  )
}

function whyOriginal(
  { ask, versions, shown }: { ask: Ask; versions: Version[]; shown: Version | null },
  day: string,
): string {
  if (shown !== null || ask.original) return ''
  if (versions.length === 0) return 'the register has no consolidated version of this act'
  return `none of its consolidated versions is in force on ${day}`
}

async function actText(
  pages: Reader,
  query: { origin: URL; model: 'Dokumentas' | 'Suvestine'; filter: string },
  signal: AbortSignal,
): Promise<string> {
  const [row] = await rows(
    pages,
    queryUrl(query.origin, query.model, [query.filter, 'select(tekstas_lt)', 'limit(1)']),
    signal,
  )
  return row === undefined ? '' : textOf(row, 'tekstas_lt')
}

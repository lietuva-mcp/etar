import { ArgumentError } from '#errors/argument-error'
import { count, dayOf, literal, queryUrl, type Row, rows, textOf } from '#etar/api'
import { Checks } from '#etar/checks'
import type { Reader } from '#site/reader'

/** Acts on one page of a search, and so the most one call answers. */
export const PAGE_SIZE = 20
/** The last page a search reads: past it, narrow the search instead. */
export const MAX_PAGE = 500
const MOST_WORDS = 8
const LONGEST_WORD = 60
const LONGEST_NAME = 120

/** An act's state of force, and the register's word for it. */
export const STATUSES = {
  in_force: 'galioja',
  not_yet_in_force: 'neįsigaliojęs',
  no_longer_in_force: 'negalioja',
  suspended: 'sustabdytas',
} as const
export type Status = keyof typeof STATUSES

/** Who an act comes from, and the register's group for it. */
export const GROUPS = {
  state: 'valstybės institucijų ir įstaigų teisės aktai',
  municipal: 'savivaldybių teisės aktai',
  courts: 'teismų dokumentai',
  international: 'tarptautiniai dokumentai',
} as const
export type Group = keyof typeof GROUPS

/** The fields a search row answers, and no act's text: a page of twenty would otherwise be megabytes. */
const ROW_FIELDS = [
  'tar_kodas',
  'pavadinimas',
  'rusis',
  'priemusi_inst',
  'priimtas',
  'atv_dok_nr',
  'paskelbta_tar',
  'galioj_busena',
  'nuoroda',
]

/** An etar_search call, believed. */
export type Search = {
  /** Words the title holds, each in lower case. */
  words: string[]
  /** The kind of act as the register names it, such as Įstatymas. */
  type: string | null
  /** Words in the name of the body that adopted it, in lower case. */
  issuer: string | null
  status: Status | null
  group: Group | null
  publishedFrom: string | null
  publishedTo: string | null
  page: number
  limit: number
}

export type Found = { search: Search; acts: Row[]; total: number }

const checks = new Checks('etar_search')

export function searchFrom(args: Record<string, unknown>): Search {
  const search: Search = {
    words: wordsOf(checks.text('words', args.words)),
    type: typeOf(checks.text('type', args.type)),
    issuer: nameOf('issuer', checks.text('issuer', args.issuer)),
    status: checks.oneOf('status', args.status, STATUSES),
    group: checks.oneOf('group', args.group, GROUPS),
    publishedFrom: checks.day('published_from', args.published_from),
    publishedTo: checks.day('published_to', args.published_to),
    page: checks.upTo('page', args.page, MAX_PAGE) ?? 1,
    limit: checks.upTo('limit', args.limit, PAGE_SIZE) ?? PAGE_SIZE,
  }
  if (search.publishedFrom && search.publishedTo && search.publishedFrom > search.publishedTo) {
    throw new ArgumentError('published_from must be on or before published_to')
  }
  return search
}

/** The search's page of acts, newest published first, and how many acts it finds in all. */
export async function find(
  pages: Reader,
  query: { origin: URL; search: Search },
  signal: AbortSignal,
): Promise<Found> {
  const { origin, search } = query
  const filters = filtersOf(search)
  const parts = [
    ...filters,
    `select(${ROW_FIELDS.join(',')})`,
    // The code breaks ties within a day, so a page holds the same acts however often it is read.
    'sort(-paskelbta_tar,-tar_kodas)',
    `limit(${search.limit})`,
    ...(search.page > 1 ? [`offset(${(search.page - 1) * PAGE_SIZE})`] : []),
  ]
  const acts = await rows(pages, queryUrl(origin, 'Dokumentas', parts), signal)
  const total = await count(pages, { origin, model: 'Dokumentas', filters }, signal)
  return { search, acts, total }
}

/** The search as the API's filters, every one of which an act must meet. */
export function filtersOf(search: Search): string[] {
  return [
    ...search.words.map((word) => `pavadinimas.lower().contains(${literal(word)})`),
    ...(search.type === null ? [] : [`rusis=${literal(search.type)}`]),
    ...(search.issuer === null
      ? []
      : [`priemusi_inst.lower().contains(${literal(search.issuer)})`]),
    ...(search.status === null ? [] : [`galioj_busena=${literal(STATUSES[search.status])}`]),
    ...(search.group === null ? [] : [`dok_grupe=${literal(GROUPS[search.group])}`]),
    ...(search.publishedFrom === null ? [] : [`paskelbta_tar%3E=${literal(search.publishedFrom)}`]),
    ...(search.publishedTo === null ? [] : [`paskelbta_tar%3C=${literal(search.publishedTo)}`]),
  ]
}

/** An act's row, as the search answers it. */
export function rowOf(act: Row): string[] {
  const number = textOf(act, 'atv_dok_nr')
  return [
    textOf(act, 'tar_kodas'),
    textOf(act, 'pavadinimas'),
    textOf(act, 'rusis'),
    textOf(act, 'priemusi_inst'),
    [dayOf(act, 'priimtas'), number === '' ? '' : `Nr. ${number}`].filter(Boolean).join(', '),
    dayOf(act, 'paskelbta_tar'),
    textOf(act, 'galioj_busena'),
  ]
}

/** Title words, lower case: the API matches a word as written, and lower() makes a title's case not matter. */
function wordsOf(asked: string): string[] {
  const words = asked.toLocaleLowerCase('lt').split(/\s+/).filter(Boolean)
  if (words.length > MOST_WORDS) throw new ArgumentError(`words takes at most ${MOST_WORDS} words`)
  if (words.some((word) => [...word].length > LONGEST_WORD)) {
    throw new ArgumentError(`each of words must be at most ${LONGEST_WORD} letters`)
  }
  return words
}

/** A kind of act as the register writes it, its first letter a capital: įstatymas is Įstatymas. */
function typeOf(asked: string): string | null {
  if (asked === '') return null
  const type = nameOf('type', asked) ?? ''
  return `${type.charAt(0).toLocaleUpperCase('lt')}${type.slice(1)}`
}

/** A name to match, in lower case, or null where it is left out. */
function nameOf(name: string, asked: string): string | null {
  if (asked === '') return null
  if ([...asked].length > LONGEST_NAME) {
    throw new ArgumentError(`${name} must be at most ${LONGEST_NAME} letters`)
  }
  return asked.toLocaleLowerCase('lt').replace(/\s+/g, ' ')
}

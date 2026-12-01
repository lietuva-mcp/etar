import type { Read } from '#etar/act'
import { dayOf, textOf } from '#etar/api'
import { vilniusDay } from '#etar/checks'
import { type Found, GROUPS, MAX_PAGE, PAGE_SIZE, rowOf, type Search, STATUSES } from '#etar/search'
import { fields, heading, link, MISSING, quoted, table } from '#site/markdown'

/** Whose data this is: the register, its keeper, and the portal it is published through. */
const SOURCE =
  'Teisės aktų registras (Register of Legal Acts), kept by the Office of the Seimas; open data from data.gov.lt under CC BY 4.0'

const HEADER = ['TAR code', 'Title', 'Type', 'Adopted by', 'Adopted', 'Published', 'Status', 'Link']

export function searchMarkdown({ search, acts, total }: Found, now: Date): string {
  const title = `Register of Legal Acts: ${described(search)}, page ${search.page}`
  if (acts.length === 0) {
    const none =
      total === 0
        ? 'No act matches. Titles are matched word by word as written, Lithuanian letters and all: "pridėtinės", ' +
          'not "pridetines"; a shorter stem such as "pridėtin" also finds its other endings.'
        : `No acts on page ${search.page}: the search finds ${total}, ${pagesOf(total)} pages of ${PAGE_SIZE}.`
    return [heading(title), none, sourceLine(now)].join('\n\n')
  }
  const rows = acts.map((act) => [...rowOf(act), link(textOf(act, 'nuoroda'))])
  const pages = Math.min(pagesOf(total), MAX_PAGE)
  const capped =
    pagesOf(total) > MAX_PAGE ? ` (the first ${MAX_PAGE}: narrow the search for the rest)` : ''
  const more = search.page < pages ? `More on page ${search.page + 1} of ${pages}${capped}.` : ''
  return [
    heading(`${title}, ${acts.length} of ${total}`),
    table(HEADER, rows),
    more,
    sourceLine(now),
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** An act: what the register says of it, which text this is, and the text, or the part or articles asked for. */
export function actMarkdown(read: Read, shown: { body: string; note: string }, now: Date): string {
  const { act } = read
  const code = textOf(act, 'tar_kodas')
  return [
    heading(`${textOf(act, 'pavadinimas') || MISSING}${code === '' ? '' : ` (${code})`}`),
    fields([
      ['Type', textOf(act, 'rusis')],
      ['Number', textOf(act, 'atv_dok_nr')],
      ['Adopted', dayOf(act, 'priimtas')],
      ['Adopted by', textOf(act, 'priemusi_inst')],
      ['Prepared by', textOf(act, 'parengusi_inst')],
      ['Published', dayOf(act, 'paskelbta_tar')],
      ['In force from', dayOf(act, 'isigalioja') || textOf(act, 'isigal_sal_lt')],
      ['No longer in force from', dayOf(act, 'negalioja')],
      ['Status', textOf(act, 'galioj_busena')],
      ['Group', textOf(act, 'dok_grupe')],
      ['Document id', textOf(act, 'dokumento_id')],
      ['Text', which(read)],
      ['Versions', versionsLine(read)],
    ]),
    `**Link:** ${link(read.shown?.link || textOf(act, 'nuoroda'))}`,
    `### ${shown.note}`,
    quoted(shown.body),
    sourceLine(now),
  ].join('\n\n')
}

function which({ shown, why }: Read): string {
  if (shown !== null)
    return `consolidated version in force from ${shown.from}${shown.to === '' ? '' : ` to ${shown.to}`}`
  return why === '' ? 'as adopted' : `as adopted: ${why}`
}

function versionsLine({ versions }: Read): string {
  if (versions.length === 0) return ''
  const newest = versions[0]
  const oldest = versions.at(-1)
  return (
    `${versions.length} consolidated, in force from ${oldest?.from || MISSING} on; the newest from ` +
    `${newest?.from || MISSING}. Pass on to read the one in force on another day.`
  )
}

function described(search: Search): string {
  const said = [
    search.words.length === 0 ? '' : `title with "${search.words.join(' ')}"`,
    search.type ?? '',
    search.issuer === null ? '' : `adopted by "${search.issuer}"`,
    search.status === null ? '' : STATUSES[search.status],
    search.group === null ? '' : GROUPS[search.group],
    published(search),
  ].filter(Boolean)
  return said.length === 0 ? 'every act' : said.join(', ')
}

function published({ publishedFrom: from, publishedTo: to }: Search): string {
  if (from !== null && from === to) return `published ${from}`
  if (from !== null && to !== null) return `published ${from} to ${to}`
  if (from !== null) return `published ${from} or later`
  return to === null ? '' : `published ${to} or earlier`
}

function pagesOf(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE))
}

/** The answer's last line: the register, the portal and the day in Vilnius it was read. */
function sourceLine(now: Date): string {
  return `_Source: ${SOURCE}, read ${vilniusDay(now)}._`
}

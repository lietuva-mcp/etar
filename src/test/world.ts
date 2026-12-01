import type { ServerResponse } from 'node:http'
import { configFrom } from '#config'
import { serverFor } from '#serve'
import { Client } from '#test/client'
import { answerQuery, json } from '#test/fake-api'
import { FakeSite, html, redirect } from '#test/fake-site'
import { DOCUMENTS, VERSIONS } from '#test/register'

/** A promise and the function that settles it. */
type Latch = { done: Promise<void>; open: () => void }

function latch(): Latch {
  let open: () => void = () => undefined
  const done = new Promise<void>((resolve) => {
    open = resolve
  })
  return { done, open }
}

export type World = {
  client: Client
  /** The fake open data API. */
  site: FakeSite
  /** Another origin, which a redirect must never reach. */
  elsewhere: FakeSite
  /** The slow search reached the API, and the API saw it dropped. */
  slow: { asked: Promise<void>; dropped: Promise<void> }
}

/** Every answer is read at this moment: noon in Vilnius on 2026-11-30. */
export const NOW = new Date('2026-11-30T10:00:00Z')

const DATASET = '/datasets/gov/lrsk/teises_aktai'

type Answer = (response: ServerResponse, at: { url: URL; elsewhere: string }) => void

/** How the fake API answers a search for one of these title words, in place of answering the query. */
const WORDS: Record<string, Answer> = {
  huge: (response) => html(response, 'x'.repeat(13 * 1024 * 1024)),
  garbled: (response) => html(response, '<html>not json</html>'),
  shapeless: (response) => json(response, { data: [] }),
  403: (response) => json(response, {}, 403),
  429: (response) => json(response, {}, 429),
  503: (response) => json(response, {}, 503),
  challenge: (response) => {
    response.writeHead(403, { 'content-type': 'text/html', 'cf-mitigated': 'challenge' })
    response.end('<html>Just a moment...</html>')
  },
  moved: (response, { url }) =>
    redirect(response, `${url.pathname}${url.search.replace('moved', 'konstitucij')}`),
  away: (response, { url, elsewhere }) =>
    redirect(response, `${elsewhere}${url.pathname}${url.search}`),
  loop: (response, { url }) => redirect(response, `${url.pathname}${url.search}`),
}

/** The word a search's title filter asks for, as the fake reads it. */
function asked(url: URL): string {
  return /contains\("([^"]*)"\)/.exec(decodeURIComponent(url.search))?.[1] ?? ''
}

const worlds: World[] = []

/** Closes every world a test made; each test file runs it after each test. */
export async function closeWorlds(): Promise<void> {
  for (const world of worlds.splice(0)) {
    await world.client.close()
    await world.site.close()
    await world.elsewhere.close()
  }
}

/** The server under test, initialized, over a fake of the API; env is the whole environment it starts with. */
export async function world(env: Record<string, string> = {}): Promise<World> {
  const elsewhere = await FakeSite.start((_request, response) => json(response, { _data: [] }))
  const asking = latch()
  const dropped = latch()
  const site = await FakeSite.start((_request, response, url) => {
    const word = asked(url)
    if (word === 'slow') {
      // Never answered: the request stays open until the server drops it.
      response.on('close', dropped.open)
      return asking.open()
    }
    const special = WORDS[word]
    if (special !== undefined) return special(response, { url, elsewhere: elsewhere.origin })
    if (url.pathname === `${DATASET}/Dokumentas`)
      return answerQuery(response, DOCUMENTS, url.search)
    if (url.pathname === `${DATASET}/Suvestine`) return answerQuery(response, VERSIONS, url.search)
    json(response, {}, 404)
  })
  const client = new Client(
    serverFor({ ...configFrom(env), origin: new URL(site.origin), now: () => NOW }),
  )
  await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {} })
  const made = { client, site, elsewhere, slow: { asked: asking.done, dropped: dropped.done } }
  worlds.push(made)
  return made
}

import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { tableRows } from '#test/markdown'
import { closeWorlds, world } from '#test/world'

afterEach(closeWorlds)

/** The API queries the fake saw, decoded, as the tools sent them. */
function queries(seen: URL[]): string[] {
  return seen.map((url) => decodeURIComponent(`${url.pathname.split('/').at(-1)}${url.search}`))
}

test('a day is searched newest first, with how many acts it holds', async () => {
  const { client, site } = await world()
  const answer = await client.call('etar_search', {
    published_from: '2026-11-27',
    published_to: '2026-11-27',
  })
  assert.equal(answer.isError, false, answer.text)
  assert.match(answer.text, /^## Register of Legal Acts: published 2026-11-27, page 1, 2 of 2$/m)
  assert.deepEqual(tableRows(answer.text), [
    [
      '2026-18889',
      'Dėl Kalvarijos savivaldybės tarybos sprendimo pakeitimo',
      'Sprendimas',
      'Kalvarijos savivaldybės taryba',
      '2026-11-27, Nr. T-135',
      '2026-11-27',
      'galioja',
      '[open](https://e-tar.lt/portal/lt/legalAct/69448251ea6511f1ab45d33e859b1b3f)',
    ],
    [
      '2026-18888',
      'Dėl sporto finansavimo tvarkos aprašo patvirtinimo | ir kita',
      'Sprendimas',
      'Kalvarijos savivaldybės taryba',
      '2026-11-27',
      '2026-11-27',
      'neįsigaliojęs',
      '[open](https://e-tar.lt/portal/lt/legalAct/46e62381ea6511f1ab45d33e859b1b3f)',
    ],
  ])
  assert.doesNotMatch(answer.text, /More on page/)
  assert.match(
    answer.text,
    /_Source: Teisės aktų registras .*data\.gov\.lt under CC BY 4\.0, read 2026-11-30\._$/,
  )
  assert.deepEqual(queries(site.seen), [
    'Dokumentas?paskelbta_tar>="2026-11-27"&paskelbta_tar<="2026-11-27"&select(tar_kodas,pavadinimas,rusis,' +
      'priemusi_inst,priimtas,atv_dok_nr,paskelbta_tar,galioj_busena,nuoroda)&sort(-paskelbta_tar,-tar_kodas)&limit(20)',
    'Dokumentas?count()&paskelbta_tar>="2026-11-27"&paskelbta_tar<="2026-11-27"',
  ])
})

test("title words match in any case, every one of them, and a type is the register's own word", async () => {
  const { client, site } = await world()
  const answer = await client.call('etar_search', { words: 'DARBO  Kodeks', type: 'įstatymas' })
  assert.deepEqual(
    tableRows(answer.text).map((row) => row[0]),
    ['2016-23709'],
  )
  assert.match(answer.text, /title with "darbo kodeks", Įstatymas/)
  assert.match(
    queries(site.seen)[0] ?? '',
    /^Dokumentas\?pavadinimas\.lower\(\)\.contains\("darbo"\)&pavadinimas\.lower\(\)\.contains\("kodeks"\)&rusis="Įstatymas"&/,
  )
})

test('issuer, status and group narrow to what the register calls them', async () => {
  const { client, site } = await world()
  const answer = await client.call('etar_search', {
    issuer: 'Aukščiausiasis  Teismas',
    status: 'in_force',
    group: 'courts',
  })
  assert.deepEqual(
    tableRows(answer.text).map((row) => row[0]),
    ['2026-18742'],
  )
  assert.match(
    queries(site.seen)[1] ?? '',
    /^Dokumentas\?count\(\)&priemusi_inst\.lower\(\)\.contains\("aukščiausiasis teismas"\)&galioj_busena="galioja"&dok_grupe="teismų dokumentai"$/,
  )
})

test('a quote in what was asked cannot end the literal it is sent in', async () => {
  const { client, site } = await world()
  await client.call('etar_search', { words: 'a")&rusis=("x' })
  assert.match(
    queries(site.seen)[0] ?? '',
    /^Dokumentas\?pavadinimas\.lower\(\)\.contains\("a \)&rusis=\( x"\)&select/,
  )
})

test('a later page is asked by offset, and the last page says no more', async () => {
  const { client, site } = await world()
  const first = await client.call('etar_search', { limit: 2 })
  assert.match(first.text, /, 2 of 5$/m)
  // limit answers fewer of the page's acts; the page is still 20, so all 5 are on page 1.
  assert.doesNotMatch(first.text, /More on page/)
  const second = await client.call('etar_search', { page: 2 })
  assert.match(second.text, /No acts on page 2: the search finds 5, 1 pages of 20\./)
  assert.match(queries(site.seen)[2] ?? '', /&limit\(20\)&offset\(20\)$/)
})

test('nothing found says how titles are matched', async () => {
  const { client } = await world()
  const answer = await client.call('etar_search', { words: 'pridetines' })
  assert.equal(answer.isError, false)
  assert.match(answer.text, /No act matches\. .*"pridėtinės", not "pridetines"/)
})

test('arguments a client should not send are refused before the API is asked', async () => {
  const { client, site } = await world()
  const refused: [Record<string, unknown>, RegExp][] = [
    [
      { status: 'valid' },
      /status must be one of in_force, not_yet_in_force, no_longer_in_force, suspended/,
    ],
    [{ group: 'seimas' }, /group must be one of state, municipal, courts, international/],
    [{ published_from: '2026-02-30' }, /published_from must be a day that exists/],
    [{ published_to: '27.11.2026' }, /published_to must be a day as YYYY-MM-DD/],
    [{ published_from: '2026-11-28', published_to: '2026-11-27' }, /on or before/],
    [{ page: 501 }, /page must be 1 to 500/],
    [{ limit: 0 }, /limit must be 1 to 20/],
    [{ page: '2' }, /not the shape etar_search takes: page must be a whole number/],
    [{ words: 5 }, /not the shape etar_search takes: words must be a string/],
    [{ words: 'a b c d e f g h i' }, /at most 8 words/],
  ]
  for (const [args, message] of refused) {
    const answer = await client.call('etar_search', args)
    assert.equal(answer.isError, true, JSON.stringify(args))
    assert.match(answer.text, message, JSON.stringify(args))
  }
  assert.equal(site.seen.length, 0)
})

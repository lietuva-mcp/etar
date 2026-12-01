import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { closeWorlds, world } from '#test/world'

afterEach(closeWorlds)

test('a page past the size limit is an error saying so', async () => {
  const { client } = await world()
  const answer = await client.call('etar_search', { words: 'huge' })
  assert.equal(answer.isError, true)
  assert.match(answer.text, /larger than the 12 MB this server reads/)
})

test('a refusal is an error, sent once and never retried', async () => {
  const { client, site } = await world()
  const statuses = ['403', '429', '503']
  for (const status of statuses) {
    const answer = await client.call('etar_search', { words: status })
    assert.equal(answer.isError, true, status)
    assert.match(answer.text, new RegExp(`HTTP ${status}; the request was sent once`), status)
  }
  assert.equal(site.seen.length, statuses.length)
})

test('a bot challenge is an error saying so, sent once and never retried', async () => {
  const { client, site } = await world()
  const answer = await client.call('etar_search', { words: 'challenge' })
  assert.equal(answer.isError, true)
  assert.match(answer.text, /HTTP 403 with a bot check/)
  assert.equal(site.seen.length, 1)
})

test("an answer that is not the API's JSON is an error, not an empty search", async () => {
  const { client } = await world()
  for (const word of ['garbled', 'shapeless']) {
    const answer = await client.call('etar_search', { words: word })
    assert.equal(answer.isError, true, word)
    assert.match(answer.text, /not one these tools can read/, word)
  }
})

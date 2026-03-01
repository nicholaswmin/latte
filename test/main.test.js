import { test } from 'node:test'
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ChromeRunner from '../index.js'

const TEST_URL = 'file:///test.html'
const BAD_CHROME = '/nonexistent/chrome'
const DEFAULT_TIMEOUT = 500
const CHROME_PATH = process.env.CHROME_BIN
  || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const ENABLE_BROWSER_TESTS = await access(CHROME_PATH).then(() => true, () => false)
const PORT_BASE = 19_000

let portOffset = 0

const createRunner = () => new ChromeRunner()
const nextPort = () => PORT_BASE + (portOffset++)

test('ChromeRunner', async t => {
  await t.test('fluent API', async t => {
    await t.test('supports chaining all setters', t => {
      const runner = createRunner()
      const result = runner
        .url(TEST_URL)
        .port(9333)
        .chrome('/usr/bin/chromium')
        .timeout(5_000)

      t.assert.strictEqual(result, runner)
    })

    await t.test('returns the same instance from each setter', t => {
      const runner = createRunner()
      const setters = [
        () => runner.url(TEST_URL),
        () => runner.port(1),
        () => runner.chrome('/tmp/chrome'),
        () => runner.timeout(1),
      ]

      for (const callSetter of setters)
        t.assert.strictEqual(callSetter(), runner)
    })
  })

  await t.test('setter validation', async t => {
    await t.test('url rejects non-string', t => {
      t.assert.throws(() => createRunner().url(123), { message: /non-empty string/i })
    })

    await t.test('url rejects empty string', t => {
      t.assert.throws(() => createRunner().url(''), { message: /non-empty string/i })
    })

    await t.test('port rejects non-integer', t => {
      t.assert.throws(() => createRunner().port('80'), { message: /integer/i })
    })

    await t.test('port rejects out of range', t => {
      t.assert.throws(() => createRunner().port(0), { message: /integer/i })
      t.assert.throws(() => createRunner().port(70000), { message: /integer/i })
    })

    await t.test('chrome rejects non-string', t => {
      t.assert.throws(() => createRunner().chrome(null), { message: /non-empty string/i })
    })

    await t.test('timeout rejects non-positive', t => {
      t.assert.throws(() => createRunner().timeout(0), { message: /positive integer/i })
      t.assert.throws(() => createRunner().timeout(-1), { message: /positive integer/i })
    })
  })

  await t.test('#run', async t => {
    await t.test('url is missing', async t => {
      await t.test('rejects with url required', async t => {
        await t.assert.rejects(
          () => createRunner().run(),
          { message: /url required/i }
        )
      })
    })

    await t.test('chrome binary cannot launch', async t => {
      await t.test('rejects with chrome failed', async t => {
        await t.assert.rejects(
          () => createRunner()
            .url(TEST_URL)
            .port(nextPort())
            .chrome(BAD_CHROME)
            .timeout(DEFAULT_TIMEOUT)
            .run(),
          { message: /chrome failed/i }
        )
      })
    })
  })

  await t.test('#close', async t => {
    await t.test('called multiple times', async t => {
      await t.test('is idempotent', _ => {
        const runner = createRunner()

        runner.close()
        runner.close()
        runner.close()
      })
    })

    await t.test('after run rejects', async t => {
      await t.test('restores signal listeners', async t => {
        const beforeInt = process.listenerCount('SIGINT')
        const beforeTerm = process.listenerCount('SIGTERM')

        await t.assert.rejects(
          () => createRunner()
            .url(TEST_URL)
            .port(nextPort())
            .chrome(BAD_CHROME)
            .timeout(DEFAULT_TIMEOUT)
            .run(),
          { message: /chrome failed/i }
        )

        t.assert.strictEqual(process.listenerCount('SIGINT'), beforeInt)
        t.assert.strictEqual(process.listenerCount('SIGTERM'), beforeTerm)
      })
    })
  })

  await t.test('browser integration', { skip: !ENABLE_BROWSER_TESTS }, async t => {
    const tempDir = await mkdtemp(join(tmpdir(), 'latte-'))

    t.after(() => rm(tempDir, { recursive: true, force: true }))

    const writeTestHtml = async (filename, script) => {
      const path = join(tempDir, filename)

      await writeFile(path, `<!doctype html>
        <html>
        <head>
          <meta charset="utf-8">
          <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/mocha/mocha.css">
          <script src="https://cdn.jsdelivr.net/npm/mocha/mocha.js"></script>
          <script src="https://cdn.jsdelivr.net/npm/chai@4/chai.js"></script>
        </head>
        <body>
          <div id="mocha"></div>
          <script>
        ${script}
          </script>
        </body>
        </html>`)

      return `file://${path}`
    }

    await t.test('async mocha completion', async t => {
      await t.test('waits before reporting', async t => {
        const url = await writeTestHtml('async.html', `
          mocha.setup('bdd')
          const { expect } = chai
          
          describe('async suite', () => {
            it('passes after timeout', done => {
              setTimeout(() => {
                expect(true).to.equal(true)
                done()
              }, 300)
            })
          })
          
          mocha.run()`)

        const result = await createRunner()
          .url(url)
          .port(nextPort())
          .timeout(10_000)
          .run()

        t.assert.deepStrictEqual(result, { passes: 1, failures: 0 })
      })
    })

    await t.test('root-level tests without mocha.run', async t => {
      await t.test('auto-runs and reports', async t => {
        const url = await writeTestHtml('root-level.html', `
          mocha.setup('bdd')
          const { expect } = chai
          
          it('runs without describe wrapper', () => {
            expect(2 + 2).to.equal(4)
          })`)

        const result = await createRunner()
          .url(url)
          .port(nextPort())
          .timeout(10_000)
          .run()

        t.assert.deepStrictEqual(result, { passes: 1, failures: 0 })
      })
    })
  })
})

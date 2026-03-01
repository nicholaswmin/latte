import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { styleText as color } from 'node:util'

const CHROME = process.env.CHROME_BIN
  || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'

class ChromeRunner {
  static #BASE = 'http://localhost'

  #port = 9222
  #url
  #chrome = CHROME
  #timeout = 15_000
  #process
  #ws
  #dataDir
  #error
  #shutdown

  get #expression() {
    return `new Promise(resolve => {
      const timeout = setTimeout(
        () => { clearInterval(poll); resolve('{"passes":0,"failures":1}') },
        ${this.#timeout}
      )
      const done = (passes, failures) => {
        clearInterval(poll)
        clearTimeout(timeout)
        resolve(JSON.stringify({ passes, failures }))
      }
      const replay = (s) => {
        s.tests?.forEach(t => console.log(
          t.state === 'passed'
            ? '  \\u2714 ' + t.title
            : '  \\u2718 ' + t.title + ': ' + (t.err?.message || 'failed')
        ))
        s.suites?.forEach(replay)
      }
      const bind = (runner) => runner
        .on('pass', t => console.log('  \\u2714 ' + t.title))
        .on('fail', (t, e) =>
          console.log('  \\u2718 ' + t.title + ': ' + e.message))
        .on('end', function () {
          done(this.stats.passes, this.stats.failures)
        })

      const poll = setInterval(() => {
        if (typeof mocha === 'undefined')
          return

        const statsEl = document.querySelector('#mocha-stats')
        const isRunning = mocha._state === 'running'

        if (statsEl && !isRunning) {
          if (mocha._previousRunner)
            replay(mocha._previousRunner.suite)
          return done(
            parseInt(statsEl.querySelector('.passes em')?.textContent || '0'),
            parseInt(statsEl.querySelector('.failures em')?.textContent || '0'),
          )
        }

        if (isRunning)
          return

        if (mocha._previousRunner) {
          replay(mocha._previousRunner.suite)
          return done(
            mocha._previousRunner.stats?.passes || 0,
            mocha._previousRunner.stats?.failures || 0,
          )
        }

        const hasSuites = (mocha.suite?.suites?.length || 0) > 0
        const hasRootTests = (mocha.suite?.tests?.length || 0) > 0

        if (!hasSuites && !hasRootTests)
          return

        clearInterval(poll)

        try { bind(mocha.run()) }
        catch { done(0, 1) }
      }, 250)
    })`
  }

  url(v) {
    if (typeof v !== 'string' || !v.trim())
      throw new Error('url must be a non-empty string')
    this.#url = v; return this
  }

  port(v) {
    if (!Number.isInteger(v) || v < 1 || v > 65535)
      throw new Error('port must be an integer between 1 and 65535')
    this.#port = v; return this
  }

  chrome(v) {
    if (typeof v !== 'string' || !v.trim())
      throw new Error('chrome must be a non-empty string')
    this.#chrome = v; return this
  }

  timeout(v) {
    if (!Number.isInteger(v) || v < 1)
      throw new Error('timeout must be a positive integer')
    this.#timeout = v; return this
  }

  run() {
    if (!this.#url) return Promise.reject(new Error('url required'))
    this.#error = null
    this.#onAbort(true)

    return this.#launch()
      .then(() => this.#ready())
      .then(() => this.#findTab())
      .then(tab => this.#collect(tab))
      .then(result => (this.#fail(result), result))
      .finally(() => (this.#onAbort(false), this.close()))
  }

  close() {
    this.#ws?.close()
    this.#process?.kill()
    const cleanup = this.#dataDir
      ? rm(this.#dataDir, { recursive: true, force: true })
      : Promise.resolve()
    this.#ws = null
    this.#process = null
    this.#dataDir = null

    return cleanup
  }

  #onAbort(on) {
    this.#shutdown ??= () => this.close()
    process[on ? 'on' : 'off']('SIGINT', this.#shutdown)
    process[on ? 'on' : 'off']('SIGTERM', this.#shutdown)
  }

  #launch() {
    return mkdtemp(join(tmpdir(), 'latte-')).then(dir => {
      this.#dataDir = dir
      this.#process = execFile(this.#chrome, [
        `--remote-debugging-port=${this.#port}`,
        '--remote-debugging-address=127.0.0.1',
        `--user-data-dir=${this.#dataDir}`,
        '--allow-file-access-from-files',
        '--headless',
        '--disable-gpu',
        '--no-first-run',
        this.#url,
      ], { stdio: 'ignore' })
      this.#process.on('error', e => { this.#error = e })
    })
  }

  #ready(deadline = Date.now() + this.#timeout) {
    const error = this.#error
      ? `Chrome failed: ${this.#error.message}`
      : Date.now() >= deadline
        ? `Chrome did not respond within ${this.#timeout}ms`
        : null

    return error
      ? Promise.reject(new Error(error))
      : fetch(`${ChromeRunner.#BASE}:${this.#port}/json`)
          .then(r => r.ok
            ? r
            : sleep(100).then(() => this.#ready(deadline)))
          .catch(e => e.cause?.code === 'ECONNREFUSED'
            ? sleep(100).then(() => this.#ready(deadline))
            : Promise.reject(e)
          )
  }

  #findTab() {
    return fetch(`${ChromeRunner.#BASE}:${this.#port}/json`)
      .then(r => r.json())
      .then(tabs => tabs.find(t =>
        new URL(t.url).href === new URL(this.#url).href))
      .then(tab => tab
        ? tab
        : Promise.reject(new Error('No test tab found'))
      )
  }

  #collect(tab) {
    return new Promise((resolve, reject) => {
      const ac = new AbortController()
      const timer = setTimeout(() =>
        (ac.abort(), reject(new Error(
          `CDP did not respond within ${this.#timeout}ms`
        ))), this.#timeout)

      this.#ws = new WebSocket(tab.webSocketDebuggerUrl)

      this.#ws.addEventListener('error', () =>
        (clearTimeout(timer), reject(new Error('WebSocket connection failed'))),
        { signal: ac.signal })

      this.#ws.addEventListener('close', () =>
        (clearTimeout(timer), ac.abort(), reject(new Error('Chrome disconnected'))),
        { signal: ac.signal })

      this.#ws.addEventListener('open', () =>
        this
          .#send({ id: 1, method: 'Runtime.enable' })
          .#send({
            id: 2,
            method: 'Runtime.evaluate',
            params: {
              expression: this.#expression,
              awaitPromise: true,
            },
          }),
        { signal: ac.signal }
      )

      this.#ws.addEventListener('message', raw => {
        const msg = JSON.parse(raw.data)

        if (msg.method === 'Runtime.consoleAPICalled')
          this.#log(msg.params.args)

        if (msg.id !== 2) return

        if (msg.result?.exceptionDetails)
          console.error('CDP:', msg.result.exceptionDetails.text)

        clearTimeout(timer)
        ac.abort()
        resolve(this.#summary(JSON.parse(
          msg.result?.result?.value || '{"passes":0,"failures":1}'
        )))
      }, { signal: ac.signal })
    })
  }

  #send(msg) { this.#ws.send(JSON.stringify(msg)); return this }

  #fail({ failures }) { process.exitCode = failures > 0 ? 1 : 0 }

  #log(args) {
    const text = args.map(a => a.value ?? a.description ?? '').join(' ')

    return text
      ? console.log(
          text.includes('\u2714') ? color('green', text)
          : text.includes('\u2718') ? color('red', text)
          : text
        )
      : null
  }

  #summary({ passes, failures }) {
    const p = color('green', `${passes} passing`)
    const f = color(failures ? 'red' : 'reset', `${failures} failing`)
    console.log(`\n${p}, ${f}\n`)

    return { passes, failures }
  }
}

export default ChromeRunner

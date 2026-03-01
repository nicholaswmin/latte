# latte

[![test][testb]][test]

CLI-driven [Mocha browser tests][mocha-web] runner using Chrome DevTools Protocol.

```bash
npm i github:nicholaswmin/latte
```

## Use

1. Create a standard Mocha browser test file.
2. Create a `*.test.js` runner, targetting the test file.
3. Run the runner with Node.

### Mocha browser test

Use the [standard format][mocha-web] for Mocha browser tests.   

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>calculator() tests</title>

  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/mocha/mocha.css">
  <script src="https://cdn.jsdelivr.net/npm/mocha/mocha.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/chai@4/chai.js"></script>
</head>
<body>
  <div id="mocha"></div>

  <script>
    const { expect } = chai
    mocha.setup('bdd')

    const calc = {
      add: (a, b) => a + b,
      sub: (a, b) => a - b
    }

    describe('#calc', () => {
      describe('#add', () => {
        it('sums two numbers', () => 
          expect(calc.add(1, 1)).to.equal(2))
      })

      describe('sub', () => {
        it('diffs two numbers', () => 
          expect(calc.sub(3, 1)).to.equal(2))
      })
    })

    mocha.run()
  </script>
</body>
</html>
```

### Create a test runner

Import `ChromeRunner`, pass the test file URL & call `runner.run()`

```js
import ChromeRunner from '@nicholaswmin/latte'

await new ChromeRunner()
  .url(`file://${process.cwd()}/test/main.test.html`)
  .run()
```

The runner should launch Chrome, load the test file, and stream the results 
back to your CLI while also setting the appropriate exit code.

> **note:** you don't need to spin up a server to serve the test file
> The runner starts Chrome with: `--allow-file-access-from-files`.


## Configure

Chain setters before `.run()`:

```js
await new ChromeRunner()
  .url('file:///path/to/test.html')
  .port(9333)
  .chrome('/usr/bin/chromium')
  .timeout(30_000)
  .run()
```

| Setter    | Default           | Description                   |
| :-------- | :---------------- | :---------------------------- |
| `url`     | —                 | Test file URL                 |
| `port`    | `9222`            | Chrome DevTools port          |
| `chrome`  | `CHROME_BIN`      | Chrome binary path            |
| `timeout` | `15000`           | Max wait time in ms           |

> **note:** The default `chrome` only covers macOS.
> Linux/Windows users should set `CHROME_BIN` or use the setter:

```js
const runner = new ChromeRunner()
  .chrome('/usr/bin/chromium')
  // etc...
``` 


## Run tests

```bash
npm test
```

> **note:** these are the runners own tests.
> Browser integration tests run automatically if Chrome is found.

## License

[MIT][li-spdx]

[testb]: https://github.com/nicholaswmin/latte/actions/workflows/test.yml/badge.svg
[test]: https://github.com/nicholaswmin/latte/actions/workflows/test.yml
[li-spdx]: https://opensource.org/licenses/MIT
[mocha-web]: https://mochajs.org/#running-mocha-in-the-browser

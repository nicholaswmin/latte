import ChromeRunner from '../../index.js'

await new ChromeRunner()
  .url(`file://${process.cwd()}/docs/demo/index.html`)
  .run()

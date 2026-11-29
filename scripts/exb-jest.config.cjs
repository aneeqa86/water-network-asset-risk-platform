// Esri's Developer Edition Jest config plus the `widgets/*` alias (shared-code imports), which ExB's webpack
// resolves but its Jest config does not. Used by `pnpm exb:test`.
const path = require('path')
const exbConfig = require('../config/exb.json')
const client = path.resolve(__dirname, '..', exbConfig.installFolder, 'client')
const base = require(path.join(client, 'jest.config.js'))

module.exports = {
  ...base,
  rootDir: client,
  silent: false,
  reporters: ['default'],
  moduleNameMapper: {
    '^widgets/(.*)$': '<rootDir>/your-extensions/widgets/$1',
    ...base.moduleNameMapper
  }
}

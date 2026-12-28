// Tests the native module itself, native/shelf. It is built against ProsperoKit's own Rust code,
// which the CLI puts beside the app first, as it does for each build.
import { spawnSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cli = dirname(fileURLToPath(import.meta.resolve('@prosperokit/cli/config')))
const load = (file) => import(pathToFileURL(join(cli, file)).href)

const [{ loadConfig }, { prepareWorkspace }] = await Promise.all(
  ['config.js', 'user-modules.js'].map(load),
)
const { rustRoot } = await prepareWorkspace(app, await loadConfig(app))

const manifest = join(app, 'native/shelf/Cargo.toml')
const { status } = spawnSync(
  'cargo',
  ['test', '--release', '--locked', '--manifest-path', manifest, ...process.argv.slice(2)],
  // The version of Rust that it needs is written down there.
  { cwd: rustRoot, stdio: 'inherit' },
)
process.exit(status ?? 1)

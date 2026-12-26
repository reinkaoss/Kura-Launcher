// Runs `prosperokit dev`, `preview` or `build --target host` with the 3D shelf in the desktop host.
//
// ProsperoKit 0.1.0-alpha.3 puts native modules into PS5 builds only. This builds a desktop host
// that has them, with the CLI's own code, and hands it over through PK_HOST_BIN.
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const args = process.argv.slice(2)
const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const cli = dirname(fileURLToPath(import.meta.resolve('@prosperokit/cli/config')))
const load = (file) => import(pathToFileURL(join(cli, file)).href)

const [{ loadConfig }, { prepareWorkspace, modulesHash }, { ensureTool }] = await Promise.all(
  ['config.js', 'user-modules.js', 'tools.js'].map(load),
)

const workspace = await prepareWorkspace(app, await loadConfig(app))
const host = await ensureTool('pk-host', {
  dev: args[0] === 'dev',
  userModules: {
    rustRoot: workspace.rustRoot,
    fingerprint: await modulesHash(workspace.modules),
  },
  log: console.log,
})

const child = spawn('prosperokit', args, {
  cwd: app,
  stdio: 'inherit',
  env: { ...process.env, PK_HOST_BIN: host },
})
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', (code) => process.exit(code ?? 1))

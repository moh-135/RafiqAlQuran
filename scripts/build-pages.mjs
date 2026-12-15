import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const args = process.argv.slice(2)
const repoArg = args.find(value => value.startsWith('--repo='))?.slice('--repo='.length)
const repoName = process.env.GH_PAGES_REPO || repoArg
if (!repoName || !/^[A-Za-z0-9._-]+$/.test(repoName)) {
  console.error('Set GH_PAGES_REPO or pass --repo=<repository-name> to build under /<repository-name>/.')
  process.exit(2)
}
const base = `/${repoName}/`
const result = spawnSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_BASE_PATH: base },
})
if (result.error) throw result.error
process.exit(result.status ?? 1)

import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'

const args = process.argv.slice(2)
const repository = process.env.GH_PAGES_REPO ?? args.find(item => item.startsWith('--repo='))?.slice(7) ?? 'RafiqAlQuran'
const port = Number(process.env.PAGES_TEST_PORT ?? 4174)
if (!/^[A-Za-z0-9._-]+$/.test(repository)) throw new Error('Invalid repository path segment')
const base = `/${repository}/`
const root = resolve('dist')
const contentTypes = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' }

createServer((request, response) => {
  const pathname = new URL(request.url ?? '/', 'http://localhost').pathname
  if (pathname !== base.slice(0, -1) && !pathname.startsWith(base)) {
    response.writeHead(404).end('Not found outside Pages base path')
    return
  }
  const relative = decodeURIComponent(pathname.slice(base.length)).replaceAll('/', sep)
  let file = resolve(root, relative || 'index.html')
  if (!file.startsWith(root + sep) && file !== resolve(root, 'index.html')) {
    response.writeHead(403).end('Forbidden')
    return
  }
  if (existsSync(file) && statSync(file).isDirectory()) file = resolve(file, 'index.html')
  if (!existsSync(file) && (request.headers.accept ?? '').includes('text/html')) file = resolve(root, 'index.html')
  if (!existsSync(file)) {
    response.writeHead(404).end('Not found')
    return
  }
  response.writeHead(200, { 'Content-Type': contentTypes[extname(file)] ?? 'application/octet-stream', 'Cache-Control': file.endsWith('sw.js') ? 'no-cache' : 'public, max-age=0, must-revalidate' })
  response.end(readFileSync(file))
}).listen(port, '127.0.0.1', () => console.log(`Pages subpath test server: http://127.0.0.1:${port}${base}`))

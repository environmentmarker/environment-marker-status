// Local preview of public/ at http://localhost:4400 (no dependencies).
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public')
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.xml': 'application/atom+xml' }
const port = Number(process.env.PORT || 4400)

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const file = path.join(OUT, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname))
  if (!file.startsWith(OUT)) { res.writeHead(403).end(); return }
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Access-Control-Allow-Origin': '*' }).end(body)
  } catch {
    res.writeHead(404).end('Not found')
  }
}).listen(port, () => console.log(`status preview on http://localhost:${port}`))

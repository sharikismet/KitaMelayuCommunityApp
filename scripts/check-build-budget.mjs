// Emitted JavaScript chunks, not total startup transfer.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
const root = 'dist/assets'
const files = readdirSync(root).filter(f=>f.endsWith('.js')&&statSync(join(root,f)).isFile())
if(!files.length)throw new Error('No emitted JS chunks found')
const rows=files.map(file=>{const content=readFileSync(join(root,file));return {file,raw:content.length,gzip:gzipSync(content).length}})
rows.sort((a,b)=>b.raw-a.raw)
console.table(rows.slice(0,8))
const limits={raw:350000,gzip:120000}
const violations=rows.filter(r=>r.raw>limits.raw||r.gzip>limits.gzip)
if(violations.length){console.error('JavaScript chunk budget exceeded',violations);process.exitCode=1}

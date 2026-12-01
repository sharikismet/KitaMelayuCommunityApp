import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Guards against the Phase 4 messaging crash: an expression-bodied effect such as
// `useEffect(() => el.scrollIntoView(), [])` returns whatever the expression returns
// (a Promise in current browsers), which React later calls as a cleanup function.
const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : /\.tsx?$/.test(d.name) ? [path.join(dir, d.name)] : []))

describe('React effects', () => {
  it('never use expression bodies (they must return nothing or a cleanup function)', () => {
    const offenders = walk(path.resolve(__dirname, '..'))
      .filter((f) => !f.includes(`${path.sep}test${path.sep}`))
      .flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').map((line, i) => ({ f, i, line })))
      .filter(({ line }) => /use(Layout)?Effect\(\s*(async\s*)?\(\)\s*=>\s*(?![{\s]|\(\)\s*=>)/.test(line))
      .map(({ f, i, line }) => `${path.relative(process.cwd(), f)}:${i + 1} ${line.trim()}`)
    expect(offenders).toEqual([])
  })
})

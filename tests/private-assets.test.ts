import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const BANNED = ['Ferrell', 'Hanna Ward', 'Hannah Ward', '206732844', 'AN14864224', '23929051', 'patricia-ferrell', '9896']

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path)
    return [path]
  })
}

test('customer documents are not kept in the repository', () => {
  // They live in the private `powergenie` Storage bucket under customers/<id>/.
  const tracked = execFileSync('git', ['ls-files', '--', 'private-assets'], { encoding: 'utf8' }).trim()
  assert.equal(tracked, '', 'nothing under private-assets/ is committed')
  assert.match(readFileSync('.gitignore', 'utf8'), /^private-assets\/$/m)
})

test('the client, public site, and shared code do not contain the homeowner record', () => {
  const paths = [...files('src'), ...files('shared'), ...files('public')].filter(path =>
    /\.(ts|tsx|js|html|css|json|svg)$/.test(path) && !/\.test\.(ts|tsx|js)$/.test(path),
  )
  const extra = ['cust_patricia', 'private-assets']
  for (const path of paths) {
    const text = readFileSync(path, 'utf8')
    for (const needle of [...BANNED, ...extra]) {
      assert.equal(text.includes(needle), false, `${path} contains ${needle}`)
    }
  }
  const config = readFileSync('vite.config.ts', 'utf8')
  assert.match(config, /private-assets/)
  assert.match(config, /publicDir: 'public'/)
})

test('customer documents are not in any statically served folder', () => {
  const removed = [
    'public/assets/bills/patricia-ferrell-entergy-bill.png',
    'public/assets/plans/patricia-ferrell-solar-plan.jpg',
    'public/assets/plans/patricia-ferrell-footprint-plan.jpg',
  ]
  for (const path of removed) assert.equal(existsSync(path), false, path)

  const filenameNeedles = ['patricia-ferrell', 'cust_patricia', 'ferrell', 'hanna-ward', 'hannah-ward', 'entergy-bill']
  for (const root of ['public', 'site', 'assets']) {
    for (const path of files(root)) {
      const lower = path.toLowerCase()
      for (const needle of filenameNeedles) {
        assert.equal(lower.includes(needle), false, `${path} contains ${needle}`)
      }
    }
  }
})

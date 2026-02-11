import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const rootDir = process.cwd()
const outputNodeModulesDir = join(rootDir, '.output', 'server', 'node_modules')
const outputServerAssetsDir = join(rootDir, '.output', 'server', 'assets')
const requireFromRoot = createRequire(join(rootDir, 'package.json'))

function packageTargetDir(packageName) {
  if (packageName.startsWith('@')) {
    const [scope, name] = packageName.split('/')
    return join(outputNodeModulesDir, scope, name)
  }
  return join(outputNodeModulesDir, packageName)
}

function resolvePackageDir(packageName, resolveWith = requireFromRoot) {
  try {
    const packageJsonPath = resolveWith.resolve(`${packageName}/package.json`)
    return dirname(packageJsonPath)
  } catch {
    return null
  }
}

function copyPackage(packageName, resolveWith = requireFromRoot) {
  const srcDir = resolvePackageDir(packageName, resolveWith)
  if (!srcDir) return false

  const dstDir = packageTargetDir(packageName)
  mkdirSync(dirname(dstDir), { recursive: true })
  cpSync(srcDir, dstDir, { recursive: true, dereference: true, force: true })
  return true
}

if (!existsSync(outputNodeModulesDir)) {
  throw new Error(`Expected build output at ${outputNodeModulesDir}`)
}

if (!copyPackage('@resvg/resvg-js')) {
  throw new Error('Failed to locate @resvg/resvg-js in node_modules')
}

const resvgPackageDir = resolvePackageDir('@resvg/resvg-js')
if (!resvgPackageDir) {
  throw new Error('Failed to resolve @resvg/resvg-js package directory')
}
const requireFromResvg = createRequire(join(resvgPackageDir, 'package.json'))

const resvgPackageJson = JSON.parse(
  readFileSync(join(resvgPackageDir, 'package.json'), 'utf8'),
)
const optionalPlatformPkgs = Object.keys(
  resvgPackageJson.optionalDependencies ?? {},
).filter((name) => name.startsWith('@resvg/resvg-js-'))

for (const packageName of optionalPlatformPkgs) {
  if (!copyPackage(packageName, requireFromResvg)) continue
}

const ogFontSrc = join(rootDir, 'assets', 'CourierPrime-Regular.ttf')
const ogFontDst = join(outputServerAssetsDir, 'CourierPrime-Regular.ttf')
if (!existsSync(ogFontSrc)) {
  throw new Error(`Missing OG font asset at ${ogFontSrc}`)
}
mkdirSync(outputServerAssetsDir, { recursive: true })
copyFileSync(ogFontSrc, ogFontDst)

console.log(
  'Copied @resvg runtime packages and OG font into .output/server runtime',
)

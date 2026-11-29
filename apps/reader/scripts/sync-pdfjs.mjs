import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = path.join(root, 'node_modules', 'pdfjs-dist')
const outDir = path.join(root, 'public', 'vendor', 'foliate-js', 'vendor', 'pdfjs')
const markerFile = path.join(outDir, '.version')

const pkgPath = path.join(srcDir, 'package.json')
if (!existsSync(pkgPath)) {
  throw new Error('pdfjs-dist is not installed. Run `bun install` in apps/reader first.')
}

const { version } = JSON.parse(readFileSync(pkgPath, 'utf8'))
const requiredFiles = [
  'pdf.mjs',
  'pdf.worker.mjs',
  'text_layer_builder.css',
  'annotation_layer_builder.css',
]

if (
  existsSync(markerFile)
  && readFileSync(markerFile, 'utf8').trim() === version
  && requiredFiles.every((file) => existsSync(path.join(outDir, file)))
) {
  process.exit(0)
}

const viewerCss = readFileSync(path.join(srcDir, 'web', 'pdf_viewer.css'), 'utf8')
const textStart = viewerCss.indexOf('.textLayer{')
const annotationStart = viewerCss.indexOf('.annotationLayer{', textStart)
const xfaStart = viewerCss.indexOf('.xfaLayer{', annotationStart)

if (textStart < 0 || annotationStart < 0 || xfaStart < 0) {
  throw new Error(`Could not locate .textLayer / .annotationLayer sections in pdfjs-dist@${version} web/pdf_viewer.css`)
}

const textLayerCss = viewerCss.slice(textStart, annotationStart).trim() + '\n'
const annotationLayerCss = viewerCss.slice(annotationStart, xfaStart).trim() + '\n'

rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

cpSync(path.join(srcDir, 'build', 'pdf.min.mjs'), path.join(outDir, 'pdf.mjs'))
cpSync(path.join(srcDir, 'build', 'pdf.worker.min.mjs'), path.join(outDir, 'pdf.worker.mjs'))
cpSync(path.join(srcDir, 'cmaps'), path.join(outDir, 'cmaps'), { recursive: true })
cpSync(path.join(srcDir, 'standard_fonts'), path.join(outDir, 'standard_fonts'), { recursive: true })
writeFileSync(path.join(outDir, 'text_layer_builder.css'), textLayerCss)
writeFileSync(path.join(outDir, 'annotation_layer_builder.css'), annotationLayerCss)
writeFileSync(markerFile, `${version}\n`)

console.log(`Synced pdfjs-dist@${version} runtime assets to ${path.relative(root, outDir)}`)

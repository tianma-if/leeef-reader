import sharpService from 'astro/assets/services/sharp'

function parseQuality(quality) {
  const parsed = Number.parseInt(String(quality), 10)
  return Number.isNaN(parsed) ? quality : parsed
}

let sharpModule

async function getSharp() {
  if (!sharpModule) {
    sharpModule = (await import('sharp')).default
    sharpModule.cache(false)
  }
  return sharpModule
}

const qualityTable = {
  low: 25,
  mid: 50,
  high: 85,
  max: 100,
}

const fitMap = {
  fill: 'fill',
  contain: 'inside',
  cover: 'cover',
  none: 'outside',
  'scale-down': 'inside',
  outside: 'outside',
  inside: 'inside',
}

/**
 * Custom Sharp service tuned for UI & typography screenshots:
 * 1. Resizes with `lanczos3` and applies gentle post-downscale unsharp masking
 *    so thin Chinese/Latin font strokes stay razor-sharp when 2K–4K screenshots fit UI columns.
 * 2. Encodes PNG UI screenshots with WebP `lossless: true` (bit-exact RGB 4:4:4,
 *    zero YUV 4:2:0 chroma subsampling and zero DCT ringing).
 */
export default {
  ...sharpService,
  async transform(inputBuffer, transformOptions, config) {
    if (transformOptions.format !== 'webp') {
      return sharpService.transform(inputBuffer, transformOptions, config)
    }

    const sharp = await getSharp()
    const kernel = config.service?.config?.kernel ?? 'lanczos3'
    const result = sharp(inputBuffer, {
      failOnError: false,
      pages: -1,
      limitInputPixels: config.service?.config?.limitInputPixels,
    })

    result.rotate()
    const { format, width: origWidth, height: origHeight } = await result.metadata()

    const targetW = transformOptions.width ? Math.round(transformOptions.width) : undefined
    const targetH = transformOptions.height ? Math.round(transformOptions.height) : undefined
    const isDownscaled =
      Boolean(targetW && origWidth && targetW < origWidth) ||
      Boolean(targetH && origHeight && targetH < origHeight)

    if (targetW && targetH && transformOptions.fit) {
      const fit = fitMap[transformOptions.fit] ?? 'inside'
      result.resize({
        width: targetW,
        height: targetH,
        kernel,
        fit,
        position: transformOptions.position,
        withoutEnlargement: true,
      })
    } else if (targetH && !targetW) {
      result.resize({
        height: targetH,
        kernel,
        withoutEnlargement: true,
      })
    } else if (targetW) {
      result.resize({
        width: targetW,
        kernel,
        withoutEnlargement: true,
      })
    }

    if (isDownscaled) {
      result.sharpen({ sigma: 0.5, m1: 0.35, m2: 0.35 })
    }

    if (transformOptions.background) {
      result.flatten({ background: transformOptions.background })
    }

    if (format === 'png') {
      result.webp({
        lossless: true,
        effort: 6,
      })
    } else {
      let quality = 95
      if (transformOptions.quality) {
        const parsed = parseQuality(transformOptions.quality)
        if (typeof parsed === 'number') {
          quality = parsed
        } else if (transformOptions.quality in qualityTable) {
          quality = qualityTable[transformOptions.quality]
        }
      }
      result.webp({
        quality,
        smartSubsample: true,
        effort: 6,
        ...(format === 'gif' ? { loop: 0 } : {}),
      })
    }

    const { data, info } = await result.toBuffer({ resolveWithObject: true })
    const needsCopy = 'buffer' in data && data.buffer instanceof SharedArrayBuffer
    return {
      data: needsCopy ? new Uint8Array(data) : data,
      format: info.format,
    }
  },
}

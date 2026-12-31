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
 * enables `smartSubsample: true` (high-precision chroma subsampling) and
 * `effort: 6` on WebP output so fine text, 1px borders, and colored UI icons stay crisp.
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
    const { format } = await result.metadata()

    if (transformOptions.width && transformOptions.height && transformOptions.fit) {
      const fit = fitMap[transformOptions.fit] ?? 'inside'
      result.resize({
        width: Math.round(transformOptions.width),
        height: Math.round(transformOptions.height),
        kernel,
        fit,
        position: transformOptions.position,
        withoutEnlargement: true,
      })
    } else if (transformOptions.height && !transformOptions.width) {
      result.resize({
        height: Math.round(transformOptions.height),
        kernel,
        withoutEnlargement: true,
      })
    } else if (transformOptions.width) {
      result.resize({
        width: Math.round(transformOptions.width),
        kernel,
        withoutEnlargement: true,
      })
    }

    if (transformOptions.background) {
      result.flatten({ background: transformOptions.background })
    }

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

    const { data, info } = await result.toBuffer({ resolveWithObject: true })
    const needsCopy = 'buffer' in data && data.buffer instanceof SharedArrayBuffer
    return {
      data: needsCopy ? new Uint8Array(data) : data,
      format: info.format,
    }
  },
}

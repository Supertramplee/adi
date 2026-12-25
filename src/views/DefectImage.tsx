import { useEffect, useRef } from 'react'
import { sampleId, useRun, type Defect } from '../data'

const SIZE = 288
const images = new Map<string, HTMLCanvasElement>()

function randomFor(id: number) {
  let seed = Math.imul(id, 0x9e3779b9) >>> 0
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function periodic(value: number, period: number) {
  return ((value % period) + period) % period
}

function shade(value: number, alpha = 1) {
  return `rgba(${value},${value},${value},${alpha})`
}

function irregularParticle(
  ctx: CanvasRenderingContext2D,
  random: () => number,
  x: number,
  y: number,
  radius: number,
) {
  const bright = random() > 0.34
  const edge = bright ? 59 : 39
  const body = bright ? 181 : 97
  const gradient = ctx.createRadialGradient(
    x - radius * 0.28, y - radius * 0.32, radius * 0.04,
    x, y, radius * 1.12,
  )
  gradient.addColorStop(0, shade(body + 55))
  gradient.addColorStop(0.42, shade(body + 9))
  gradient.addColorStop(0.77, shade(body - 32))
  gradient.addColorStop(1, shade(edge))
  const aspect = 0.64 + random() * 0.48
  const rotation = random() * Math.PI
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rotation)
  ctx.scale(1, aspect)
  ctx.rotate(-rotation)
  ctx.translate(-x, -y)
  ctx.beginPath()
  for (let point = 0; point <= 35; point++) {
    const angle = point / 35 * Math.PI * 2
    const length = radius * (0.76 + random() * 0.3 + 0.1 * Math.sin(angle * 5))
    const px = x + Math.cos(angle) * length
    const py = y + Math.sin(angle) * length
    if (point === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.shadowColor = shade(18, 0.42)
  ctx.shadowBlur = radius * 0.18
  ctx.shadowOffsetX = radius * 0.10
  ctx.shadowOffsetY = radius * 0.15
  ctx.fillStyle = gradient
  ctx.fill()
  ctx.shadowColor = 'transparent'
  ctx.clip()
  for (let fleck = 0; fleck < radius * radius * 0.48; fleck++) {
    const px = x + (random() - 0.5) * radius * 2
    const py = y + (random() - 0.5) * radius * 2
    const size = 0.5 + random() * Math.max(1.2, radius * 0.13)
    ctx.fillStyle = shade(random() > 0.58 ? 232 : 34, 0.08 + random() * 0.34)
    ctx.fillRect(px, py, size, size * (0.5 + random()))
  }
  ctx.restore()
}

function drawScratch(ctx: CanvasRenderingContext2D, random: () => number) {
  const centerX = 114 + random() * 60
  const centerY = 108 + random() * 76
  const angle = -1.24 + random() * 2.48
  const length = 133 + random() * 117
  const width = 0.7 + random() * 3.4
  const offsets = Array.from({ length: 17 }, (_, index) =>
    (random() - 0.5) * 3.5 + Math.sin(index / 4) * 3.3)
  ctx.save()
  ctx.translate(centerX, centerY)
  ctx.rotate(angle)

  const stroke = (offset: number, thickness: number, color: string) => {
    ctx.beginPath()
    offsets.forEach((y, index) => {
      const x = (index / (offsets.length - 1) - 0.5) * length
      if (index === 0) ctx.moveTo(x, y + offset)
      else ctx.lineTo(x, y + offset)
    })
    ctx.strokeStyle = color
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = thickness
    ctx.stroke()
  }
  stroke(1.1, width * 4.2, shade(29, 0.14))
  stroke(0, width * 2.1, shade(40, 0.27))
  stroke(-width * 0.94, width * 0.90, shade(235, 0.60))
  stroke(0, width * 0.76, shade(26, 0.70))
  stroke(width * 0.80, 0.65, shade(237, 0.35))

  for (let i = 0; i < length * 0.48; i++) {
    const x = (random() - 0.5) * length
    const segment = Math.min(offsets.length - 1, Math.round((x / length + 0.5) * (offsets.length - 1)))
    const y = offsets[segment] + (random() - 0.5) * (width * 5 + 8)
    ctx.fillStyle = shade(random() > 0.50 ? 224 : 30, random() * 0.48)
    const size = random() * 2 + 0.3
    ctx.fillRect(x, y, size * 1.7, size * 0.65)
  }
  ctx.restore()
}

function drawChipping(ctx: CanvasRenderingContext2D, random: () => number) {
  ctx.save()
  ctx.translate(SIZE / 2, SIZE / 2)
  ctx.rotate(-0.75 + random() * 1.5)
  const edgeX = -50 + random() * 58
  const boundary = Array.from({ length: 81 }, (_, i) => {
    const y = i * 5 - 200
    const damagedEdge = Math.exp(-(((y + 16) / (35 + random() * 26)) ** 2))
    const x = edgeX + (random() - 0.5) * (3 + damagedEdge * 27)
      + damagedEdge * (17 + 5 * Math.cos(y * 0.10))
    return { x, y }
  })
  ctx.beginPath()
  ctx.moveTo(-240, -210)
  boundary.forEach(({ x, y }) => ctx.lineTo(x, y))
  ctx.lineTo(-240, 210)
  ctx.closePath()
  const background = ctx.createLinearGradient(-200, 0, edgeX + 30, 0)
  background.addColorStop(0, shade(24, 0.98))
  background.addColorStop(0.65, shade(47, 0.93))
  background.addColorStop(1, shade(68, 0.94))
  ctx.fillStyle = background
  ctx.fill()

  ctx.beginPath()
  boundary.forEach(({ x, y }, index) => {
    if (!index) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  ctx.lineJoin = 'round'
  ctx.strokeStyle = shade(203, 0.50)
  ctx.lineWidth = 2.7
  ctx.stroke()
  ctx.strokeStyle = shade(25, 0.68)
  ctx.lineWidth = 0.75
  ctx.stroke()

  for (let i = 0; i < 30; i++) {
    const y = random() * 110 - 55
    const point = boundary[Math.round((y + 200) / 5)]
    const x = point.x + (random() - 0.48) * 41
    irregularParticle(ctx, random, x, y, 0.7 + random() * 3.5)
  }
  ctx.restore()
}

/** Deterministic synthetic optical-microscopy crops shared by both workbench views. */
function createCrop(id: number, item: Defect): HTMLCanvasElement {
  const { kind } = item
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) return canvas

  const random = randomFor(id)
  const variation = id % 5
  const tone = 110 + random() * 42
  const contrast = 0.64 + random() * 0.46
  const angle = (random() - 0.5) * 0.8 + (variation === 2 ? 0.80 : 0)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const pitchX = 20 + random() * 27
  const pitchY = 30 + random() * 26
  const phaseX = random() * pitchX
  const phaseY = random() * pitchY
  const grainPhase = random() * 7
  const stainX = 109 + random() * 71
  const stainY = 101 + random() * 86
  const stainWidth = 45 + random() * 43
  const stainHeight = 35 + random() * 43
  const stainTone = (random() > 0.7 ? 34 : -64) * (item.labeled ? 1 : 0.47)
  const data = ctx.createImageData(SIZE, SIZE)

  for (let y = 0; y < SIZE; y++) {
    const dy = y - SIZE / 2
    for (let x = 0; x < SIZE; x++) {
      const dx = x - SIZE / 2
      const u = dx * cos + dy * sin
      const v = -dx * sin + dy * cos
      const col = periodic(u + phaseX, pitchX)
      const row = periodic(v + phaseY, pitchY)
      let texture = 0

      // Repeated etched structures, interconnects and contact pads.
      if (variation === 0 || variation === 1) {
        if (col < 2.3 || row < 2.2) texture -= 44
        if (col > 2.3 && col < 3.7 || row > 2.2 && row < 3.3) texture += 37
        if (row > pitchY * 0.30 && row < pitchY * 0.39) texture -= 22
        if (col > pitchX * 0.25 && col < pitchX * 0.77
          && row > pitchY * 0.49 && row < pitchY * 0.84) {
          texture += 19 + 10 * Math.sin(col * 2.1)
        }
        if (variation === 1 && periodic(u + phaseX, pitchX / 3) < 0.9) texture -= 12
      } else if (variation === 2) {
        const line = periodic(u + phaseX, pitchX / 2.8)
        texture += line < 1.7 ? -38 : line < 3.4 ? 19 : 0
        if (row < 4) texture -= 18
        if (col > pitchX * 0.5 && row > pitchY * 0.40 && row < pitchY * 0.62) texture += 22
      } else if (variation === 3) {
        const line = periodic(v, pitchY * 1.4)
        texture += line < 1.5 ? -17 : line < 3 ? 14 : 0
        texture += 5 * Math.sin(u * 0.12 + Math.sin(v * 0.075) * 2)
      } else {
        const contact = Math.hypot(col - pitchX * 0.52, row - pitchY * 0.50)
        texture += contact < 3.3 ? -49 : contact < 4.7 ? 32 : contact < 6.4 ? -11 : 0
        if (col < 1.1 || row < 1.2) texture -= 23
        if (col > pitchX * 0.81 && col < pitchX * 0.90) texture += 12
      }

      const lowGrain = 5 * Math.sin(x * 0.12 + y * 0.091 + grainPhase)
        + 4 * Math.sin(y * 0.19 - x * 0.14 + grainPhase * 2)
        + 3.5 * Math.sin(y * 0.87 + x * 0.55)
      const sensorGrain = (random() + random() - 1) * 23
      const speckle = random() > 0.993 ? (random() - 0.45) * 91 : 0
      const lighting = 10 * Math.sin(x * 0.012 + y * 0.008 + grainPhase)
        - (dx * dx + dy * dy) * 0.00059
      let gray = tone + lighting + lowGrain + sensorGrain + speckle + texture * contrast

      if (kind === '污渍') {
        const sx = (x - stainX) / stainWidth
        const sy = (y - stainY) / stainHeight
        const distance = Math.sqrt(sx * sx + sy * sy)
        const edge = 0.85 + 0.13 * Math.sin(x * 0.105 - y * 0.05)
          + 0.12 * Math.sin(y * 0.14 + x * 0.13)
        const mask = Math.max(0, Math.min(1, (edge - distance) * 2.7))
        const textureInside = 0.81 + 0.16 * Math.sin(x * 0.39 + y * 0.16)
          + 0.13 * Math.sin(x * 0.08 - y * 0.19)
        gray += stainTone * mask * textureInside - texture * mask * 0.35
        gray += Math.max(0, 1 - Math.abs(edge - distance) * 13) * 9
      }
      const index = (y * SIZE + x) * 4
      data.data[index] = gray
      data.data[index + 1] = gray
      data.data[index + 2] = gray
      data.data[index + 3] = 255
    }
  }
  ctx.putImageData(data, 0, 0)

  ctx.save()
  ctx.globalAlpha = item.labeled ? 1 : 0.52
  if (kind === '划痕') {
    drawScratch(ctx, random)
  } else if (kind === '颗粒') {
    const centerX = 111 + random() * 67
    const centerY = 106 + random() * 73
    irregularParticle(ctx, random, centerX, centerY, 7 + random() * 15)
    for (let i = 0; i < 3 + id % 7; i++) {
      irregularParticle(ctx, random,
        centerX + (random() - 0.5) * 86,
        centerY + (random() - 0.5) * 73,
        1 + random() * 5,
      )
    }
  } else if (kind === '崩边') {
    drawChipping(ctx, random)
  }
  ctx.restore()

  // Fine image-sensor grain bridges the background and the defect detail.
  const finished = ctx.getImageData(0, 0, SIZE, SIZE)
  for (let i = 0; i < finished.data.length; i += 4) {
    const value = finished.data[i] + (random() - 0.5) * 13
    finished.data[i] = value
    finished.data[i + 1] = value
    finished.data[i + 2] = value
  }
  ctx.putImageData(finished, 0, 0)
  return canvas
}

export function DefectImage({ id, className }: { id: number; className?: string }) {
  const { defects, method } = useRun()
  const item = defects[id - 1]
  const key = `${method}-${id}`
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const target = ref.current
    const context = target?.getContext('2d')
    if (!target || !context) return

    const render = () => {
      let crop = images.get(key)
      if (!crop) {
        crop = createCrop(method === 'OM' ? id : id + 128, item)
        images.set(key, crop)
      }
      context.drawImage(crop, 0, 0)
    }

    if (images.has(key) || typeof IntersectionObserver === 'undefined') {
      render()
      return
    }

    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        render()
        observer.disconnect()
      }
    }, { rootMargin: '128px' })
    observer.observe(target)
    return () => observer.disconnect()
  }, [id, item, key, method])

  return (
    <canvas
      role="img"
      aria-label={`${sampleId(id)} ${item.kind}显微图像`}
      width={SIZE}
      height={SIZE}
      className={className}
      ref={ref}
      style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover', background: '#858585' }}
    />
  )
}

import './style.css'
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

const app = document.querySelector('#app')
const asset = (path) => new URL(`${import.meta.env.BASE_URL}${path}`, window.location.href).href
const previewState = new URLSearchParams(window.location.search).get('preview')
const isPreviewMode = Boolean(previewState)

if (isPreviewMode) {
  document.body.classList.add('preview-mode')
}

app.innerHTML = `
  <div class="scene">
    <canvas class="aurora" aria-hidden="true"></canvas>
    <canvas class="particle-stage" aria-label="Gesture driven particle artwork"></canvas>
    <div class="camera-card">
      <button id="cameraButton" class="camera-button" type="button">开启摄像头</button>
      <div class="camera-shell">
        <video id="cameraFeed" playsinline muted></video>
        <canvas id="overlayCanvas"></canvas>
        <div class="camera-glow" aria-hidden="true"></div>
      </div>
    </div>
  </div>
`

const stage = document.querySelector('.particle-stage')
const aurora = document.querySelector('.aurora')
const video = document.querySelector('#cameraFeed')
const overlayCanvas = document.querySelector('#overlayCanvas')
const cameraButton = document.querySelector('#cameraButton')

const stageCtx = stage.getContext('2d')
const auroraCtx = aurora.getContext('2d')
const overlayCtx = overlayCanvas.getContext('2d')
const textSampler = document.createElement('canvas')
const textCtx = textSampler.getContext('2d', { willReadFrequently: true })

const DPR = Math.min(window.devicePixelRatio || 1, 2)
const PARTICLE_COUNT = 12000
const particles = []
const loveHearts = []
let heartTrailPool = null
const loveFireworks = []

let lastTime = 0
let handLandmarker = null
let cameraStream = null
let lastVideoTime = -1
let activeShape = 'FLOAT'
let stableGesture = null
let pendingGesture = null
let pendingFrames = 0
let noHandFrames = 0
let viewport = { width: window.innerWidth, height: window.innerHeight }
let handDebug = ''
let loveBurstToken = 0
let shapeMorph = 0
let targetMorph = 0
let loveAuraPulse = 0
let loveTrailReady = false
let loveFireworksStarted = false
let loveFireworkCooldown = 0

const shapeCache = new Map()
const fingerHistory = []
const heartTrailSettings = {
  length: 500,
  duration: 2,
  velocity: 100,
  effect: -0.75,
  size: 30,
}

const palette = {
  float: {
    core: [255, 239, 246],
    glowA: [255, 133, 196],
    glowB: [214, 158, 255],
    line: [255, 179, 219],
  },
  number: {
    core: [255, 239, 246],
    glowA: [255, 133, 196],
    glowB: [214, 158, 255],
    line: [255, 179, 219],
  },
  love: {
    core: [255, 236, 246],
    glowA: [255, 98, 176],
    glowB: [255, 178, 220],
    line: [255, 160, 212],
  },
}

const gestureNames = {
  0: '手指闭合',
  1: '数字 1',
  2: '数字 2',
  3: '数字 3',
  4: '数字 4',
  5: 'LOVE',
}

class Particle {
  constructor(index) {
    this.index = index
    this.seed = Math.random() * Math.PI * 2
    this.cluster = index % 3
    this.reset(true)
  }

  reset(initial = false) {
    this.x = Math.random() * viewport.width
    this.y = Math.random() * viewport.height
    this.vx = (Math.random() - 0.5) * 0.45
    this.vy = (Math.random() - 0.5) * 0.45
    this.size = 0.4 + Math.random() * 1.45
    this.alpha = initial ? 0.2 + Math.random() * 0.4 : 0.55
    this.glow = 16
    this.renderSize = this.size
    this.depth = Math.random()
    this.galaxyOrbit = 60 + Math.random() * Math.min(viewport.width, viewport.height) * 0.48
    this.galaxyLayer = Math.random()
    this.galaxySpeed = 0.00018 + Math.random() * 0.00042
    this.galaxyTilt = (Math.random() - 0.5) * 0.9
    this.target = {
      x: this.x,
      y: this.y,
      cluster: this.cluster,
      emphasis: 0.6,
      edge: 0.5,
    }
    this.tint = { ...palette.float }
    this.mode = 'FLOAT'
  }

  setTarget(point, nextPalette) {
    if (!point) return
    this.target = point
    this.tint = nextPalette
  }

  update(time, mode, morph) {
    this.mode = mode
    const pulse = Math.sin(time * 0.0018 + this.seed) * 0.5 + 0.5
    const drift = 0.15 + this.depth * 0.12

    if (mode === 'FLOAT') {
      const angle = time * this.galaxySpeed + this.seed
      const centerX = viewport.width * 0.5 + Math.sin(time * 0.00022 + this.galaxyTilt) * viewport.width * 0.05
      const centerY = viewport.height * 0.52 + Math.cos(time * 0.00018 + this.galaxyTilt) * viewport.height * 0.04
      const orbit = this.galaxyOrbit * (0.65 + this.galaxyLayer * 0.9)
      const targetX = centerX + Math.cos(angle) * orbit
      const targetY = centerY + Math.sin(angle) * orbit * (0.26 + this.galaxyLayer * 0.46)
      const spinLift = Math.sin(angle * 2.4 + this.galaxyTilt) * (28 + this.galaxyLayer * 58)
      const dx = targetX - this.x
      const dy = targetY + spinLift * 0.08 - this.y

      this.vx += dx * 0.011 + (Math.random() - 0.5) * 0.018
      this.vy += dy * 0.011 + (Math.random() - 0.5) * 0.018
      this.vx *= 0.955
      this.vy *= 0.955
      this.x += this.vx + Math.cos(angle * 3.2) * drift * 0.38
      this.y += this.vy + Math.sin(angle * 2.7) * drift * 0.26

      const depthBoost = 0.65 + this.galaxyLayer * 0.85
      this.alpha += ((0.24 + this.galaxyLayer * 0.42) - this.alpha) * 0.08
      this.glow += (8 + depthBoost * 7 + pulse * 2.2 - this.glow) * 0.12
      this.renderSize += (this.size * (0.65 + this.galaxyLayer * 0.8) + pulse * 0.16 - this.renderSize) * 0.16
    } else {
      const angle = time * this.galaxySpeed + this.seed
      const centerX = viewport.width * 0.5 + Math.sin(time * 0.00022 + this.galaxyTilt) * viewport.width * 0.05
      const centerY = viewport.height * 0.52 + Math.cos(time * 0.00018 + this.galaxyTilt) * viewport.height * 0.04
      const orbit = this.galaxyOrbit * (0.65 + this.galaxyLayer * 0.9)
      const galaxyX = centerX + Math.cos(angle) * orbit
      const galaxyY = centerY + Math.sin(angle) * orbit * (0.26 + this.galaxyLayer * 0.46)
      const swirlLift = Math.sin(angle * 2.4 + this.galaxyTilt) * (28 + this.galaxyLayer * 58) * 0.08
      const spring = activeShape === 'LOVE' ? 0.078 : 0.086
      const damping = activeShape === 'LOVE' ? 0.75 : 0.72
      const blendedTargetX = galaxyX * (1 - morph) + this.target.x * morph
      const blendedTargetY = (galaxyY + swirlLift) * (1 - morph) + this.target.y * morph
      const dx = blendedTargetX - this.x
      const dy = blendedTargetY - this.y
      const swirl = this.target.cluster === 1 ? 1 : -1

      const magnet = 0.38 + morph * 0.72
      const swirlWeight = 1 - morph

      this.vx += dx * spring * magnet + Math.cos(time * 0.0017 + this.seed) * 0.05 * swirl * swirlWeight
      this.vy += dy * spring * magnet + Math.sin(time * 0.0015 + this.seed) * 0.04 * swirlWeight
      this.vx *= damping + (1 - morph) * 0.12
      this.vy *= damping + (1 - morph) * 0.12
      this.x += this.vx
      this.y += this.vy

      const targetAlpha =
        (0.24 + this.galaxyLayer * 0.42) * (1 - morph) +
        (0.28 + this.galaxyLayer * 0.42) * (1 - morph * 0.15) + (0.38 + this.target.emphasis * 0.2) * morph
      const targetGlow =
        (8 + (0.65 + this.galaxyLayer * 0.85) * 7 + pulse * 2.2) * (1 - morph) +
        (6.5 + (0.55 + this.galaxyLayer * 0.7) * 6 + this.target.emphasis * 1.4 + pulse * 1.2) * morph
      const targetSize =
        (this.size * (0.65 + this.galaxyLayer * 0.8) + pulse * 0.16) * (1 - morph) +
        (this.size * (0.88 + this.galaxyLayer * 0.4) + this.target.edge * 0.24 + pulse * 0.12) * morph

      this.alpha += (targetAlpha - this.alpha) * 0.12
      this.glow += (targetGlow - this.glow) * 0.14
      this.renderSize += (targetSize - this.renderSize) * 0.16
    }

    if (this.x < -50) this.x = viewport.width + 30
    if (this.x > viewport.width + 50) this.x = -30
    if (this.y < -50) this.y = viewport.height + 30
    if (this.y > viewport.height + 50) this.y = -30
  }

  draw(ctx) {
    const { core, glowA, glowB } = this.tint
    const spread = this.mode === 'FLOAT' ? this.glow : Math.max(2.2, this.glow * (0.22 + shapeMorph * 0.3))
    const coreSize = this.mode === 'FLOAT' ? this.renderSize : Math.max(0.32, this.renderSize * (0.48 + shapeMorph * 0.44))
    const gradient = ctx.createRadialGradient(this.x, this.y, 0, this.x, this.y, spread)
    gradient.addColorStop(0, `rgba(${core[0]}, ${core[1]}, ${core[2]}, ${0.92 * this.alpha})`)
    gradient.addColorStop(0.14, `rgba(${glowA[0]}, ${glowA[1]}, ${glowA[2]}, ${0.18 * this.alpha})`)
    gradient.addColorStop(0.46, `rgba(${glowB[0]}, ${glowB[1]}, ${glowB[2]}, ${0.05 * this.alpha})`)
    gradient.addColorStop(1, 'rgba(5, 8, 20, 0)')

    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.arc(this.x, this.y, this.glow, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = `rgba(${core[0]}, ${core[1]}, ${core[2]}, ${0.92 * this.alpha})`
    ctx.beginPath()
    ctx.arc(this.x, this.y, coreSize, 0, Math.PI * 2)
    ctx.fill()
  }
}

class FlyingHeart {
  constructor(token, targetPoint) {
    const edge = Math.floor(Math.random() * 4)
    this.token = token
    this.delay = Math.random() * 900
    this.progress = 0
    this.x = edge === 0 ? -80 : edge === 1 ? viewport.width + 80 : Math.random() * viewport.width
    this.y = edge === 2 ? -80 : edge === 3 ? viewport.height + 80 : Math.random() * viewport.height
    if (edge < 2) {
      this.y = Math.random() * viewport.height
    }
    this.targetX = targetPoint.x + (Math.random() - 0.5) * 120
    this.targetY = targetPoint.y + (Math.random() - 0.5) * 80
    this.vx = 0
    this.vy = 0
    this.alpha = 0
    this.size = 7 + Math.random() * 15
    this.rotation = (Math.random() - 0.5) * 0.8
    this.spin = (Math.random() - 0.5) * 0.015
    this.arrived = false
    this.done = false
  }

  update(delta) {
    if (this.done) return
    if (this.delay > 0) {
      this.delay -= delta
      return
    }

    const dt = Math.min(delta, 32)
    if (!this.arrived) {
      const dx = this.targetX - this.x
      const dy = this.targetY - this.y
      this.vx += dx * 0.0019
      this.vy += dy * 0.0019
      this.vx *= 0.93
      this.vy *= 0.93
      this.x += this.vx * (dt / 16)
      this.y += this.vy * (dt / 16)
      this.rotation += this.spin * dt
      this.alpha += (0.95 - this.alpha) * 0.14
      this.progress += dt

      if (Math.hypot(dx, dy) < 18 || this.progress > 1800) {
        this.arrived = true
      }
      return
    }

    this.y -= 0.18 * (dt / 16)
    this.rotation += this.spin * dt * 0.5
    this.alpha *= 0.965
    this.size *= 0.997
    if (this.alpha < 0.03 || this.size < 3.5) {
      this.done = true
    }
  }

  draw(ctx) {
    if (this.done || this.delay > 0) return
    ctx.save()
    ctx.translate(this.x, this.y)
    ctx.rotate(this.rotation)
    ctx.scale(this.size / 18, this.size / 18)

    const gradient = ctx.createRadialGradient(0, -2, 1, 0, 0, 18)
    gradient.addColorStop(0, `rgba(255, 239, 246, ${this.alpha})`)
    gradient.addColorStop(0.45, `rgba(255, 132, 196, ${this.alpha * 0.88})`)
    gradient.addColorStop(1, `rgba(255, 132, 196, 0)`)
    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.arc(0, 0, 18, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = `rgba(255, 148, 207, ${this.alpha})`
    ctx.beginPath()
    ctx.moveTo(0, 8)
    ctx.bezierCurveTo(12, -2, 18, -11, 18, -18)
    ctx.bezierCurveTo(18, -27, 12, -33, 4, -33)
    ctx.bezierCurveTo(-1, -33, -5, -29, -7, -25)
    ctx.bezierCurveTo(-9, -29, -13, -33, -18, -33)
    ctx.bezierCurveTo(-26, -33, -32, -27, -32, -18)
    ctx.bezierCurveTo(-32, -11, -26, -2, -14, 8)
    ctx.bezierCurveTo(-10, 11, -6, 15, -7, 18)
    ctx.bezierCurveTo(-4, 16, -2, 13, 0, 8)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
}

class HeartTrailParticle {
  constructor() {
    this.x = 0
    this.y = 0
    this.vx = 0
    this.vy = 0
    this.ax = 0
    this.ay = 0
    this.age = Infinity
    this.duration = 2
    this.active = false
  }

  spawn(x, y, dx, dy) {
    this.x = x
    this.y = y
    this.vx = dx
    this.vy = dy
    this.ax = dx * heartTrailSettings.effect
    this.ay = dy * heartTrailSettings.effect
    this.age = 0
    this.duration = heartTrailSettings.duration
    this.active = true
  }

  update(dt, enabled) {
    if (!enabled) {
      this.active = false
      this.age = Infinity
      return
    }

    if (!this.active) return
    this.x += this.vx * dt
    this.y += this.vy * dt
    this.vx += this.ax * dt
    this.vy += this.ay * dt
    this.age += dt
    if (this.age >= this.duration) {
      this.active = false
    }
  }

  draw(ctx, heartImage) {
    if (!this.active) return
    const ease = (t) => {
      const p = t - 1
      return p * p * p + 1
    }
    const life = this.age / this.duration
    const size = heartImage.width * ease(life)
    ctx.globalAlpha = 1 - life
    ctx.drawImage(heartImage, this.x - size / 2, this.y - size / 2, size, size)
    ctx.globalAlpha = 1
  }
}

class HeartTrailPool {
  constructor(length) {
    this.particles = Array.from({ length }, () => new HeartTrailParticle())
    this.firstActive = 0
    this.firstFree = 0
  }

  add(x, y, dx, dy) {
    this.particles[this.firstFree].spawn(x, y, dx, dy)
    this.firstFree += 1

    if (this.firstFree === this.particles.length) this.firstFree = 0
    if (this.firstActive === this.firstFree) this.firstActive += 1
    if (this.firstActive === this.particles.length) this.firstActive = 0
  }

  update(dt, enabled) {
    if (!enabled) {
      this.firstActive = 0
      this.firstFree = 0
      this.particles.forEach((particle) => {
        particle.active = false
        particle.age = Infinity
      })
      return
    }

    let i
    if (this.firstActive < this.firstFree) {
      for (i = this.firstActive; i < this.firstFree; i += 1) {
        this.particles[i].update(dt, enabled)
      }
    }
    if (this.firstFree < this.firstActive) {
      for (i = this.firstActive; i < this.particles.length; i += 1) {
        this.particles[i].update(dt, enabled)
      }
      for (i = 0; i < this.firstFree; i += 1) {
        this.particles[i].update(dt, enabled)
      }
    }

    while (
      this.particles[this.firstActive] &&
      !this.particles[this.firstActive].active &&
      this.firstActive !== this.firstFree
    ) {
      this.firstActive += 1
      if (this.firstActive === this.particles.length) this.firstActive = 0
    }
  }

  draw(ctx, heartImage) {
    let i
    if (this.firstActive < this.firstFree) {
      for (i = this.firstActive; i < this.firstFree; i += 1) {
        this.particles[i].draw(ctx, heartImage)
      }
    }
    if (this.firstFree < this.firstActive) {
      for (i = this.firstActive; i < this.particles.length; i += 1) {
        this.particles[i].draw(ctx, heartImage)
      }
      for (i = 0; i < this.firstFree; i += 1) {
        this.particles[i].draw(ctx, heartImage)
      }
    }
  }
}

class LoveFireworkParticle {
  constructor(x, y, angle, speed, color) {
    this.x = x
    this.y = y
    this.vx = Math.cos(angle) * speed
    this.vy = Math.sin(angle) * speed
    this.ax = Math.cos(angle) * speed * -0.02
    this.ay = Math.sin(angle) * speed * -0.02 + 0.04
    this.age = 0
    this.duration = 1.8 + Math.random() * 0.6
    this.size = 5 + Math.random() * 7
    this.rotation = (Math.random() - 0.5) * 0.9
    this.spin = (Math.random() - 0.5) * 0.06
    this.color = color
    this.done = false
  }

  update(dt) {
    if (this.done) return
    this.x += this.vx * dt * 60
    this.y += this.vy * dt * 60
    this.vx += this.ax * dt * 60
    this.vy += this.ay * dt * 60
    this.rotation += this.spin
    this.age += dt
    if (this.age >= this.duration) {
      this.done = true
    }
  }

  draw(ctx) {
    if (this.done) return
    const life = this.age / this.duration
    const alpha = 1 - life

    ctx.save()
    ctx.translate(this.x, this.y)
    ctx.rotate(this.rotation)
    ctx.scale(this.size / 18, this.size / 18)

    const gradient = ctx.createRadialGradient(0, -2, 1, 0, 0, 18)
    gradient.addColorStop(0, `rgba(255, 244, 248, ${alpha})`)
    gradient.addColorStop(0.45, `${this.color.replace('ALPHA', (alpha * 0.9).toFixed(3))}`)
    gradient.addColorStop(1, `${this.color.replace('ALPHA', '0')}`)
    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.arc(0, 0, 18, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = `${this.color.replace('ALPHA', alpha.toFixed(3))}`
    ctx.beginPath()
    ctx.moveTo(0, 8)
    ctx.bezierCurveTo(12, -2, 18, -11, 18, -18)
    ctx.bezierCurveTo(18, -27, 12, -33, 4, -33)
    ctx.bezierCurveTo(-1, -33, -5, -29, -7, -25)
    ctx.bezierCurveTo(-9, -29, -13, -33, -18, -33)
    ctx.bezierCurveTo(-26, -33, -32, -27, -32, -18)
    ctx.bezierCurveTo(-32, -11, -26, -2, -14, 8)
    ctx.bezierCurveTo(-10, 11, -6, 15, -7, 18)
    ctx.bezierCurveTo(-4, 16, -2, 13, 0, 8)
    ctx.closePath()
    ctx.fill()
    ctx.restore()
  }
}

function getPaletteForShape(shape) {
  if (shape === 'LOVE') return palette.love
  if (shape === 'FLOAT') return palette.float
  return palette.number
}

function resize() {
  viewport = { width: window.innerWidth, height: window.innerHeight }

  for (const canvas of [stage, aurora]) {
    canvas.width = viewport.width * DPR
    canvas.height = viewport.height * DPR
    canvas.style.width = `${viewport.width}px`
    canvas.style.height = `${viewport.height}px`
  }

  stageCtx.setTransform(DPR, 0, 0, DPR, 0, 0)
  auroraCtx.setTransform(DPR, 0, 0, DPR, 0, 0)
  shapeCache.clear()
  setupHeartTrailPool()
  updateShape(activeShape)
}

function setupParticles() {
  particles.length = 0
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    particles.push(new Particle(index))
  }
}

function scatterParticles() {
  const centerX = viewport.width * 0.5
  const centerY = viewport.height * 0.52

  particles.forEach((particle, index) => {
    const angle = Math.atan2(particle.y - centerY, particle.x - centerX) + (Math.random() - 0.5) * 1.25
    const speed = 4.4 + (index % 11) * 0.48 + Math.random() * 2.6
    particle.vx = Math.cos(angle) * speed
    particle.vy = Math.sin(angle) * speed
    particle.glow = 3.5 + Math.random() * 4
    particle.renderSize = particle.size * 0.72 + Math.random() * 0.12
    particle.alpha = 0.5 + Math.random() * 0.2
  })
}

function spawnLoveHearts(points) {
  loveBurstToken += 1
  loveHearts.length = 0
  loveTrailReady = false
  loveFireworksStarted = false
  loveFireworks.length = 0
  const heartTargets = createHeartTargets()

  const count = Math.min(340, Math.max(190, Math.floor(points.length / 70)))
  for (let index = 0; index < count; index += 1) {
    const point =
      index < heartTargets.length
        ? heartTargets[index % heartTargets.length]
        : points[(index * 37) % points.length]
    const heart = new FlyingHeart(loveBurstToken, point)
    heart.delay += Math.floor(index / 48) * 220
    if (index < heartTargets.length) {
      heart.size *= 0.82
    }
    loveHearts.push(heart)
  }
}

function createHeartTargets() {
  const targets = []
  const centerX = viewport.width * 0.5
  const centerY = viewport.height * 0.48
  const scale = Math.min(viewport.width, viewport.height) * 0.18

  for (let step = 0; step < 220; step += 1) {
    const t = (Math.PI * 2 * step) / 220
    const x = 16 * Math.sin(t) ** 3
    const y =
      13 * Math.cos(t) -
      5 * Math.cos(2 * t) -
      2 * Math.cos(3 * t) -
      Math.cos(4 * t)

    targets.push({
      x: centerX + x * scale * 0.1,
      y: centerY - y * scale * 0.1 + viewport.height * 0.16,
    })
  }

  return targets
}

function pointOnBigHeart(t) {
  const scale = 0.72
  return {
    x: 160 * Math.sin(t) ** 3 * scale,
    y:
      (130 * Math.cos(t) -
        50 * Math.cos(2 * t) -
        20 * Math.cos(3 * t) -
        10 * Math.cos(4 * t) +
        25) *
      scale,
  }
}

function createHeartImage() {
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  canvas.width = heartTrailSettings.size
  canvas.height = heartTrailSettings.size

  const to = (t) => {
    const point = pointOnBigHeart(t)
    return {
      x: canvas.width / 2 + (point.x * canvas.width) / 350,
      y: canvas.height / 2 - (point.y * canvas.height) / 350,
    }
  }

  context.beginPath()
  let t = -Math.PI
  let point = to(t)
  context.moveTo(point.x, point.y)
  while (t < Math.PI) {
    t += 0.01
    point = to(t)
    context.lineTo(point.x, point.y)
  }
  context.closePath()
  context.fillStyle = '#ea80b0'
  context.fill()

  const image = new Image()
  image.src = canvas.toDataURL()
  return image
}

const heartSprite = createHeartImage()

function setupHeartTrailPool() {
  heartTrailPool = new HeartTrailPool(heartTrailSettings.length)
}

function emitHeartTrail(deltaSeconds) {
  if (!heartTrailPool || activeShape !== 'LOVE' || !loveTrailReady) return

  const particleRate = heartTrailSettings.length / heartTrailSettings.duration
  const amount = particleRate * deltaSeconds
  for (let index = 0; index < amount; index += 1) {
    const pos = pointOnBigHeart(Math.PI - 2 * Math.PI * Math.random())
    const len = Math.hypot(pos.x, pos.y) || 1
    const dir = {
      x: (pos.x / len) * heartTrailSettings.velocity,
      y: (-pos.y / len) * heartTrailSettings.velocity,
    }
    heartTrailPool.add(
      viewport.width / 2 + pos.x,
      viewport.height * 0.74 - pos.y,
      dir.x,
      dir.y,
    )
  }
}

function launchLoveFireworks() {
  const burst = {
    x: viewport.width * (0.2 + Math.random() * 0.6),
    y: viewport.height * (0.12 + Math.random() * 0.36),
  }
  const colors = [
    'rgba(255, 126, 196, ALPHA)',
    'rgba(255, 179, 220, ALPHA)',
    'rgba(236, 160, 255, ALPHA)',
  ]

  for (let index = 0; index < 28; index += 1) {
    const angle = (Math.PI * 2 * index) / 28 + Math.random() * 0.18
    const speed = 0.8 + Math.random() * 1.6
    loveFireworks.push(
      new LoveFireworkParticle(
        burst.x + (Math.random() - 0.5) * 12,
        burst.y + (Math.random() - 0.5) * 12,
        angle,
        speed,
        colors[index % colors.length],
      ),
    )
  }
}

function drawAurora(time) {
  auroraCtx.clearRect(0, 0, viewport.width, viewport.height)

  auroraCtx.fillStyle = '#000000'
  auroraCtx.fillRect(0, 0, viewport.width, viewport.height)

  const spots = [
    { x: viewport.width * 0.18, y: viewport.height * 0.22, radius: 320, color: 'rgba(255, 125, 190, 0.12)' },
    { x: viewport.width * 0.78, y: viewport.height * 0.26, radius: 360, color: 'rgba(231, 151, 255, 0.1)' },
    { x: viewport.width * 0.52, y: viewport.height * 0.68, radius: 420, color: 'rgba(255, 214, 233, 0.07)' },
  ]

  spots.forEach((spot, index) => {
    const driftX = Math.sin(time * 0.00026 + index) * 58
    const driftY = Math.cos(time * 0.00022 + index * 1.7) * 42
    const gradient = auroraCtx.createRadialGradient(
      spot.x + driftX,
      spot.y + driftY,
      0,
      spot.x + driftX,
      spot.y + driftY,
      spot.radius,
    )
    gradient.addColorStop(0, spot.color)
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)')
    auroraCtx.fillStyle = gradient
    auroraCtx.beginPath()
    auroraCtx.arc(spot.x + driftX, spot.y + driftY, spot.radius, 0, Math.PI * 2)
    auroraCtx.fill()
  })
}

function buildGlyphs() {
  return {
    '1': {
      fontWeight: 900,
      fontSize: 0.76,
      letterSpacing: 0,
      lineWidth: 0.12,
      strokeBoost: 1.5,
      yOffset: 0.02,
      text: '1',
    },
    '2': {
      fontWeight: 900,
      fontSize: 0.74,
      letterSpacing: 0,
      lineWidth: 0.1,
      strokeBoost: 1.35,
      yOffset: 0.02,
      text: '2',
    },
    '3': {
      fontWeight: 900,
      fontSize: 0.74,
      letterSpacing: 0,
      lineWidth: 0.1,
      strokeBoost: 1.35,
      yOffset: 0.02,
      text: '3',
    },
    '4': {
      fontWeight: 900,
      fontSize: 0.73,
      letterSpacing: 0,
      lineWidth: 0.1,
      strokeBoost: 1.35,
      yOffset: 0.02,
      text: '4',
    },
    LOVE: {
      fontWeight: 800,
      fontSize: 0.44,
      letterSpacing: 0.08,
      lineWidth: 0.06,
      strokeBoost: 1.22,
      yOffset: 0,
      text: 'LOVE',
      italic: true,
    },
  }
}

const glyphs = buildGlyphs()

function sampleShapePoints(label) {
  const cacheKey = `${label}:${viewport.width}:${viewport.height}`
  if (shapeCache.has(cacheKey)) {
    return shapeCache.get(cacheKey)
  }

  const glyph = glyphs[label]
  const isLove = label === 'LOVE'
  const width = Math.max(1260, Math.floor(viewport.width * (isLove ? 0.96 : 0.8)))
  const height = Math.max(520, Math.floor(viewport.height * (isLove ? 0.5 : 0.82)))
  const density = viewport.width < 768 ? 2 : 1

  textSampler.width = width
  textSampler.height = height
  textCtx.clearRect(0, 0, width, height)
  textCtx.fillStyle = '#000'
  textCtx.strokeStyle = '#000'
  textCtx.textAlign = 'center'
  textCtx.textBaseline = 'middle'
  textCtx.lineJoin = 'round'
  textCtx.lineCap = 'round'

  const italic = glyph.italic ? 'italic ' : ''
  const fontSize = height * glyph.fontSize
  const letterSpacing = fontSize * glyph.letterSpacing
  textCtx.font = `${italic}${glyph.fontWeight} ${fontSize}px "Didot", "Baskerville", "Times New Roman", "PingFang SC", serif`
  textCtx.lineWidth = Math.max(14, fontSize * glyph.lineWidth)

  if (isLove) {
    const letters = glyph.text.split('')
    const totalLetterWidth = letters.reduce(
      (sum, char) => sum + textCtx.measureText(char).width,
      0,
    )
    const totalSpacing = letterSpacing * (letters.length - 1)
    let cursor = width / 2 - (totalLetterWidth + totalSpacing) / 2
    const baseline = height * (0.54 + glyph.yOffset)
    letters.forEach((char, index) => {
      const metrics = textCtx.measureText(char)
      const centerX = cursor + metrics.width / 2
      textCtx.strokeText(char, centerX, baseline)
      textCtx.fillText(char, centerX, baseline)
      cursor += metrics.width + (index < letters.length - 1 ? letterSpacing : 0)
    })
  } else {
    const baseline = height * (0.54 + glyph.yOffset)
    textCtx.strokeText(glyph.text, width / 2, baseline)
    textCtx.fillText(glyph.text, width / 2, baseline)
  }

  const image = textCtx.getImageData(0, 0, width, height)
  const points = []
  const offsetX = (viewport.width - width) / 2
  const offsetY = viewport.height * (isLove ? 0.1 : 0.04)

  for (let y = 0; y < height; y += density) {
    for (let x = 0; x < width; x += density) {
      const alpha = image.data[(y * width + x) * 4 + 3]
      if (alpha > 70) {
        const left = Math.max(0, x - 2)
        const right = Math.min(width - 1, x + 2)
        const top = Math.max(0, y - 2)
        const bottom = Math.min(height - 1, y + 2)
        const neighborAlpha =
          image.data[(y * width + left) * 4 + 3] +
          image.data[(y * width + right) * 4 + 3] +
          image.data[(top * width + x) * 4 + 3] +
          image.data[(bottom * width + x) * 4 + 3]

        const edge = Math.max(0.2, 1 - neighborAlpha / (255 * 4))
        const emphasis = alpha / 255
        points.push({
          x: offsetX + x,
          y: offsetY + y,
          cluster: x < width * 0.33 ? 0 : x > width * 0.66 ? 2 : 1,
          emphasis,
          edge,
        })
      }
    }
  }

  points.sort((a, b) => {
    const hashA = Math.sin((a.x * 12.9898 + a.y * 78.233 + (isLove ? 54.1 : 12.7)) * 0.003) * 43758.5453
    const hashB = Math.sin((b.x * 12.9898 + b.y * 78.233 + (isLove ? 54.1 : 12.7)) * 0.003) * 43758.5453
    return (hashA - Math.floor(hashA)) - (hashB - Math.floor(hashB))
  })

  shapeCache.set(cacheKey, points)
  return points
}

function getFloatTarget(index, particle) {
  const ring = 180 + (index % 18) * 16
  return {
    x: viewport.width * 0.5 + Math.cos(index * 0.11 + particle.seed) * ring,
    y: viewport.height * 0.56 + Math.sin(index * 0.13 + particle.seed) * (95 + (index % 9) * 10),
    cluster: particle.cluster,
    emphasis: 0.42,
    edge: 0.4,
  }
}

function updateShape(nextShape) {
  const previousShape = activeShape
  activeShape = nextShape
  targetMorph = nextShape === 'FLOAT' ? 0 : 1
  const points = nextShape === 'FLOAT' ? [] : sampleShapePoints(nextShape)
  const nextPalette = getPaletteForShape(nextShape)

  if (nextShape === 'FLOAT' && previousShape !== 'FLOAT') {
    scatterParticles()
  }
  if (nextShape === 'LOVE' && previousShape !== 'LOVE' && points.length) {
    spawnLoveHearts(points)
  }
  if (nextShape !== 'LOVE' && previousShape === 'LOVE') {
    loveHearts.length = 0
    loveTrailReady = false
    loveFireworksStarted = false
    loveFireworkCooldown = 0
    loveFireworks.length = 0
  }

  particles.forEach((particle, index) => {
    if (!points.length) {
      particle.setTarget(getFloatTarget(index, particle), nextPalette)
      return
    }

    const point = points[(index * 7) % points.length]
    const layerShift = particle.cluster === 0 ? -8.8 : particle.cluster === 2 ? 8.8 : 0

    particle.setTarget(
      {
        x: point.x + layerShift,
        y: point.y + Math.sin(index * 0.08 + particle.seed) * point.edge * 1.8,
        cluster: point.cluster,
        emphasis: point.emphasis,
        edge: point.edge,
      },
      nextPalette,
    )
  })
}

function drawParticleLinks() {
  const nextPalette = getPaletteForShape(activeShape)
  const [lr, lg, lb] = nextPalette.line
  const maxDistance = activeShape === 'FLOAT' ? 66 : activeShape === 'LOVE' ? 22 + shapeMorph * 10 : 18 + shapeMorph * 8

  stageCtx.save()
  for (let index = 0; index < particles.length; index += 10) {
    const source = particles[index]
    for (let compare = index + 1; compare < particles.length; compare += activeShape === 'FLOAT' ? 24 : 18) {
      const target = particles[compare]
      const dx = source.x - target.x
      const dy = source.y - target.y
      const distance = Math.hypot(dx, dy)

      if (distance < maxDistance) {
        const opacityBase = activeShape === 'FLOAT' ? 0.028 : activeShape === 'LOVE' ? 0.03 + shapeMorph * 0.028 : 0.024 + shapeMorph * 0.022
        const opacity = (1 - distance / maxDistance) * opacityBase
        stageCtx.strokeStyle = `rgba(${lr}, ${lg}, ${lb}, ${opacity})`
        stageCtx.lineWidth = activeShape === 'FLOAT' ? 0.8 : 0.58 + shapeMorph * 0.28
        stageCtx.beginPath()
        stageCtx.moveTo(source.x, source.y)
        stageCtx.lineTo(target.x, target.y)
        stageCtx.stroke()
      }
    }
  }
  stageCtx.restore()
}

function animate(time) {
  if (!isPreviewMode) {
    requestAnimationFrame(animate)
  }
  const delta = time - lastTime
  lastTime = time
  shapeMorph += (targetMorph - shapeMorph) * (activeShape === 'FLOAT' ? 0.055 : 0.085)
  loveAuraPulse += (activeShape === 'LOVE' ? 1 : 0 - loveAuraPulse) * 0.06

  drawAurora(time)
  stageCtx.clearRect(0, 0, viewport.width, viewport.height)
  stageCtx.fillStyle = activeShape === 'LOVE' ? `rgba(18, 4, 14, ${0.08 + loveAuraPulse * 0.08})` : 'rgba(8, 3, 8, 0.08)'
  stageCtx.fillRect(0, 0, viewport.width, viewport.height)

  particles.forEach((particle) => particle.update(time, activeShape, shapeMorph))
  loveHearts.forEach((heart) => heart.update(delta || 16))

  if (activeShape === 'LOVE' && !loveTrailReady && loveHearts.length) {
    const readyCount = loveHearts.filter((heart) => heart.arrived && !heart.done).length
    if (readyCount / loveHearts.length > 0.68) {
      loveTrailReady = true
    }
  }

  if (activeShape === 'LOVE' && loveTrailReady && !loveFireworksStarted) {
    const remainingFlyingHearts = loveHearts.filter((heart) => !heart.done).length
    if (remainingFlyingHearts <= Math.max(6, Math.floor(loveHearts.length * 0.1))) {
      loveFireworksStarted = true
      loveFireworkCooldown = 0
      launchLoveFireworks()
    }
  }

  if (activeShape === 'LOVE' && loveFireworksStarted) {
    loveFireworkCooldown -= delta || 16
    if (loveFireworkCooldown <= 0) {
      launchLoveFireworks()
      loveFireworkCooldown = 360 + Math.random() * 520
    }
  }

  emitHeartTrail((delta || 16) / 1000)
  heartTrailPool?.update((delta || 16) / 1000, activeShape === 'LOVE')
  loveFireworks.forEach((particle) => particle.update((delta || 16) / 1000))
  for (let index = loveHearts.length - 1; index >= 0; index -= 1) {
    if (loveHearts[index].done) {
      loveHearts.splice(index, 1)
    }
  }
  for (let index = loveFireworks.length - 1; index >= 0; index -= 1) {
    if (loveFireworks[index].done) {
      loveFireworks.splice(index, 1)
    }
  }

  drawParticleLinks()
  particles.forEach((particle) => particle.draw(stageCtx))
  heartTrailPool?.draw(stageCtx, heartSprite)
  loveHearts.forEach((heart) => heart.draw(stageCtx))
  loveFireworks.forEach((particle) => particle.draw(stageCtx))

  if (delta > 1000) lastTime = time
}

function updateGestureUI() {}

function pushFingerSnapshot(fingers) {
  fingerHistory.push(fingers)
  if (fingerHistory.length > 10) {
    fingerHistory.shift()
  }
}

function getSmoothedFingers() {
  if (!fingerHistory.length) return null

  const names = ['thumb', 'index', 'middle', 'ring', 'pinky']
  const result = {}

  names.forEach((name) => {
    let openCount = 0
    fingerHistory.forEach((entry) => {
      if (entry[name]) openCount += 1
    })
    result[name] = openCount >= Math.ceil(fingerHistory.length * 0.5)
  })

  return result
}

function resolveGestureFromFingers(fingers) {
  if (!fingers) return null

  const pattern = [
    fingers.thumb,
    fingers.index,
    fingers.middle,
    fingers.ring,
    fingers.pinky,
  ]

  if (!pattern[0] && pattern[1] && !pattern[2] && !pattern[3] && !pattern[4]) return 1
  if (!pattern[0] && pattern[1] && pattern[2] && !pattern[3] && !pattern[4]) return 2
  if (!pattern[0] && pattern[1] && pattern[2] && pattern[3] && !pattern[4]) return 3
  if (!pattern[0] && pattern[1] && pattern[2] && pattern[3] && pattern[4]) return 4
  if (pattern[0] && pattern[1] && pattern[2] && pattern[3] && pattern[4]) return 5
  if (!pattern[0] && !pattern[1] && !pattern[2] && !pattern[3] && !pattern[4]) return 0
  return null
}

function mapGestureToShape(gesture) {
  if (gesture >= 1 && gesture <= 4) return `${gesture}`
  if (gesture === 5) return 'LOVE'
  return 'FLOAT'
}

function applyStableGesture(gesture) {
  stableGesture = gesture
  updateShape(mapGestureToShape(gesture))
}

function triggerGestureFromInput(gesture) {
  pendingGesture = null
  pendingFrames = 0
  noHandFrames = 0
  fingerHistory.length = 0
  applyStableGesture(gesture)
}

function handleKeyboardGesture(event) {
  if (event.repeat) return
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return

  const key = event.key
  if (['1', '2', '3', '4', '5'].includes(key)) {
    triggerGestureFromInput(Number(key))
    return
  }

  if (key === 'Escape') {
    triggerGestureFromInput(null)
  }
}

function applyPreviewState(state) {
  if (state === 'idle') {
    applyStableGesture(null)
  }
  if (state === '2') {
    applyStableGesture(2)
  }
  if (state === '5') {
    applyStableGesture(5)
  }
}

function stabilizeGesture(nextGesture) {
  if (nextGesture === null) {
    pendingGesture = null
    pendingFrames = 0
    noHandFrames += 1
    fingerHistory.length = 0
    if (noHandFrames >= 2) {
      applyStableGesture(null)
    }
    return
  }

  if (nextGesture === stableGesture) {
    pendingGesture = nextGesture
    pendingFrames = 0
    noHandFrames = 0
    return
  }

  if (nextGesture === pendingGesture) {
    pendingFrames += 1
  } else {
    pendingGesture = nextGesture
    pendingFrames = 1
  }

  if (pendingFrames >= 5) {
    applyStableGesture(nextGesture)
    pendingGesture = null
    pendingFrames = 0
  }
}

function distance(a, b) {
  return Math.hypot(
    a.x - b.x,
    a.y - b.y,
    (a.z ?? 0) - (b.z ?? 0),
  )
}

function isExtendedFinger(hand, tip, pip, mcp, wrist, minStraight = 0.73) {
  const dip = hand[hand.indexOf(tip) - 1]
  const segment = distance(mcp, pip) + distance(pip, dip) + distance(dip, tip)
  const direct = distance(tip, mcp)
  const straightness = direct / Math.max(segment, 0.0001)
  const pipAngle = angle(mcp, pip, dip)
  const dipAngle = angle(pip, dip, tip)
  const tipToWrist = distance(tip, wrist)
  const mcpToWrist = distance(mcp, wrist)
  return (
    straightness > minStraight &&
    pipAngle > 158 &&
    dipAngle > 150 &&
    tipToWrist > mcpToWrist * 1.15
  )
}

function angle(a, b, c) {
  const abx = a.x - b.x
  const aby = a.y - b.y
  const abz = (a.z ?? 0) - (b.z ?? 0)
  const cbx = c.x - b.x
  const cby = c.y - b.y
  const cbz = (c.z ?? 0) - (b.z ?? 0)
  const dot = abx * cbx + aby * cby + abz * cbz
  const mag = Math.hypot(abx, aby, abz) * Math.hypot(cbx, cby, cbz)
  if (!mag) return 0
  const cosine = Math.min(1, Math.max(-1, dot / mag))
  return (Math.acos(cosine) * 180) / Math.PI
}

function averagePoint(points) {
  const total = points.reduce(
    (acc, point) => {
      acc.x += point.x
      acc.y += point.y
      acc.z += point.z ?? 0
      return acc
    },
    { x: 0, y: 0, z: 0 },
  )

  return {
    x: total.x / points.length,
    y: total.y / points.length,
    z: total.z / points.length,
  }
}

function isThumbOpen(hand) {
  const wrist = hand[0]
  const thumbCmc = hand[1]
  const thumbMcp = hand[2]
  const thumbIp = hand[3]
  const thumbTip = hand[4]
  const indexMcp = hand[5]
  const pinkyMcp = hand[17]
  const palmWidth = Math.max(distance(indexMcp, pinkyMcp), 0.0001)
  const palmCenter = averagePoint([wrist, indexMcp, hand[9], pinkyMcp])

  const mcpAngle = angle(thumbCmc, thumbMcp, thumbIp)
  const ipAngle = angle(thumbMcp, thumbIp, thumbTip)
  const fanAngle = angle(indexMcp, thumbMcp, thumbTip)
  const chain = distance(thumbCmc, thumbMcp) + distance(thumbMcp, thumbIp) + distance(thumbIp, thumbTip)
  const span = distance(thumbCmc, thumbTip)
  const straightness = span / Math.max(chain, 0.0001)
  const thumbReach = distance(thumbTip, palmCenter) / palmWidth
  const thumbGap = distance(thumbTip, indexMcp) / palmWidth
  const thumbToIndexTip = distance(thumbTip, hand[8]) / palmWidth
  const thumbToWrist = distance(thumbTip, wrist) / palmWidth

  const strongOpen =
    straightness > 0.72 &&
    thumbReach > 1.15 &&
    thumbGap > 0.46 &&
    thumbToIndexTip > 0.8 &&
    thumbToWrist > 0.95 &&
    (mcpAngle > 142 || ipAngle > 150 || fanAngle > 18)

  const softOpen =
    straightness > 0.64 &&
    thumbReach > 0.98 &&
    thumbGap > 0.38 &&
    thumbToIndexTip > 0.68 &&
    thumbToWrist > 0.82 &&
    (mcpAngle > 132 || ipAngle > 142 || fanAngle > 12)

  return {
    strongOpen,
    softOpen,
    straightness,
    thumbReach,
    thumbGap,
    thumbToIndexTip,
    thumbToWrist,
    fanAngle,
  }
}

function analyzeHandState(landmarks, handedness) {
  if (!landmarks?.length) return null

  const hand = landmarks[0]
  const label = handedness?.[0]?.[0]?.categoryName ?? 'Right'
  const wrist = hand[0]

  const indexOpen = isExtendedFinger(hand, hand[8], hand[6], hand[5], wrist, 0.74)
  const middleOpen = isExtendedFinger(hand, hand[12], hand[10], hand[9], wrist, 0.75)
  const ringOpen = isExtendedFinger(hand, hand[16], hand[14], hand[13], wrist, 0.75)
  const pinkyOpen = isExtendedFinger(hand, hand[20], hand[18], hand[17], wrist, 0.73)
  const thumbMetrics = isThumbOpen(hand)
  const longOpenCount = [indexOpen, middleOpen, ringOpen, pinkyOpen].filter(Boolean).length
  const thumbOpen =
    thumbMetrics.strongOpen ||
    (longOpenCount >= 4 &&
      (thumbMetrics.softOpen ||
        (thumbMetrics.thumbGap > 0.34 &&
          thumbMetrics.thumbToIndexTip > 0.62 &&
          thumbMetrics.thumbReach > 0.2)))

  const rawFingers = {
    thumb: thumbOpen,
    index: indexOpen,
    middle: middleOpen,
    ring: ringOpen,
    pinky: pinkyOpen,
  }

  pushFingerSnapshot(rawFingers)
  const smoothedFingers = getSmoothedFingers() ?? rawFingers
  const count = resolveGestureFromFingers(smoothedFingers)

  handDebug =
    `${label} T:${smoothedFingers.thumb ? 1 : 0} I:${smoothedFingers.index ? 1 : 0} M:${smoothedFingers.middle ? 1 : 0} R:${smoothedFingers.ring ? 1 : 0} P:${smoothedFingers.pinky ? 1 : 0}` +
    ` ST:${thumbMetrics.straightness.toFixed(2)} RG:${thumbMetrics.thumbReach.toFixed(2)}`

  return {
    count,
    fingers: smoothedFingers,
  }
}

function drawHandOverlay(landmarks, handState) {
  if (!video.videoWidth || !video.videoHeight) return

  overlayCanvas.width = video.videoWidth
  overlayCanvas.height = video.videoHeight
  overlayCtx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height)

  if (!landmarks?.length) return

  const points = landmarks[0]
  const connections = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
  ]

  overlayCtx.lineWidth = 3
  overlayCtx.strokeStyle = activeShape === 'LOVE' ? 'rgba(255, 156, 217, 0.76)' : 'rgba(137, 252, 255, 0.72)'
  connections.forEach(([from, to]) => {
    overlayCtx.beginPath()
    overlayCtx.moveTo(points[from].x * overlayCanvas.width, points[from].y * overlayCanvas.height)
    overlayCtx.lineTo(points[to].x * overlayCanvas.width, points[to].y * overlayCanvas.height)
    overlayCtx.stroke()
  })

  const openTipMap = new Map([
    [4, handState?.fingers.thumb],
    [8, handState?.fingers.index],
    [12, handState?.fingers.middle],
    [16, handState?.fingers.ring],
    [20, handState?.fingers.pinky],
  ])

  points.forEach((point, index) => {
    const isOpenTip = openTipMap.get(index)
    overlayCtx.fillStyle = isOpenTip
      ? activeShape === 'LOVE'
        ? 'rgba(255, 156, 217, 0.96)'
        : 'rgba(137, 252, 255, 0.94)'
      : 'rgba(255, 255, 255, 0.88)'
    overlayCtx.beginPath()
    overlayCtx.arc(point.x * overlayCanvas.width, point.y * overlayCanvas.height, 5, 0, Math.PI * 2)
    overlayCtx.fill()
  })
}

async function loadHandLandmarker() {
  if (handLandmarker) return handLandmarker

  updateGestureUI('--', '加载模型中', '正在加载手部识别模型，请稍候。')

  const vision = await FilesetResolver.forVisionTasks(asset('mediapipe/wasm'))
  handLandmarker = await HandLandmarker.createFromOptions(vision, {
    baseOptions: {
      modelAssetPath: asset('models/hand_landmarker.task'),
    },
    numHands: 1,
    runningMode: 'VIDEO',
    minHandDetectionConfidence: 0.65,
    minHandPresenceConfidence: 0.65,
    minTrackingConfidence: 0.6,
  })

  return handLandmarker
}

async function enableCamera() {
  if (cameraStream) return

  try {
    await loadHandLandmarker()
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: 'user',
        width: { ideal: 960 },
        height: { ideal: 720 },
      },
      audio: false,
    })

    video.srcObject = cameraStream
    await video.play()
    cameraButton.textContent = '摄像头已开启'
    cameraButton.disabled = true
    updateGestureUI('--', '等待手势', '请把单手完整放到镜头前，手掌尽量正对屏幕。')
    predictLoop()
  } catch (error) {
    console.error(error)
  }
}

function predictLoop() {
  if (!handLandmarker || !video.videoWidth) {
    requestAnimationFrame(predictLoop)
    return
  }

  if (video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime
    const results = handLandmarker.detectForVideo(video, performance.now())
    const hasHand = Boolean(results.landmarks?.length)

    if (!hasHand) {
      drawHandOverlay(results.landmarks, null)
      noHandFrames += 1
      handDebug = ''
      if (noHandFrames >= 2) {
        if (stableGesture !== null || activeShape !== 'FLOAT') {
          applyStableGesture(null)
        }
      }
    } else {
      noHandFrames = 0
      const handState = analyzeHandState(results.landmarks, results.handedness)
      drawHandOverlay(results.landmarks, handState)
      if (!handState) {
        stabilizeGesture(null)
        requestAnimationFrame(predictLoop)
        return
      }
      stabilizeGesture(handState.count)
    }
  }

  requestAnimationFrame(predictLoop)
}

cameraButton.addEventListener('click', enableCamera)
window.addEventListener('resize', resize)
window.addEventListener('keydown', handleKeyboardGesture)

resize()
setupParticles()
updateShape('FLOAT')
if (previewState) {
  applyPreviewState(previewState)
}
animate(0)

const TAU = Math.PI * 2;
const HTMLElementBase = typeof HTMLElement === 'undefined' ? class {} : HTMLElement;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, value) {
  const t = clamp((value - edge0) / (edge1 - edge0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
}

function lissajousOrbit(t) {
  // A closed 3D lemniscate. The points remain fixed on this curve.
  return {
    x: 0.86 * Math.sin(t),
    y: 0.54 * Math.sin(2 * t),
    z: 0.52 * Math.cos(t),
  };
}

function buildArcLengthTable(sampleCount = 2048) {
  const points = [];
  const lengths = [0];
  let total = 0;
  let previous = lissajousOrbit(0);
  points.push(previous);

  for (let i = 1; i <= sampleCount; i += 1) {
    const point = lissajousOrbit((i / sampleCount) * TAU);
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    const dz = point.z - previous.z;
    total += Math.hypot(dx, dy, dz);
    points.push(point);
    lengths.push(total);
    previous = point;
  }

  return { points, lengths, total };
}

const ARC_TABLE = buildArcLengthTable();

function sampleByArcLength(progress) {
  const wrapped = ((progress % 1) + 1) % 1;
  const target = wrapped * ARC_TABLE.total;
  const { lengths, points } = ARC_TABLE;

  let low = 0;
  let high = lengths.length - 1;
  while (low + 1 < high) {
    const mid = (low + high) >> 1;
    if (lengths[mid] < target) low = mid;
    else high = mid;
  }

  const span = lengths[high] - lengths[low] || 1;
  const local = (target - lengths[low]) / span;
  const a = points[low];
  const b = points[high];

  return {
    x: mix(a.x, b.x, local),
    y: mix(a.y, b.y, local),
    z: mix(a.z, b.z, local),
  };
}

function rotateAroundHorizontalAxis(point, phase) {
  // x is the screen-horizontal axis. The complete orbit rotates rigidly in
  // the y-z plane: upper and lower sections alternately approach the camera.
  const cosine = Math.cos(phase);
  const sine = Math.sin(phase);

  return {
    x: point.x,
    y: point.y * cosine - point.z * sine,
    z: point.y * sine + point.z * cosine,
  };
}

export class MathOrbitRenderer {
  constructor(canvas, options = {}) {
    if (typeof HTMLCanvasElement === 'undefined' || !(canvas instanceof HTMLCanvasElement)) {
      throw new TypeError('MathOrbitRenderer expects an HTMLCanvasElement.');
    }

    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: true });
    this.options = {
      size: 56,
      points: 32,
      duration: 6000,
      background: '#000000',
      foreground: '#ffffff',
      ...options,
    };

    this.startTime = performance.now();
    this.frameId = 0;
    this.running = false;
    this.visible = true;
    this.reducedMotion = false;

    this.motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)') ?? {
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    };
    this.onMotionPreference = () => {
      this.reducedMotion = this.motionQuery.matches;
      if (this.reducedMotion) this.drawAtPhase(0.11 * TAU);
      else if (this.running) this.schedule();
    };
    this.reducedMotion = this.motionQuery.matches;
    this.motionQuery.addEventListener?.('change', this.onMotionPreference);

    // A transparent BrowserWindow can move between displays without changing
    // the canvas' CSS dimensions. ResizeObserver will not fire in that case,
    // even though the device pixel ratio (and therefore the backing-store size)
    // has changed.
    this.onDisplayMetricsChange = () => {
      this.watchDevicePixelRatio();
      this.resize();
    };
    window.addEventListener('resize', this.onDisplayMetricsChange);
    this.watchDevicePixelRatio();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas);
    } else {
      this.resizeObserver = null;
    }

    if (typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver(
        ([entry]) => {
          this.visible = entry?.isIntersecting ?? true;
          if (this.visible && this.running && !this.reducedMotion) this.schedule();
        },
        { threshold: 0.01 },
      );
      this.intersectionObserver.observe(this.canvas);
    } else {
      this.intersectionObserver = null;
    }

    this.onVisibilityChange = () => {
      if (!document.hidden && this.running && this.visible && !this.reducedMotion) {
        this.startTime = performance.now();
        this.schedule();
      }
    };
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.resize();
  }

  watchDevicePixelRatio() {
    if (this.dprQuery?.removeEventListener) {
      this.dprQuery.removeEventListener('change', this.onDisplayMetricsChange);
    } else {
      this.dprQuery?.removeListener?.(this.onDisplayMetricsChange);
    }
    const dpr = Math.max(1, window.devicePixelRatio || 1);
    this.dprQuery = window.matchMedia?.(`(resolution: ${dpr}dppx)`) ?? null;
    if (this.dprQuery?.addEventListener) {
      this.dprQuery.addEventListener('change', this.onDisplayMetricsChange);
    } else {
      this.dprQuery?.addListener?.(this.onDisplayMetricsChange);
    }
  }

  setOptions(nextOptions = {}) {
    this.options = { ...this.options, ...nextOptions };
    this.resize();
  }

  resize() {
    const cssWidth = this.canvas.clientWidth || this.options.size;
    const cssHeight = this.canvas.clientHeight || this.options.size;
    const deviceDpr = Math.max(1, window.devicePixelRatio || 1);
    // The loader is only 32–56 CSS pixels wide, so 2x supersampling is cheap
    // and noticeably smooths the silhouette and small orbit dots on large,
    // high-density displays.
    const renderScale = clamp(deviceDpr * 2, 2, 8);
    const width = Math.max(1, Math.round(cssWidth * renderScale));
    const height = Math.max(1, Math.round(cssHeight * renderScale));

    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    this.cssWidth = cssWidth;
    this.cssHeight = cssHeight;
    this.dpr = renderScale;
    this.drawAtPhase(this.reducedMotion ? 0.11 * TAU : this.currentPhase());
  }

  currentPhase(now = performance.now()) {
    const duration = Math.max(1400, Number(this.options.duration) || 6000);
    const elapsed = ((now - this.startTime) % duration + duration) % duration;
    // This lemniscate has exact 180° symmetry around the horizontal x axis,
    // so half a physical turn is one seamless visual cycle. `duration` means
    // one complete visible loop rather than a duplicated 360° rotation.
    return (elapsed / duration) * Math.PI;
  }

  drawAtPhase(phase) {
    const ctx = this.ctx;
    const width = this.cssWidth || this.options.size;
    const height = this.cssHeight || this.options.size;
    const dpr = this.dpr || 1;
    const side = Math.min(width, height);
    const centerX = width / 2;
    const centerY = height / 2;
    const pointCount = clamp(Math.round(Number(this.options.points) || 32), 16, 52);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    ctx.fillStyle = this.options.background || '#000000';
    ctx.beginPath();
    ctx.arc(centerX, centerY, side / 2, 0, TAU);
    ctx.fill();

    const scale = side * 0.385;
    const cameraZ = 3.2;
    const depthScale = 0.92;
    const nearestDistance = 2.56;
    const farthestDistance = 3.94;
    const dots = [];

    for (let index = 0; index < pointCount; index += 1) {
      const progress = index / pointCount;
      const point = rotateAroundHorizontalAxis(sampleByArcLength(progress), phase);
      const perspective = cameraZ / (cameraZ - point.z * depthScale);
      const x = centerX + point.x * scale * perspective;
      const y = centerY + point.y * scale * perspective;

      // True 3D distance from the camera position (0, 0, cameraZ).
      const distance = Math.hypot(point.x, point.y, cameraZ - point.z);
      const proximityLinear = clamp(
        (farthestDistance - distance) / (farthestDistance - nearestDistance),
        0,
        1,
      );
      const proximity = smoothstep(0, 1, proximityLinear);

      // Perspective supplies the size cue. Distance alone supplies luminance.
      const baseRadius = side * 0.0131;
      const radius = baseRadius * perspective * mix(0.88, 1.16, Math.pow(proximity, 0.8));
      const alpha = mix(0.14, 1, Math.pow(proximity, 1.18));

      dots.push({
        x,
        y,
        z: point.z,
        radius,
        alpha,
        proximity,
      });
    }

    // Back points are painted first, so the crossing retains real depth order.
    dots.sort((a, b) => a.z - b.z);

    for (const dot of dots) {
      ctx.save();
      ctx.globalAlpha = dot.alpha;
      ctx.fillStyle = this.options.foreground || '#ffffff';
      ctx.shadowColor = this.options.foreground || '#ffffff';
      ctx.shadowBlur = side * 0.031 * Math.pow(dot.proximity, 2.35);
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, Math.max(0.5, dot.radius), 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  tick = (now) => {
    this.frameId = 0;
    if (!this.running || !this.visible || document.hidden || this.reducedMotion) return;
    this.drawAtPhase(this.currentPhase(now));
    this.schedule();
  };

  schedule() {
    if (!this.frameId && this.running && this.visible && !document.hidden && !this.reducedMotion) {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.startTime = performance.now();
    if (this.reducedMotion) this.drawAtPhase(0.11 * TAU);
    else this.schedule();
  }

  stop() {
    this.running = false;
    if (this.frameId) cancelAnimationFrame(this.frameId);
    this.frameId = 0;
  }

  destroy() {
    this.stop();
    this.resizeObserver?.disconnect();
    this.intersectionObserver?.disconnect();
    window.removeEventListener('resize', this.onDisplayMetricsChange);
    if (this.dprQuery?.removeEventListener) {
      this.dprQuery.removeEventListener('change', this.onDisplayMetricsChange);
    } else {
      this.dprQuery?.removeListener?.(this.onDisplayMetricsChange);
    }
    this.motionQuery.removeEventListener?.('change', this.onMotionPreference);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }
}

export class MathOrbitLoaderElement extends HTMLElementBase {
  static get observedAttributes() {
    // waves is retained as an ignored legacy attribute, so this file can replace
    // the previous phase-wave build without requiring markup changes.
    return ['size', 'points', 'beads', 'waves', 'duration', 'background', 'foreground', 'paused', 'aria-label'];
  }

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host {
          --math-orbit-size: 56px;
          display: inline-grid;
          width: var(--math-orbit-size);
          height: var(--math-orbit-size);
          border-radius: 999px;
          overflow: hidden;
          vertical-align: middle;
          contain: strict;
          background: var(--math-orbit-background, #000);
        }
        canvas {
          display: block;
          width: 100%;
          height: 100%;
          image-rendering: auto;
        }
      </style>
      <canvas part="canvas"></canvas>
    `;
    this.canvas = root.querySelector('canvas');
  }

  connectedCallback() {
    this.setAttribute('role', this.getAttribute('role') || 'status');
    this.setAttribute('aria-label', this.getAttribute('aria-label') || '加载中');
    this.sync();

    if (!this.renderer) {
      this.renderer = new MathOrbitRenderer(this.canvas, this.readOptions());
    }

    if (this.hasAttribute('paused')) this.renderer.stop();
    else this.renderer.start();
  }

  disconnectedCallback() {
    this.renderer?.destroy();
    this.renderer = null;
  }

  attributeChangedCallback() {
    if (!this.isConnected) return;
    this.sync();
    this.renderer?.setOptions(this.readOptions());
    if (this.hasAttribute('paused')) this.renderer?.stop();
    else this.renderer?.start();
  }

  readOptions() {
    const explicitPoints = Number(this.getAttribute('points')) || 0;
    const legacyBeads = Number(this.getAttribute('beads')) || 0;

    return {
      size: Number(this.getAttribute('size')) || 56,
      points: explicitPoints || (legacyBeads ? legacyBeads * 4 + 8 : 32),
      duration: Number(this.getAttribute('duration')) || 6000,
      background: this.getAttribute('background') || '#000000',
      foreground: this.getAttribute('foreground') || '#ffffff',
    };
  }

  sync() {
    const size = clamp(Number(this.getAttribute('size')) || 56, 28, 240);
    this.style.setProperty('--math-orbit-size', `${size}px`);
    this.style.setProperty('--math-orbit-background', this.getAttribute('background') || '#000000');
  }

  start() {
    this.removeAttribute('paused');
  }

  stop() {
    this.setAttribute('paused', '');
  }
}

export function defineMathOrbitLoader(tagName = 'math-orbit-loader') {
  if (!customElements.get(tagName)) {
    customElements.define(tagName, MathOrbitLoaderElement);
  }
}

if (typeof window !== 'undefined' && 'customElements' in window) {
  defineMathOrbitLoader();
}

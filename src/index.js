const DEFAULT_OPTIONS = {
  // Snowflake density & limits
  areaPerFlake: 4500,
  minFlakes: 40,
  maxFlakes: 600,

  // Performance & spatial hashing
  resizeThrottleMs: 100,
  gridCellSize: 60,
  maxPixelRatio: 1.5,

  // Falling speed
  speedBase: 0.05,
  speedRandom: 0.1,
  speedBurstThreshold: 0.8,
  speedBurstExtra: 0.2,

  // Appearance & rotation
  minFlakeSize: 6,
  maxFlakeSize: 16,
  spinMax: 0.002,
  spriteVariants: 4,
  spriteSize: 64,
  flakeBottomOffset: 0.75,

  // Wind & sway
  windMinMs: 300,
  windRangeMs: 1700,
  windSpeedFactor: 0.1,
  swayFactor: 0.2,
  referenceFrameMs: 1000 / 60,
  oscAmpBase: 0.2,
  oscAmpRange: 0.8,
  oscFreqBase: 0.003,
  oscFreqRange: 0.007,

  // Snowbanks
  snowbankStepPx: 4,
  snowbankGain: 1.4,
  snowbankMaxHeight: 22,
  snowbankSpread: 3,
  snowbankSpreadFalloff: 3.5,
  snowbankSizeGainBase: 0.6,
  snowbankSizeGainScale: 0.6,

  // Snowplow
  plowIntervalMs: 15000,
  plowSpeed: 0.25,
  plowWidth: 75,
  plowHeight: 57,
  plowBladeClearance: 2,
  plowImageUrl: "https://cdn.jsdelivr.net/gh/EduardDanilov/snowfall@1.0.1/assets/sleigh.png",
  plowDirection: "both",

  // Cursor shovel
  shovelEnabled: true,
  shovelRadius: 10,
  shovelVerticalTolerance: 10,
  shovelSprayCount: 115,
  shovelMaxParticles: 800,
};

const OVERLAY_CANVASES = typeof WeakSet !== "undefined" ? new WeakSet() : null;

class SpatialGrid {
  constructor(cellSize) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.cols = 0;
    this.rows = 0;
    this.cells = [];
    this._queryBuffer = [];
  }

  resize(width, height) {
    this.cols = Math.ceil(width * this.invCellSize) + 1;
    this.rows = Math.ceil(height * this.invCellSize) + 1;
    const needed = this.cols * this.rows;
    while (this.cells.length < needed) {
      this.cells.push([]);
    }
  }

  clear() {
    const len = this.cols * this.rows;
    for (let i = 0; i < len; i++) {
      this.cells[i].length = 0;
    }
  }

  insert(item, x, y) {
    const col = (x * this.invCellSize) | 0;
    const row = (y * this.invCellSize) | 0;
    if (col >= 0 && col < this.cols && row >= 0 && row < this.rows) {
      this.cells[row * this.cols + col].push(item);
    }
  }

  insertRect(item, x, y, w, h) {
    const inv = this.invCellSize;
    const c0 = Math.max(0, (x * inv) | 0);
    const c1 = Math.min(this.cols - 1, ((x + w) * inv) | 0);
    const r0 = Math.max(0, (y * inv) | 0);
    const r1 = Math.min(this.rows - 1, ((y + h) * inv) | 0);
    for (let r = r0; r <= r1; r++) {
      const rowOffset = r * this.cols;
      for (let c = c0; c <= c1; c++) {
        this.cells[rowOffset + c].push(item);
      }
    }
  }

  queryRect(x, y, w, h) {
    const inv = this.invCellSize;
    const c0 = Math.max(0, (x * inv) | 0);
    const c1 = Math.min(this.cols - 1, ((x + w) * inv) | 0);
    const r0 = Math.max(0, (y * inv) | 0);
    const r1 = Math.min(this.rows - 1, ((y + h) * inv) | 0);
    const buf = this._queryBuffer;
    buf.length = 0;

    for (let r = r0; r <= r1; r++) {
      const rowOffset = r * this.cols;
      for (let c = c0; c <= c1; c++) {
        const bucket = this.cells[rowOffset + c];
        for (let i = 0, len = bucket.length; i < len; i++) {
          buf.push(bucket[i]);
        }
      }
    }
    return buf;
  }

  computeLeftDriftProbability(x, y, self, radius) {
    const col = (x * this.invCellSize) | 0;
    const row = (y * this.invCellSize) | 0;
    let leftScore = 0;
    let rightScore = 0;

    const rMin = row > 0 ? row - 1 : 0;
    const rMax = row + 1 < this.rows ? row + 1 : this.rows - 1;
    const cMin = col > 0 ? col - 1 : 0;
    const cMax = col + 1 < this.cols ? col + 1 : this.cols - 1;

    for (let r = rMin; r <= rMax; r++) {
      const rowOffset = r * this.cols;
      for (let c = cMin; c <= cMax; c++) {
        const bucket = this.cells[rowOffset + c];
        for (let i = 0, len = bucket.length; i < len; i++) {
          const neighbor = bucket[i];
          if (neighbor === self) continue;

          const dx = neighbor.x - x;
          const absDx = dx < 0 ? -dx : dx;
          if (absDx > radius) continue;

          const dy = neighbor.y - y;
          const absDy = dy < 0 ? -dy : dy;
          if (absDy > radius) continue;

          const weight = 1 / (absDx + absDy + 1);
          if (dx < 0) leftScore += weight;
          else rightScore += weight;
        }
      }
    }

    const leftWeight = 1 / (leftScore + 1);
    const rightWeight = 1 / (rightScore + 1);
    return leftWeight / (leftWeight + rightWeight);
  }
}

class Snowflake {
  constructor(x, y, cfg) {
    this.cfg = cfg;
    this.x = 0;
    this.y = 0;
    this.speed = 0;
    this.size = 0;
    this.angle = 0;
    this.spin = 0;
    this.opacity = 1;
    this.variant = 0;
    this.windDirection = 0;
    this.windDuration = 0;
    this.oscPhase = 0;
    this.oscAmplitude = 0;
    this.oscFreq = 0;
    this.invOscFreq = 1;

    this.reset(x, y);
  }

  _randomizeSpeed() {
    const cfg = this.cfg;
    this.speed = cfg.speedBase + Math.random() * cfg.speedRandom;
    if (Math.random() > cfg.speedBurstThreshold) {
      this.speed += Math.random() * cfg.speedBurstExtra;
    }
  }

  _randomizeSize() {
    const cfg = this.cfg;
    const range = cfg.maxFlakeSize - cfg.minFlakeSize;
    this.size = Math.round(cfg.minFlakeSize + Math.random() * range);
    this.opacity =
      0.55 + 0.45 * ((this.size - cfg.minFlakeSize) / (range || 1));
  }

  fall(delta) {
    this.y += delta * this.speed;
  }

  sway(delta, flakeGrid) {
    const cfg = this.cfg;
    this.windDuration -= delta;
    this.angle += this.spin * delta;

    if (this.windDuration <= 0) {
      const probLeft = flakeGrid.computeLeftDriftProbability(
        this.x,
        this.y,
        this,
        cfg.gridCellSize,
      );
      this.windDirection = Math.random() < probLeft ? -1 : 1;
      this.windDuration = cfg.windMinMs + Math.random() * cfg.windRangeMs;
    }

    const previousPhase = this.oscPhase;
    this.oscPhase += delta * this.oscFreq;
    const jitter =
      (Math.cos(previousPhase) - Math.cos(this.oscPhase)) *
      this.oscAmplitude *
      this.invOscFreq;

    this.x +=
      delta * this.speed * cfg.windSpeedFactor * this.windDirection +
      (jitter * cfg.swayFactor) / cfg.referenceFrameMs;
  }

  detectLanding(targetGrid, previousX, previousY) {
    const dx = this.x - previousX;
    const dy = this.y - previousY;
    if (dy <= 0) return null;

    const bottomOffset = this.size * this.cfg.flakeBottomOffset;
    const previousBottom = previousY + bottomOffset;
    const currentBottom = this.y + bottomOffset;

    const candidates = targetGrid.queryRect(
      dx < 0 ? this.x : previousX,
      previousBottom,
      (dx < 0 ? -dx : dx) + this.size,
      dy,
    );

    let hit = null;
    let hitTime = Infinity;

    for (let i = 0, len = candidates.length; i < len; i++) {
      const target = candidates[i];
      if (target.w <= 0 || target.h <= 0) continue;

      if (previousBottom >= target.y && this.y <= target.y + target.h) {
        const centerX = this.x + this.size * 0.5;
        if (centerX >= target.x && centerX <= target.x + target.w) {
          this.y = target.y - bottomOffset;
          return target;
        }
      }

      if (currentBottom < target.y) continue;

      const time = (target.y - previousBottom) / dy;
      if (time < 0 || time > 1 || time >= hitTime) continue;

      const centerX = previousX + dx * time + this.size * 0.5;
      if (centerX >= target.x && centerX <= target.x + target.w) {
        hit = target;
        hitTime = time;
      }
    }

    if (hit) {
      this.x = previousX + dx * hitTime;
      this.y = hit.y - bottomOffset;
    }
    return hit;
  }

  isWithinBounds(worldWidth, worldHeight) {
    return (
      this.x >= -this.size &&
      this.y >= -this.size &&
      this.x < worldWidth &&
      this.y < worldHeight
    );
  }

  reset(x, y) {
    const cfg = this.cfg;
    this.x = x;
    this.y = y;
    this._randomizeSpeed();
    this._randomizeSize();
    this.angle = Math.random() * Math.PI * 2;
    this.spin = (Math.random() - 0.5) * 2 * cfg.spinMax;
    this.variant = (Math.random() * cfg.spriteVariants) | 0;
    this.windDirection = Math.random() > 0.5 ? 1 : -1;
    this.windDuration = cfg.windMinMs + Math.random() * cfg.windRangeMs;
    this.oscPhase = Math.random() * Math.PI * 2;
    this.oscAmplitude = cfg.oscAmpBase + Math.random() * cfg.oscAmpRange;
    this.oscFreq = cfg.oscFreqBase + Math.random() * cfg.oscFreqRange;
    this.invOscFreq = 1 / this.oscFreq;
  }
}

export class Snowfall {
  constructor(targets = [], options = {}) {
    this.config = { ...DEFAULT_OPTIONS, ...options };
    this.flakes = [];
    this.targets = [];
    this._snowbanks = [];
    this._snowbankEdgeFactors = [];
    this._snowbankTotals = [];
    this._snowbankGradients = [];
    this._elements = [];
    this._destroyed = false;
    this._isPaused = false;
    this._refreshTimer = undefined;

    // SSR guard (Next.js / Nuxt)
    if (typeof window === "undefined" || typeof document === "undefined") {
      this._destroyed = true;
      return;
    }

    if (!window.HTMLCanvasElement) {
      this._destroyed = true;
      console.warn("Snowfall: browser does not support <canvas>.");
      return;
    }

    const cfg = this.config;
    const spread = cfg.snowbankSpread;
    this._snowbankWeights = new Float32Array(spread * 2 + 1);
    for (let dc = -spread; dc <= spread; dc++) {
      this._snowbankWeights[dc + spread] = Math.exp(
        -(dc * dc) / cfg.snowbankSpreadFalloff,
      );
    }

    this.flakeGrid = new SpatialGrid(cfg.gridCellSize);
    this.targetGrid = new SpatialGrid(cfg.gridCellSize);

    this._plow = null;
    this._plowTimer = 0;
    this._plowDirection = 1;
    this._lastPlowIndex = -1;

    this._pendingMouseX = 0;
    this._pendingMouseY = 0;
    this._hasPendingMouse = false;

    this._shoveledPool = new Array(cfg.shovelMaxParticles);
    for (let i = 0; i < cfg.shovelMaxParticles; i++) {
      this._shoveledPool[i] = { x: 0, y: 0, vx: 0, vy: 0, size: 0, alpha: 0 };
    }
    this._shoveledCount = 0;
    this._createCanvas();
    if (!this.ctx) {
      this.destroy();
      console.warn("Snowfall: could not create a 2D canvas context.");
      return;
    }
    this._sprites = this._createFlakeSprites();
    this._spriteSize = cfg.spriteSize;
    this._invSpriteSize = 1 / this._spriteSize;
    this._plowImage = null;
    if (cfg.plowImageUrl) {
      const img = new Image();
      img.src = cfg.plowImageUrl;
      img.onload = () => {
        this._plowImage = img;
      };
      img.onerror = () => {
        console.warn(
          'Snowfall: failed to load plow image from "' +
            cfg.plowImageUrl +
            '". Falling back to rectangle.',
        );
      };
    }
    this._resizeCanvas();
    this._bindLayoutHandlers();
    this._bindMouseHandlers();
    this.setTargets(targets);
    this.flakeGrid.resize(this._worldWidth, this._worldHeight);
    this.maxFlakes = this._computeFlakeCount(
      this._worldWidth,
      this._worldHeight,
    );
    this._spawnFlakes();
    this._startAnimationLoop();
  }
  // ---- Dynamic target management for React / Vue / Angular ----------------
  setTargets(targets) {
    if (this._destroyed) return;
    this._disconnectTargetObservers();
    const validElements = targets
      ? Array.from(targets).filter((el) => el && el.nodeType === 1)
      : [];
    this._elements = validElements;
    this.targets = [];
    this._snowbanks = [];
    this._snowbankEdgeFactors = [];
    this._snowbankTotals = [];
    this._snowbankGradients = [];
    this._plow = null;
    this._lastPlowIndex = -1;
    for (let i = 0; i < validElements.length; i++) {
      this.targets.push({ x: 0, y: 0, w: 0, h: 0, index: i });
      this._snowbanks.push(new Float32Array(0));
      this._snowbankEdgeFactors.push(new Float32Array(0));
      this._snowbankTotals.push(0);
      this._snowbankGradients.push(null);
      this._resizeObserver?.observe(validElements[i]);
      this._mutationObserver?.observe(validElements[i], {
        attributes: true,
        childList: true,
        subtree: true,
      });
    }
    this._targetCount = this.targets.length;
    this._syncTargetRects();
    this._rebuildTargetGrid();
  }
  addTarget(element) {
    if (this._destroyed || !element || element.nodeType !== 1) return;
    if (this._elements.includes(element)) return;
    this.setTargets([...this._elements, element]);
  }
  removeTarget(element) {
    if (this._destroyed || !element) return;
    const next = this._elements.filter((el) => el !== element);
    if (next.length !== this._elements.length) {
      this.setTargets(next);
    }
  }
  _disconnectTargetObservers() {
    if (!this._elements) return;
    for (const el of this._elements) {
      this._resizeObserver?.unobserve(el);
    }
    this._mutationObserver?.disconnect();
  }
  // ---- Core engine methods ------------------------------------------------
  _computeFlakeCount(width, height) {
    const cfg = this.config;
    const area = width * height;
    return Math.max(
      cfg.minFlakes,
      Math.min(cfg.maxFlakes, Math.round(area / cfg.areaPerFlake)),
    );
  }
  _createFlakeSprites() {
    const cfg = this.config;
    const sprites = [];
    const spriteSize = cfg.spriteSize;
    const center = spriteSize / 2;
    const radius = center - 4;
    for (let v = 0; v < cfg.spriteVariants; v++) {
      const offscreen = document.createElement("canvas");
      offscreen.width = spriteSize;
      offscreen.height = spriteSize;
      const ctx = offscreen.getContext("2d");
      ctx.translate(center, center);
      ctx.strokeStyle = "#7cc4fa";
      ctx.fillStyle = "#7cc4fa";
      ctx.shadowColor = "rgba(20, 75, 130, 0.35)";
      ctx.shadowBlur = 3;
      ctx.lineCap = "round";
      ctx.lineWidth = v === 3 ? 3 : 2.2;
      for (let i = 0; i < 6; i++) {
        ctx.save();
        ctx.rotate((Math.PI / 3) * i);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -radius);
        ctx.stroke();
        const b1 = radius * 0.45;
        const len1 = radius * 0.35;
        ctx.beginPath();
        ctx.moveTo(0, -b1);
        ctx.lineTo(-len1 * 0.7, -b1 - len1 * 0.7);
        ctx.moveTo(0, -b1);
        ctx.lineTo(len1 * 0.7, -b1 - len1 * 0.7);
        ctx.stroke();
        if (v < 3) {
          const b2 = radius * 0.75;
          const len2 = radius * 0.25;
          ctx.beginPath();
          ctx.moveTo(0, -b2);
          ctx.lineTo(-len2 * 0.7, -b2 - len2 * 0.7);
          ctx.moveTo(0, -b2);
          ctx.lineTo(len2 * 0.7, -b2 - len2 * 0.7);
          ctx.stroke();
        }
        if (v === 1 || v === 3) {
          ctx.beginPath();
          ctx.moveTo(0, -radius * 0.25);
          ctx.lineTo(radius * 0.15, -radius * 0.15);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.beginPath();
      ctx.arc(0, 0, 2, 0, Math.PI * 2);
      ctx.fill();
      sprites.push(offscreen);
    }
    return sprites;
  }
  _createCanvas() {
    this.canvas = document.createElement("canvas");
    OVERLAY_CANVASES?.add(this.canvas);
    this.canvas.setAttribute("aria-hidden", "true");
    Object.assign(this.canvas.style, {
      position: "fixed",
      top: "0",
      left: "0",
      display: "block",
      margin: "0",
      padding: "0",
      border: "0",
      maxWidth: "none",
      maxHeight: "none",
      zIndex: "99999",
      pointerEvents: "none",
    });
    this.ctx = this.canvas.getContext("2d", { desynchronized: true });
    document.documentElement.appendChild(this.canvas);
  }
  _resizeCanvas() {
    const root = document.documentElement;
    const body = document.body;
    const viewportWidth = root.clientWidth;
    const viewportHeight = window.innerHeight;
    this._viewportWidth = viewportWidth;
    this._viewportHeight = viewportHeight;
    const cssWidth = viewportWidth + "px";
    const cssHeight = viewportHeight + "px";
    if (this.canvas.style.width !== cssWidth)
      this.canvas.style.width = cssWidth;
    if (this.canvas.style.height !== cssHeight)
      this.canvas.style.height = cssHeight;
    const width = Math.max(viewportWidth, root.scrollWidth, body.scrollWidth);
    const height = Math.max(
      viewportHeight,
      root.scrollHeight,
      body.scrollHeight,
    );
    const changed = width !== this._worldWidth || height !== this._worldHeight;
    this._worldWidth = width;
    this._worldHeight = height;
    this._pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      this.config.maxPixelRatio,
    );
    const bitmapWidth = Math.round(viewportWidth * this._pixelRatio);
    const bitmapHeight = Math.round(viewportHeight * this._pixelRatio);
    if (this.canvas.width !== bitmapWidth) this.canvas.width = bitmapWidth;
    if (this.canvas.height !== bitmapHeight) this.canvas.height = bitmapHeight;
    return changed;
  }
  _registerTarget(target) {
    if (target.w > 0 && target.h > 0) {
      this.targetGrid.insertRect(target, target.x, target.y, target.w, 0);
    }
  }
  _rebuildTargetGrid() {
    this.targetGrid.resize(this._worldWidth, this._worldHeight);
    this.targetGrid.clear();
    for (let i = 0; i < this.targets.length; i++) {
      this._registerTarget(this.targets[i]);
    }
  }
  _syncTargetRects() {
    const cfg = this.config;
    let changed = false;
    for (let i = 0; i < this._elements.length; i++) {
      const el = this._elements[i];
      const rect = el.getBoundingClientRect();
      const target = this.targets[i];
      const isVisible = el.isConnected && rect.width > 0 && rect.height > 0;
      const x = isVisible ? rect.left + window.scrollX : 0;
      const y = isVisible ? rect.top + window.scrollY : 0;
      const w = isVisible ? rect.width : 0;
      const h = isVisible ? rect.height : 0;
      if (
        target.x !== x ||
        target.y !== y ||
        target.w !== w ||
        target.h !== h
      ) {
        changed = true;
        const cols = w > 0 ? Math.ceil(w / cfg.snowbankStepPx) + 1 : 0;
        if (this._snowbanks[i].length !== cols) {
          this._snowbanks[i] = new Float32Array(cols);
          const edges = new Float32Array(cols);
          for (let c = 0; c < cols; c++) {
            edges[c] = Math.min(1, c / 3, (cols - 1 - c) / 3);
          }
          this._snowbankEdgeFactors[i] = edges;
        }
        this._snowbankTotals[i] = 0;
        Object.assign(target, { x, y, w, h });
        if (w > 0 && this.ctx) {
          const grad = this.ctx.createLinearGradient(
            0,
            y - cfg.snowbankMaxHeight,
            0,
            y,
          );
          grad.addColorStop(0, "#f0f9ff");
          grad.addColorStop(0.6, "#bae6fd");
          grad.addColorStop(1, "#7dd3fc");
          this._snowbankGradients[i] = grad;
        } else {
          this._snowbankGradients[i] = null;
        }
      }
    }
    return changed;
  }
  _processPendingMouse() {
    if (!this._hasPendingMouse) return;
    this._hasPendingMouse = false;
    this._shovelSnowAt(this._pendingMouseX, this._pendingMouseY);
  }
  _shovelSnowAt(mouseX, mouseY) {
    const cfg = this.config;
    const radius = cfg.shovelRadius;
    const invStep = 1 / cfg.snowbankStepPx;
    const candidates = this.targetGrid.queryRect(
      mouseX - radius,
      mouseY - radius - cfg.shovelVerticalTolerance,
      radius * 2,
      radius * 2 + cfg.snowbankMaxHeight + cfg.shovelVerticalTolerance,
    );
    if (candidates.length === 0) return;
    for (let k = 0; k < candidates.length; k++) {
      const target = candidates[k];
      const i = target.index;
      if (this._snowbankTotals[i] <= 0.2) continue;
      const heights = this._snowbanks[i];
      if (!target || target.w <= 0 || !heights || heights.length === 0)
        continue;
      const inHorizontalRange =
        mouseX + radius >= target.x && mouseX - radius <= target.x + target.w;
      const inVerticalRange =
        mouseY + radius >= target.y - cfg.snowbankMaxHeight &&
        mouseY - radius <= target.y + cfg.shovelVerticalTolerance;
      if (!inHorizontalRange || !inVerticalRange) continue;
      const minRelX = mouseX - radius - target.x;
      const maxRelX = mouseX + radius - target.x;
      const c0 = Math.max(0, Math.floor(minRelX * invStep));
      const c1 = Math.min(heights.length - 1, Math.ceil(maxRelX * invStep));
      let snowRemoved = 0;
      for (let c = c0; c <= c1; c++) {
        if (heights[c] <= 0.1) continue;
        const colX = target.x + c * cfg.snowbankStepPx;
        const dist = Math.abs(colX - mouseX);
        if (dist <= radius) {
          const factor = 1 - dist / radius;
          const removed = heights[c] * Math.min(1, factor * 1.5);
          const actualRemoved = Math.min(heights[c], removed);
          heights[c] -= actualRemoved;
          snowRemoved += actualRemoved;
        }
      }
      if (snowRemoved > 0) {
        this._snowbankTotals[i] = Math.max(
          0,
          this._snowbankTotals[i] - snowRemoved,
        );
        if (snowRemoved > 1) {
          this._spawnShovelSpray(mouseX, target.y - 4);
        }
      }
    }
  }
  _spawnShovelSpray(x, y) {
    const cfg = this.config;
    const count = cfg.shovelSprayCount;
    const maxParticles = cfg.shovelMaxParticles;
    const spreadX = cfg.shovelRadius * 1.6;
    for (let i = 0; i < count; i++) {
      if (this._shoveledCount >= maxParticles) break;
      const p = this._shoveledPool[this._shoveledCount++];
      p.x = x + (Math.random() - 0.5) * spreadX;
      p.y = y + Math.random() * 6;
      p.vx = (Math.random() - 0.5) * 0.18;
      p.vy = 0.03 + Math.random() * 0.14;
      p.size = 2 + Math.random() * 5;
      p.alpha = 0.7 + Math.random() * 0.3;
    }
  }
  _updateShoveledParticles(delta) {
    if (this._shoveledCount === 0) return;
    const gravity = 0.0005 * delta;
    const fade = 0.0022 * delta;
    const worldHeight = this._worldHeight;
    let i = 0;
    while (i < this._shoveledCount) {
      const p = this._shoveledPool[i];
      p.x += p.vx * delta;
      p.y += p.vy * delta;
      p.vy += gravity;
      p.alpha -= fade;
      if (p.alpha <= 0 || p.y > worldHeight) {
        this._shoveledCount--;
        if (i < this._shoveledCount) {
          const last = this._shoveledPool[this._shoveledCount];
          p.x = last.x;
          p.y = last.y;
          p.vx = last.vx;
          p.vy = last.vy;
          p.size = last.size;
          p.alpha = last.alpha;
        }
      } else {
        i++;
      }
    }
  }
  _drawShoveledParticles(viewTop, viewBottom) {
    if (this._shoveledCount === 0) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = "#e0f2fe";
    for (let i = 0; i < this._shoveledCount; i++) {
      const p = this._shoveledPool[i];
      if (p.y < viewTop || p.y > viewBottom) continue;
      ctx.globalAlpha = p.alpha;
      ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
    }
    ctx.restore();
  }
  refresh() {
    if (this._destroyed) return;
    if (this._refreshTimer !== undefined) {
      window.clearTimeout(this._refreshTimer);
      this._refreshTimer = undefined;
    }
    const resized = this._resizeCanvas();
    const targetsMoved = this._syncTargetRects();
    if (targetsMoved) {
      for (let i = 0; i < this._snowbanks.length; i++) {
        this._snowbanks[i].fill(0);
        this._snowbankTotals[i] = 0;
      }
      this._plow = null;
    }
    if (resized) this.flakeGrid.resize(this._worldWidth, this._worldHeight);
    if (resized || targetsMoved) this._rebuildTargetGrid();
    const newMax = this._computeFlakeCount(this._worldWidth, this._worldHeight);
    while (this.flakes.length < newMax) {
      this.flakes.push(
        new Snowflake(
          this._randomX(),
          Math.random() * this._worldHeight,
          this.config,
        ),
      );
    }
    this.flakes.length = newMax;
    this.maxFlakes = newMax;
    if (!this._isPaused) {
      this._drawFrame();
    }
  }
  _spawnPlow() {
    const cfg = this.config;
    const eligibleIndices = [];
    for (let i = 0; i < this._targetCount; i++) {
      const target = this.targets[i];
      if (target.w > cfg.plowWidth && target.h > 0) {
        eligibleIndices.push(i);
      }
    }
    if (eligibleIndices.length === 0) return;
    let targetIndex = eligibleIndices[0];
    let maxSnow = 0;
    for (let i = 0; i < eligibleIndices.length; i++) {
      const idx = eligibleIndices[i];
      const total = this._snowbankTotals[idx];
      if (total > maxSnow) {
        maxSnow = total;
        targetIndex = idx;
      }
    }
    if (maxSnow === 0) {
      const nextPos =
        (eligibleIndices.indexOf(this._lastPlowIndex) + 1) %
        eligibleIndices.length;
      targetIndex = eligibleIndices[nextPos];
    }
    this._lastPlowIndex = targetIndex;
    const target = this.targets[targetIndex];
    let dir;
    if (cfg.plowDirection === "ltr") {
      dir = 1;
    } else if (cfg.plowDirection === "rtl") {
      dir = -1;
    } else {
      dir = this._plowDirection;
      this._plowDirection *= -1;
    }
    this._plow = {
      targetIndex,
      dir,
      x: dir === 1 ? target.x - cfg.plowWidth : target.x + target.w,
      y: target.y - cfg.plowHeight,
      w: cfg.plowWidth,
      h: cfg.plowHeight,
    };
  }
  _updatePlow(delta) {
    const cfg = this.config;
    if (!this._plow) {
      this._plowTimer += delta;
      if (this._plowTimer >= cfg.plowIntervalMs) {
        this._plowTimer = 0;
        this._spawnPlow();
      }
      return;
    }
    const p = this._plow;
    const target = this.targets[p.targetIndex];
    const heights = this._snowbanks[p.targetIndex];
    if (!target || target.w <= 0 || !heights) {
      this._plow = null;
      return;
    }
    p.x += p.dir * cfg.plowSpeed * delta;
    p.y = target.y - p.h;
    const clearance = cfg.plowBladeClearance;
    const bladeFront = p.dir === 1 ? p.x + p.w + clearance : p.x - clearance;
    const clearMinX = Math.min(p.x, bladeFront) - target.x;
    const clearMaxX = Math.max(p.x + p.w, bladeFront) - target.x;
    const c0 = Math.max(0, Math.floor(clearMinX / cfg.snowbankStepPx));
    const c1 = Math.min(
      heights.length - 1,
      Math.ceil(clearMaxX / cfg.snowbankStepPx),
    );
    let cleared = 0;
    for (let c = c0; c <= c1; c++) {
      if (heights[c] > 0) {
        cleared += heights[c];
        heights[c] = 0;
      }
    }
    if (cleared > 0) {
      this._snowbankTotals[p.targetIndex] = Math.max(
        0,
        this._snowbankTotals[p.targetIndex] - cleared,
      );
    }
    const finished =
      p.dir === 1 ? p.x > target.x + target.w + 8 : p.x + p.w < target.x - 8;
    if (finished) {
      this._plow = null;
      let actualSum = 0;
      for (let c = 0; c < heights.length; c++) {
        actualSum += heights[c];
      }
      this._snowbankTotals[p.targetIndex] = actualSum;
    }
  }
  _spawnFlakes() {
    for (let i = 0; i < this.maxFlakes; i++) {
      this.flakes.push(
        new Snowflake(
          this._randomX(),
          Math.random() * this._worldHeight,
          this.config,
        ),
      );
    }
  }
  _randomX() {
    return (Math.random() * this._worldWidth) | 0;
  }
  _updateFlakes(delta) {
    this._processPendingMouse();
    this._updatePlow(delta);
    this._updateShoveledParticles(delta);
    this.flakeGrid.clear();
    const flakes = this.flakes;
    const len = flakes.length;
    for (let i = 0; i < len; i++) {
      const f = flakes[i];
      this.flakeGrid.insert(f, f.x, f.y);
    }
    for (let i = 0; i < len; i++) {
      const flake = flakes[i];
      const previousX = flake.x;
      const previousY = flake.y;
      flake.fall(delta);
      flake.sway(delta, this.flakeGrid);
      const hit = flake.detectLanding(this.targetGrid, previousX, previousY);
      if (hit) {
        this._accumulateSnow(flake, hit);
        flake.reset(this._randomX(), 0);
        continue;
      }
      if (!flake.isWithinBounds(this._worldWidth, this._worldHeight)) {
        flake.reset(this._randomX(), 0);
      }
    }
  }
  _accumulateSnow(flake, hitTarget) {
    const cfg = this.config;
    const idx = hitTarget.index;
    const heights = this._snowbanks[idx];
    const edgeFactors = this._snowbankEdgeFactors[idx];
    const target = this.targets[idx];
    if (!heights || heights.length === 0 || !target || target.w <= 0) return;
    const centerX = flake.x + flake.size * 0.5;
    const relX = centerX - target.x;
    const centerCol = Math.round(relX / cfg.snowbankStepPx);
    const sizeRatio = flake.size / cfg.maxFlakeSize;
    const gain =
      cfg.snowbankGain *
      (cfg.snowbankSizeGainBase + cfg.snowbankSizeGainScale * sizeRatio);
    const spread = cfg.snowbankSpread;
    let added = 0;
    for (let dc = -spread; dc <= spread; dc++) {
      const c = centerCol + dc;
      if (c < 0 || c >= heights.length) continue;
      const weight = this._snowbankWeights[dc + spread] * edgeFactors[c];
      const prevH = heights[c];
      const nextH = Math.min(cfg.snowbankMaxHeight, prevH + gain * weight);
      if (nextH > prevH) {
        heights[c] = nextH;
        added += nextH - prevH;
      }
    }
    if (added > 0) {
      this._snowbankTotals[idx] += added;
    }
  }
  _drawSnowbanks(viewTop, viewBottom) {
    const cfg = this.config;
    const ctx = this.ctx;
    for (let i = 0; i < this._targetCount; i++) {
      if (this._snowbankTotals[i] <= 0.2) continue;
      const target = this.targets[i];
      const heights = this._snowbanks[i];
      if (!target || target.w <= 0 || !heights || heights.length < 2) continue;
      if (target.y < viewTop || target.y - cfg.snowbankMaxHeight > viewBottom) {
        continue;
      }
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(target.x, target.y);
      let prevX = target.x;
      let prevY = target.y - (heights[0] * 0.75 + heights[1] * 0.25);
      ctx.lineTo(prevX, prevY);
      const lastIdx = heights.length - 1;
      for (let c = 1; c < lastIdx; c++) {
        const smoothH =
          heights[c - 1] * 0.25 + heights[c] * 0.5 + heights[c + 1] * 0.25;
        const currX = Math.min(
          target.x + target.w,
          target.x + c * cfg.snowbankStepPx,
        );
        const currY = target.y - smoothH;
        const midX = (prevX + currX) * 0.5;
        const midY = (prevY + currY) * 0.5;
        ctx.quadraticCurveTo(prevX, prevY, midX, midY);
        prevX = currX;
        prevY = currY;
      }
      const lastH = heights[lastIdx - 1] * 0.25 + heights[lastIdx] * 0.75;
      const lastX = target.x + target.w;
      const lastY = target.y - lastH;
      ctx.quadraticCurveTo(prevX, prevY, lastX, lastY);
      ctx.lineTo(lastX, target.y);
      ctx.closePath();
      ctx.fillStyle = this._snowbankGradients[i] || "#bae6fd";
      ctx.fill();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
  }
  _drawPlow(viewTop, viewBottom) {
    const p = this._plow;
    if (!p) return;
    if (p.y + p.h < viewTop || p.y > viewBottom) return;
    const ctx = this.ctx;
    ctx.save();
    if (p.dir === -1) {
      ctx.translate(p.x + p.w, p.y);
      ctx.scale(-1, 1);
    } else {
      ctx.translate(p.x, p.y);
    }
    if (this._plowImage) {
      ctx.drawImage(this._plowImage, 0, 0, p.w, p.h);
    } else {
      ctx.fillStyle = "#3b82f6";
      ctx.fillRect(0, 0, p.w, p.h);
    }
    ctx.restore();
  }
  _drawFrame() {
    const ctx = this.ctx;
    const ratio = this._pixelRatio;
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const viewLeft = scrollX - 30;
    const viewRight = scrollX + this._viewportWidth + 30;
    const viewTop = scrollY - 30;
    const viewBottom = scrollY + this._viewportHeight + 30;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(ratio, 0, 0, ratio, -scrollX * ratio, -scrollY * ratio);
    this._drawSnowbanks(viewTop, viewBottom);
    this._drawPlow(viewTop, viewBottom);
    this._drawShoveledParticles(viewTop, viewBottom);
    const flakes = this.flakes;
    const sprites = this._sprites;
    const invSpriteSize = this._invSpriteSize;
    const spriteSize = this._spriteSize;
    const offsetX = -scrollX * ratio;
    const offsetY = -scrollY * ratio;
    for (let i = 0, len = flakes.length; i < len; i++) {
      const flake = flakes[i];
      if (
        flake.y < viewTop ||
        flake.y > viewBottom ||
        flake.x < viewLeft ||
        flake.x > viewRight
      ) {
        continue;
      }
      const half = flake.size * 0.5;
      const scale = flake.size * invSpriteSize * ratio;
      const cos = Math.cos(flake.angle) * scale;
      const sin = Math.sin(flake.angle) * scale;
      const cx = (flake.x + half) * ratio + offsetX;
      const cy = (flake.y + half) * ratio + offsetY;
      ctx.globalAlpha = flake.opacity;
      ctx.setTransform(cos, sin, -sin, cos, cx, cy);
      ctx.drawImage(
        sprites[flake.variant],
        -spriteSize * 0.5,
        -spriteSize * 0.5,
      );
    }
    ctx.globalAlpha = 1;
  }
  _startAnimationLoop() {
    let lastTimestamp;
    const frame = (now) => {
      if (this._destroyed || this._isPaused) return;
      if (lastTimestamp === undefined) {
        lastTimestamp = now;
      }
      const delta = Math.min(now - lastTimestamp, 100);
      this._updateFlakes(delta);
      this._drawFrame();
      lastTimestamp = now;
      this._animationId = window.requestAnimationFrame(frame);
    };
    this._visibilityHandler = () => {
      if (document.hidden) {
        this._isPaused = true;
        this.removeAnimation();
      } else if (!this._destroyed) {
        this._isPaused = false;
        lastTimestamp = undefined;
        this._animationId = window.requestAnimationFrame(frame);
      }
    };
    document.addEventListener("visibilitychange", this._visibilityHandler);
    this._animationId = window.requestAnimationFrame(frame);
  }
  removeAnimation() {
    if (this._animationId !== undefined) {
      window.cancelAnimationFrame(this._animationId);
      this._animationId = undefined;
    }
  }
  _bindMouseHandlers() {
    this._mouseMoveHandler = (e) => {
      if (!this.config.shovelEnabled || this._destroyed) return;
      this._pendingMouseX = e.clientX + window.scrollX;
      this._pendingMouseY = e.clientY + window.scrollY;
      this._hasPendingMouse = true;
    };
    window.addEventListener("mousemove", this._mouseMoveHandler, {
      passive: true,
    });
  }
  _bindLayoutHandlers() {
    this._layoutHandler = () => {
      if (this._destroyed || this._refreshTimer !== undefined) return;
      this._refreshTimer = window.setTimeout(() => {
        this._refreshTimer = undefined;
        this.refresh();
      }, this.config.resizeThrottleMs);
    };
    window.addEventListener("resize", this._layoutHandler);
    window.addEventListener("load", this._layoutHandler, true);
    document.fonts?.addEventListener("loadingdone", this._layoutHandler);
    if (window.ResizeObserver) {
      this._resizeObserver = new window.ResizeObserver(this._layoutHandler);
      this._resizeObserver.observe(document.documentElement);
      this._resizeObserver.observe(document.body);
    }
    if (window.MutationObserver) {
      this._mutationObserver = new window.MutationObserver((records) => {
        const affectsLayout = records.some((record) => {
          if (OVERLAY_CANVASES?.has(record.target)) return false;
          if (record.type !== "childList") return true;
          return [...record.addedNodes, ...record.removedNodes].some(
            (node) => !OVERLAY_CANVASES?.has(node),
          );
        });
        if (affectsLayout) this._layoutHandler();
      });
    }
  }
  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this.removeAnimation();
    if (this._refreshTimer !== undefined) {
      window.clearTimeout(this._refreshTimer);
      this._refreshTimer = undefined;
    }
    window.removeEventListener("resize", this._layoutHandler);
    window.removeEventListener("load", this._layoutHandler, true);
    window.removeEventListener("mousemove", this._mouseMoveHandler);
    document.removeEventListener("visibilitychange", this._visibilityHandler);
    document.fonts?.removeEventListener("loadingdone", this._layoutHandler);
    this._resizeObserver?.disconnect();
    this._mutationObserver?.disconnect();
    this.canvas?.remove();
    this.flakes.length = 0;
    this.targets.length = 0;
    this._snowbanks.length = 0;
    this._snowbankEdgeFactors.length = 0;
    this._snowbankTotals.length = 0;
    this._snowbankGradients.length = 0;
    this._shoveledPool.length = 0;
    this.flakeGrid?.clear();
    this.targetGrid?.clear();
    this._sprites = null;
    this._plowImage = null;
    this._plow = null;
    this._elements = null;
  }
}
export default Snowfall;

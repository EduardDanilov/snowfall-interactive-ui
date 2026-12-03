# ❄️ snowfall-interactive-ui

A lightweight, zero-dependency, high-performance interactive HTML5 `<canvas>` snowfall engine designed for modern web frameworks (**React**, **Next.js**, **Vue**, **Nuxt**, **Angular**, **Svelte**, and Vanilla JS).

Snowflakes naturally accumulate into smooth snowbanks on top of specified DOM elements, can be cleared away by an automated snowplow sleigh, or shoveled off manually using your mouse cursor.

🔗 **[Live Demo](https://eduarddanilov.github.io/snowfall/index.html)**

---

## ✨ Features

- **Framework-First & SSR Safe:** Works seamlessly in React, Next.js, Vue 3, Nuxt, Angular, and Svelte without crashing during Server-Side Rendering (`typeof window === "undefined"` safe).
- **Dynamic Target Management:** Add or remove target DOM elements on the fly (`addTarget`, `removeTarget`, `setTargets`) as components mount and unmount.
- **Natural Snow Accumulation:** Snowflakes detect collisions with target elements and form smooth, organic snowbanks along their top edges.
- **Interactive Cursor Shovel:** Sweep your mouse across any snowbank to clear the snow with cascading falling snow particles.
- **Automated Snowplow (Sleigh):** Periodically dispatches a snowplow across the snowiest target elements with configurable direction (`ltr`, `rtl`, or alternating `both`).
- **High Performance on Any Hardware:**
  - Pre-rendered offscreen snowflake sprites.
  - Flat-array spatial hash grids (`SpatialGrid`) for $O(1)$ neighbor and collision lookups.
  - Viewport-sized canvas bitmap with frustum culling.
  - Pre-allocated particle object pools (zero garbage collection spikes).
  - Automatic pause when the browser tab is hidden (`visibilitychange`).

---

## 📦 Installation

```bash
npm install snowfall-interactive-ui
```

```bash
yarn add snowfall-interactive-ui
```

```bash
pnpm add snowfall-interactive-ui
```

---

## 🚀 Framework Usage

### React / Next.js

```tsx
"use client"; // Required in Next.js App Router

import { useEffect, useRef } from "react";
import Snowfall from "snowfall-interactive-ui";

export default function SnowfallWrapper() {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Pass an array of elements (or omit for background-only snow)
    const snowfall = new Snowfall([cardRef.current], {
      plowDirection: "ltr",
      shovelRadius: 14,
    });

    return () => {
      snowfall.destroy();
    };
  }, []);

  return (
    <div ref={cardRef} className="card">
      Snow will accumulate on top of this card!
    </div>
  );
}
```

### Vue 3 / Nuxt

```vue
<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import Snowfall from "snowfall-interactive-ui";

const cardRef = ref<HTMLElement | null>(null);
let snowfall: Snowfall | null = null;

onMounted(() => {
  snowfall = new Snowfall([cardRef.value], {
    maxFlakes: 450,
    plowDirection: "both",
  });
});

onUnmounted(() => {
  snowfall?.destroy();
});
</script>

<template>
  <div ref="cardRef" class="card">
    Hover over the snowbank to shovel it away!
  </div>
</template>
```

### Angular

```typescript
import { Component, ElementRef, OnDestroy, AfterViewInit, ViewChild } from "@angular/core";
import Snowfall from "snowfall-interactive-ui";

@Component({
  selector: "app-snow-card",
  template: `<div #snowTarget class="card">Snow accumulates here</div>`,
})
export class SnowCardComponent implements AfterViewInit, OnDestroy {
  @ViewChild("snowTarget") snowTarget!: ElementRef<HTMLElement>;
  private snowfall?: Snowfall;

  ngAfterViewInit(): void {
    this.snowfall = new Snowfall([this.snowTarget.nativeElement]);
  }

  ngOnDestroy(): void {
    this.snowfall?.destroy();
  }
}
```

### Background-Only Snowfall (No Targets)

If you omit `targets` or pass an empty array, snowflakes will fall across the screen without piling up on elements:

```javascript
const snowfall = new Snowfall();
```

---

## ⚙️ Configuration Options

Pass an options object as the second argument: `new Snowfall(targets, options)`.

| Option | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `areaPerFlake` | `number` | `4500` | Screen area (px²) per snowflake. Lower values create denser snow. |
| `minFlakes` | `number` | `40` | Minimum number of snowflakes on small screens. |
| `maxFlakes` | `number` | `600` | Maximum number of snowflakes (performance cap). |
| `maxPixelRatio` | `number` | `1.5` | Device pixel ratio cap to maintain high FPS on low-end GPUs. |
| `speedBase` | `number` | `0.05` | Minimum vertical falling speed (px/ms). |
| `speedRandom` | `number` | `0.1` | Random additional vertical falling speed (px/ms). |
| `minFlakeSize` | `number` | `6` | Minimum snowflake diameter (px). |
| `maxFlakeSize` | `number` | `16` | Maximum snowflake diameter (px). |
| `snowbankStepPx` | `number` | `4` | Horizontal resolution step of the snowbank heightmap (px). |
| `snowbankGain` | `number` | `1.4` | Base snowbank height added per landed snowflake (px). |
| `snowbankMaxHeight` | `number` | `22` | Maximum snowbank height above a target element (px). |
| `plowIntervalMs` | `number` | `15000` | Delay between snowplow runs (ms). |
| `plowSpeed` | `number` | `0.25` | Horizontal speed of the snowplow across a target element (px/ms). |
| `plowWidth` | `number` | `75` | Width of the snowplow sprite (px). |
| `plowHeight` | `number` | `57` | Height of the snowplow sprite (px). |
| `plowImageUrl` | `string \| null` | CDN Sleigh PNG | Image URL, Data URL, or local path for the snowplow. |
| `plowDirection` | `"ltr" \| "rtl" \| "both"` | `"both"` | Travel direction of the snowplow. |
| `shovelEnabled` | `boolean` | `true` | Enables clearing snowbanks with the mouse cursor. |
| `shovelRadius` | `number` | `10` | Clearing radius around the cursor (px). |
| `shovelSprayCount` | `number` | `115` | Number of falling snow particles spawned per shovel stroke. |
| `shovelMaxParticles` | `number` | `800` | Maximum active shoveled particles in the object pool. |

---

## 🛠️ Instance Methods

| Method | Description |
| :--- | :--- |
| `snowfall.setTargets(targets)` | Replaces the current list of target DOM elements with a new `Iterable` (e.g., `NodeList` or `Array`). |
| `snowfall.addTarget(element)` | Dynamically registers a new `HTMLElement` to collect snow (useful when modals or cards mount). |
| `snowfall.removeTarget(element)` | Removes an `HTMLElement` and its snowbank when a component unmounts. |
| `snowfall.refresh()` | Recalculates viewport size, target coordinates, and flake count. |
| `snowfall.destroy()` | Stops the animation loop, removes the `<canvas>`, disconnects observers, and frees all memory. |

---

## 📄 License

MIT © 
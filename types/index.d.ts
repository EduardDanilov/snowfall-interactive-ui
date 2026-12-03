export interface SnowfallOptions {
  areaPerFlake?: number;
  minFlakes?: number;
  maxFlakes?: number;
  resizeThrottleMs?: number;
  gridCellSize?: number;
  maxPixelRatio?: number;
  speedBase?: number;
  speedRandom?: number;
  speedBurstThreshold?: number;
  speedBurstExtra?: number;
  minFlakeSize?: number;
  maxFlakeSize?: number;
  spinMax?: number;
  spriteVariants?: number;
  windMinMs?: number;
  windRangeMs?: number;
  windSpeedFactor?: number;
  swayFactor?: number;
  snowbankStepPx?: number;
  snowbankGain?: number;
  snowbankMaxHeight?: number;
  snowbankSpread?: number;
  plowIntervalMs?: number;
  plowSpeed?: number;
  plowWidth?: number;
  plowHeight?: number;
  plowImageUrl?: string | null;
  plowDirection?: "ltr" | "rtl" | "both";
  shovelEnabled?: boolean;
  shovelRadius?: number;
  shovelSprayCount?: number;
  shovelMaxParticles?: number;
}

export default class Snowfall {
  constructor(
    targets?: Iterable<HTMLElement | null> | null,
    options?: SnowfallOptions,
  );
  setTargets(targets: Iterable<HTMLElement | null> | null): void;
  addTarget(element: HTMLElement | null): void;
  removeTarget(element: HTMLElement | null): void;
  refresh(): void;
  destroy(): void;
}

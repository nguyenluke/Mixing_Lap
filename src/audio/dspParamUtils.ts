const lastTargetMap = new WeakMap<AudioParam, number>();

/**
 * Prevents Chromium AudioParamTimeline accumulation lag:
 * 1) Skips scheduling if target value hasn't meaningfully changed.
 * 2) Cancels prior scheduled events before scheduling the new smooth transition.
 */
export function setParamSmooth(
  param: AudioParam | undefined | null,
  target: number,
  now: number,
  timeConstant = 0.015,
  epsilon = 0.0005
): void {
  if (!param || !Number.isFinite(target)) return;
  const prev = lastTargetMap.get(param);
  if (prev !== undefined && Math.abs(prev - target) <= epsilon) {
    return;
  }
  lastTargetMap.set(param, target);
  param.cancelScheduledValues(now);
  param.setTargetAtTime(target, now, timeConstant);
}

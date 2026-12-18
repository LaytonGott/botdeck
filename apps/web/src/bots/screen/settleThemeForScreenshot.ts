export async function settleThemeForScreenshot() {
  // getAnimations flushes the pending style change. A re-render may cancel a transition.
  await Promise.allSettled(
    document
      .getAnimations()
      .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime))
      .map((animation) => animation.finished),
  );
}

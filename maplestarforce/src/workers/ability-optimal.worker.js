import { calculateAbilityOptimalStrategy } from "maple-core/ability";

self.onmessage = ({ data }) => {
  const { requestId, key, options } = data ?? {};
  try {
    const result = calculateAbilityOptimalStrategy(options);
    if (!result.error && options.allowChaos) {
      const reference = calculateAbilityOptimalStrategy({
        ...options, unlimitedCirculators: true, includePractical: false,
      });
      result.unlimitedCirculatorUses = reference.expectedCirculators.chaos ?? 0;
    }
    self.postMessage({
      requestId,
      key,
      result,
    });
  } catch (error) {
    self.postMessage({
      requestId,
      key,
      error: error instanceof Error ? error.message : String(error),
    });
  }
};

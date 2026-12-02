import { calculateAbilityOptimalStrategy, recommendedAbilityStrategy } from "maple-core/ability";
import { calculateAbilityStrategyReach } from "maple-core/ability-route-reach";

self.onmessage = ({ data }) => {
  const { requestId, key, options } = data ?? {};
  try {
    const result = calculateAbilityOptimalStrategy({ ...options, includeReachModel: true });
    if (!result.error && options.allowChaos) {
      const reference = calculateAbilityOptimalStrategy({
        ...options, unlimitedCirculators: true, includePractical: false,
      });
      result.unlimitedCirculatorUses = reference.expectedCirculators.chaos ?? 0;
    }
    if (!result.error) {
      const strategy = recommendedAbilityStrategy(result, options.useAdvanced);
      try {
        result.goalReach = calculateAbilityStrategyReach(strategy, options);
      } catch (error) {
        console.warn("어빌리티 목표 도달 비용을 계산할 수 없습니다.", error);
      }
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

import { calculateAbilityOptimalStrategy, createAbilityLinePlanner, recommendedAbilityStrategy } from "maple-core/ability";
import { calculateAbilityStrategyReach } from "maple-core/ability-route-reach";

let linePlanner;
self.onmessage = ({ data }) => {
  const { requestId, key, options } = data ?? {};
  try {
    // The line editor has a dedicated worker for the lifetime of its settings.
    if (data.lines) {
      linePlanner ??= createAbilityLinePlanner(options, data.baseline);
      self.postMessage({ requestId, result: linePlanner(data.lines) });
      return;
    }
    const result = calculateAbilityOptimalStrategy({ ...options, includeReachModel: true });
    if (!result.error && !result.complete && !result.goalReach) {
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

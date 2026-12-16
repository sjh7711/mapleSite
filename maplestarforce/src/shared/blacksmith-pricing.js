// Intervals use the star before the attempt. 20→22 covers 20→21 and 21→22.
export function stageRate(plan, star) {
  return plan.bands?.find(b => b.from <= star && star < b.to)?.rate ?? plan.rate;
}

export function quoteCost(results, plan) {
  if (!results?.length || !Number.isFinite(plan?.rate)) return null;
  let cost = 0;
  for (const entry of results) {
    if (!plan.bands?.length) cost += entry.totalCost * plan.rate / 100;
    else for (const stage of entry.stages) {
      cost += stage.expectedCost * entry.quantity * stageRate(plan, stage.star) / 100;
    }
  }
  return Number.isFinite(cost) ? Math.max(0, cost) : null;
}

export function planForQuote(raw) {
  const quote = typeof raw === "string" ? JSON.parse(raw) : raw;
  if (quote?.appliedRate == null) return null;
  const group = quote.rateGroups?.find(g => g.worlds.includes(quote.world));
  return {rate:quote.appliedRate, bands:group?.bands};
}

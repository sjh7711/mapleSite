export const HOUR = 3600000;
export const DAY = HOUR * 24;
export const dayOf = time => Math.floor((time + HOUR * 9) / DAY);

function quantile(values, fraction) {
  const index = (values.length - 1) * fraction;
  const lower = Math.floor(index);
  return values[lower] + (values[Math.ceil(index)] - values[lower]) * (index - lower);
}

function distribution(rows) {
  const sorted = rows.map(x => x.price).sort((a,b) => a - b);
  const median = quantile(sorted,0.5);
  const q1 = quantile(sorted,0.25);
  const q3 = quantile(sorted,0.75);
  // 같은 가격이 반복돼 IQR이 0에 가까운 경우에도 작은 변동은 허용한다.
  const gap = Math.max((q3 - q1) * 1.5, median * 0.05);
  return { median, low: q1 - gap, high: q3 + gap };
}

function weightedMedian(rows, now) {
  let total = 0;
  const weighted = rows.map(({ price, time }) => {
    const age = now - time;
    const weight = age < DAY ? 10 : age < 2 * DAY ? 7 : 4;
    total += weight;
    return { price, weight };
  }).sort((a,b) => a.price - b.price);
  let seen = 0;
  for (const [index, row] of weighted.entries()) {
    seen += row.weight;
    if (seen * 2 > total) return row.price;
    if (seen * 2 === total) return Math.round((row.price + weighted[index + 1].price) / 2);
  }
}

// 품목·월드별로 호출한다. 한 브라우저의 마지막 확정값만 남긴다.
export function summarize(rows, now) {
  const unique = new Map();
  let received = 0;
  for (const row of rows) {
    if (row.time <= now - 3 * DAY || row.time > now) continue;
    received += row.hits ?? 1;
    if (!unique.has(row.actor) || unique.get(row.actor).time < row.time) unique.set(row.actor,row);
  }
  const sample = [...unique.values()];
  if (!sample.length) return null;
  const fresh = sample.filter(x => x.time > now - DAY);
  const older = sample.filter(x => x.time <= now - DAY);
  const recent = fresh.length >= 5 ? distribution(fresh) : null;
  const prior = older.length >= 5 ? distribution(older) : null;
  const shift = !!(recent && prior && Math.abs(recent.median / prior.median - 1) >= 0.2);
  const range = distribution(sample);
  const kept = sample.filter(x => {
    if (sample.length < 5) return true;
    const bounds = shift ? (x.time > now - DAY ? recent : prior) : range;
    return x.price >= bounds.low && x.price <= bounds.high;
  });
  const count = kept.length;
  const excluded = sample.length - count;
  const latest = kept.filter(x => x.time > now - DAY).length;
  const wide = (range.high - range.low) / range.median > 1.2;
  const review = shift || wide || excluded > sample.length * 0.25;
  const status = count < 10 ? "부족" : review ? "검토" :
    count >= 30 && latest >= 5 ? "후보" : "참고";
  return { count, excluded, duplicates: received - sample.length, latest,
    price: weightedMedian(kept,now), status, shift, wide,
    last: sample.reduce((t,x) => Math.max(t,x.time),0) };
}

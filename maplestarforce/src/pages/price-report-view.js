export const toolLabel = { starforce: "스타포스", craft: "제작", pet: "자석펫" };
export const get = selector => document.querySelector(selector);
export function node(tag, text, cls) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
export const fmt = n => n.toLocaleString("ko-KR",{maximumFractionDigits:3});
export const exact = n => fmt(n)+" 메소";
export const money = n => n >= 1e8 ? (n/1e8).toFixed(2)+"억" : n >= 1e4 ? (n/1e4).toLocaleString("ko-KR",{minimumFractionDigits:2,maximumFractionDigits:2})+"만" : fmt(n);
export const clock = n => new Date(n+32400000).toISOString().slice(5,16).replace("T"," ");
export const dateLabel = day => new Date(day*86400000).toISOString().slice(0,10);
export function badge(status) {
  const chip = node("span",status);
  chip.dataset.status = status;
  return chip;
}
export function flags(row) {
  const reasons = [];
  if (row.shift) reasons.push("급변 감지");
  if (row.wide) reasons.push("편차 큼");
  if (row.excluded > (row.count+row.excluded)*0.25) reasons.push("이상치 25% 초과");
  return reasons;
}
export async function api(params, signal) {
  const response = await fetch("/api/admin/price-reports?"+new URLSearchParams(params),{
    cache:"no-store",signal:signal ? AbortSignal.any([signal,AbortSignal.timeout(15000)]) : AbortSignal.timeout(15000),
  });
  if (response.status === 401) location.replace("/admin/login/");
  if (!response.ok) throw new Error("시세 조회 실패");
  return response.json();
}

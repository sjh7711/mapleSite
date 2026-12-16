const normalize = text => text.normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

export function filterProducts(options, query) {
  const needle = normalize(query);
  if (!needle) return options;
  return options.filter(({ label }) => {
    const name = normalize(label);
    let from = 0;
    for (const char of needle) {
      const at = name.indexOf(char, from);
      if (at < 0) return false;
      from = at + char.length;
    }
    return true;
  });
}

const grouped = new Intl.NumberFormat("ko-KR");
// 합계는 만 단위로 표시한다. 개당 금액은 1메소 단위까지 보존한다.
export function mesoText(value, precise = false) {
  const amount = Math.round(Math.abs(value));
  const sign = value < 0 && amount ? "-" : "";
  if (amount < 10000) return sign + grouped.format(amount);
  const units = precise ? Math.floor(amount / 10000) : Math.round(amount / 10000);
  const eok = Math.floor(units / 10000);
  const man = units % 10000;
  const rest = precise ? amount % 10000 : 0;
  return sign + [eok && grouped.format(eok) + "억", man && grouped.format(man) + "만",
    rest && grouped.format(rest)].filter(Boolean).join(" ");
}

// 쉼표를 다시 배치해도 커서 오른쪽에 남아 있던 숫자 개수는 유지한다.
export function groupInput(value, caret) {
  const raw = value.replace(/[,\s]/g, "");
  if (!/^\d{0,12}$/.test(raw)) return null;
  if (!raw) return { amount: null, text: "", caret: 0 };
  const amount = Number(raw);
  const text = grouped.format(amount);
  let right = value.slice(caret).replace(/[,\s]/g, "").length;
  let offset = text.length;
  while (right && offset) {
    if (text[--offset] !== ",") right--;
  }
  if (text[offset - 1] === ",") offset--;
  return { amount, text, caret: offset };
}

const names = {
  "owned-chaos-100": "보유 놀긍 100%",
  "purchased-chaos-100": "구매 놀긍 100%",
  "purchased-chaos-60": "놀긍 60%",
};

export function resetOrder(paid, owned, stock, needsPaid) {
  if (!stock) return paid;
  if (!needsPaid) return `보유 ${owned} 100%`;
  return `보유 ${owned} 100%를 먼저 쓰고, 소진 후에는 ${paid}`;
}

function firstSteps(guide, picked, reset, expected) {
  const stat = picked.includes("+") ? `${picked} 합` : picked;
  const targets = [
    guide.attack > 0 && `공·마 +${guide.attack}`,
    guide.stat > 0 && `${stat} +${guide.stat}`,
  ].filter(Boolean);
  const order = guide.attempts.map(({ source, count }, index) =>
    index === guide.attempts.length - 1 ? names[source] : `${names[source]} 최대 ${count}장`
  ).join(" → ");
  const accept = targets.length ? `${targets.join(" · ")} 이상이면 채택합니다.` : "성공하면 채택합니다.";
  const steps = [["첫작", `리턴 없이 ${order}를 사용합니다. ${accept}`]];
  if (expected.arkInnocent100 > 1e-9) {
    const miss = targets.length
      ? targets.map((target) => `${target} 미만`).join(" 또는 ") + "이면"
      : "주문서가 실패하면";
    steps.push(["초기화", `${miss} ${reset}로 초기화한 뒤 첫작을 다시 시도합니다.`]);
  }
  return steps;
}

export function chaosSteps(result, picked, reset) {
  const { progress, strategy, expected } = result;
  const { firstGuide, initialAction, savesOwnedForLater } = strategy;
  if (!progress.remainingSlots) return [["완료", "모든 작을 완료했습니다."]];
  const steps = firstGuide ? firstSteps(firstGuide, picked, reset, expected) : [];
  const remaining = progress.remainingSlots - Number(Boolean(firstGuide));
  if (!remaining) return steps;

  const protectedWork = expected.returnScrolls > 0;
  const mixed = protectedWork && expected.unprotectedChaosScrolls > 0;
  if (mixed || savesOwnedForLater) {
    // 첫작 성공 수치나 재고가 달라질 때 아직 결정되지 않은 다음 행동을 단정하지 않는다.
    if (firstGuide) {
      steps.push(["남은 작", `첫작을 마치면 적용한 작 수와 누적 수치, 남은 보유량을 입력해 남은 ${remaining}작의 순서를 확인하세요.`]);
    } else {
      const protection = initialAction.usesReturn ? "리턴 스크롤을 적용한 뒤" : "리턴 없이";
      steps.push(["다음 작", `이번에는 ${protection} ${names[initialAction.source]}를 사용합니다. 결과와 남은 보유량을 갱신하세요.`]);
    }
    return steps;
  }

  if (protectedWork) {
    steps.push(["리턴작", `남은 ${remaining}작은 보유한 놀긍 100%에 리턴 스크롤을 적용해서 진행합니다. 놀긍 100%가 없으면 같은 방식으로 놀긍 60%를 사용합니다.`]);
  } else {
    const scroll = expected.remainder.ownedChaos100Used > 0
      ? "보유한 놀긍 100%를 먼저 사용하고 부족한 만큼 놀긍 60%를 사용합니다."
      : "놀긍 60%를 사용합니다.";
    steps.push(["남은 작", `남은 ${remaining}작은 리턴 없이 ${scroll}`]);
  }
  return steps;
}

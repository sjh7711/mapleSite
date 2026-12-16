/** 빌드 시 HTML과 브라우저 메뉴가 같은 목록·아이콘을 사용한다. */
const TOOLS = [
  { id: "starforce", name: "스타포스", href: "" },
  { id: "potential", name: "잠재능력", href: "potential/" },
  { id: "add-option", name: "추가옵션", href: "add-option/" },
  { id: "scroll", name: "주문서", href: "scroll/" },
  { id: "ability", name: "어빌리티", href: "ability/" },
  { id: "pet", name: "자석펫", href: "pet/" },
  { id: "soul", name: "소울", href: "soul/" },
  { id: "hexa-stat", name: "헥사 스탯", href: "hexa-stat/" },
  { id: "craft", name: "제작", href: "craft/" },
];

export function getTools() {
  return [...TOOLS];
}

export const TOOL_ITEM_ICONS = {
  craft: "tool-icons/wealth-potion-recipe.png",
  potential: "tool-icons/black-cube.png",
  additional: "tool-icons/white-additional-cube.png",
  "add-option": "tool-icons/black-rebirth-flame.png",
  scroll: "tool-icons/spell-trace.png",
  ability: "tool-icons/large-boss-medal.png",
  pet: "tool-icons/wisp-wonderberry.png",
  soul: "tool-icons/soul.webp",
  "hexa-stat": "tool-icons/hexa-stat.png",
};

export const TOOL_VECTOR_ICONS = {
  starforce: '<path d="m12 2.8 2.78 5.63 6.22.9-4.5 4.39 1.06 6.2L12 17l-5.56 2.92 1.06-6.2L3 9.33l6.22-.9L12 2.8Z"/>',
};

/** 하위 폴더 페이지에서는 한 단계 위가 사이트 뿌리다. */
export function rootPrefix(current) {
  return current === "starforce" ? "./" : "../";
}

// 첫 화면부터 메뉴 버튼과 두 줄 제목이 초기화 후와 같은 자리를 차지한다.
export function renderStaticToolHeader(current) {
  const tool = TOOLS.find(({ id }) => id === current);
  if (!tool) throw new Error(`계산기 제목을 찾을 수 없습니다: ${current}`);
  const title = `<span class="toolnav-toggle__label">스타포스 데브</span><span class="page__tool-name">${tool.name}</span>`;
  return `<div class="page__title-row">
          <div class="page__brand">
            <button class="toolnav-toggle" type="button" aria-label="메뉴 열기" title="메뉴" aria-controls="toolnav" aria-expanded="false" disabled>
              <span class="toolnav-toggle__icon" aria-hidden="true"><span></span><span></span><span></span></span>
            </button>
            <h1>${current === "starforce" ? `<a href="./">${title}</a>` : title}</h1>
          </div>${current === "starforce" ? "<!-- equipment-text-actions -->" : ""}
        </div>`;
}

export function renderStaticToolNav(current) {
  const root = rootPrefix(current);
  return getTools().map((tool) => {
    const itemIconPath = TOOL_ITEM_ICONS[tool.id];
    const icon = itemIconPath
      ? `<img class="toolnav__icon toolnav__icon--item" src="${root}${itemIconPath}" alt="" draggable="false" aria-hidden="true">`
      : `<svg class="toolnav__icon toolnav__icon--${tool.id}" viewBox="0 0 24 24" aria-hidden="true">${TOOL_VECTOR_ICONS[tool.id]}</svg>`;
    const active = tool.id === current ? ' aria-current="page"' : "";
    return `<a class="toolnav__item" href="${root}${tool.href}"${active} title="${tool.name}">${icon}<span class="toolnav__label">${tool.name}</span></a>`;
  }).join("\n");
}

import { MAX_TARGET, SERVICE_ITEMS, WORLDS, firstTarget, inboxTerms, rateGroups, worldText } from "./blacksmith-inbox-schema.js";

const targetCaps = Array.from({length:MAX_TARGET-1},(_,i)=>{
  const star = MAX_TARGET - 1 - i;
  return [String(star), star+"성"];
});

export function buildTerms(initial, multiplier, {node,button,input,selectBox,worldGrid}) {
  const root = node("div","quote-terms");
  const limits = node("div","quote-limits");
  const cap = selectBox("최대 목표",[["","제한 없음"],...targetCaps]);
  cap.value = initial?.maxTarget && initial.maxTarget !== MAX_TARGET ? String(initial.maxTarget) : "";
  limits.append(node("strong","","최대 목표"),cap);
  const blocked = new Set(initial?.excluded);
  const exclude = node("details","quote-worlds quote-exclude");
  const caption = node("summary");
  const tiles = node("div","quote-world-grid");
  function refreshExclusions() {
    caption.textContent = "진행 불가 장비 · " + (blocked.size ? blocked.size+"개" : "없음");
    for (const el of tiles.children) {
      el.disabled = blocked.has(el.dataset.parent);
      el.setAttribute("aria-pressed",String(el.disabled || blocked.has(el.dataset.id)));
    }
  }
  for (const item of SERVICE_ITEMS) {
    const el = button(item.name,()=>{
      if (blocked.has(item.id)) blocked.delete(item.id);
      else {
        blocked.add(item.id);
        for (const child of SERVICE_ITEMS) if (child.groupId === item.id) blocked.delete(child.id);
      }
      refreshExclusions();
    });
    el.dataset.id = item.id;
    if (item.groupId) el.dataset.parent = item.groupId;
    tiles.append(el);
  }
  refreshExclusions();
  exclude.append(caption,node("p","inbox-help","받지 않을 장비를 선택하세요. 목록 외 장비는 캐릭터에서 불러온 미분류 장비입니다."),tiles);
  root.append(limits,exclude);

  function readRate(field) {
    const value=field.value.trim();
    if (!/^(?:0?\.\d{1,2}|1(?:\.\d{1,2})?)$/u.test(value))
      throw new Error("배율은 0.80~1.20 사이로 입력해 주세요.");
    return Math.round(Number(value)*100);
  }
  function stageFields(saved) {
    const root = node("div","quote-bands");
    const entries = [];
    const hint = node("p","inbox-help","두 목표를 모두 포함합니다. 구간 밖은 기본 배율이 적용됩니다.");
    const limit = () => Number(cap.value) || MAX_TARGET;
    const star = field => /^\d{1,2}$/u.test(field.value) ? Number(field.value) : NaN;
    function nextTarget() {
      const next = entries.length ? star(entries.at(-1).to) + 1 : 22;
      let fallback;
      for (let target = 1; target <= limit(); target++) {
        if (entries.some(row => star(row.first) <= target && target <= star(row.to))) continue;
        if (target >= next) return target;
        fallback = target;
      }
      return fallback;
    }
    const add = button("스타포스 구간별 배율 설정", () => {
      const target = nextTarget();
      if (target == null) return;
      const first = append(target,target);
      refreshBands();
      first.focus();
      first.select();
    });
    function refreshBands() {
      const top = limit();
      hint.hidden = !entries.length;
      add.disabled = entries.length >= top || nextTarget() == null;
      entries.forEach(({first,to,rate,remove},i) => {
        const low = star(first), high = star(to);
        const overlaps = entries.some((row,j) => i !== j && low <= star(row.to) && star(row.first) <= high);
        const invalid = low > high || overlaps;
        first.setAttribute("aria-invalid",String(invalid || !(low >= 1 && low <= top)));
        to.setAttribute("aria-invalid",String(invalid || !(high >= 1 && high <= top)));
        for (const [field,label] of [[first,"최소 목표"],[to,"최대 목표"],[rate,"배율"],[remove,"삭제"]])
          field.setAttribute("aria-label","구간 "+(i+1)+" "+label);
      });
    }
    function append(low,high,savedRate) {
      const line = node("div","quote-band");
      const first = input("최소 목표","",2), to = input("최대 목표","",2);
      first.value = String(low);
      to.value = String(high);
      for (const field of [first,to]) {
        field.inputMode = "numeric";
        field.addEventListener("input",refreshBands);
      }
      const rate = input("구간 배율","1.09",4);
      rate.inputMode = "decimal";
      if (savedRate != null) rate.value = (savedRate/100).toFixed(2);
      const remove = button("×",()=>{
        entries.splice(entries.indexOf(entry),1);
        line.remove();refreshBands();add.focus();
      });
      const entry = {first,to,rate,remove};
      entries.push(entry);
      line.append(node("span","","목표"),first,node("span","","~"),to,node("span","","×"),rate,remove);
      root.insertBefore(line,add);
      return first;
    }
    root.append(hint,add);
    // Stored intervals use the star before the attempt. Both target inputs are inclusive.
    for (const band of saved?.bands ?? []) append(firstTarget(band),band.to,band.rate);
    refreshBands();
    return {root,refreshBands,read:()=>entries.map(({first,to,rate})=>{
      const low = star(first), high = star(to);
      if (!(low >= 1 && low <= high && high <= limit()))
        throw new Error("목표 구간을 1~"+limit()+"성 안에서 낮은 순서로 입력해 주세요.");
      return {from:low-1,to:high,rate:readRate(rate)};
    })};
  }
  const heading = node("div","quote-rate-heading");
  const rows = [];
  let isPublic = false;
  const headingLabel = node("strong");
  const baseRow = node("label","quote-rate quote-base-rate");
  const base = input("기본 배율","1.07",4);
  base.inputMode = "decimal";
  base.value = initial?.rate != null ? (initial.rate/100).toFixed(2) : multiplier().toFixed(2);
  baseRow.append(node("span","","기본 배율"),node("span","","×"),base);
  cap.addEventListener("change",()=>rows.forEach(row=>row.bands.refreshBands()));
  const add = button("+ 배율 추가", () => {
    for (const row of rows) row.setOpen(false);
    const row = appendGroup();
    row.setOpen(true);
    row.field.focus();
  });
  heading.append(headingLabel,add);
  root.append(heading,baseRow);

  function refresh() {
    baseRow.hidden = rows.length > 0 || isPublic;
    headingLabel.replaceChildren("월드별 배율");
    if (isPublic) headingLabel.append(node("span","inbox-required"," (필수)"));
    const owners = new Map();
    for (const row of rows) for (const world of row.worlds) owners.set(world,row);
    add.disabled = rows.length >= WORLDS.length;
    rows.forEach((row,index) => {
      const {field,worlds,toggle,count,bulk,grid,remove} = row;
      field.setAttribute("aria-label","배율 "+(index+1));
      remove.setAttribute("aria-label","배율 "+(index+1)+" 삭제");
      const chosen = WORLDS.filter(w=>worlds.has(w));
      const names = chosen.length > 3 && chosen.length < WORLDS.length
        ? chosen.slice(0,2).join(" · ")+" 외 "+(chosen.length-2)+"개" : worldText(chosen);
      const label = chosen.length ? names : "월드 선택";
      toggle.replaceChildren(node("span","",label));
      if (chosen.length > 1 && chosen.length < WORLDS.length) {
        toggle.append(node("span","quote-world-short",chosen[0]+" +"+(chosen.length-1)));
      }
      toggle.title = chosen.length ? worldText(chosen) : label;
      count.textContent = chosen.length+" / "+WORLDS.length+"개 선택";
      bulk.textContent = owners.size === WORLDS.length && chosen.length ? "선택 해제" :
        owners.size > chosen.length ? "남은 월드 선택" : "전체 선택";
      if (chosen.length === WORLDS.length) bulk.textContent = "전체 해제";
      bulk.disabled = owners.size === WORLDS.length && !chosen.length;
      for (const option of grid.children) {
        const world = option.dataset.world, owner = owners.get(world);
        option.setAttribute("aria-pressed",String(owner === row));
        option.classList.toggle("is-assigned",Boolean(owner && owner !== row));
        option.title = owner && owner !== row ? (owner.field.value || "다른")+"배에서 이 배율로 이동" : "";
      }
    });
  }

  function appendGroup(saved) {
    const card = node("div","quote-rate-card");
    const line = node("div","quote-rate");
    const field = input("배율","1.07",4);
    field.inputMode = "decimal";
    field.value = saved?.rate ? (saved.rate/100).toFixed(2) : rows.length ? "" : base.value;
    const remove = button("삭제",()=>{
      if (rows.length === 1 && field.value) base.value = field.value;
      rows.splice(rows.indexOf(row),1);
      card.remove();
      refresh();
      add.focus();
    });
    const chooser = node("div","quote-worlds");
    chooser.id = "quote-worlds-" + crypto.randomUUID();
    const toggle = button("", () => setOpen(chooser.hidden), "inbox-button inbox-world-trigger");
    toggle.setAttribute("aria-controls", chooser.id);
    function setOpen(open) {
      chooser.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
    }
    setOpen(false);
    line.append(toggle,node("span","","×"),field,remove);
    const actions = node("div","quote-world-actions"), count = node("span","inbox-help");
    const worlds = new Set(saved?.worlds);
    const bulk = button("전체 선택",()=>{
      const remaining = WORLDS.filter(w=>!rows.some(entry=>entry.worlds.has(w)));
      if (remaining.length) remaining.forEach(w=>worlds.add(w));
      else worlds.clear();
      refresh();
    });
    const grid = worldGrid(WORLDS, world => {
      if (worlds.has(world)) worlds.delete(world);
      else {
        for (const entry of rows) entry.worlds.delete(world);
        worlds.add(world);
      }
      refresh();
    });
    const bands = stageFields(saved);
    const row = {field,toggle,setOpen,count,bulk,grid,worlds,remove,bands};
    field.addEventListener("change",refresh);
    actions.append(count,bulk);
    chooser.append(actions,grid);
    card.append(line,chooser,bands.root);
    root.append(card);
    rows.push(row);
    refresh();
    return row;
  }

  if (initial && (initial.rateGroups || initial.worlds?.length)) {
    for (const group of rateGroups(initial)) appendGroup(group);
  }
  refresh();
  function setPublic(value) {
    isPublic = value;
    if (value && !rows.length) appendGroup().setOpen(true);
    refresh();
  }
  return {root, setPublic, read() {
    const limits = {maxTarget:cap.value ? Number(cap.value) : null,excluded:[...blocked]};
    if (isPublic && !rows.length) setPublic(true);
    if (isPublic && rows.some(row=>!row.worlds.size)) {
      const row = rows.find(row=>!row.worlds.size);
      row.setOpen(true);
      row.toggle.focus();
      throw new Error("공개하려면 각 배율에 진행 월드를 한 곳 이상 선택해 주세요.");
    }
    if (!rows.length) return inboxTerms({...limits,rate:readRate(base)});
    const groups = rows.map(({field,worlds,setOpen,bands})=>{
      if (!worlds.size) setOpen(true);
      return {worlds:[...worlds],rate:field.value.trim() ? readRate(field) : null,bands:bands.read()};
    });
    const only = groups[0];
    if (!isPublic && groups.length === 1 && !only.worlds.length && !only.bands.length)
      return inboxTerms({...limits,rate:only.rate ?? readRate(base)});
    if (groups.length === 1 && !only.bands.length && initial && !initial.rateGroups && initial.otherRate == null &&
        (initial.rate != null || initial.worlds?.length) && (only.rate == null || !only.worlds.length))
      return inboxTerms({...only,...limits});
    return inboxTerms({rateGroups:groups,...limits});
  }};
}

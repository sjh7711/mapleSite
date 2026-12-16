import {test} from "node:test";
import assert from "node:assert/strict";
import {SERVICE_ITEMS,inboxTerms,createServiceItemCheck,checkServiceItems,applicationQuote,termsText,bandText,serviceText,MAX_TARGET} from "../src/shared/blacksmith-inbox-schema.js";
import {quoteCost,planForQuote,stageRate} from "../src/shared/blacksmith-pricing.js";
import {calculateAll} from "../src/calc.js";

const bands=[{from:20,to:21,rate:108},{from:21,to:22,rate:110}];
const base={worlds:["루나"],rate:107,bands};
test("구간 경계와 월드별 예외는 겹치지 않고 기존 설정을 유지한다",()=>{
  assert.deepEqual([19,20,21,22].map(n=>stageRate(base,n)),[107,108,110,107]);
  const terms=inboxTerms({maxTarget:22,rateGroups:[base,{rate:107,worlds:["베라"]}]});
  const quote=applicationQuote(terms,3,"루나");
  assert.deepEqual(planForQuote(quote),{rate:107,bands});
  assert.match(termsText(quote),/목표 22성 ×1.10/);
  assert.equal(planForQuote(applicationQuote(terms,3,"베라")).bands,undefined);
  for (const b of [[...bands,...bands],[{from:21,to:23,rate:108}],[{from:20,to:20,rate:108}],[{from:-1,to:21,rate:105}],[{from:0,to:1,rate:121}]])
    assert.throws(()=>inboxTerms({maxTarget:22,rateGroups:[{...base,bands:b}]}));
  assert.throws(()=>inboxTerms({maxTarget:31}));
  assert.throws(()=>inboxTerms({excluded:["invalid"]}));
  assert.throws(()=>checkServiceItems({excluded:["eternal-hat"]},[{presetId:"eternal-part-top"}]));
  assert.throws(()=>checkServiceItems({excluded:["unlisted"]},[{presetId:"equipped-level-200",displayName:"미등록"}]));
});
test("기존 최고 성수 제한은 생략하되 최고 성수 도달 구간은 그대로 계산한다",()=>{
  const top=MAX_TARGET;
  const terms=inboxTerms({maxTarget:top,rateGroups:[{...base,bands:[{from:top-1,to:top,rate:115}]}]});
  assert.equal(serviceText(terms),"");
  assert.equal(serviceText({maxTarget:top-1}),"최대 "+(top-1)+"성");
  assert.equal(serviceText({...terms,excluded:["meister-ring"]}),"진행 불가 · 마이링");
  const items=[{presetId:"meister-ring",targetStar:top}];
  assert.doesNotThrow(()=>checkServiceItems(terms,items));
  assert.throws(()=>checkServiceItems({maxTarget:top-1},items),/최대/);
  const plan=planForQuote(applicationQuote(terms,1,"루나"));
  assert.equal(stageRate(plan,top-1),115);
  assert.equal(stageRate(plan,top-2),107);
});
test("여러 장비와 수량의 단계별 기댓값에 배율을 한 번씩 적용한다",()=>{
  const {results,errors,total}=calculateAll([12,20,21].map((startStar,i)=>({presetId:"giant-fear",itemLevel:200,startStar,targetStar:22,quantity:i+1,replacementEok:40})),{event:"shining",mvp:"diamond",pc:false});
  assert.equal(errors.length,0);
  const sum=results.flatMap(e=>e.stages.map(s=>e.quantity*s.expectedCost*(s.star===21?1.10:s.star===20?1.08:1.07))).reduce((a,b)=>a+b,0);
  assert.ok(Math.abs(sum-quoteCost(results,base))<0.01);
  assert.ok(Math.abs(quoteCost(results,{rate:107})-total.cost*1.07)<0.01);
  assert.ok(Math.abs(quoteCost(results,{rate:107,bands:[{from:12,to:22,rate:107}]})-total.cost*1.07)<0.01);
  assert.equal(quoteCost([],base),null);
  assert.equal(quoteCost(results,null),null);
});

test("목표 20 ~ 22는 양 끝 도달 단계를 포함하고 이웃 구간과 중복하지 않는다",()=>{
  const rows=[{from:19,to:22,rate:110},{from:22,to:23,rate:115}];
  const terms=inboxTerms({rateGroups:[{...base,bands:rows}]});
  const quote=applicationQuote(terms,1,"루나");
  const plan=planForQuote(quote);
  assert.equal(bandText(plan),"목표 20 ~ 22성 ×1.10 · 목표 23성 ×1.15");
  assert.equal(bandText({bands:[{to:22,rate:115}]}),"목표 22성 ×1.15");
  const stages=[18,19,20,21,22,23].map(star=>({star,expectedCost:100}));
  assert.deepEqual(stages.map(s=>stageRate(plan,s.star)),[107,110,110,110,115,107]);
  assert.equal(quoteCost([{stages,quantity:1}],plan),659);
  assert.throws(()=>inboxTerms({rateGroups:[{...base,bands:[rows[0],{from:21,to:23,rate:115}]}]}),/겹칩니다/);
});
test("도달 성수만 지정하면 직전 단계에만 적용하고 나머지는 기본 배율을 사용한다",()=>{
  const group={worlds:["루나"],rate:107,bands:[{to:22,rate:115},{to:20,rate:110}]};
  const terms=inboxTerms({maxTarget:22,rateGroups:[group]});
  const plan=planForQuote(applicationQuote(terms,1,"루나"));
  assert.deepEqual([18,19,20,21].map(star=>stageRate(plan,star)),[107,110,107,115]);
  const stages=[18,19,20,21].map((star,i)=>({star,expectedCost:100*(i+1)}));
  assert.equal(quoteCost([{stages,quantity:1}],plan),107+220+321+460);
  assert.throws(()=>inboxTerms({rateGroups:[{...group,bands:[...group.bands,{to:20,rate:109}]}]}));
  for(const to of [null,0,1.5,23,"21"]) assert.throws(()=>inboxTerms({maxTarget:22,rateGroups:[{...group,bands:[{to,rate:108}]}]}));
  const old=inboxTerms({rateGroups:[{...group,bands:[{from:18,to:20,rate:112}]}]});
  assert.deepEqual([18,19,20].map(star=>stageRate(old.rateGroups[0],star)),[112,112,107]);
});
test("진행 불가 장비에서 140제를 레벨 순으로 묶고 장비 식별값은 유지한다",()=>{
  assert.deepEqual(SERVICE_ITEMS.slice(-6).map(p=>p.name),["130제","135제","140제","145제","150제","목록 외 장비"]);
  assert.throws(()=>checkServiceItems({excluded:["dominator"]},[{presetId:"dominator"}]),/140제/u);
});

test("신청 장비 선택과 접수에서 같은 진행 불가 조건을 적용한다",()=>{
  assert.equal(createServiceItemCheck(),null);
  for (const [excluded, denied, allowed] of [
    [["meister-ring"], ["meister-ring"], ["dominator","daybreak-pendant"]],
    [["dominator"], ["dominator"], ["meister-ring","level-135"]],
    [["eternal-hat"], ["eternal-hat","eternal-part-top","eternal-part-hat"], ["eternal-part-cape"]],
    [["eternal-part-hat"], ["eternal-hat","eternal-part-hat"], ["eternal-part-top","eternal-glove"]],
    [["unlisted"], ["equipped-level-200"], ["giant-fear"]],
  ]) {
    const check = createServiceItemCheck(excluded);
    for (const presetId of [...denied,...allowed]) {
      const reason = check(presetId,"테스트");
      assert.equal(Boolean(reason),denied.includes(presetId));
      const validate = () => checkServiceItems({excluded},[{presetId,displayName:"테스트"}]);
      if (reason) assert.throws(validate,{message:reason});
      else assert.doesNotThrow(validate);
    }
  }
  assert.match(createServiceItemCheck(["meister-ring"])("equipped-level-140","마이링"),/진행할 수 없습니다/);
});

test("수정 신청의 장비 선택은 접수 당시의 진행 조건을 사용한다",()=>{
  const original = inboxTerms({excluded:["meister-ring"],rateGroups:[base]});
  const quote = applicationQuote(original,1,"루나");
  const current = inboxTerms({excluded:["giant-fear"],rateGroups:[base]});
  assert.ok(createServiceItemCheck(quote.excluded)("meister-ring"));
  assert.equal(createServiceItemCheck(current.excluded)("meister-ring"),"");
  assert.equal(createServiceItemCheck(quote.excluded)("giant-fear"),"");
});

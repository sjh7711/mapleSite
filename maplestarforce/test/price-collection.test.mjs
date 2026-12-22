import { test } from "node:test";
import assert from "node:assert/strict";
import { collectPrices } from "../src/shared/price-collection.js";
import { priceItems } from "../src/shared/price-reports.js";

function setup(t,tool,production=false) {
  t.mock.timers.enable({apis:["setTimeout"]});
  const requests=[],listeners={}, storage=new Map();
  const global=(name,value)=>{
    const old=Object.getOwnPropertyDescriptor(globalThis,name);
    Object.defineProperty(globalThis,name,{value,configurable:true});
    t.after(()=>old ? Object.defineProperty(globalThis,name,old) : delete globalThis[name]);
  };
  const addEventListener=(event,fn)=>{listeners[event]=fn;};
  class Input {
    constructor(item) {
      this.dataset={key:item,price:item,pricePresetId:item};
      this.value="";
      this.validity={valid:true};
    }
  }
  global("location",{origin:production?"https://starforce.pages.dev":"https://preview.test",
    pathname:production?"/pet/":"/starforce/",hash:"",search:""});
  global("window",{addEventListener});
  global("document",{addEventListener,querySelector:()=>null,activeElement:null});
  global("localStorage",{getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)});
  global("HTMLInputElement",Input);
  global("fetch",async(url,opts)=>requests.push({url,opts,body:JSON.parse(opts.body)}));
  collectPrices(tool);
  const edit=(item,value,confirm=true,isTrusted=true)=>{
    const target=new Input(item);
    document.activeElement=target;
    listeners.focusin({target});
    target.value=value;
    listeners.input({target,isTrusted});
    if(confirm) listeners.blur({target});
  };
  return {requests,edit,leave:listeners.pagehide,tick:ms=>t.mock.timers.tick(ms)};
}

test("첫 확정 10초 뒤에 마지막 가격만 보내고 페이지를 떠날 때 미확정 편집도 한 번만 보낸다",t=>{
  const {edit,tick,requests,leave}=setup(t,"pet");
  edit("lunaSweetEokPrice","18");
  tick(9000);
  edit("lunaSweetEokPrice","19.05");
  edit("lunaDreamEokPrice","0.31");
  tick(999);
  assert.equal(requests.length,0);
  tick(1);
  assert.equal(requests.length,1);
  assert.equal(requests[0].url,"/starforce/api/price-reports/report");
  assert.deepEqual(requests[0].body,{tool:"pet",values:[
    {item:"lunaSweetEokPrice",price:1905000000},{item:"lunaDreamEokPrice",price:31000000}]});
  edit("lunaSweetEokPrice","22",false);
  leave(); leave(); tick(10001);
  assert.equal(requests.length,2);
  assert.equal(requests[1].opts.keepalive,true);
  assert.equal(requests[1].body.values[0].price,2200000000);
});

test("제작·스타포스의 자동 입력, 공유, 잘못된 가격은 수집하지 않는다",t=>{
  for(const tool of ["craft","starforce"]) {
    const {edit,tick,requests}=setup(t,tool);
    const item=priceItems[tool].keys().next().value;
    edit(item,"300",true,false);
    edit(item,"0");
    edit("not-in-catalog","99");
    location.hash="#share=a";
    edit(item,"33");
    location.hash="";
    tick(10000);
    assert.equal(requests.length,0);
    edit(item,"10");
    tick(10000);
    assert.equal(requests[0].body.values[0].price,tool==="craft"?10:1000000000);
    t.mock.timers.reset();
  }
});

test("운영에서는 VM에 가격만 직접 전송하고 쿠키와 현재 페이지 주소는 전달하지 않는다",t=>{
  const {edit,tick,requests}=setup(t,"pet",true);
  for(const value of ["10","11"]) {
    edit("lunaSweetEokPrice",value);
    tick(10000);
  }
  assert.equal(requests.length,2);
  assert.equal(requests[0].url,"https://maple.hoegifarm.duckdns.org/starforce-prices/api/report");
  assert.equal(requests[0].opts.credentials,"omit");
  assert.equal(requests[0].opts.referrerPolicy,"no-referrer");
  assert.match(requests[0].opts.headers["Content-Type"],/^text\/plain/);
  assert.match(requests[0].body.client,/^[a-f0-9]{32}$/);
  assert.equal(requests[0].body.client,requests[1].body.client);
});

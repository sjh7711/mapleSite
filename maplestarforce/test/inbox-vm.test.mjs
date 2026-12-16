import assert from 'node:assert/strict';
import {before,after,test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {build} from 'esbuild';
import http from 'node:http';
import {openInboxDatabase} from '../../services/blacksmith-inbox/sqlite.mjs';
import {createInboxServer} from '../../services/blacksmith-inbox/server.mjs';
import {createTrafficLimiter} from '../../services/blacksmith-inbox/traffic.mjs';

let directory,db,server,verifier,url,handlers;
const config={frontendOrigin:'https://preview.starforce.pages.dev',proxyKey:'1'.repeat(64),bridgeToken:'2'.repeat(64),sitekey:'fixture-only'};
const hash=s=>createHash('sha256').update(s).digest('hex'),room='a'.repeat(24),owner='b'.repeat(64),applicant='c'.repeat(64),client='d'.repeat(64);
const items=[{presetId:'giant-fear',itemLevel:200,startStar:12,targetStar:21,quantity:1}];
before(async()=>{
  directory=await mkdtemp(join(tmpdir(),'inbox-vm-test-'));
  await build({stdin:{resolveDir:fileURLToPath(new URL('../',import.meta.url)),contents:`export {onRequest as publicApi} from './functions/api/blacksmith-inboxes/[[path]].ts';export {handleInboxAdmin as adminApi} from './functions/api/admin/blacksmith-inboxes/[[path]].ts';`},bundle:true,format:'esm',platform:'node',outfile:join(directory,'handlers.mjs')});
  handlers=await import(join(directory,'handlers.mjs'));
  verifier=http.createServer(async(req,res)=>{assert.equal(req.headers.authorization,`Bearer ${config.bridgeToken}`);let text='';for await(const chunk of req)text+=chunk;const body=JSON.parse(text);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({success:body.token==='fixture-valid',action:body.action,hostname:'preview.starforce.pages.dev'}));});
  await new Promise(r=>verifier.listen(0,'127.0.0.1',r));config.verifyUrl=`http://127.0.0.1:${verifier.address().port}`;
  db=await openInboxDatabase(join(directory,'test.sqlite'),fileURLToPath(new URL('../migrations/blacksmith-inbox',import.meta.url)));
  await db.prepare('INSERT INTO blacksmith_inboxes(id,name,owner_hash,creator_hash,created_at,expires_at) VALUES (?,?,?,?,?,?)').bind(room,'테스트 대장장이',hash(`${room}:${owner}`),'creator',Date.now(),Date.now()+43200000).run();
  server=createInboxServer({database:db,handlers,config,relay:{isBlocked:ip=>ip==='203.0.113.8'},country:{isAllowed:ip=>ip!=='203.0.113.9'}});await new Promise(r=>server.listen(0,'127.0.0.1',r));url=`http://127.0.0.1:${server.address().port}`;
});
after(async()=>{await new Promise(r=>server?.close(r));await new Promise(r=>verifier?.close(r));await db?.close();await rm(directory,{recursive:true,force:true});});
function call(path,{method='GET',headers={},body}={}){return fetch(url+path,{method,headers:{Origin:config.frontendOrigin,'X-Inbox-Proxy-Key':config.proxyKey,'X-Inbox-Verified-IP':'192.0.2.1','X-Inbox-Client':client,'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});}
const api='/api/blacksmith-inboxes';
test('VM 숫자 캐시는 공개 목록, 실제 정원 판정과 요청 제한에 영향을 주지 않는다',async()=>{
  const id=randomUUID().replaceAll('-','').slice(0,24);
  const count=api+'/directory?countOnly=1';
  const headers={'X-Inbox-Client':'7'.repeat(64),'X-Inbox-Verified-IP':'192.0.2.71'};
  await db.prepare('INSERT INTO blacksmith_inboxes(id,name,owner_hash,created_at,expires_at,discord_invite) VALUES (?,?,?,?,?,?)')
    .bind(id,'집계 검증',hash(id+':'+owner),Date.now(),Date.now()+43200000,'https://discord.gg/Test').run();
  try {
    const first=await call(count,{headers});
    assert.equal(first.headers.get('cache-control'),'no-store');
    assert.equal((await first.json()).availableCount,1);
    const insert=db.prepare('INSERT INTO blacksmith_requests(id,inbox_id,nickname,items,item_count,fingerprint,status,created_at) VALUES (?,?,?,?,1,?,?,?)');
    await db.batch(Array.from({length:50},(_,i)=>insert.bind(randomUUID(),id,'대기'+i,JSON.stringify(items),'hash'+i,'waiting',Date.now())));
    const cached=await (await call(count)).json();
    assert.equal(cached.availableCount,1);
    assert.equal(cached.stale,false);
    const list=await (await call(api+'/directory')).json();
    assert.equal(list.rooms.find(r=>r.id===id).full,true);
    const submit=await call(api+'/'+id+'/requests',{method:'POST',headers:{'X-Inbox-Applicant':'8'.repeat(64),'X-Inbox-Verified-IP':'192.0.2.72'},
      body:{id:randomUUID(),nickname:'마감검증',items,token:'fixture-valid'}});
    assert.equal(submit.status,409);
    for(let i=1;i<60;i++)assert.equal((await call(count,{headers})).status,200);
    assert.equal((await call(count,{headers})).status,429);
    assert.equal((await call(api+'/managed?includeCount=1',{headers})).status,429);
  } finally {await db.prepare('DELETE FROM blacksmith_inboxes WHERE id=?').bind(id).run();}
});
test('VM 관리자 숨김은 신청 및 일시정지와 독립적이고 진행자가 재공개해도 유지된다',async t=>{
  config.discord={clientId:'123456789012345678'};
  t.after(()=>{delete config.discord;});
  const id=randomUUID().replaceAll('-','').slice(0,24),listing={worlds:['루나'],rate:107,discord:'https://discord.gg/VMTest',promotion:'테스트'};
  const admin='/internal/admin/api/admin/blacksmith-inboxes',headers={'X-Inbox-Bridge':config.bridgeToken,'X-Inbox-Frontend':config.frontendOrigin,'X-Inbox-Visitor-IP':'192.0.2.1'};
  const session=hash(randomUUID());
  const update=body=>call(api+'/'+id,{method:'PATCH',headers:{Cookie:'__Secure-sf_profile='+session},body});
  const getAdmin=async status=>(await (await call(admin+'?status='+status,{headers})).json()).inboxes.find(r=>r.id===id);
  const listed=async()=>(await (await call(api+'/directory')).json()).rooms.find(r=>r.id===id);
  const moderate=(action,listingVersion,lastReport=0)=>call(admin+'/'+id+'/moderation',{method:'PATCH',headers,body:{action,listingVersion,lastReport}});
  const expiry=Date.now()+43200000;
  await db.prepare('INSERT INTO blacksmith_inboxes(id,name,owner_hash,created_at,expires_at) VALUES (?,?,?,?,?)').bind(id,'숨김 검증',hash(id+':'+owner),Date.now(),expiry).run();
  try {
    await db.prepare("INSERT INTO blacksmith_profiles(id,subject_hash) VALUES(?,?)").bind(id,randomUUID()).run();
    await db.prepare("UPDATE blacksmith_inboxes SET profile_id=? WHERE id=?").bind(id,id).run();
    await db.prepare("INSERT INTO blacksmith_profile_sessions VALUES(?,?,?,?)").bind(hash("session:"+session),id,"fixture",expiry).run();
    await update({listing});assert.equal((await listed()).listingVersion,2);
    const report=()=>call(api+'/'+id+'/report',{method:'POST',body:{listingVersion:2,reason:'privacy'}});
    assert.equal((await report()).status,201);
    const reported=await getAdmin('reported');
    assert.equal((await moderate('hide',2,reported.reports[0].lastReport)).status,200);
    assert.equal(await listed(),undefined);
    assert.equal((await report()).status,404);
    const publicInfo=await (await call(api+'/'+id+'/public')).json();
    assert.equal(publicInfo.accepting,true);assert.equal(publicInfo.expiresAt,expiry);assert.equal(publicInfo.discord,undefined);
    assert.equal((await update({listingHidden:false})).status,400);
    await update({accepting:false});await update({listing:null});await update({listing});
    assert.equal(await listed(),undefined);
    const hidden=await getAdmin('hidden');
    assert.equal(hidden.listingHidden,true);
    assert.equal((await moderate('restore',hidden.listingVersion)).status,200);
    assert.equal((await listed()).accepting,false);
    assert.equal((await moderate('hide',(await listed()).listingVersion)).status,200);
    await update({listing:null});
    assert.equal((await moderate('restore',(await getAdmin('hidden')).listingVersion)).status,200);
    assert.equal(await listed(),undefined);
  } finally {await db.prepare('DELETE FROM blacksmith_inboxes WHERE id=?').bind(id).run();}
});
test('foreign applicants are notified and cannot submit/edit, even when spoofing country headers',async()=>{
  const headers={'X-Inbox-Verified-IP':'203.0.113.9','X-Inbox-Applicant':applicant,'CF-IPCountry':'KR'};
  const data=await(await call(`${api}/${room}/my-request`,{headers})).json();
  assert.equal(data.ipRestricted,true);assert.equal(data.ipRestriction,'foreign');
  for(const [path,method] of [[`${api}/${room}/requests`,'POST'],[`${api}/${room}/my-request`,'PATCH']]){
    const response=await call(path,{method,headers,body:{}});
    assert.equal(response.status,403);assert.match((await response.json()).error,/해외 IP/u);
  }
  // Country policy does not intercept applicant withdrawal or public room reads.
  const withdrawn=await call(`${api}/${room}/my-request`,{method:'DELETE',headers,body:{id:randomUUID()}});
  assert.notEqual(withdrawn.status,403);
  assert.equal((await call(`${api}/${room}/public`,{headers})).status,200);
});
test('VM resolves exact blacksmith names without exposing private fields', async()=>{
  const response=await call(api+'/lookup',{method:'POST',body:{name:'테스트 대장장이',token:'fixture-valid'}});
  assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{room:{id:room,name:'테스트 대장장이'}});
  assert.equal((await call(api+'/lookup',{method:'POST',body:{name:'테스트',token:'fixture-valid'}})).status,404);
});
test('VM SQLite atomically limits different browser creations to one active inbox per IP',async()=>{
  const ip='192.0.2.44';
  const responses=await Promise.all(['e','f'].map((value,i)=>call(api,{method:'POST',headers:{'X-Inbox-Verified-IP':ip,'X-Inbox-Client':value.repeat(64)},body:{name:`VM IP 제한 ${i}`,token:'fixture-valid'}})));
  assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
  const created=await responses.find(r=>r.status===201).json();
  const denied=await responses.find(r=>r.status===409).json();assert.match(denied.error,/같은 IP/);assert.equal(denied.browserToken,undefined);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM blacksmith_inboxes WHERE creator_ip_hash=?').bind(hash(`create-ip:${ip}`)).first()).n,1);
  await db.prepare('DELETE FROM blacksmith_inboxes WHERE id=?').bind(created.id).run();
});
test('VM connects legacy private browsers by verified creator IP and rechecks direct and bridged management',async()=>{
  const ip='192.0.2.45',headers={'X-Inbox-Verified-IP':ip,'X-Inbox-Client':hash('discovery-owner')};
  const first=api+'/managed?includeCount=1';
  const initial=await call(first,{headers});
  assert.equal(initial.status,200);
  assert.equal(initial.headers.get('cache-control'),'no-store');
  const visitor=await initial.json();
  assert.equal(visitor.room,null);
  assert.ok(Number.isInteger(visitor.count.availableCount));
  assert.equal((await call(first,{headers:{...headers,'X-Inbox-Client':'invalid'}})).status,401);
  const created=await(await call(api,{method:'POST',headers,body:{name:'VM IP 관리',token:'fixture-valid'}})).json();
  await db.prepare("UPDATE blacksmith_inboxes SET device_only=0 WHERE id=?").bind(created.id).run(); // legacy
  const incognito={...headers,'X-Inbox-Client':'8'.repeat(64)};
  try {
    const discovered=await call(api+'/managed',{headers:incognito});
    assert.equal(discovered.status,200);assert.equal(discovered.headers.get('cache-control'),'no-store');
    const body=await discovered.json();assert.equal(body.room.id,created.id);
    assert.deepEqual(await(await call(first,{headers:incognito})).json(),body);
    for(const secret of ['browserToken','owner_hash','creator_ip_hash',created.browserToken,ip])assert.ok(!JSON.stringify(body).includes(secret));
    assert.equal((await call(`${api}/${created.id}`,{headers:incognito})).status,200);
    assert.equal((await call(`${api}/${created.id}`,{method:'PATCH',headers:incognito,body:{accepting:false}})).status,200);
    assert.equal((await(await call(first,{headers:incognito})).json()).room.accepting,false);
    const forged={'CF-Connecting-IP':ip,'X-Forwarded-For':ip};
    assert.deepEqual(await(await call(api+'/managed',{headers:forged})).json(),{room:null});
    assert.equal((await call(`${api}/${created.id}`,{headers:forged})).status,401);
    const bridge={'X-Inbox-Bridge':config.bridgeToken,'X-Inbox-Frontend':config.frontendOrigin,'X-Inbox-Visitor-IP':ip};
    assert.equal((await call(`/internal/public${api}/${created.id}`,{headers:bridge})).status,200);
    assert.equal((await call(`/internal/public${api}/${created.id}`,{headers:{...bridge,'X-Inbox-Visitor-IP':'192.0.2.46'}})).status,401);
    assert.equal((await call(`${api}/${created.id}`,{headers:{Authorization:`Bearer ${created.browserToken}`}})).status,200);
    assert.equal((await call(`${api}/${created.id}`,{method:'DELETE',headers:incognito})).status,200);
    assert.deepEqual(await(await call(api+'/managed',{headers:incognito})).json(),{room:null});
  } finally {await db.prepare('DELETE FROM blacksmith_inboxes WHERE id=?').bind(created.id).run();}
});
test('VM discovery follows committed changes, expiration and index order',async()=>{
  const ip='192.0.2.89',headers={'X-Inbox-Verified-IP':ip,'X-Inbox-Client':'9'.repeat(64)};
  const discover=async()=> (await(await call(api+'/managed',{headers})).json()).room;
  const id=randomUUID().replaceAll('-','').slice(0,24);
  const key=hash('create-ip:'+ip),now=Date.now();
  const plan=await db.prepare('EXPLAIN QUERY PLAN SELECT id,name,accepting,revision,expires_at FROM blacksmith_inboxes WHERE creator_ip_hash=? AND expires_at>? ORDER BY created_at DESC,id DESC LIMIT 1').bind(key,now).all();
  assert.match(plan.results.map(r=>r.detail).join(' '),/blacksmith_creator_ip_discovery/);
  assert.equal(await discover(),null);
  const insert=db.prepare('INSERT INTO blacksmith_inboxes(id,name,owner_hash,creator_ip_hash,created_at,expires_at) VALUES (?,?,?,?,?,?)')
    .bind(id,'기간 확인',hash(id),key,now,now+60000);
  const before=db.membershipVersion;
  await assert.rejects(db.batch([insert,insert]));
  assert.equal(db.membershipVersion,before);
  await insert.run();
  try {
    assert.equal((await discover()).id,id);
    const expire=db.prepare('UPDATE blacksmith_inboxes SET expires_at=? WHERE id=?');
    await expire.bind(now-1,id).run();
    assert.equal(await discover(),null);
    await expire.bind(now+60000,id).run();
    assert.equal((await discover()).id,id);
  } finally {await db.prepare('DELETE FROM blacksmith_inboxes WHERE id=?').bind(id).run();}
  assert.equal(await discover(),null);
});
test('SQLite batches rollback atomically and persist through reopen',async()=>{
  await assert.rejects(db.batch([db.prepare("INSERT INTO blacksmith_limits VALUES ('rollback',1,1)"),db.prepare("INSERT INTO missing_table VALUES (1)")]));
  assert.equal(await db.prepare("SELECT * FROM blacksmith_limits WHERE key_hash='rollback'").first(),null);
  const result=await db.prepare("INSERT INTO blacksmith_limits VALUES ('persist',2,3)").run();assert.equal(result.meta.changes,1);
  const reopened=await openInboxDatabase(join(directory,'test.sqlite'),fileURLToPath(new URL('../migrations/blacksmith-inbox',import.meta.url)));
  try{assert.equal((await reopened.prepare("SELECT attempts FROM blacksmith_limits WHERE key_hash='persist'").first()).attempts,2);}finally{await reopened.close();}
});
test('VM accepts exact preview CORS preflight and rejects origin/header spoofing',async()=>{
  assert.equal((await call(api+'/config',{headers:{Origin:'https://attacker.test'}})).status,403);
  assert.equal((await call(api+'/config',{headers:{'X-Inbox-Proxy-Key':'wrong','CF-Connecting-IP':'192.0.2.1'}})).status,403);
  const response=await call(api+'/config',{method:'OPTIONS',headers:{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'content-type,x-inbox-applicant'}});
  assert.equal(response.status,204);assert.equal(response.headers.get('access-control-allow-origin'),config.frontendOrigin);
  assert.equal((await call(api+'/config',{method:'OPTIONS',headers:{'Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'x-inbox-bridge'}})).status,403);
  assert.equal((await call(api+'/config',{method:'POST',body:'x'.repeat(48001)})).status,413);
});
test('VM uses server bot verifier, preserves applicant privacy and completion timestamp',async()=>{
  const id=randomUUID(),headers={'X-Inbox-Applicant':applicant};
  // A real equipment preset from the public registry, with no submitted prices.
  const equipment=items;
  const invalid=await call(`${api}/${room}/requests`,{method:'POST',headers,body:{id,nickname:'신청자',items:equipment,token:'invalid'}});
  assert.equal(invalid.status,403,await invalid.clone().text());
  const response=await call(`${api}/${room}/requests`,{method:'POST',headers,body:{id,nickname:'신청자',items:equipment,token:'fixture-valid'}});
  assert.equal(response.status,201,await response.clone().text());
  const complete=await call(`${api}/${room}/requests/${id}`,{method:'PATCH',headers:{Authorization:`Bearer ${owner}`},body:{status:'done'}});assert.equal(complete.status,200,await complete.clone().text());
  const mine=await (await call(`${api}/${room}/my-request`,{headers})).json();assert.equal(mine.application,null);assert.equal(mine.completed.id,id);assert.ok(Math.abs(Date.now()-mine.completed.completedAt)<5000);
  const other=await (await call(`${api}/${room}/my-request`,{headers:{'X-Inbox-Applicant':'e'.repeat(64)}})).json();assert.equal(other.completed,null);
});
test('administrator core is accessible only via authenticated server bridge',async()=>{
  assert.equal((await call('/internal/admin/api/admin/blacksmith-inboxes')).status,401);
  assert.equal((await call('/api/admin/blacksmith-inboxes')).status,404);
  const response=await call('/internal/admin/api/admin/blacksmith-inboxes',{headers:{'X-Inbox-Bridge':config.bridgeToken,'X-Inbox-Frontend':config.frontendOrigin,'X-Inbox-Visitor-IP':'192.0.2.1'}});
  assert.equal(response.status,200,await response.clone().text());assert.equal((await response.json()).inboxes[0].name,'테스트 대장장이');
});
test('VM administrator reads active equipment through the private bridge without leaking capabilities',async()=>{
  const id='9'.repeat(24),requestId=randomUUID(),now=Date.now();
  await db.prepare('INSERT INTO blacksmith_inboxes(id,name,owner_hash,creator_hash,created_at,expires_at) VALUES (?,?,?,?,?,?)')
    .bind(id,'활성 내역 검증',hash(`${id}:${owner}`),'detail-private-creator',now,now+43200000).run();
  await db.prepare('INSERT INTO blacksmith_requests(id,inbox_id,nickname,items,item_count,fingerprint,status,created_at,applicant_hash,submitter_ip_hash) VALUES (?,?,?,?,1,?,?,?,?,?)')
    .bind(requestId,id,'장비 검증 신청자',JSON.stringify(items),'private-fingerprint','working',now,'private-applicant-hash','private-ip-hash').run();
  const path='/internal/admin/api/admin/blacksmith-inboxes/'+id+'/requests';
  assert.equal((await call(path)).status,401);
  const response=await call(path,{headers:{'X-Inbox-Bridge':config.bridgeToken,'X-Inbox-Frontend':config.frontendOrigin,'X-Inbox-Visitor-IP':'192.0.2.1'}});
  assert.equal(response.status,200,await response.clone().text());assert.equal(response.headers.get('cache-control'),'no-store');
  const text=await response.clone().text(),data=await response.json();
  assert.equal(data.total,1);assert.equal(data.requests[0].status,'working');assert.deepEqual(data.requests[0].items,items);
  assert.equal(data.requests[0].canBlock,true);
  for(const secret of ['private-','owner_hash','applicant_hash','submitter_ip_hash',owner]) assert.ok(!text.includes(secret),secret);
  const block=path+'/'+requestId+'/block',body={version:0};
  assert.equal((await call(block,{method:'POST',body})).status,401);
  const blocked=await call(block,{method:'POST',body,headers:{'X-Inbox-Bridge':config.bridgeToken,'X-Inbox-Frontend':config.frontendOrigin,'X-Inbox-Visitor-IP':'192.0.2.1'}});
  assert.equal(blocked.status,200,await blocked.clone().text());
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM blacksmith_requests WHERE inbox_id=?').bind(id).first()).n,0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM blacksmith_applicant_blocks WHERE inbox_id=?').bind(id).first()).n,1);
  await db.prepare('DELETE FROM blacksmith_inboxes WHERE id=?').bind(id).run();
});
test('Private Relay restrictions use verified IP, deny submit/edit and retain read access',async()=>{
  const headers={'X-Inbox-Verified-IP':'203.0.113.8','X-Inbox-Applicant':applicant};
  const read=await call(`${api}/${room}/my-request`,{headers});assert.equal(read.status,200);assert.equal((await read.json()).ipRestricted,true);
  for(const [path,method] of [[`${api}/${room}/requests`,'POST'],[`${api}/${room}/my-request`,'PATCH']]) {
    const response=await call(path,{method,headers,body:{}});assert.equal(response.status,403);assert.match((await response.json()).error,/신청 불가능한 IP/);
  }
  const normal=await call(`${api}/${room}/my-request`,{headers:{'X-Inbox-Applicant':applicant,'CF-Connecting-IP':'203.0.113.8','X-Forwarded-For':'203.0.113.8'}});
  assert.equal((await normal.json()).ipRestricted,false);
  const bridged=await call(`/internal/public${api}/${room}/my-request`,{headers:{...headers,'X-Inbox-Bridge':config.bridgeToken,'X-Inbox-Frontend':config.frontendOrigin,'X-Inbox-Visitor-IP':'203.0.113.8'}});
  assert.equal((await bridged.json()).ipRestricted,true);
});
test('VM minute limiter enforces read/write windows and recovers after idle capacity',async()=>{
  let now=0;const limiter=createTrafficLimiter({now:()=>now,maxKeys:2});
  const request=()=>limiter.fetch('',{method:'POST',headers:{'X-Traffic-IP':'ip','X-Traffic-Client':'client'}});
  for(let i=0;i<20;i++)assert.equal((await request()).status,204);
  assert.equal((await request()).status,429);now=60001;assert.equal((await request()).status,204);
  now=120002;assert.equal((await limiter.fetch('',{method:'GET',headers:{'X-Traffic-IP':'other','X-Traffic-Client':'other'}})).status,204);
});

test('Discord PKCE, profile ownership across devices, private rooms, recovery and deletion',async t=>{
  const path=api+'/discord';
  const frontend=config.frontendOrigin, callback=frontend+'/starforce'+path+'/callback';
  const original=globalThis.fetch;
  let subject='111111111111111111', challenge, exchanges=0;
  config.discord={clientId:'123456789012345678',redirect:callback,salt:'9'.repeat(64)};
  t.after(()=>{delete config.discord;});
  t.mock.method(globalThis,'fetch',async (input,opts)=>{
    if(input==='https://discord.com/api/oauth2/token'){
      exchanges++;
      assert.equal(opts.body.get('redirect_uri'),callback);
      assert.equal(opts.body.has('client_secret'),false);
      assert.equal(createHash('sha256').update(opts.body.get('code_verifier')).digest('base64url'),challenge);
      return Response.json({access_token:'fixture-access',token_type:'Bearer',scope:'identify'});
    }
    if(input==='https://discord.com/api/v10/users/@me'){
      assert.equal(opts.headers.Authorization,'Bearer fixture-access');
      return Response.json({id:subject,username:'example'});
    }
    return original(input,opts);
  });
  const browser=(tag,cookie)=>({'X-Inbox-Client':hash(tag),'X-Inbox-Verified-IP':'192.0.2.'+tag,...(cookie?{Cookie:cookie}:{})});
  const login=async (tag,blocked=false)=>{
    const start=await call(path+'/start',{method:'POST',headers:browser(tag),body:{}});
    assert.equal(start.status,200);
    const u=new URL((await start.json()).url);
    assert.equal(u.origin,'https://discord.com');
    assert.equal(u.searchParams.get('scope'),'identify');
    assert.equal(u.searchParams.get('code_challenge_method'),'S256');
    challenge=u.searchParams.get('code_challenge');
    const cookie=start.headers.get('set-cookie').split(';')[0];
    const exchange=(pair,state=u.searchParams.get('state'))=>original(url+path+'/callback?code=fixture&state='+state,
      {headers:{'X-Inbox-Proxy-Key':config.proxyKey,'X-Inbox-Verified-IP':'192.0.2.'+tag,Cookie:pair},redirect:'manual'});
    assert.match((await exchange('')).headers.get('location'),/expired$/);
    assert.match((await exchange(cookie,'0'.repeat(64))).headers.get('location'),/expired$/);
    const result=await exchange(cookie);
    assert.equal(result.status,303);
    if(blocked){
      assert.equal(result.headers.get('location'),frontend+'/starforce/#smith-login-blocked');
      assert.ok(!result.headers.getSetCookie().some(v=>v.startsWith('__Secure-sf_profile=')));
      return;
    }
    assert.equal(result.headers.get('location'),frontend+'/starforce/#smith-login-ok');
    const session=result.headers.getSetCookie().find(v=>v.startsWith('__Secure-sf_profile='));
    assert.match(session,/HttpOnly/);assert.match(session,/Secure; HttpOnly; SameSite=Lax/);
    assert.match(session,/Path=\/starforce\/api\/blacksmith-inboxes;/);
    assert.match((await exchange(cookie)).headers.get('location'),/expired$/);
    return browser(tag,session.split(';')[0]);
  };
  const account=async headers=>(await call(path+'/profile',{headers})).json();
  const a=await login('151'), b=await login('152');
  const p=(await account(a)).profile, profileId=p.id;
  assert.equal((await account(b)).profile.id,profileId);
  subject='222222222222222222';
  const other=await login('153');
  assert.equal(exchanges,3);
  assert.notEqual((await account(other)).profile.id,profileId);
  assert.equal((await call(path+'/ledger?profileId='+profileId,{headers:a})).status,404);
  const listing={discord:'https://discord.gg/ProfileTest',promotion:'오픈 테스트',worlds:['루나'],rate:107};
  const profile=(headers,method,body={profileId})=>call(path+'/profile',{method,headers,body});
  assert.equal((await profile(other,'PATCH',{profileId,name:'test'})).status,401);
  const defaults={discord:"",promotion:"초대 링크 없이 저장",maxTarget:22};
  assert.equal((await profile(a,'PATCH',{profileId,name:'고정 테스트',listing:defaults})).status,200);
  assert.deepEqual((await account(b)).profile.listing,defaults);
  assert.equal((await profile(a,'PATCH',{profileId,name:'고정 테스트',listing})).status,200);
  assert.deepEqual((await account(b)).profile.listing,listing);
  const create=headers=>call(api,{method:'POST',headers,body:{profileId,token:'fixture-valid',name:'고정 테스트',listing}});
  assert.equal((await create(other)).status,401);
  assert.equal((await call(api,{method:'POST',headers:a,body:{profileId,token:'fixture-valid',name:'공개',listing:{...listing,worlds:[]}}})).status,400);
  const response=await create(a);
  assert.equal(response.status,201,await response.clone().text());
  const first=await response.json();
  assert.equal(first.managedByProfile,true);assert.equal(first.browserToken,undefined);
  assert.equal((await account(b)).room.id,first.id);
  const managed = async headers => (await (await call(api+'/managed?includeCount=1',{headers})).json()).room;
  assert.deepEqual(await managed(b),first);
  assert.equal(await managed(browser('152')),null);
  assert.equal(await managed({...other,'X-Inbox-Verified-IP':'192.0.2.152'}),null);
  const get=async()=> (await call(api+'/profiles/'+profileId)).json();
  const one=await get();
  assert.equal(one.rooms.length,1);assert.equal(one.rooms[0].id,first.id);
  assert.doesNotMatch(JSON.stringify(one),/example|111111111111111111|session|hash/i);
  const endpoint=api+'/'+first.id;
  assert.equal((await call(endpoint,{headers:b})).status,200);
  for(const headers of [browser('151'),other])assert.equal((await call(endpoint,{headers})).status,401);
  assert.equal((await profile(a,'DELETE')).status,409);
  const update=body=>call(endpoint,{method:'PATCH',headers:a,body});
  await update({accepting:false});assert.equal((await get()).rooms[0].accepting,false);
  await update({listing:null});assert.deepEqual((await get()).rooms,[]);
  assert.equal((await account(a)).profile.listing.rate,107);
  await update({listing:{...listing,rate:109}});
  assert.equal((await account(b)).profile.listing.rate,109);
  const rateGroups=[{worlds:['루나','챌린저스2'],rate:107},{worlds:['스카니아'],rate:108},{worlds:['크로아'],rate:109}];
  const grouped={discord:listing.discord,promotion:listing.promotion,rateGroups};
  assert.equal((await update({listing:grouped})).status,200);
  assert.deepEqual((await account(b)).profile.listing,grouped);
  assert.deepEqual((await get()).rooms[0].rateGroups,rateGroups);
  await db.prepare("UPDATE blacksmith_inboxes SET listing_hidden=1 WHERE id=?").bind(first.id).run();
  assert.deepEqual((await get()).rooms,[]);
  assert.equal((await call(path+'/logout',{method:'POST',headers:a,body:{}})).status,200);
  assert.equal((await call(endpoint,{headers:a})).status,401);
  assert.equal(await managed(a),null);
  assert.deepEqual(await managed(b),first);
  assert.equal((await call(endpoint,{headers:b,method:'DELETE'})).status,200);
  assert.deepEqual((await get()).rooms,[]);
  assert.equal((await account(b)).profile.id,profileId);
  const second=await (await create(b)).json();
  assert.notEqual(second.id,first.id);
  assert.deepEqual(await managed(b),second);
  assert.equal((await get()).rooms[0].id,second.id);
  await call(api+'/'+second.id,{headers:b,method:'DELETE'});
  const guestHeaders=browser('154');
  const guest=await (await call(api,{method:'POST',headers:guestHeaders,
    body:{name:'기존 로그인 전 대장장이',token:'fixture-valid',privateTerms:listing}})).json();
  const bindAccount=headers=>call(api+'/'+guest.id+'/profile',{method:'POST',body:{profileId},headers});
  assert.equal((await bindAccount(b)).status,401);
  const ownerHeaders={...guestHeaders,Authorization:'Bearer '+guest.browserToken};
  assert.equal((await bindAccount(ownerHeaders)).status,401);
  assert.equal((await bindAccount({...ownerHeaders,Cookie:b.Cookie})).status,200);
  assert.equal((await account(b)).room.id,guest.id);
  assert.equal((await managed(b)).id,guest.id);
  assert.equal((await call(api+'/'+guest.id,{headers:ownerHeaders})).status,401);
  assert.equal((await get()).rooms.length,0);
  assert.equal((await call(api+'/'+guest.id,{headers:b,method:'PATCH',body:{listing}})).status,200);
  assert.equal((await get()).rooms[0].id,guest.id);
  const version=(await get()).rooms[0].listingVersion;
  assert.equal((await call(api+'/'+guest.id+'/report',{method:'POST',headers:other,body:{listingVersion:version,reason:'scam'}})).status,201);
  assert.equal((await call(api+'/'+guest.id,{headers:b,method:'DELETE'})).status,200);
  assert.equal((await profile(b,'DELETE')).status,200);
  assert.equal((await account(b)).profile,null);
  assert.deepEqual((await get()).rooms,[]);
  assert.equal((await db.prepare("SELECT count(*) n FROM blacksmith_profile_sessions WHERE profile_id=?").bind(profileId).first()).n,0);
  const admin='/internal/admin/api/admin/blacksmith-inboxes';
  const staff={'X-Inbox-Bridge':config.bridgeToken,'X-Inbox-Frontend':frontend,'X-Inbox-Visitor-IP':'192.0.2.41'};
  const records=async resource=>(await (await call(admin+'/'+resource,{headers:staff})).json()).items;
  const report=(await records('report-history')).find(item=>item.name===guest.name);
  assert.ok(report.linked && !report.live);
  subject='111111111111111111';
  const c=await login('155'),d=await login('156');
  const newId=(await account(c)).profile.id;
  assert.notEqual(newId,profileId);
  const current=await (await call(api,{method:'POST',headers:c,body:{profileId:newId,name:'새 이름',token:'fixture-valid',listing}})).json();
  assert.equal((await account(d)).room.id,current.id);
  const block=()=>call(admin+'/report-history/'+report.id+'/block',{method:'POST',headers:staff,body:{reason:'운영 테스트',days:0}});
  assert.equal((await block()).status,200);
  assert.equal((await block()).status,409);
  assert.equal((await account(c)).profile,null);
  assert.equal((await account(d)).profile,null);
  assert.ok((await account(other)).profile);
  assert.equal(await db.prepare("SELECT id FROM blacksmith_inboxes WHERE id=?").bind(current.id).first(),null);
  await login('157',true);
  const blocked=(await records('account-blocks'))[0];
  assert.equal(blocked.expiresAt,null);
  assert.equal((await call(admin+'/account-blocks/'+blocked.id,{method:'DELETE',headers:staff,body:{}})).status,200);
  assert.equal((await account(await login('158'))).profile.id,newId);
  assert.equal((await account(c)).profile,null);
});

test('Production Discord session is used only behind the authenticated Pages bridge', async t=>{
  const path=api+'/discord', prefix='/internal/public';
  config.discord={bridgeOnly:true,clientId:'123456789012345678',redirect:config.frontendOrigin+path+'/callback',salt:'9'.repeat(64)};
  t.after(()=>{delete config.discord;});
  const headers={'X-Inbox-Bridge':config.bridgeToken,'X-Inbox-Frontend':config.frontendOrigin,'X-Inbox-Visitor-IP':'192.0.2.236'};
  assert.equal((await (await call(path+'/profile')).json()).enabled,false);
  assert.equal((await (await call(prefix+path+'/profile',{headers})).json()).enabled,true);
  const start=await call(prefix+path+'/start',{method:'POST',body:{},headers});
  const urlData=new URL((await start.json()).url);
  assert.equal(urlData.searchParams.get('redirect_uri'),config.discord.redirect);
  const cookie=start.headers.get('set-cookie');
  assert.match(cookie,/Path=\/api\/blacksmith-inboxes; Secure; HttpOnly/);
  const result=await fetch(url+prefix+path+'/callback?error=access_denied&state='+urlData.searchParams.get('state'),{
    headers:{...headers,'X-Inbox-Proxy-Key':config.proxyKey,Cookie:cookie.split(';')[0]},redirect:'manual'});
  assert.equal(result.status,303);
  assert.equal(result.headers.get('Location'),config.frontendOrigin+'/#smith-login-cancel');
  assert.match(result.headers.get('Set-Cookie'),/Max-Age=0/);
});

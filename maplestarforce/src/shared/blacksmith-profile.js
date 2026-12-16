import { inboxLabel, inboxDetails } from "./blacksmith-inbox-schema.js";

export function profileAddress(id) {
  const url = new URL("./", location.href);
  url.searchParams.set("smith",id);
  return url.href;
}

// The profile key in the share URL carries no management authority.
export function profileTools({ node, input, button, request, modal, copy, listingFields, multiplier,
  refresh, restore, signedOut, directoryCard }) {
  async function login(trigger, error) {
    trigger.disabled = true;
    try {
      const {url} = await request("/discord/start",{method:"POST",body:{}});
      const target = new URL(url);
      if (target.origin !== "https://discord.com" || target.pathname !== "/oauth2/authorize")
        throw new Error("로그인 주소를 확인할 수 없습니다.");
      location.assign(target.href);
    } catch (e) {
      error.textContent=e.message;
      trigger.disabled=false;
    }
  }
  function signIn(enabled, error) {
    const box=node("section","smith-auth");
    const text=node("div","smith-auth-copy");
    text.append(node("strong","","고유 대장장이 프로필"),
      node("span","inbox-help",enabled ? "다른 기기에서도 같은 디스코드 계정으로 로그인하면 진행 중인 대기열을 다시 열 수 있습니다." : "디스코드 로그인에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요."));
    const action=button(enabled?"로그인":"연동 준비 중",e=>login(e.currentTarget,error),"inbox-button smith-signin");
    if (enabled) action.setAttribute("aria-label", "디스코드 로그인");
    action.disabled=!enabled;
    box.append(text,action);
    return box;
  }
  function banner(data, error) {
    if (!data?.profile) return signIn(data?.enabled,error);
    const box=node("section","smith-auth");
    const text=node("div","smith-auth-copy");
    text.append(node("strong","","@"+data.profile.username),node("span","inbox-help","고유 프로필로 개설합니다. 목록 공개는 선택입니다."));
    box.append(text,button("프로필 설정",e=>settings(e.currentTarget)));
    return box;
  }
  async function settings(opener, currentRoom = null) {
    const {dialog,content}=modal("고유 대장장이 프로필",opener,true);
    const error=node("p","inbox-status is-error");
    error.setAttribute("role","alert");
    content.append(node("p","inbox-help","프로필 확인 중…"));
    try {
      const data=await request("/discord/profile");
      if (!dialog.open) return;
      const p=data.profile;
      content.replaceChildren();
      if (!p) {
        content.append(signIn(data.enabled,error),node("p","inbox-help","디스코드 계정 연결은 게임 캐릭터 소유 인증과 별개입니다."),error);
        return;
      }
      const address=profileAddress(p.id);
      const account=node("div","quote-facts");
      const run=(label,action,cls="inbox-button")=>button(label,async e=>{
        const trigger=e.currentTarget;
        trigger.disabled=true;error.textContent="";
        try { await action(); }
        catch (err) { error.textContent=err.message; }
        finally { trigger.disabled=false; }
      },cls);
      account.append(node("strong","","디스코드 · @"+p.username),run("로그아웃",async()=>{
        await request("/discord/logout",{method:"POST",body:{}});
        dialog.close(); signedOut();
      }));
      const share=node("section","quote-sheet");
      const link=node("a","inbox-invite",address);
      link.href=address;link.target="_blank";link.rel="noopener";
      share.append(node("strong","","고유 대장장이 주소"),link,
        button("고유 주소 복사",e=>copy(address,"고유 대장장이 주소",e.currentTarget)));
      content.append(account,share);
      if (data.room && currentRoom?.id!==data.room.id) {
        content.append(button("연결된 대기열 열기",()=>{dialog.close();restore(data.room);}));
      } else if (currentRoom && !currentRoom.managedByProfile && !data.room) {
        content.append(run("현재 대장장이 연결",async()=>{
          if (!confirm("현재 대장장이와 공개 설정을 이 계정에 연결할까요? 이후 관리하려면 같은 디스코드 계정이 필요합니다.")) return;
          const linked=await request("/"+currentRoom.id+"/profile",{method:"POST",room:currentRoom,body:{profileId:p.id}});
          dialog.close();restore(linked);
        },"inbox-button is-primary"));
      }
      const name=input("프로필 대장장이 이름","예: OO장이");
      const nameLabel=node("label","inbox-listing-label","대장장이 이름");
      nameLabel.append(name);
      name.value=p.name ?? currentRoom?.name ?? "";
      const fields=listingFields(p.listing,multiplier,"profile");
      content.append(nameLabel,fields.root,
        node("p","inbox-help","저장한 값은 다음 개설 때 채워집니다. 진행 중인 방은 대기열의 목록 설정에서 수정하세요."),error,
        run("프로필 저장",async()=>{
          await request("/discord/profile",{method:"PATCH",body:{profileId:p.id,name:inboxLabel(name.value),listing:inboxDetails(fields.read())}});
          dialog.close();refresh();
        },"inbox-button is-primary"));
      if (!data.room) content.append(run("프로필 삭제",async()=>{
        if (!confirm("고유 주소와 저장한 프로필을 삭제하고 모든 기기에서 로그아웃할까요? 삭제하면 이전 주소를 복구할 수 없습니다.")) return;
        await request("/discord/profile",{method:"DELETE",body:{profileId:p.id}});
        dialog.close();signedOut();
      },"inbox-button is-danger"));
    } catch(e) {error.textContent=e.message;content.replaceChildren(error);}
  }

  function showPublic(id,opener,openForm) {
    const {dialog,content}=modal("고유 대장장이 프로필",opener,true);
    const load=async()=>{
      content.replaceChildren(node("p","inbox-help","공개 대장장이 확인 중…"));
      try {
        const {rooms}=await request("/profiles/"+id);
        if(!dialog.open)return;
        const item=rooms[0];
        content.replaceChildren(item ? directoryCard(item,openForm ? roomId=>{dialog.close();openForm(roomId);} : null)
          : node("p","inbox-help","지금은 이 주소에서 공개 중인 대장장이가 없습니다."));
      } catch(e) {content.replaceChildren(node("p","inbox-status is-error",e.message));}
      content.append(button("새로고침",load));
    };
    void load();
  }
  return {banner,settings,showPublic,restore};
}

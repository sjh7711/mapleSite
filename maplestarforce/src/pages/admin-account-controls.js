import {INBOX_REPORT_REASONS, termsText} from "../shared/blacksmith-inbox-schema.js";

export function accountControls({node, change, openReports}) {
  const date = value => new Date(value).toLocaleString("ko-KR", {timeZone:"Asia/Seoul",year:"numeric",
    month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hour12:false});
  const button = (label, run, danger = false) => {
    const el = node("button",danger ? "admin-danger" : "",label);
    el.type="button";
    el.onclick=run;
    return el;
  };
  function blockButton(record, report = false) {
    const trigger = button("계정 차단", () => {
      const dialog=node("dialog","admin-account-dialog");
      dialog.setAttribute("aria-label","디스코드 계정 차단");
      const form=node("form");
      const target = report ? "신고 당시 연결된" : "현재 연결된";
      form.append(node("strong","","디스코드 계정 차단"),
        node("p","","「"+record.name+"」에 "+target+" 계정의 모든 세션과 현재 진행 중인 대장장이가 즉시 종료됩니다."));
      const duration=node("label","","차단 기간"), select=node("select");
      for (const days of [1,7,30,0]) select.append(new Option(days ? days+"일" : "영구",String(days)));
      duration.append(select);
      const label=node("label","","차단 사유"), reason=node("input");
      reason.required=true; reason.maxLength=120; reason.placeholder="관리자 확인용 사유";
      reason.pattern=".*\\S.*";
      label.append(reason);
      const actions=node("div","admin-promotion-buttons");
      const submit=node("button","admin-danger","차단 및 종료");
      submit.type="submit";
      actions.append(button("취소",()=>dialog.close()),submit);
      form.append(duration,label,actions);
      form.onsubmit=event=>{
        event.preventDefault();
        const body={days:Number(select.value),reason:reason.value.trim()};
        if (!report) body.revision=record.revision;
        dialog.close();
        void change((report ? "report-history/" : "account-blocks/")+record.id+"/block","POST",body,"디스코드 계정을 차단했습니다.");
      };
      dialog.addEventListener("close",()=>dialog.remove(),{once:true});
      dialog.append(form); document.body.append(dialog); dialog.showModal();
    },true);
    trigger.setAttribute("aria-label",record.name+" 디스코드 계정 차단");
    return trigger;
  }
  function render(list, data, reports) {
    const cards=data.items.map(item=>{
      const card=node("article","admin-inbox-block admin-account-record");
      const text=node("div"), actions=node("div","admin-promotion-buttons");
      const heading=node("strong","",item.name);
      text.append(heading);
      if (reports) {
        const reason=INBOX_REPORT_REASONS[item.reason] ?? "기타";
        text.append(node("p","","신고 "+date(item.reportedAt)+" · "+reason+" · "+(item.reviewed ? "검토 완료" : "미처리")),
          node("p","admin-description",item.discord),node("p","",item.promotion));
        if (item.terms) text.append(node("p","admin-description",termsText(item.terms)));
        if (!item.reviewed) {
          if (item.live) actions.append(button("현재 신고 보기",()=>openReports(item.name)));
          else actions.append(button("검토 완료",()=>change("report-history/"+item.id+"/review","POST",{},"신고 검토를 마쳤습니다.")));
        }
        if (item.blocked || !item.linked) actions.append(node("span","admin-description",item.blocked ? "계정 차단 중" : "연결 기록 없음"));
        else actions.append(blockButton(item,true));
      } else {
        const active=!item.releasedAt && (!item.expiresAt || item.expiresAt>Date.now());
        const status=item.releasedAt ? "해제 "+date(item.releasedAt) :
          item.expiresAt ? (active ? "만료 예정 " : "만료 ")+date(item.expiresAt) : "영구 차단";
        text.append(node("p","","차단 "+date(item.blockedAt)+" · "+status),node("p","admin-description",item.reason));
        if (active) actions.append(button("차단 해제",()=>{
          if (confirm("「"+item.name+"」에 연결된 계정의 차단을 해제할까요?"))
            void change("account-blocks/"+item.id,"DELETE",{},"차단을 해제했습니다. 다시 로그인할 수 있습니다.");
        }));
      }
      card.append(text,actions);
      return card;
    });
    list.replaceChildren(...cards);
    if (!cards.length) list.append(node("p","admin-inbox-empty",reports ? "최근 30일간 접수된 신고가 없습니다." : "계정 차단 이력이 없습니다."));
  }
  return {blockButton,render};
}

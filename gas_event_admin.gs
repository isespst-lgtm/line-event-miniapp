/**
 * 事務局の処理ページ：イベントの公開確認（eventadmin.html）
 *
 * 団体が登録したイベントは、「確認待ち」になる。事務局へのメール「【イベント登録】確認待ち」「【イベント修正】確認をお願いします」に、
 * そのイベント専用の、処理ページのURLが付く。URLを開くと、イベントの内容・チラシ・申込方法・SNS投稿の希望が出て、
 *   公開する … 公開ステータスを「公開」にする（申込の受付が始まる。団体への「公開案内メール」と、LINEのまとめ配信は、これまでどおり、自動）
 *   見送る   … 公開ステータスを「却下」にする（団体には、理由をメールで知らせられる。団体ホームでは、修正できない状態になる。直すときは、「コピーして登録」で登録し直す）
 *   今は決めない … 状態は、そのまま。メモだけ残す
 * を選べる。公開する前に、イベント名・開催時間・場所・詳細は、その場で直せる（日付・定員・締切は、団体に直してもらう）。
 *
 * URLの合言葉（トークン）は、イベントIDと、スクリプト プロパティ SVC_ADMIN_KEY から作る（ほかの処理ページと同じキー）。
 * キーを消すと、これまでのURLは、すべて使えなくなる。個人情報は出ないが、公開の権限があるので、URLは、他の人に教えない。
 *
 * 事務局のメモは、イベントシートの AD列（30列目）「事務局のメモ」に入る（自動で作られる）。
 * 従来どおり、イベントシートの K列を「公開」にしても、公開できる。
 */

const EV_ADMIN_PAGE_URL = "https://isespst-lgtm.github.io/line-event-miniapp/eventadmin.html";
const EV_COL_ADMMEMO = 30;
const EV_ADMMEMO_HEAD = "事務局のメモ";

function evAdmToken_(id) {
  const sig = Utilities.computeHmacSha256Signature("evadm|" + id, svcAdmKey_());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, "").slice(0, 32);
}
function evAdmUrl_(id) { return EV_ADMIN_PAGE_URL + "?id=" + encodeURIComponent(id) + "&t=" + evAdmToken_(id); }

function evAdmEnsureCol_(sh) {
  if (sh.getMaxColumns() < EV_COL_ADMMEMO) sh.insertColumnsAfter(sh.getMaxColumns(), EV_COL_ADMMEMO - sh.getMaxColumns());
  if (String(sh.getRange(1, EV_COL_ADMMEMO).getValue()).trim() !== EV_ADMMEMO_HEAD) sh.getRange(1, EV_COL_ADMMEMO).setValue(EV_ADMMEMO_HEAD);
}

/** 合言葉を確かめる。問題があれば { err }、よければ { ss, sh, rowNo, id } */
function evAdmAuth_(p) {
  const cache = CacheService.getScriptCache();
  const fails = parseInt(cache.get("svcadm_fail") || "0", 10);
  if (fails >= 20) return { err: "busy" };
  const id = String(p.id || "").trim(), t = String(p.t || "").trim();
  if (!/^evt_\d+$/.test(id) || !t || t !== evAdmToken_(id)) {
    cache.put("svcadm_fail", String(fails + 1), 600);
    return { err: "unauthorized" };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_EVENT);
  if (!sh || sh.getLastRow() < 2) return { err: "not_found" };
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]).trim() === id) return { ss: ss, sh: sh, rowNo: i + 2, id: id };
  return { err: "not_found" };
}

function evAdmOrg_(ss, orgId) {
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  if (!org || org.getLastRow() <= FORM_ORG_HEADER_ROW) return { name: orgId, email: "" };
  const rows = rv_(org, FORM_ORG_HEADER_ROW + 1, 1, org.getLastRow() - FORM_ORG_HEADER_ROW, 4);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]).trim() === orgId) return { name: String(rows[i][1]).trim(), email: String(rows[i][3]).trim() };
  return { name: orgId, email: "" };
}

function evAdmRow_(sh, rowNo) {
  const w = Math.min(Math.max(EV_COL_ADMMEMO, sh.getLastColumn()), sh.getMaxColumns());
  const r = sh.getRange(rowNo, 1, 1, w).getValues()[0];
  while (r.length < EV_COL_ADMMEMO) r.push("");
  return r;
}

/** 処理ページに出す、イベントの内容 */
function evAdmData_(ss, sh, rowNo) {
  evAdmEnsureCol_(sh);
  const tz = "Asia/Tokyo";
  const r = evAdmRow_(sh, rowNo);
  const day = function (d) { return d instanceof Date ? Utilities.formatDate(d, tz, "yyyy-MM-dd") : String(d || ""); };
  const id = String(r[0]).trim(), orgId = String(r[1]).trim(), title = String(r[2]);
  const org = evAdmOrg_(ss, orgId);
  const panel = panelMap_(ss)[orgId];
  // 同じ団体の、同じ名前・同じ開催日のイベント（二重の登録の目印）
  const dupes = [];
  if (sh.getLastRow() >= 2) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 12).getValues().forEach(function (x) {
      const xid = String(x[0]).trim();
      if (!xid || xid === id || String(x[1]).trim() !== orgId) return;
      if (String(x[2]).trim() === title.trim() && day(x[3]) === day(r[3]) && String(x[10]).trim() !== "却下" && String(x[10]).trim() !== "中止") dupes.push({ id: xid, status: String(x[10]).trim() });
    });
  }
  let snsLine = "";
  try { snsLine = snsLine_(snsStatusMap_(ss)[id] || [], r); } catch (e) { console.error(e); }
  const ap = applyInfo_(r);
  const names = { app: "ミニアプリで申込", mail: "メール", url: "申込ページ（URL）", tel: "電話", none: "申込不要" };
  return {
    id: id, orgId: orgId, orgName: org.name, orgEmail: org.email, orgTrusted: !!(panel && panel.trusted), orgActive: !(panel && !panel.active),
    title: title, date: day(r[3]), time: String(r[4] || ""), place: String(r[5] || ""), capacity: parseInt(r[6], 10) || 0, deadline: day(r[7]),
    flyer: flyerForView_(r[8]), flyerUrl: String(r[8] || ""), detail: String(r[9] || ""), status: String(r[10]).trim(), regAt: day(r[11]),
    video: String(r[18] || ""), home: String(r[EV_COL_HOME - 1] || ""), fields: parseFields_(r[EV_COL_FIELD - 1]),
    apply: { text: ap.methods.map(function (m) { return names[m] || m; }).join("・"), methods: ap.methods, mail: ap.mail, url: ap.url, tel: ap.tel, memo: ap.memo },
    sns: snsLine, memo: String(r[EV_COL_ADMMEMO - 1] || ""), dupes: dupes,
    ng: safetyCheck_(ss, { id: orgId, name: org.name }, [title, String(r[9] || ""), String(r[5] || "")], String(r[8] || "")), reports: repOpenList_(ss, id)
  };
}

function evAdmGet_(p) {
  const au = evAdmAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  return out_({ ok: true, data: evAdmData_(au.ss, au.sh, au.rowNo) });
}

/**
 * 処理する。decision: publish（公開する）／reject（見送る）／hold（メモだけ）
 */
function evAdmProcess_(p) {
  const au = evAdmAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return out_({ ok: false, error: "busy", msg: "ほかの処理が動いています。少し待って、もう一度、押してください。" });
  try {
    const ss = au.ss, sh = au.sh, rowNo = au.rowNo;
    evAdmEnsureCol_(sh);
    const tz = "Asia/Tokyo";
    const decision = String(p.decision || "");
    const memo = String(p.memo || "").trim().slice(0, 300);
    const cur = evAdmRow_(sh, rowNo);
    const status = String(cur[10]).trim();
    const orgId = String(cur[1]).trim(), eventId = String(cur[0]).trim();
    const bad = function (m) { return out_({ ok: false, error: "invalid", msg: m }); };

    if (decision === "hold") {
      sh.getRange(rowNo, EV_COL_ADMMEMO).setValue(memo);
      return out_({ ok: true, msg: "メモを保存しました。公開ステータスは、「" + status + "」のままです。" });
    }
    if (status !== "確認待ち" && status !== "却下") {
      return out_({ ok: false, error: "state", msg: "このイベントの公開ステータスは、「" + status + "」です。ここでは、公開・見送りの処理ができません（メモの保存だけできます）。\n公開を止める・中止にするときは、団体ホーム、またはイベントシートで行ってください。" });
    }
    const org = evAdmOrg_(ss, orgId);

    if (decision === "reject") {
      const reason = String(p.reason || "").trim().slice(0, 500);
      const mail = String(p.mail) === "1";
      if (mail && !reason) return bad("団体にメールで知らせるときは、見送る理由を、書いてください（メールを送らないときは、「メールを送る」のチェックを外してください）。");
      if (status === "却下") return out_({ ok: false, error: "state", msg: "すでに、見送り（却下）にしています。" });
      sh.getRange(rowNo, 11).setValue("却下");
      repMarkDone_(ss, eventId);
      sh.getRange(rowNo, EV_COL_ADMMEMO).setValue(memo || (reason ? "見送りの理由：" + reason : ""));
      log_(ss, orgId, "事務局：公開を見送った（処理ページ）", eventId, String(cur[2]), reason);
      let ms = "団体には、メールを送っていません。";
      const to = normMail_(org.email);
      if (mail && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(to)) {
        sendMail_(to, "【おいない】イベントの公開について：" + String(cur[2]),
          org.name + " ご担当者 様\n\n「" + String(cur[2]) + "」の、イベントの登録を、ありがとうございます。\n" +
          "事務局で確認しましたが、今回は、公開を見送らせていただくことになりました。\n\n■ 理由\n" + reason + "\n\n" +
          "内容を直して、あらためて登録していただけます。団体ホームのイベント一覧で、「コピーして登録」を押すと、同じ内容から、直して登録できます。\n" +
          "ご不明な点は、このメールに返信してください。\n\n" + ORG_HOME_URL + "\n\n特定非営利活動法人いせコンビニネット　おいない事務局\n" + MAIL_REPLY_TO);
        ms = "団体（" + to + "）に、見送りのメールを送りました。";
      } else if (mail) ms = "団体のメールアドレスが、正しくないため、メールは送れていません。別の方法で、ご連絡ください。";
      return out_({ ok: true, msg: "見送りにしました（公開ステータス：却下）。\n" + ms });
    }

    if (decision !== "publish") return bad("処理の種類が、正しくありません。");

    // 公開する：画面で直した、イベント名・開催時間・場所・詳細を、反映する
    const title = String(p.title || "").trim(), time = String(p.time || "").trim(), place = String(p.place || "").trim(), detail = String(p.detail || "").trim();
    if (!title || title.length > 100) return bad("イベント名を、入れてください（100文字まで）。");
    if (time.length > 30) return bad("開催時間は、30文字までです。");
    if (!place || place.length > 100) return bad("場所を、入れてください（100文字まで）。");
    if (detail.length > 2000) return bad("詳細は、2000文字までです。");
    const date = cur[3] instanceof Date ? cur[3] : null;
    const today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
    if (date && Utilities.formatDate(date, tz, "yyyy-MM-dd") < today) return bad("開催日が、過ぎています。公開できません。「見送る」を選んで、団体に、ご連絡ください。");
    const panel = panelMap_(ss)[orgId];
    if (panel && !panel.active) return bad("この団体は、利用停止中です。団体管理シートで、「利用中」に戻してから、公開してください。");
    sh.getRange(rowNo, 3).setValue(title);
    sh.getRange(rowNo, 5).setNumberFormat("@").setValue(time);
    sh.getRange(rowNo, 6).setValue(place);
    sh.getRange(rowNo, 10).setValue(detail);
    sh.getRange(rowNo, 11).setValue("公開");
    repMarkDone_(ss, eventId);
    sh.getRange(rowNo, EV_COL_ADMMEMO).setValue(memo);
    SpreadsheetApp.flush();
    log_(ss, orgId, "事務局：公開した（処理ページ）", eventId, title, "");
    let next = "";
    try { next = nextDelivery_().label; } catch (e) {}
    return out_({ ok: true, msg: "公開しました。\nイベント：" + eventId + " " + title + "\n団体：" + org.name + "\n\n・申込の受付が、始まりました。\n・団体への「公開案内メール」は、30分以内に、自動で届きます。\n・LINEの新着配信は、" + (next ? "次の配信（" + next + "）で、" : "次の配信で、") + "お届けします（団体が配信をオフにしている場合は、届きません）。" });
  } catch (err) {
    console.error(err);
    return out_({ ok: false, error: "error", msg: "処理できませんでした：" + err });
  } finally {
    lock.releaseLock();
  }
}

/** メニュー：選んだイベントの、事務局の処理ページのURLを、表示する */
function evShowAdminUrl() {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), ui = SpreadsheetApp.getUi();
  const sh = ss.getActiveSheet();
  if (sh.getName() !== SHEET_EVENT) { ui.alert("「" + SHEET_EVENT + "」シートの、イベントの行を選んでから、もう一度、実行してください。"); return; }
  const id = String(sh.getRange(sh.getActiveRange().getRow(), 1).getValue()).trim();
  if (!/^evt_\d+$/.test(id)) { ui.alert("イベントの行（2行目以降）を選んでください。"); return; }
  ui.alert("このイベント（" + id + "）の、処理ページのURLです。\n（公開の権限があるページです。事務局以外には、教えないでください）\n\n" + evAdmUrl_(id));
}

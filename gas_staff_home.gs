/**
 * 事務局ホーム（staffhome.html）：事務局の、ひとつの入り口
 *
 * 次の3つの「処理待ち」を、ひとつのページに並べ、それぞれの処理ページへ、ワンタッチで行けるようにする。
 *   ・サービス申込    … 状態が「受付」「対応中」のもの（処理ページ：admin.html）
 *   ・団体の登録申請  … 状態が「要確認」のもの（処理ページ：orgadmin.html）
 *   ・イベントの公開確認 … 公開ステータスが「確認待ち」のもの（処理ページ：eventadmin.html）
 * それぞれの「最近、処理したもの」（5件）も、見直せるように、並べる。
 * さらに、「料金の入金確認」として、次の2つを並べ、ボタンで、入金（請求）の記録を付けられる。押し間違えは、「最近の入金済」から、戻せる。
 *   ・初回の登録料（500円）  … サービス申込シートの「登録料の入金」が「未入金」のもの → 「入金済」
 *   ・利用料（契約の料金）   … 団体管理シートで、契約の種類が有料（お試し・免除・空欄以外）で、料金が 0円より大きく、
 *                              「支払い状況」が「未請求」「請求済」のもの → 「請求済」「入金済」
 *   記録は、サービス申込シートの「事務局のメモ」、団体管理シートの「メモ」に、日付つきで、残る。
 * さらに、「お知らせ」として、事務局のお知らせ（住民向け・団体向け）を、このページの中で、作る・直す・状態を変える・テスト配信する・今すぐ配信する（gas_notice.gs の「お知らせ」シートを、使う）。
 *
 * このページのURL（合言葉つき）は、メニュー「おいない 申込・登録」→「事務局ホームのURLを、表示する」で出る。
 * ブックマーク（お気に入り）や、ホーム画面に、入れておくと便利。合言葉は、スクリプト プロパティ SVC_ADMIN_KEY から作る
 * （処理ページと同じキー。消すと、すべてのURLが使えなくなる）。
 * このページを開ける人は、すべての処理ページに入れる。URLは、事務局以外には、教えない。
 */

const STAFF_HOME_PAGE_URL = "https://isespst-lgtm.github.io/line-event-miniapp/staffhome.html";
const STAFF_HOME_RECENT = 5;

function staffHomeToken_() {
  const sig = Utilities.computeHmacSha256Signature("staffhome|", svcAdmKey_());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, "").slice(0, 32);
}
/** 事務局への通知メールに添える、事務局ホームの案内（処理待ちを、まとめて見られる入口）。失敗しても、メールは止めない */
function staffHomeMailLine_() {
  try { return "\n\n■ 事務局ホーム（処理待ちの一覧。申込・団体登録・イベントの確認と、入金のチェックが、ここからまとめてできます）\n" + staffHomeUrl_(); }
  catch (e) { return ""; }
}
function staffHomeUrl_() { return STAFF_HOME_PAGE_URL + "?t=" + staffHomeToken_(); }

function staffHomeGet_(p) {
  const cache = CacheService.getScriptCache();
  const fails = parseInt(cache.get("svcadm_fail") || "0", 10);
  if (fails >= 20) return out_({ ok: false, error: "busy" });
  const t = String(p.t || "").trim();
  if (!t || t !== staffHomeToken_()) {
    cache.put("svcadm_fail", String(fails + 1), 600);
    return out_({ ok: false, error: "unauthorized" });
  }
  try {
    return out_({ ok: true, data: staffHomeData_() });
  } catch (err) {
    console.error(err);
    return out_({ ok: false, error: "error" });
  }
}

function staffHomeData_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tz = "Asia/Tokyo";
  const fmt = function (d) { return d instanceof Date ? Utilities.formatDate(d, tz, "yyyy-MM-dd HH:mm") : String(d || ""); };
  const names = {};
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  if (org && org.getLastRow() > FORM_ORG_HEADER_ROW) {
    org.getRange(FORM_ORG_HEADER_ROW + 1, 1, org.getLastRow() - FORM_ORG_HEADER_ROW, 2).getValues().forEach(function (r) { names[String(r[0]).trim()] = String(r[1]).trim(); });
  }
  const sections = [];

  // サービス申込
  (function () {
    const sh = ss.getSheetByName(SVC_SHEET);
    const todo = [], done = [];
    if (sh && sh.getLastRow() >= 2) {
      sh.getRange(2, 1, sh.getLastRow() - 1, 13).getValues().forEach(function (r) {
        const id = String(r[0]).trim();
        if (!/^svc_\d+$/.test(id)) return;
        const st = String(r[12]).trim() || "受付";
        const item = { id: id, title: String(r[2]).trim() || "（団体名なし）", sub: String(r[6]).trim() + "プラン／" + String(r[3]).trim(), at: fmt(r[1]), status: st, url: svcAdmUrl_(id) };
        if (st === "受付" || st === "対応中") todo.push(item); else done.push(item);
      });
    }
    sections.push({ key: "svc", title: "サービス申込", todo: todo.reverse(), done: done.reverse().slice(0, STAFF_HOME_RECENT), doneLabel: "完了・見送り" });
  })();

  // 団体の登録申請
  (function () {
    const sh = ss.getSheetByName(ORG_APP_SHEET);
    const todo = [], done = [];
    if (sh && sh.getLastRow() >= 2) {
      sh.getRange(2, 1, sh.getLastRow() - 1, OC.status).getValues().forEach(function (r) {
        const id = String(r[OC.appId - 1]).trim();
        if (!/^app_\d+$/.test(id)) return;
        const st = String(r[OC.status - 1]).trim();
        const item = { id: id, title: String(r[OC.name - 1]).trim(), sub: String(r[OC.type - 1]).trim() + "／" + String(r[OC.contact - 1]).trim(), at: fmt(r[OC.at - 1]), status: st, url: orgAdmUrl_(id) };
        if (st === "要確認") todo.push(item); else done.push(item);
      });
    }
    sections.push({ key: "org", title: "団体の登録申請", todo: todo.reverse(), done: done.reverse().slice(0, STAFF_HOME_RECENT), doneLabel: "承認・却下など" });
  })();

  // イベントの公開確認
  (function () {
    const sh = ss.getSheetByName(SHEET_EVENT);
    const todo = [], done = [];
    if (sh && sh.getLastRow() >= 2) {
      sh.getRange(2, 1, sh.getLastRow() - 1, 12).getValues().forEach(function (r) {
        const id = String(r[0]).trim();
        if (!/^evt_\d+$/.test(id)) return;
        const st = String(r[10]).trim();
        const item = { id: id, title: String(r[2]).trim(), sub: (names[String(r[1]).trim()] || String(r[1]).trim()) + "／" + (r[3] instanceof Date ? Utilities.formatDate(r[3], tz, "M/d") + "開催" : ""), at: fmt(r[11]), status: st, url: evAdmUrl_(id) };
        if (st === "確認待ち") todo.push(item); else done.push(item);
      });
    }
    sections.push({ key: "ev", title: "イベントの公開確認", todo: todo.reverse(), done: done.reverse().slice(0, STAFF_HOME_RECENT), doneLabel: "公開・却下など" });
  })();

  return { now: fmt(new Date()), sections: sections, pay: staffPayData_(ss), notices: staffNoticeData_(ss), sheetUrl: ss.getUrl() };
}

// ---------------------------------------------------------------- 料金の収受（入金確認）

/** 「入金確認」に出す、登録料と利用料 */
function staffPayData_(ss) {
  const tz = "Asia/Tokyo";
  const fmtD = function (d) { return d instanceof Date ? Utilities.formatDate(d, tz, "yyyy-MM-dd") : String(d || ""); };
  const yen = function (n) { return Number(n).toLocaleString ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",") : String(n); };
  const reg = { todo: [], done: [] }, fee = { todo: [], done: [] };

  // 初回の登録料（サービス申込シート：R=初回登録料 S=登録料の入金）
  const sv = ss.getSheetByName(SVC_SHEET);
  if (sv && sv.getLastRow() >= 2) {
    sv.getRange(2, 1, sv.getLastRow() - 1, 19).getValues().forEach(function (r) {
      const id = String(r[0]).trim(), st = String(r[18]).trim();
      if (!/^svc_\d+$/.test(id)) return;
      const item = { kind: "reg", id: id, title: String(r[2]).trim(), sub: "初回の登録料 " + yen(r[17] || SVC_REG_FEE) + "円（税込）／" + fmtD(r[1]), state: st, url: svcAdmUrl_(id) };
      if (st === "未入金") reg.todo.push(Object.assign(item, { acts: [{ to: "入金済", label: "入金済にする" }] }));
      else if (st === "要確認") reg.todo.push(Object.assign(item, { acts: [], note: "登録料が必要か、処理ページで決めてください" }));
      else if (st === "入金済") reg.done.push(Object.assign(item, { acts: [{ to: "未入金", label: "未入金に戻す", undo: true }] }));
    });
  }

  // 利用料（団体管理シート：B団体名 F契約の種類 G開始日 H終了日 I料金 J契約の状況 O支払い状況 P メモ）
  const ad = ss.getSheetByName(ADMIN_SHEET);
  if (ad && ad.getLastRow() >= 2) {
    ad.getRange(2, 1, ad.getLastRow() - 1, 16).getValues().forEach(function (r) {
      const id = String(r[0]).trim(), plan = String(r[5]).trim(), price = parseInt(r[8], 10) || 0, st = String(r[14]).trim() || "未請求";
      if (!/^org_\d+$/.test(id) || !plan || plan === SVC_TRIAL_PLAN || plan === "免除" || price <= 0) return;
      const item = { kind: "fee", id: id, title: String(r[1]).trim(), sub: plan + "（" + fmtD(r[6]) + "〜" + fmtD(r[7]) + "）" + yen(price) + "円（税込）／契約：" + String(r[9]).trim(), state: st };
      if (st === "未請求") reg_push_(fee.todo, item, [{ to: "請求済", label: "請求済にする" }, { to: "入金済", label: "入金済にする" }]);
      else if (st === "請求済") reg_push_(fee.todo, item, [{ to: "入金済", label: "入金済にする" }]);
      else if (st === "入金済") reg_push_(fee.done, item, [{ to: "請求済", label: "請求済に戻す", undo: true }]);
    });
  }
  reg.todo.reverse(); reg.done = reg.done.reverse().slice(0, STAFF_HOME_RECENT);
  fee.done = fee.done.reverse().slice(0, STAFF_HOME_RECENT);
  let sg = { todo: [], done: [] };
  try { sg = sgBillingData_(ss); } catch (e) { console.error(e); }
  return { reg: reg, fee: fee, sg: sg };
}
function reg_push_(list, item, acts) { item.acts = acts; list.push(item); }

/**
 * 料金の収受を記録する。p: { t, kind: "reg"|"fee"|"sg", id, to, from(sgのみ) }
 *   sg  … 単発コースの利用料（「単発利用」シート）を、団体・月ごとに、まとめて、未請求→請求済→入金済（id＝「2026-12|org_001」、from＝いまの状況）
 *   reg … サービス申込の「登録料の入金」を、未入金⇔入金済
 *   fee … 団体管理の「支払い状況」を、未請求→請求済→入金済（戻すときは、入金済→請求済）
 */
function staffHomePay_(p) {
  const cache = CacheService.getScriptCache();
  const fails = parseInt(cache.get("svcadm_fail") || "0", 10);
  if (fails >= 20) return out_({ ok: false, error: "busy", msg: "しばらく、使えません。時間をおいて、開き直してください。" });
  const t = String(p.t || "").trim();
  if (!t || t !== staffHomeToken_()) { cache.put("svcadm_fail", String(fails + 1), 600); return out_({ ok: false, error: "unauthorized", msg: "このURLは、使えません。" }); }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return out_({ ok: false, error: "busy", msg: "ほかの処理が動いています。少し待って、もう一度、押してください。" });
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet(), tz = "Asia/Tokyo";
    const today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
    const kind = String(p.kind || ""), id = String(p.id || "").trim(), to = String(p.to || "").trim();
    const addMemo = function (cell, text) {
      const old = String(cell.getValue() || "").trim();
      cell.setValue(old ? old + " / " + text : text);
    };
    if (kind === "reg") {
      if (!/^svc_\d+$/.test(id) || ["入金済", "未入金"].indexOf(to) < 0) return out_({ ok: false, error: "invalid", msg: "指定が、正しくありません。" });
      const sh = ss.getSheetByName(SVC_SHEET);
      const ids = sh && sh.getLastRow() >= 2 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues() : [];
      let row = 0;
      for (let i = 0; i < ids.length; i++) if (String(ids[i][0]).trim() === id) { row = i + 2; break; }
      if (!row) return out_({ ok: false, error: "not_found", msg: "申込が、見つかりません。" });
      const cur = String(sh.getRange(row, 19).getValue()).trim();
      if (cur === to) return out_({ ok: true, msg: "すでに、「" + to + "」です。" });
      if (!(cur === "未入金" && to === "入金済") && !(cur === "入金済" && to === "未入金")) return out_({ ok: false, error: "state", msg: "いまの登録料の状態は「" + cur + "」です。画面を、更新してください。" });
      sh.getRange(row, 19).setValue(to);
      addMemo(sh.getRange(row, 15), today + " 登録料：" + to);
      return out_({ ok: true, msg: String(sh.getRange(row, 3).getValue()) + "：登録料を「" + to + "」にしました。" });
    }
    if (kind === "sg") { // 単発コースの利用料（月ごと）。id は「2026-12|org_001」、from は、いまの請求状況
      const m = id.match(/^(\d{4}-\d{2})\|(org_\d+)$/), from = String(p.from || "").trim();
      if (!m || SG_STATES.indexOf(to) < 0 || SG_STATES.indexOf(from) < 0) return out_({ ok: false, error: "invalid", msg: "指定が、正しくありません。" });
      const okMove = (from === "未請求" && (to === "請求済" || to === "入金済")) || (from === "請求済" && to === "入金済") || (from === "入金済" && to === "請求済");
      if (!okMove) return out_({ ok: false, error: "state", msg: "指定が、正しくありません（" + from + " → " + to + "）。画面を、更新してください。" });
      const n = sgSetState_(ss, m[1], m[2], from, to);
      if (!n) return out_({ ok: false, error: "state", msg: "すでに、状態が変わっています。画面を、更新してください。" });
      return out_({ ok: true, msg: m[2] + "（" + m[1] + "分）の単発コースの利用料 " + n + " 件を、「" + to + "」にしました。" });
    }
    if (kind === "fee") {
      if (!/^org_\d+$/.test(id) || ["請求済", "入金済"].indexOf(to) < 0) return out_({ ok: false, error: "invalid", msg: "指定が、正しくありません。" });
      const ad = ss.getSheetByName(ADMIN_SHEET);
      const row = ad ? svcAdminRow_(ad, id) : 0;
      if (!row) return out_({ ok: false, error: "not_found", msg: "団体管理シートに、団体が見つかりません。" });
      const cur = String(ad.getRange(row, 15).getValue()).trim() || "未請求";
      if (cur === to) return out_({ ok: true, msg: "すでに、「" + to + "」です。" });
      const okMove = (cur === "未請求" && (to === "請求済" || to === "入金済")) || (cur === "請求済" && to === "入金済") || (cur === "入金済" && to === "請求済");
      if (!okMove) return out_({ ok: false, error: "state", msg: "いまの支払い状況は「" + cur + "」です。画面を、更新してください。" });
      ad.getRange(row, 15).setValue(to);
      addMemo(ad.getRange(row, 16), today + " 利用料：" + to);
      return out_({ ok: true, msg: String(ad.getRange(row, 2).getValue()) + "：利用料を「" + to + "」にしました。" });
    }
    return out_({ ok: false, error: "invalid", msg: "指定が、正しくありません。" });
  } catch (err) {
    console.error(err);
    return out_({ ok: false, error: "error", msg: "記録できませんでした：" + err });
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------- お知らせ（作る・直す・送る）

/** 「お知らせ」に出す一覧（新しいものが先。20件まで） */
function staffNoticeData_(ss) {
  const tz = "Asia/Tokyo";
  const f = function (d, fm) { return d instanceof Date ? Utilities.formatDate(d, tz, fm) : ""; };
  let list = [];
  try { list = noticeAll_(ss); } catch (e) { console.error(e); }
  const items = list.slice().reverse().slice(0, 20).map(function (n) {
    return {
      id: n.id, title: n.title, body: n.body, image: n.image, b1l: n.b1.label, b1u: n.b1.url, b2l: n.b2.label, b2u: n.b2.url,
      target: n.target, mode: n.mode, status: n.status, until: f(n.until, "yyyy-MM-dd"), at: f(n.at, "yyyy-MM-dd'T'HH:mm"),
      lineAt: f(n.lineAt, "yyyy-MM-dd HH:mm"), mailAt: n.mailAt instanceof Date ? f(n.mailAt, "yyyy-MM-dd HH:mm") : String(n.mailAt || ""), count: n.count === "" || n.count == null ? "" : String(n.count), memo: noticeMemo_(n.row), problem: noticeCheck_(n)
    };
  });
  let recipients = 0, orgMails = 0, next = "";
  try { recipients = noticeRecipients_(ss).length; } catch (e) {}
  try { orgMails = noticeOrgMailTargets_(ss).length; } catch (e) {}
  try { next = nextDelivery_().label; } catch (e) {}
  return { items: items, recipients: recipients, orgMails: orgMails, next: next, targets: NOTICE_TARGETS, modes: NOTICE_MODES, statuses: NOTICE_STATUSES };
}

/**
 * 事務局ホームの「お知らせ」の操作。p: { t, op, id, ... }
 *   op: save（作る・直す）／status（下書き・配信OK・取り下げ）／test（テスト配信）／preview（今すぐ配信の人数）／send（今すぐ配信）／mailpreview（団体メールの件数）／mail（団体へメール）／img（画像のアップロード）
 */
function staffHomeNotice_(p) {
  const cache = CacheService.getScriptCache();
  const fails = parseInt(cache.get("svcadm_fail") || "0", 10);
  if (fails >= 20) return out_({ ok: false, error: "busy", msg: "しばらく、使えません。時間をおいて、開き直してください。" });
  const t = String(p.t || "").trim();
  if (!t || t !== staffHomeToken_()) { cache.put("svcadm_fail", String(fails + 1), 600); return out_({ ok: false, error: "unauthorized", msg: "このURLは、使えません。" }); }
  try {
    const op = String(p.op || "");
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (op === "img") return out_(noticeUploadImage(p.b64));
    const id = String(p.id || "").trim();
    const find = function () {
      if (!/^notice_\d+$/.test(id)) return null;
      return noticeAll_(ss).filter(function (x) { return x.id === id; })[0] || null;
    };
    if (op === "save") {
      let row = 0;
      if (id) { const cur = find(); if (!cur) return out_({ ok: false, msg: "お知らせが、見つかりません。画面を、更新してください。" }); row = cur.row; }
      const o = { row: row };
      ["title", "body", "image", "b1l", "b1u", "b2l", "b2u", "target", "mode", "at", "until", "status", "memo"].forEach(function (k) { o[k] = String(p[k] || ""); });
      const r = noticeSave(o);
      if (r.ok) {
        const all = noticeAll_(ss);
        r.id = id || (all.length ? all[all.length - 1].id : "");
      }
      return out_(r);
    }
    const n = find();
    if (!n) return out_({ ok: false, msg: "お知らせが、見つかりません。画面を、更新してください。" });
    if (op === "status") {
      const to = String(p.to || "").trim();
      if (["下書き", "配信OK", "取り下げ"].indexOf(to) < 0) return out_({ ok: false, msg: "指定が、正しくありません。" });
      if (n.status === to) return out_({ ok: true, msg: "すでに、「" + to + "」です。" });
      if (n.status === "配信済み" && to !== "取り下げ") return out_({ ok: false, msg: "配信済みのお知らせは、「取り下げ」だけ、できます（二重に送らないため）。" });
      if (to === "配信OK") { const err = noticeCheck_(n); if (err) return out_({ ok: false, msg: "まだ、配信OKにできません：" + err }); }
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(30000)) return out_({ ok: false, msg: "ほかの処理が動いています。少し待って、もう一度、押してください。" });
      try { ss.getSheetByName(NOTICE_SHEET).getRange(n.row, 12).setValue(to); } finally { lock.releaseLock(); }
      return out_({ ok: true, msg: "「" + n.title + "」を、「" + to + "」にしました。" });
    }
    if (op === "test") return out_(noticeTestRun_(n));
    if (op === "mailpreview" || op === "mail") {
      const merr = noticeOrgMailCheck_(n);
      if (merr) return out_({ ok: false, msg: merr });
      const to = noticeOrgMailTargets_(ss);
      if (!to.length) return out_({ ok: false, msg: "送り先の団体（利用中）が、いません。" });
      const quota = MailApp.getRemainingDailyQuota();
      if (op === "mailpreview") return out_({ ok: true, count: to.length, quota: quota, already: n.mailAt instanceof Date ? Utilities.formatDate(n.mailAt, "Asia/Tokyo", "yyyy-MM-dd HH:mm") : String(n.mailAt || "") });
      if (String(p.confirm || "") !== String(to.length)) return out_({ ok: false, msg: "送り先の件数が、確認したときと、変わりました（いま " + to.length + " 件）。もう一度、確認してから、送ってください。" });
      if (quota < to.length) return out_({ ok: false, msg: "今日のメールの送信できる数（残り " + quota + " 通）が、足りません（必要：" + to.length + " 通）。明日、もう一度、送ってください。" });
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(30000)) return out_({ ok: false, msg: "ほかの処理が動いています。少し待って、もう一度、押してください。" });
      try {
        const r = noticeOrgMailSend_(ss, n, to);
        return out_({ ok: r.sent > 0, msg: r.sent + " 件、送りました" + (r.failed ? "（" + r.failed + " 件は、失敗しました。ログを確認してください）" : "") + "。" });
      } finally { lock.releaseLock(); }
    }
    if (op === "preview" || op === "send") {
      const err = noticeCheck_(n);
      if (err) return out_({ ok: false, msg: "このお知らせは、まだ送れません：" + err });
      if (n.status !== "配信OK") return out_({ ok: false, msg: "状態が「配信OK」のお知らせだけ、送れます（いまの状態：" + (n.status || "空欄") + "）。" });
      if (n.mode !== "今すぐ配信") return out_({ ok: false, msg: "送り方が「今すぐ配信」のお知らせだけ、ここから送れます。「まとめ配信に載せる」は、次の火・金に、自動で送られます。" });
      if (n.target === "団体向け") return out_({ ok: false, msg: "対象が「団体向け」です。LINEには送りません（団体ホームに載ります）。" });
      const ids = noticeRecipients_(ss);
      if (!ids.length) return out_({ ok: false, msg: "お知らせの配信を希望している人が、いません。" });
      if (op === "preview") return out_({ ok: true, count: ids.length });
      if (String(p.confirm || "") !== String(ids.length)) return out_({ ok: false, msg: "送り先の人数が、確認したときと、変わりました（いま " + ids.length + " 人）。もう一度、確認してから、送ってください。" });
      const token = PropertiesService.getScriptProperties().getProperty("LINE_CHANNEL_TOKEN");
      if (!token) return out_({ ok: false, msg: "LINE_CHANNEL_TOKEN が、スクリプト プロパティに入っていません。" });
      const lock = LockService.getScriptLock();
      if (!lock.tryLock(30000)) return out_({ ok: false, msg: "ほかの処理が動いています。少し待って、もう一度、押してください。" });
      try {
        const r = noticePush_(ss, n, token, ids);
        return out_(r.failedAt ? { ok: false, msg: "途中で失敗しました。" + r.sent + " 人には、届いています。\n" + r.failedAt + "\n（状態は「配信OK」のままです。もう一度、送ると、全員に、重ねて届きます）" }
                              : { ok: true, msg: "送りました（" + r.sent + " 人）。状態を「配信済み」にしました。" });
      } finally { lock.releaseLock(); }
    }
    return out_({ ok: false, msg: "指定が、正しくありません。" });
  } catch (err) {
    console.error(err);
    return out_({ ok: false, msg: "できませんでした：" + err });
  }
}

/** メニュー：事務局ホームのURLを、表示する */
function staffShowHomeUrl() {
  SpreadsheetApp.getUi().alert("事務局ホームのURLです。ブックマーク（お気に入り）や、ホーム画面に、入れておくと便利です。\n（すべての処理ページに入れるURLです。事務局以外には、教えないでください）\n\n" + staffHomeUrl_());
}

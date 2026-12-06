/**
 * 利用のない団体への「ぜひ使ってください」メール
 *
 * 動き:
 *  - 毎日 午前9時に、団体ごとに、契約の終了日（お支払いの区切り）の10日前になっていて、
 *    その契約期間に、イベントを1件も登録していない団体へ、案内のメールを、1回だけ送る。
 *  - 同じ契約期間には、もう送らない（団体マスタの「利用案内メール」列に、送った日を記録する。契約を更新して、開始日が新しくなると、また対象になる）。
 *  - 対象外：利用停止の団体、「免除」の団体、契約の開始日・終了日が決まっていない団体、メールアドレスのない団体。
 *  - 送ったら、事務局（OFFICE_MAIL）にも、どの団体へ送ったかを、1通で知らせる。
 *
 * 使い方（初回だけ）:
 *  1. setupNudgeTrigger を1回だけ実行する（毎日 午前9時のトリガーができる）
 *  2. 送る前に確かめたいときは、nudgePreview を実行する（送らずに、対象の団体を、実行ログに出す）
 *
 * 前提: gas_admin_panel.gs（panelMap_ など）、gas_org_form.gs（sendMail_ など）、gas_org_home.gs（orgCol_ など）と、同じプロジェクトに入れる
 */

const NUDGE_DAYS_BEFORE = 10;          // 契約の終了日の、何日前に、送るか
const NUDGE_COL = "利用案内メール";    // 団体マスタの、記録の列（送った日）

function setupNudgeTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "nudgeUnusedOrgs") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("nudgeUnusedOrgs").timeBased().everyDays(1).atHour(9).create();
}

/** 送らずに、いま送られる団体を、実行ログに出す */
function nudgePreview() {
  const list = nudgeTargets_(SpreadsheetApp.getActiveSpreadsheet());
  console.log("対象：" + (list.length ? list.map(function (o) { return o.org.id + "（" + o.org.name + "）契約の終了日 " + o.endLabel; }).join(" / ") : "なし"));
}

function nudgeUnusedOrgs() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(FORM_ORG_SHEET);
    const list = nudgeTargets_(ss);
    if (!list.length) return;
    const col = orgCol_(sh, NUDGE_COL, true);
    if (sh.getMaxColumns() < col) sh.insertColumnsAfter(sh.getMaxColumns(), col - sh.getMaxColumns());
    const today = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd");
    const done = [];
    list.forEach(function (o) {
      const subject = "【おいない】イベントの登録、はじめてみませんか？";
      const body = o.org.contact + " 様\n\n" +
        "いつも「おいない」をご利用いただき、ありがとうございます。\n" +
        "「" + o.org.name + "」の契約期間（" + o.endLabel + "まで）に、まだ、イベントが登録されていないようです。\n\n" +
        "「おいない」では、イベントの申込の受付や、LINEでのお知らせを、団体ホームから、かんたんに行えます。\n" +
        "・イベントを登録すると、事務局が確認したあと、申込のリンクとQRコードが、メールで届きます。\n" +
        "・登録したイベントは、LINEで、毎週 火曜・金曜に、まとめて、お知らせします。\n\n" +
        "■ 団体ホーム\n" + ORG_HOME_URL + "\n（登録コードは、登録のときにお送りしたメールに、書かれています）\n\n" +
        "ご不明な点や、使い方のご相談は、お気軽に、ご連絡ください。\n\n" +
        "特定非営利活動法人いせコンビニネット　おいない事務局\n" + MAIL_REPLY_TO;
      sendMail_(o.org.email, subject, body);
      sh.getRange(o.row, col).setValue(today);
      done.push(o.org.id + "（" + o.org.name + "）");
    });
    mailAdmin_("【おいない】利用のない団体へ、案内メールを送りました（" + done.length + "団体）", done.join("\n") + "\n\n" + ss.getUrl());
  } finally {
    lock.releaseLock();
  }
}

/** いま、案内メールを送る団体 [{org:{id,name,contact,email}, row, endLabel}] */
function nudgeTargets_(ss) {
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  if (!sh || sh.getLastRow() <= FORM_ORG_HEADER_ROW) return [];
  const tz = "Asia/Tokyo";
  const iso = function (d) { return Utilities.formatDate(d, tz, "yyyy-MM-dd"); };
  const nowIso = iso(new Date());
  const panel = panelMap_(ss);
  const nCol = orgCol_(sh, NUDGE_COL, false);
  const w = Math.max(FORM_ORG_COL_CODE, nCol);
  const rows = sh.getRange(FORM_ORG_HEADER_ROW + 1, 1, sh.getLastRow() - FORM_ORG_HEADER_ROW, w).getValues();
  const out = [];
  rows.forEach(function (r, i) {
    const id = String(r[0]).trim();
    if (!id || String(r[5]).trim() !== "利用中") return;
    const p = panel[id];
    if (!p || !p.active || p.plan === "免除" || !p.start || !p.end) return;
    const email = normMail_(r[3]);
    if (!email) return;
    const endDay = new Date(p.end.getFullYear(), p.end.getMonth(), p.end.getDate(), 12, 0, 0);
    const from = new Date(endDay.getTime() - NUDGE_DAYS_BEFORE * 86400000);
    if (nowIso < iso(from) || nowIso > iso(endDay)) return;           // 終了日の10日前から、終了日まで
    if (periodPostCount_(ss, id, p.start, p.end) > 0) return;           // 契約期間に、登録がある
    const sent = nCol ? r[nCol - 1] : "";
    const sentIso = sent instanceof Date ? iso(sent) : String(sent || "").trim().slice(0, 10);
    if (sentIso && sentIso >= iso(p.start)) return;                    // この契約期間には、送った
    out.push({ org: { id: id, name: String(r[1]).trim(), contact: String(r[2]).trim(), email: email }, row: FORM_ORG_HEADER_ROW + 1 + i,
               endLabel: (p.end.getMonth() + 1) + "月" + p.end.getDate() + "日" });
  });
  return out;
}

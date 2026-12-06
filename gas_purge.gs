/**
 * 申込者の個人情報を、一定期間のあとに消す（プライバシーポリシー 6.「保存期間」に合わせる）
 *
 * ルール: イベントの開催日から、PURGE_MONTHS か月（既定 6か月）を過ぎたイベントの、「申込者」シートの行を、削除する。
 *   ・イベントが見つからない行（イベントIDが違うなど）は、消さない。
 *   ・「イベント」シートの行は、個人情報がないので、そのまま残す（申込数の表示は、0になる）。
 *   ・消したあとの件数だけを、「登録申請ログ」と、事務局のメールに残す（氏名などは残さない）。
 *
 * 使い方:
 *  1. previewPurge を実行する → 消される予定の件数を、ログ（実行数）に出すだけ。何も消えない。
 *  2. 件数を確認してから、purgeOldApplicants を実行すると、実際に消える（元に戻せない）。
 *     実行の前に、スプレッドシートを、「ファイル」>「コピーを作成」で、控えを取っておくと安心。
 *  3. 毎月、自動で消すときは、setupPurgeTrigger を、1回だけ実行する（毎月1日の午前3時ごろ）。
 *
 * ※ 団体がダウンロードしたCSVは、ここでは消せない。団体向けマニュアル（8章）で、不要になったら削除するよう、お願いしている。
 */

const PURGE_MONTHS = 6;

function previewPurge() {
  const r = purgeCore_(false);
  console.log("【確認のみ・何も消していません】消される予定：" + r.count + "件（対象イベント " + r.events + "件、基準日 " + r.cutoff + " より前に開催）");
}

function purgeOldApplicants() {
  const r = purgeCore_(true);
  console.log("削除しました：" + r.count + "件（対象イベント " + r.events + "件、基準日 " + r.cutoff + " より前に開催）");
  if (r.count > 0) {
    try {
      mailAdmin_("【おいない】申込者の個人情報を削除しました（" + r.count + "件）",
        "イベントの開催日から " + PURGE_MONTHS + "か月を過ぎた、申込者の情報を、" + r.count + "件、削除しました。\n" +
        "対象イベント：" + r.events + "件（" + r.cutoff + " より前に開催）\n\n（氏名などの内容は、記録していません）");
    } catch (e) { console.error(e); }
  }
}

function setupPurgeTrigger() {
  const exists = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === "purgeOldApplicants"; });
  if (!exists) ScriptApp.newTrigger("purgeOldApplicants").timeBased().onMonthDay(1).atHour(3).create();
}

/** doDelete=true で、実際に削除する。false のときは、数えるだけ */
function purgeCore_(doDelete) {
  const tz = "Asia/Tokyo";
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) throw new Error("ほかの処理が動いています。しばらくしてから、もう一度実行してください。");
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const evSh = ss.getSheetByName(SHEET_EVENT);
    const apSh = ss.getSheetByName(SHEET_APPLY);

    const cutoffDate = new Date();
    cutoffDate.setMonth(cutoffDate.getMonth() - PURGE_MONTHS);
    const cutoff = Utilities.formatDate(cutoffDate, tz, "yyyy-MM-dd");

    // 期限を過ぎたイベントのID（開催日が読めないイベントは、対象にしない）
    const old = {};
    let events = 0;
    if (evSh.getLastRow() >= 2) {
      evSh.getRange(2, 1, evSh.getLastRow() - 1, 4).getValues().forEach(function (r) {
        const id = String(r[0]).trim();
        if (!id) return;
        const d = r[3] instanceof Date ? r[3] : new Date(String(r[3]).replace(/\//g, "-") + "T00:00:00+09:00");
        if (!isNaN(d.getTime()) && Utilities.formatDate(d, tz, "yyyy-MM-dd") < cutoff) { old[id] = true; events++; }
      });
    }

    // 申込者の行（B列がイベントID）。下の行から消す
    const last = apSh.getLastRow();
    const rows = [];
    if (last >= 2) {
      apSh.getRange(2, 2, last - 1, 1).getValues().forEach(function (r, i) {
        if (old[String(r[0]).trim()]) rows.push(i + 2);
      });
    }
    if (doDelete) {
      for (let k = rows.length - 1; k >= 0; k--) apSh.deleteRow(rows[k]);
      SpreadsheetApp.flush();
      try { log_(ss, "", "個人情報の削除（保存期間）", "", "", rows.length + "件"); } catch (e) { console.error(e); }
    }
    return { count: rows.length, events: events, cutoff: cutoff };
  } finally {
    lock.releaseLock();
  }
}

/**
 * データのリセット（テストの登録を、まとめて消す）。元に戻せません。
 *
 * メニュー「おいない リセット」から実行する。実行すると、次の順に進む:
 *   1. 確認の画面で、「リセット」と入力する（入力が違えば、何もしない）
 *   2. スプレッドシートの、コピー（バックアップ）を、自動で作る（Googleドライブの、同じ場所）
 *   3. 選んだ種類の、データの行だけを消す（見出しの行・列の設定・リスト入力・料金表・お知らせ・NGワードなどは、残る）
 *
 * 消す対象（見出しの行は残す）
 *   登録団体          … 団体マスタ（見出しは2行目まで）、団体管理、団体申請、配信記録
 *   個人の配信登録    … 配信先
 *   イベントと申込    … イベント、申込者、通報、SNS投稿、AI読み取り記録、単発利用、登録申請ログ
 *   サービス申込      … サービス申込
 *
 * ※ LINEの友だち、Makeのシナリオ、Googleドライブに保存済みのチラシの画像は、消えない
 * ※ 団体を消したあと、団体IDは org_001 から、振り直される（登録コードも、新しくなる）
 * ※ 登録を消す前に、イベント・申込も、消すのがおすすめ（団体がいないイベントが、残らないように）
 */

// [種類の名前, [[シート名, 見出しの行数], ...]]
const RESET_KINDS = {
  org: ["登録団体", [["団体マスタ", 2], ["団体管理", 1], ["団体申請", 1], ["配信記録", 1]]],
  person: ["個人の配信登録", [["配信先", 1]]],
  event: ["イベントと申込", [["イベント", 1], ["申込者", 1], ["通報", 1], ["SNS投稿", 1], ["AI読み取り記録", 1], ["単発利用", 1], ["登録申請ログ", 1]]],
  service: ["サービス申込", [["サービス申込", 1]]]
};

function resetOrgFromMenu() { resetRun_(["org"]); }
function resetPersonFromMenu() { resetRun_(["person"]); }
function resetEventFromMenu() { resetRun_(["event"]); }
function resetServiceFromMenu() { resetRun_(["service"]); }
function resetAllFromMenu() { resetRun_(["org", "person", "event", "service"]); }

/** 1枚のシートの、見出しより下の行を、空にする（行は削除しない）。消した行数を返す。シートがなければ -1 */
function resetClearSheet_(ss, name, headRows) {
  const sh = ss.getSheetByName(name);
  if (!sh) return -1;
  const last = sh.getLastRow();
  if (last <= headRows) return 0;
  sh.getRange(headRows + 1, 1, last - headRows, Math.max(sh.getMaxColumns(), 1)).clearContent();
  return last - headRows;
}

function resetRun_(kinds) {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const names = kinds.map(function (k) { return RESET_KINDS[k][0]; }).join("・");
  const r = ui.prompt("リセット（元に戻せません）",
    "次のデータを、すべて消します：\n　" + names + "\n\n実行の前に、このスプレッドシートの、コピー（バックアップ）を作ります。\n続けるときは、「リセット」と入力して、OKを押してください。", ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() !== ui.Button.OK || String(r.getResponseText()).trim() !== "リセット") { ui.alert("やめました（何も消していません）。"); return; }

  let copyUrl = "";
  try {
    const stamp = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm");
    copyUrl = DriveApp.getFileById(ss.getId()).makeCopy(ss.getName() + "（リセット前のコピー " + stamp + "）").getUrl();
  } catch (e) {
    ui.alert("バックアップのコピーが作れなかったため、リセットは、行っていません。\n" + e);
    return;
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { ui.alert("ほかの処理が動いています。少し待って、もう一度、実行してください。（何も消していません）"); return; }
  const report = [];
  try {
    kinds.forEach(function (k) {
      RESET_KINDS[k][1].forEach(function (t) {
        const n = resetClearSheet_(ss, t[0], t[1]);
        if (n >= 0) report.push("・" + t[0] + "：" + n + "行");
      });
    });
    SpreadsheetApp.flush();
    try { CacheService.getScriptCache().removeAll(["orghome_fail"]); } catch (e) { /* 何もしない */ }
  } finally {
    lock.releaseLock();
  }
  ui.alert("リセットしました（" + names + "）。\n\n消した行数：\n" + report.join("\n") + "\n\nバックアップのコピー：\n" + copyUrl);
}

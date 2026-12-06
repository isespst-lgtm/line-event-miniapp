/**
 * チラシ通知メール
 * 「イベント」シートに新しいイベントが登録されたら、指定したメールアドレスへ、
 * チラシ画像を添付して送る。10分ごとに、未送信の行を探して送る方式。
 *
 * 前提:
 *  - 「イベント」シートの O列に、見出し「通知済」を作っておく（送信した日時が入る）
 *  - チラシ画像URL(I列)に、GoogleドライブのファイルのURLが入っている
 *
 * 使い方:
 *  1. 下の NOTIFY_TO を、送り先のメールアドレスに書き換える
 *  2. setupFlyerMailTrigger を1回だけ実行する（権限の承認が出る）
 */

// ★送り先（複数ならカンマ区切り）
const NOTIFY_TO = "【送り先のメールアドレス】";

// 通知する団体ID。空の配列 [] なら、すべての団体が対象
const NOTIFY_ORG_IDS = [];

const EVENT_SHEET = "イベント";
const COL_NOTIFIED = 15; // O列（通知済）
const APPLY_BASE_URL = "https://miniapp.line.me/2012666624-U4bc3Mu9"; // 開発用。本番に切り替えるときは変更

/** 10分ごとに checkNewEventsAndSendFlyer を動かす設定（1回だけ実行） */
function setupFlyerMailTrigger() {
  const exists = ScriptApp.getProjectTriggers().some(function (t) {
    return t.getHandlerFunction() === "checkNewEventsAndSendFlyer";
  });
  if (!exists) {
    ScriptApp.newTrigger("checkNewEventsAndSendFlyer").timeBased().everyMinutes(10).create();
  }
}

function checkNewEventsAndSendFlyer() {
  if (!NOTIFY_TO || NOTIFY_TO.indexOf("【") === 0) return;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(EVENT_SHEET);
    const last = sheet.getLastRow();
    if (last < 2) return;

    const width = Math.max(COL_NOTIFIED, sheet.getLastColumn());
    const rows = sheet.getRange(2, 1, last - 1, width).getValues();

    rows.forEach(function (r, i) {
      const eventId = String(r[0] || "").trim();
      const orgId = String(r[1] || "").trim();
      const status = String(r[10] || "").trim();
      const notified = r[COL_NOTIFIED - 1];
      if (!eventId || notified || status !== "公開") return;
      if (NOTIFY_ORG_IDS.length > 0 && NOTIFY_ORG_IDS.indexOf(orgId) < 0) return;

      const flyerUrl = String(r[8] || "").trim();
      const fileId = extractDriveId_(flyerUrl);
      if (!fileId) return; // チラシが未登録（または、ドライブのURLではない）の間は送らない

      sendFlyerMail_(r, eventId, orgId, flyerUrl, fileId);
      sheet.getRange(i + 2, COL_NOTIFIED).setValue(
        Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm"));
    });
  } finally {
    lock.releaseLock();
  }
}

function sendFlyerMail_(r, eventId, orgId, flyerUrl, fileId) {
  const tz = "Asia/Tokyo";
  const fmtDate = function (v) {
    return v instanceof Date ? Utilities.formatDate(v, tz, "yyyy/MM/dd") : String(v || "");
  };
  const name = String(r[2] || "");
  const applyUrl = APPLY_BASE_URL + "?event_id=" + eventId + "&org_id=" + orgId;

  const body = [
    "新しいイベントが登録されました。",
    "",
    "イベント名：" + name,
    "団体ID：" + orgId + "　イベントID：" + eventId,
    "開催日：" + fmtDate(r[3]) + "　" + String(r[4] || ""),
    "場所：" + String(r[5] || ""),
    "定員：" + String(r[6] || "") + "　申込締切：" + fmtDate(r[7]),
    "詳細：" + String(r[9] || ""),
    "",
    "申込みページ：" + applyUrl,
    "チラシ（ドライブ）：" + flyerUrl
  ].join("\n");

  const options = { name: "地域イベント情報発信おいない" };
  try {
    const blob = DriveApp.getFileById(fileId).getBlob();
    options.attachments = [blob];
  } catch (err) {
    console.error("チラシを添付できませんでした: " + err);
    // 添付できない場合は、リンクだけを送る（本文にURLがある）
  }

  MailApp.sendEmail(NOTIFY_TO, "【新規イベント】" + name + "（" + orgId + "）", body, options);
}

function extractDriveId_(url) {
  if (!url) return "";
  let m = url.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (m) return m[1];
  m = url.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  return m ? m[1] : "";
}

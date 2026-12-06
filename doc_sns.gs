/**
 * SNS投稿（Facebook・Instagram）を、Make につなぐ手前までの仕組み
 *
 * ■ いまの状態
 *   FacebookページとInstagramのアカウントは、まだ、ありません。このファイルは、アカウントができたあと、Make をつなぐだけで動くように、
 *   事務局の確認・「つなぎ口」（API）・動作確認を、先に、作っておくものです。
 *
 * ■ 全体の流れ
 *   団体がイベントを登録（投稿先と、投稿する日時を選ぶ。日時を決めないと、公開の翌日21:00）→ 公開 → 30分ごとの処理が「SNS投稿」シートに依頼を足す（gas_options.gs の snsQueueSync_）
 *   → 【事務局の確認】 状態「確認待ち」を、見て、「待ち」に変える（設定で、確認なしにもできる）
 *   → 投稿予定日時（「SNS投稿」シートの「投稿予定日時」列）になると、GAS（snsDispatch）が、Make の Webhook を呼ぶ
 *   → Make が、このファイルの「つなぎ口」から、時刻になった「待ち」の依頼を1件ずつ受け取り、投稿し、結果を書き戻す → 状態「投稿済み」
 *   ※ トリガーは、いつも、次の投稿の時刻に、1つだけ（snsArm_）。投稿の予定がなければ、動きません。30分ごとの処理が、毎回、付け直しの確認もします
 *
 * ■ 「SNS投稿」シートの状態
 *   確認待ち … 作られたばかり。事務局が、文章と画像を見て、よければ「待ち」にする（ダメなら「取消」）
 *   待ち     … Make が、受け取れる状態（その投稿先が「連携済み」のときだけ、渡される）
 *   投稿中   … Make が受け取って、投稿している最中
 *   投稿済み … 投稿できた（投稿日時・投稿のURLが入る）
 *   失敗     … 投稿できなかった（メモに理由。画像がないInstagramも、ここ）。直したら、「待ち」に戻すと、もう一度、投稿される
 *   取消     … 投稿しない
 *
 * ■ 「SNS設定」シート（メニュー「SNS投稿の設定を準備する」で作られる）
 *   Facebook連携状態 / Instagram連携状態 … 未連携（既定）／連携済み。「連携済み」にするまで、Make には、依頼を渡さない
 *   投稿前の事務局確認 … 必要（既定）／不要。必要のときは、依頼が、まず「確認待ち」になる（通常の「信頼団体」でも、同じ）
 *                         「不要」にすると、全団体が、確認なしになる
 *   団体ごとに、確認を省くとき … 団体マスタの「SNS確認を省く」を「はい」にする（通常の「信頼団体」とは、別の設定。信頼団体でも、これが「いいえ」なら、確認する）
 *   ほか、ページ名・アカウント名のメモ欄
 *
 * ■ Make とのつなぎ口（Webアプリの POST。SHARED_SECRET で守る）
 *   action=sns_next   secret, platform（Facebook／Instagram）
 *       → { ok, empty:true } または { ok, request_id, platform, text, image_url, link }
 *         「待ち」で、投稿予定の時刻（「投稿予定日時」の列）になったものを、早い順に1件渡し、状態を「投稿中」にする（二重に投稿しないため）。
 *         開催日を過ぎた・中止のイベントの依頼は、自動で「取消」にする
 *   action=sns_image  secret, request_id
 *       → { ok, base64, mime }   画像を、Make に、直接、渡す（Facebook/Instagram に、画像のURLを渡せないとき用）
 *   action=sns_done   secret, request_id, result（ok／ng）, post_url, message
 *       → { ok }   状態を「投稿済み」または「失敗」にして、投稿日時・投稿のURL・メモを書く
 *
 * ■ メニュー
 *   ・SNS投稿の設定を準備する（1回）
 *   ・SNS投稿：次に渡される内容を、確認する（動作確認。状態は変えない）
 *   ・SNS投稿：「投稿中」のまま止まった依頼を、「待ち」に戻す
 *
 * ■ アカウントができたら（手順の詳細は、プロジェクトの「SNS連携サービス（構想）」）
 *   1. Facebookページ → Instagramプロアカウント（ページと連携）を作る
 *   2. Make で、シナリオを作る（上の3つのつなぎ口を呼ぶ）
 *   3. 「SNS設定」シートで、「連携済み」に変える
 */

const SNS_SETTING_SHEET = "SNS設定";
const SNS_SETTING_ROWS = [
  ["Facebook連携状態", "未連携", "連携済み にするまで、Make には、Facebookの依頼を渡しません。"],
  ["Instagram連携状態", "未連携", "連携済み にするまで、Make には、Instagramの依頼を渡しません。"],
  ["投稿前の事務局確認", "必要", "必要＝依頼が、まず「確認待ち」になる（事務局が「待ち」にして、はじめて投稿される）。不要＝全団体が、すぐ「待ち」になる。団体ごとに省くときは、団体マスタの「SNS確認を省く」を使う。"],
  ["Facebookページ名", "", "メモ（任意）"],
  ["InstagramのID", "", "メモ（任意）"],
  ["Facebook呼び出しURL", "", "Make の Webhook のURL（Facebook用）。投稿の予定の時刻に、GAS が、これを呼ぶ。空欄だと、Facebookの自動投稿は、動かない（このURLは、他人に見せないでください）。"],
  ["Instagram呼び出しURL", "", "Make の Webhook のURL（Instagram用）。空欄だと、Instagramの自動投稿は、動かない。"]
];
const SNS_ALL_STATES = ["確認待ち", "待ち", "投稿中", "投稿済み", "失敗", "取消"];

/** 1回だけ実行：「SNS設定」シートを作り、「SNS投稿」シートの状態の選択肢を、新しい状態に合わせる */
function setupSnsSettings() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SNS_SETTING_SHEET);
  const rule = function (list) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(); };
  if (!sh) {
    sh = ss.insertSheet(SNS_SETTING_SHEET);
    sh.getRange(1, 1, 1, 3).setValues([["項目", "値", "説明"]]).setFontWeight("bold").setBackground("#e8f0e8");
    sh.getRange(2, 1, SNS_SETTING_ROWS.length, 3).setValues(SNS_SETTING_ROWS);
    sh.setColumnWidth(1, 170); sh.setColumnWidth(2, 140); sh.setColumnWidth(3, 520);
    sh.setFrozenRows(1);
    sh.getRange(1, 1).setNote("項目の名前は、変えないでください。「値」の列だけ、変えます。");
  }
  sh.getRange(2, 2).setDataValidation(rule(["未連携", "連携済み"]));
  sh.getRange(3, 2).setDataValidation(rule(["未連携", "連携済み"]));
  sh.getRange(4, 2).setDataValidation(rule(["必要", "不要"]));

  const q = ss.getSheetByName(SNS_SHEET);
  if (q) q.getRange(2, 6, 2000, 1).setDataValidation(rule(SNS_ALL_STATES));

  const msg = "SNS投稿の設定を準備しました。\n・「SNS設定」シート：いまは、Facebook・Instagramとも「未連携」です（アカウントができて、Make をつなぐまで、このままにしてください）。\n・投稿前の事務局確認は「必要」です。「SNS投稿」シートで、「確認待ち」の依頼を見て、よければ「待ち」にしてください。";
  console.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
}

/** 「SNS設定」シートの値。なければ既定の値 */
function snsSetting_(ss, key) {
  const sh = ss.getSheetByName(SNS_SETTING_SHEET);
  const def = SNS_SETTING_ROWS.filter(function (r) { return r[0] === key; })[0];
  if (sh && sh.getLastRow() >= 2) {
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues();
    for (let i = 0; i < rows.length; i++) if (String(rows[i][0]).trim() === key) return String(rows[i][1]).trim();
  }
  return def ? def[1] : "";
}

/** その投稿先が「連携済み」か */
function snsLinked_(ss, platform) {
  return snsSetting_(ss, platform + "連携状態") === "連携済み";
}

/**
 * 新しい依頼の、最初の状態。次のどちらかなら、確認なしで「待ち」。そうでなければ「確認待ち」
 *  ・「SNS設定」の「投稿前の事務局確認」が「不要」（全団体）
 *  ・団体マスタの「SNS確認を省く」が「はい」（その団体だけ。通常の「信頼団体」とは、別の設定）
 */
function snsInitialState_(ss, orgId) {
  if (snsSetting_(ss, "投稿前の事務局確認") === "不要") return "待ち";
  if (orgId && orgFlag_(ss, orgId, ORG_SET_SNS_TRUST)) return "待ち";
  return "確認待ち";
}

/** 画像のURL（Googleドライブの共有リンクなど）から、ドライブのファイルIDを取り出す */
function snsFileId_(url) {
  const s = String(url || "");
  const m = s.match(/\/d\/([\w-]{20,})/) || s.match(/[?&]id=([\w-]{20,})/);
  return m ? m[1] : "";
}

/** 「SNS投稿」シートの、依頼IDの行（見つからなければ null）。{row, v: 行の値} */
function snsFindRow_(sh, requestId) {
  if (sh.getLastRow() < 2) return null;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, SNS_HEAD.length).getValues();
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]).trim() === requestId) return { row: i + 2, v: rows[i] };
  return null;
}

function snsOut_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** doPost から呼ばれる（action が sns_ で始まるもの）。Make だけが使う */
function snsApi_(p) {
  if (!SHARED_SECRET || SHARED_SECRET.indexOf("【") === 0 || p.secret !== SHARED_SECRET) return snsOut_({ ok: false, error: "unauthorized" });
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SNS_SHEET);
  if (!sh) return snsOut_({ ok: false, error: "no_sheet" });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return snsOut_({ ok: false, error: "busy" });
  try {
    const action = String(p.action || "");
    const tz = "Asia/Tokyo";
    if (action === "sns_next") {
      const platform = String(p.platform || "").trim();
      if (SNS_PLATFORMS.indexOf(platform) < 0) return snsOut_({ ok: false, error: "invalid_platform" });
      if (!snsLinked_(ss, platform)) return snsOut_({ ok: true, empty: true, reason: "not_linked" });
      const next = snsPickNext_(sh, platform, true);
      if (!next) return snsOut_({ ok: true, empty: true });
      sh.getRange(next.row, 6).setValue("投稿中");
      sh.getRange(next.row, 12).setValue("投稿中（" + Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm") + " に、Make が受け取りました）");
      const fid = snsFileId_(next.v[7]);
      return snsOut_({
        ok: true, request_id: String(next.v[0]).trim(), platform: platform, text: String(next.v[6] || ""),
        image_url: fid ? "https://drive.google.com/thumbnail?id=" + fid + "&sz=w1440" : "", has_image: !!fid, link: String(next.v[8] || "")
      });
    }
    if (action === "sns_image") {
      const r = snsFindRow_(sh, String(p.request_id || "").trim());
      if (!r) return snsOut_({ ok: false, error: "not_found" });
      const fid = snsFileId_(r.v[7]);
      if (!fid) return snsOut_({ ok: false, error: "no_image" });
      const blob = DriveApp.getFileById(fid).getBlob();
      if (blob.getBytes().length > 7 * 1024 * 1024) return snsOut_({ ok: false, error: "too_large" });
      return snsOut_({ ok: true, base64: Utilities.base64Encode(blob.getBytes()), mime: blob.getContentType() });
    }
    if (action === "sns_done") {
      const r = snsFindRow_(sh, String(p.request_id || "").trim());
      if (!r) return snsOut_({ ok: false, error: "not_found" });
      const ok = String(p.result || "") === "ok";
      const now = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm");
      sh.getRange(r.row, 6).setValue(ok ? "投稿済み" : "失敗");
      if (ok) {
        sh.getRange(r.row, 10, 1, 3).setValues([[now, String(p.post_url || "").slice(0, 500), ""]]);
      } else {
        sh.getRange(r.row, 12).setValue(("失敗（" + now + "）：" + String(p.message || "")).slice(0, 500));
      }
      return snsOut_({ ok: true });
    }
    return snsOut_({ ok: false, error: "unknown_action" });
  } catch (err) {
    console.error("SNS APIのエラー: " + err);
    return snsOut_({ ok: false, error: "server_error" });
  } finally {
    lock.releaseLock();
  }
}

const SNS_HOOK_SUFFIX = "呼び出しURL";   // 「SNS設定」シートの項目（Facebook呼び出しURL・Instagram呼び出しURL）。Make の Webhook のURL（投稿の時刻に、GAS が呼ぶ）
function snsHook_(ss, platform) { return snsSetting_(ss, platform + SNS_HOOK_SUFFIX); }
const SNS_DISPATCH_FN = "snsDispatch";   // 投稿の時刻に動く関数（トリガーは、いつも、次の1つだけ）
const SNS_DISPATCH_MAX = 10;             // 1回に、Make を呼ぶ件数（投稿先ごと）

/** 日付（Date または 2026/12/05 のような文字）を、日本の暦の「通し日数」にする。読めなければ null */
function snsDayNum_(v) {
  let d = v;
  if (!(d instanceof Date)) {
    const t = String(v || "").trim();
    if (!t) return null;
    d = new Date(t.replace(/\//g, "-").slice(0, 10) + "T00:00:00+09:00");
  }
  if (isNaN(d.getTime())) return null;
  return Math.floor((d.getTime() + 9 * 3600000) / 86400000);
}

/** 「投稿予定日時」のセルを、ミリ秒にする（Date でも、2026-12-05 21:00 のような文字でも）。空欄は 0（すぐ）、読めなければ 0 */
function snsMs_(v) {
  if (v instanceof Date) return v.getTime();
  const t = String(v || "").trim().replace(/\//g, "-");
  if (!t) return 0;
  const m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})/);
  if (!m) return 0;
  const p = function (x) { return ("0" + x).slice(-2); };
  const d = new Date(m[1] + "-" + p(m[2]) + "-" + p(m[3]) + "T" + p(m[4]) + ":" + m[5] + ":00+09:00");
  return isNaN(d.getTime()) ? 0 : d.getTime();
}

/** イベントシートから、{イベントID: {ev: 開催日の通し日数, status: 公開ステータス}} */
function snsEventMap_(ss) {
  const m = {};
  const sh = ss.getSheetByName(SHEET_EVENT);
  if (!sh || sh.getLastRow() < 2) return m;
  rv_(sh, 2, 1, sh.getLastRow() - 1, 11).forEach(function (r) {
    const id = String(r[0]).trim();
    if (id) m[id] = { ev: snsDayNum_(r[3]), status: String(r[10]).trim() };
  });
  return m;
}

/** 投稿しない理由（イベントが中止、または、開催日を過ぎた）。投稿してよければ "" */
function snsGone_(info, todayN) {
  if (!info) return "";
  if (info.status === "中止") return "イベントが中止になったため";
  if (info.ev !== null && info.ev < todayN) return "開催日を過ぎたため";
  return "";
}

/**
 * 投稿先ごとの、「待ち」の依頼のうち、投稿の時刻になったものを、時刻の早い順に。
 *  戻り値: { due: [{row, ms}]（時刻になったもの）, next: 次の予定の時刻（ms。なければ 0）, gone: [{row, reason}]（投稿しない依頼） }
 */
function snsDueList_(rows, evMap, platform, nowMs) {
  const todayN = snsDayNum_(new Date(nowMs));
  const out = { due: [], next: 0, gone: [] };
  rows.forEach(function (r, i) {
    if (String(r[4]).trim() !== platform || String(r[5]).trim() !== "待ち") return;
    const reason = snsGone_(evMap[String(r[2]).trim()], todayN);
    if (reason) { out.gone.push({ row: i + 2, reason: reason }); return; }
    const ms = snsMs_(r[12]);
    if (ms <= nowMs) out.due.push({ row: i + 2, ms: ms, idx: i });
    else if (!out.next || ms < out.next) out.next = ms;
  });
  out.due.sort(function (a, b) { return a.ms - b.ms || a.idx - b.idx; });
  return out;
}

/**
 * 次に投稿する、「待ち」の1件（その投稿先）。{row, v}。投稿の予定時刻になっているものだけ（いちばん早いもの）
 *  commit=true のとき、開催日を過ぎた・中止になったイベントの依頼は、「取消」にする（sns_next のときだけ）
 */
function snsPickNext_(sh, platform, commit) {
  if (sh.getLastRow() < 2) return null;
  const tz = "Asia/Tokyo";
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, SNS_HEAD.length).getValues();
  const now = new Date();
  const q = snsDueList_(rows, snsEventMap_(sh.getParent()), platform, now.getTime());
  if (commit) {
    q.gone.forEach(function (g) {
      sh.getRange(g.row, 6).setValue("取消");
      sh.getRange(g.row, 12).setValue("取消（自動：" + g.reason + "。" + Utilities.formatDate(now, tz, "yyyy-MM-dd HH:mm") + "）");
    });
  }
  if (!q.due.length) return null;
  return { row: q.due[0].row, v: rows[q.due[0].row - 2] };
}

/**
 * 投稿の時刻に動く（トリガーから）。時刻になった「待ち」の依頼の数だけ、Make の Webhook を呼ぶ（Make が、sns_next で、1件ずつ受け取って投稿する）。
 * 終わったら、次の予定の時刻に、トリガーを付け替える。
 */
function snsDispatch() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  try {
    const sh = ss.getSheetByName(SNS_SHEET);
    if (sh && sh.getLastRow() >= 2) {
      const rows = sh.getRange(2, 1, sh.getLastRow() - 1, SNS_HEAD.length).getValues();
      const evMap = snsEventMap_(ss), nowMs = Date.now();
      SNS_PLATFORMS.forEach(function (p) {
        const hook = snsHook_(ss, p);
        if (!hook || !snsLinked_(ss, p)) return;
        const q = snsDueList_(rows, evMap, p, nowMs);
        const n = Math.min(q.due.length, SNS_DISPATCH_MAX);
        for (let i = 0; i < n; i++) {
          try {
            const res = UrlFetchApp.fetch(hook, { method: "post", contentType: "application/json", payload: JSON.stringify({ platform: p }), muteHttpExceptions: true });
            if (res.getResponseCode() >= 300) console.error("Make の呼び出しに失敗（" + p + "）: HTTP " + res.getResponseCode());
          } catch (e) { console.error("Make の呼び出しに失敗（" + p + "）: " + e); }
        }
      });
    }
  } catch (e) {
    console.error("SNS投稿の呼び出しでエラー: " + e);
  }
  try { snsArm_(ss, 10); } catch (e) { console.error("SNS投稿のトリガーの付け替えに失敗: " + e); }
}

/**
 * 「待ち」の依頼のうち、いちばん早い予定の時刻に、トリガーを1つだけ付ける（前のトリガーは消す）。予定がなければ、トリガーは、付けない。
 *  すでに時刻を過ぎた依頼があるときは、retryMin 分後に付ける（Make の不調などで、うまく投稿できなかったときの、やり直し）
 *  30分ごとの処理（broadcastNewEvents）からも呼ばれるので、トリガーが消えても、自動で付け直される
 */
function snsArm_(ss, retryMin) {
  let when = 0;
  const sh = ss.getSheetByName(SNS_SHEET);
  if (sh && sh.getLastRow() >= 2) {
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, SNS_HEAD.length).getValues();
    const evMap = snsEventMap_(ss), nowMs = Date.now();
    SNS_PLATFORMS.forEach(function (p) {
      if (!snsHook_(ss, p) || !snsLinked_(ss, p)) return;
      const q = snsDueList_(rows, evMap, p, nowMs);
      let t = 0;
      if (q.due.length) t = nowMs + (retryMin || 1) * 60000;
      else if (q.next) t = q.next;
      if (t && (!when || t < when)) when = t;
    });
  }
  const same = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === SNS_DISPATCH_FN; });
  if (!when) { same.forEach(function (t) { ScriptApp.deleteTrigger(t); }); return; }
  if (when < Date.now() + 30000) when = Date.now() + 30000;
  same.forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger(SNS_DISPATCH_FN).timeBased().at(new Date(when)).create();
}

/** メニューから：トリガーを、いま付け直す（動作確認用） */
function snsArmNow() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  snsArm_(ss, 1);
  const n = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === SNS_DISPATCH_FN; }).length;
  try { SpreadsheetApp.getUi().alert(n ? "次の投稿の時刻に、トリガーを付けました（付いているのは、" + n + "個）。" : "投稿を待っている依頼は、ありません（トリガーは、付けていません）。\n「SNS設定」の「呼び出しURL」が空欄のとき、「連携済み」でないときも、付きません。"); } catch (e) { console.log(n); }
}

/** 動作確認：いま、Make が受け取ると、何が渡されるかを、表示する（状態は変えない） */
function snsPreview() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  const sh = ss.getSheetByName(SNS_SHEET);
  if (!sh) { ui.alert("「" + SNS_SHEET + "」シートがありません。先に、「オプションの設定を準備する」を実行してください。"); return; }
  const lines = [];
  SNS_PLATFORMS.forEach(function (p) {
    const linked = snsLinked_(ss, p);
    const next = snsPickNext_(sh, p);
    lines.push("■ " + p + "（" + (linked ? "連携済み" : "未連携") + "）");
    if (!linked) lines.push("　まだ、Make には、渡されません（「SNS設定」で、連携済みにすると、渡されます）。");
    if (next) lines.push("　次の依頼：" + next.v[0] + "（" + next.v[2] + "）" + (snsFileId_(next.v[7]) ? "　画像あり" : "　画像なし") + "\n　" + String(next.v[6]).split("\n")[0]);
    else lines.push("　いま、渡される依頼は、ありません（「待ち」で、投稿予定の時刻になったものだけが、渡されます）。");
  });
  const cnt = {};
  if (sh.getLastRow() >= 2) sh.getRange(2, 6, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { const s = String(r[0]).trim(); if (s) cnt[s] = (cnt[s] || 0) + 1; });
  lines.push("", "状態ごとの件数：" + (Object.keys(cnt).length ? Object.keys(cnt).map(function (k) { return k + " " + cnt[k]; }).join("、") : "なし"));
  lines.push("投稿前の事務局確認：" + snsSetting_(ss, "投稿前の事務局確認"));
  ui.alert("SNS投稿：次に渡される内容", lines.join("\n"), ui.ButtonSet.OK);
}

/** 「投稿中」のまま止まった依頼を、「待ち」に戻す（Make のエラーなどで、結果が書き戻されなかったとき） */
function snsResetStuck() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  const sh = ss.getSheetByName(SNS_SHEET);
  if (!sh || sh.getLastRow() < 2) { ui.alert("戻す依頼は、ありません。"); return; }
  const rows = sh.getRange(2, 6, sh.getLastRow() - 1, 1).getValues();
  const targets = [];
  rows.forEach(function (r, i) { if (String(r[0]).trim() === "投稿中") targets.push(i + 2); });
  if (!targets.length) { ui.alert("「投稿中」の依頼は、ありません。"); return; }
  const ok = ui.alert("確認", "「投稿中」の依頼が " + targets.length + " 件あります。\n実際には、投稿されていないことを、FacebookとInstagramで確認してから、戻してください（戻すと、もう一度、投稿されます）。\n\n「待ち」に戻しますか？", ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  targets.forEach(function (r) {
    sh.getRange(r, 6).setValue("待ち");
    sh.getRange(r, 12).setValue("「投稿中」から、事務局が戻しました（" + Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm") + "）");
  });
  ui.alert(targets.length + " 件を、「待ち」に戻しました。");
}

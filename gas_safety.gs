/**
 * 安全対策：イベントの「通報」と「NGワード」の自動チェック
 *
 * ■ 通報（ミニアプリの申込画面の「このイベントを通報する」）
 *   ・LINEのIDトークンを検証できた人だけが、通報できる（action=rep_event）
 *   ・同じ人が、同じイベントを、2回通報しても、1件として数える／1人1日5件まで
 *   ・通報者のLINEユーザーIDは、保存しない（ハッシュ＝元に戻せない文字列だけ保存）
 *   ・「通報」シートに記録し、事務局に、メールで知らせる
 *   ・別々の2人以上から、通報（状態：未対応）が集まったら、公開中のイベントを、自動で「確認待ち」に戻す
 *     （「非公開」にはしない。非公開は団体が自分で戻せるため。確認待ちから公開できるのは、事務局の処理ページだけ）
 *   ・事務局が、処理ページで「公開する」か「見送る」を押すと、そのイベントの通報は「対応済」になる
 *     （シートで、公開ステータスを直接「公開」に戻したときは、「通報」シートの状態も「対応済」にしてください）
 *
 * ■ NGワード（「NGワード」シート。事務局が、自由に足したり消したりできる）
 *   ・イベント名・詳細・場所に、NGワードが入っていたら、信頼団体でも、「確認待ち」にして、事務局に知らせる
 *   ・全角・半角、大文字・小文字、空白は、区別せずに照合する
 *   ・NGワードにあたっても、団体には、特に表示しない（公開が、事務局の確認のあとになるだけ）
 */

const SHEET_REPORT = "通報";
const SHEET_NG = "NGワード";
const REPORT_AUTOHIDE = 2;      // 別々の人から、この件数の通報（未対応）が集まったら、自動で確認待ちに戻す
const REPORT_DAILY_MAX = 5;     // 1人が、1日に通報できる件数
const REPORT_HEAD = ["日時", "イベントID", "団体ID", "イベント名", "理由", "補足", "通報者（ハッシュ）", "状態", "自動停止"];
const REPORT_REASONS = {
  moral: "公序良俗に反する内容",
  fake: "団体のイベントではない（なりすまし）",
  fraud: "内容がちがう・詐欺の疑い",
  other: "その他"
};
// 最初に入れておくNGワード（案）。シートで、自由に直してください。当たったら、公開前に、事務局が確認するだけで、自動では、却下しません。
const NG_DEFAULT = [
  "必ず儲かる", "絶対儲かる", "絶対に儲かる", "元本保証", "高額報酬", "簡単に稼げる", "誰でも稼げる", "ネットワークビジネス", "マルチ商法", "マルチまがい", "ねずみ講",
  "アダルト", "風俗", "援助交際", "パパ活", "出会い系", "セフレ", "ワンナイト",
  "違法薬物", "覚醒剤", "大麻", "闇バイト", "裏バイト", "拳銃", "殺害予告", "爆破予告",
  "死ね", "殺せ", "ヘイト",
  "霊感商法", "開運グッズ", "除霊", "入信"
];

function repSheet_(ss) {
  let sh = ss.getSheetByName(SHEET_REPORT);
  if (!sh) {
    sh = ss.insertSheet(SHEET_REPORT);
    sh.getRange(1, 1, 1, REPORT_HEAD.length).setValues([REPORT_HEAD]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}

/** 通報者を、元に戻せない文字列にする（LINEユーザーIDそのものは、保存しない） */
function repHash_(uid) {
  const d = Utilities.computeHmacSha256Signature("rep|" + uid, svcAdmKey_());
  return Utilities.base64EncodeWebSafe(d).replace(/=+$/, "").slice(0, 16);
}

/** LINEの利用者が、イベントを通報する（action=rep_event, id_token, event_id, reason, note） */
function repEvent_(p) {
  const uid = verifyLineIdToken_(String(p.id_token || ""));
  if (!uid) return out_({ ok: false, error: "unauthorized" });
  const evId = String(p.event_id || "").trim();
  const reason = String(p.reason || "").trim();
  const note = String(p.note || "").trim().slice(0, 200);
  if (!/^evt_\d+$/.test(evId) || !REPORT_REASONS[reason]) return out_({ ok: false, error: "invalid" });
  const who = repHash_(uid);
  const cache = CacheService.getScriptCache();
  const dayKey = "repday_" + who + "_" + Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyyMMdd");
  const used = parseInt(cache.get(dayKey) || "0", 10);
  if (used >= REPORT_DAILY_MAX) return out_({ ok: false, error: "limit" });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return out_({ ok: false, error: "busy" });
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const ev = ss.getSheetByName(SHEET_EVENT);
    if (!ev || ev.getLastRow() < 2) return out_({ ok: false, error: "not_found" });
    const vals = ev.getRange(2, 1, ev.getLastRow() - 1, 11).getValues();
    let row = 0;
    for (let i = 0; i < vals.length; i++) if (String(vals[i][0]).trim() === evId) { row = i + 2; break; }
    if (!row) return out_({ ok: false, error: "not_found" });
    const r = vals[row - 2];
    const orgId = String(r[1]).trim(), title = String(r[2]).trim(), status = String(r[10]).trim();

    const sh = repSheet_(ss);
    const n = sh.getLastRow() - 1;
    const rep = n > 0 ? sh.getRange(2, 1, n, REPORT_HEAD.length).getValues() : [];
    for (let i = 0; i < rep.length; i++) {
      if (String(rep[i][1]).trim() === evId && String(rep[i][6]).trim() === who && String(rep[i][7]).trim() === "未対応") {
        return out_({ ok: true, dup: true }); // 同じ人の、2回目は、1件として数える
      }
    }
    cache.put(dayKey, String(used + 1), 90000);
    const now = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm");
    sh.appendRow([now, evId, orgId, title, REPORT_REASONS[reason], note, who, "未対応", ""]);
    const newRow = sh.getLastRow();

    // 別々の人からの、未対応の通報を数える（いま追加した分も含む）
    const people = {};
    people[who] = true;
    rep.forEach(function (x) {
      if (String(x[1]).trim() === evId && String(x[7]).trim() === "未対応") people[String(x[6]).trim()] = true;
    });
    const count = Object.keys(people).length;

    let hidden = false;
    if (count >= REPORT_AUTOHIDE && status === "公開") {
      ev.getRange(row, 11).setValue("確認待ち");
      sh.getRange(newRow, 9).setValue("はい");
      hidden = true;
      log_(ss, orgId, "通報が" + count + "件になったため、自動で確認待ちに戻した", evId, title, "");
    }
    SpreadsheetApp.flush();
    try {
      mailAdmin_("【通報】" + (hidden ? "（自動で、確認待ちに戻しました）" : "") + title,
        "イベント " + evId + "「" + title + "」（団体ID " + orgId + "）が、通報されました。\n\n" +
        "理由：" + REPORT_REASONS[reason] + "\n補足：" + (note || "（なし）") + "\n" +
        "未対応の通報：" + count + "人分（" + REPORT_AUTOHIDE + "人分で、自動的に、確認待ちに戻ります）\n公開ステータス：" + (hidden ? "確認待ち（自動で戻しました）" : status) + "\n\n" +
        "■ 処理するページ（内容を見て、「公開する」か「見送る」を押すだけです。事務局以外には、教えないでください）\n" + evAdmUrl_(evId) + "\n\n" + ss.getUrl());
    } catch (e) { console.error(e); }
    return out_({ ok: true, hidden: hidden });
  } finally {
    lock.releaseLock();
  }
}

/** 事務局が処理したイベントの、未対応の通報を、「対応済」にする */
function repMarkDone_(ss, evId) {
  try {
    const sh = ss.getSheetByName(SHEET_REPORT);
    if (!sh || sh.getLastRow() < 2) return;
    const v = sh.getRange(2, 1, sh.getLastRow() - 1, REPORT_HEAD.length).getValues();
    for (let i = 0; i < v.length; i++) {
      if (String(v[i][1]).trim() === evId && String(v[i][7]).trim() === "未対応") sh.getRange(i + 2, 8).setValue("対応済");
    }
  } catch (e) { console.error(e); }
}

/** 処理ページに出す、未対応の通報（理由と補足だけ。通報者は、出さない） */
function repOpenList_(ss, evId) {
  const out = [];
  try {
    const sh = ss.getSheetByName(SHEET_REPORT);
    if (!sh || sh.getLastRow() < 2) return out;
    sh.getRange(2, 1, sh.getLastRow() - 1, REPORT_HEAD.length).getValues().forEach(function (x) {
      if (String(x[1]).trim() === evId && String(x[7]).trim() === "未対応") {
        out.push({ at: x[0] instanceof Date ? Utilities.formatDate(x[0], "Asia/Tokyo", "yyyy-MM-dd HH:mm") : String(x[0]), reason: String(x[4]), note: String(x[5]) });
      }
    });
  } catch (e) { console.error(e); }
  return out;
}

// ---------------------------------------------------------------- NGワード

function ngNorm_(s) {
  return String(s || "").normalize("NFKC").toLowerCase().replace(/[\s　]+/g, "");
}

/** NGワードの一覧（シートがなければ、作って、最初の案を入れる） */
function ngWords_(ss) {
  let sh = ss.getSheetByName(SHEET_NG);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NG);
    sh.getRange(1, 1).setValue("NGワード（ここに入れた言葉が、イベント名・詳細・場所に入っていたら、信頼団体でも、公開前に、事務局の確認になります。1行に1語。自由に足したり消したりしてください）").setFontWeight("bold");
    sh.getRange(2, 1, NG_DEFAULT.length, 1).setValues(NG_DEFAULT.map(function (w) { return [w]; }));
    sh.setColumnWidth(1, 360);
  }
  if (sh.getLastRow() < 2) return [];
  const out = [];
  sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) {
    const raw = String(r[0] || "").trim();
    const w = ngNorm_(raw);
    if (w.length >= 2) out.push({ raw: raw, norm: w });
  });
  return out;
}

/** 文章のなかに入っている、NGワードを返す（なければ、空の配列）。シートの読み込みに失敗しても、登録は止めない */
function ngCheck_(ss, texts) {
  try {
    const body = ngNorm_((texts || []).join("\n"));
    if (!body) return [];
    const hits = [];
    ngWords_(ss).forEach(function (w) { if (body.indexOf(w.norm) >= 0 && hits.indexOf(w.raw) < 0) hits.push(w.raw); });
    return hits;
  } catch (e) { console.error(e); return []; }
}

// ---------------------------------------------------------------- 他団体のイベントの疑い（なりすまし・代理投稿）
// ・チラシをAIで読み取ったとき、チラシに書かれた「主催者」を、短いあいだ（6時間）記憶しておき、登録のときに、登録団体の名前と照らし合わせる
// ・イベント名・詳細・場所に、ほかの登録団体の名前が入っていたら、疑いとして数える（共催・後援のこともあるので、自動では却下せず、事務局が見る）
const OWNER_LEGAL_RE = /(特定非営利活動法人|認定特定非営利活動法人|npo法人|一般社団法人|公益社団法人|一般財団法人|公益財団法人|社会福祉法人|株式会社|有限会社|合同会社|法人|\([^)]*\))/g;
function ownerCore_(s) { return ngNorm_(s).replace(OWNER_LEGAL_RE, ""); }
function flyerOrganizerKey_(url) { return "fo_" + repHash_(String(url || "")); }
/** チラシの読み取りのとき、チラシに書かれていた主催者名を、6時間、記憶する（登録のときの照合に使う。利用者は、書き換えられない） */
function flyerOrganizerPut_(url, organizer) {
  try { if (url && String(organizer || "").trim()) CacheService.getScriptCache().put(flyerOrganizerKey_(url), String(organizer).trim().slice(0, 200), 21600); } catch (e) { console.error(e); }
}

// 団体マスタの列「他団体の投稿」。「はい」の団体（中間支援団体、いせ市民活動センターなど）は、ほかの団体のイベントを載せてもよいので、
// 「他団体の疑い」のチェックを省く（NGワード・通報は、そのまま働く）。空欄・「いいえ」は、チェックする。事務局が、シートで切り替える
const ORG_SET_OTHERPOST = "他団体の投稿";

/** 団体マスタに、「他団体の投稿」の列（はい／いいえ）を作る。1回だけ実行すればよい（何度実行しても同じ）。NGワードのシートも、ここで準備する */
function setupSafety() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  const c = orgCol_(org, ORG_SET_OTHERPOST, true);
  if (org.getMaxColumns() < c) org.insertColumnsAfter(org.getMaxColumns(), c - org.getMaxColumns());
  org.getRange(FORM_ORG_HEADER_ROW + 1, c, 500, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(["はい", "いいえ"], true).setAllowInvalid(false).build());
  org.getRange(FORM_ORG_HEADER_ROW, c).setNote("はい にすると、この団体は、ほかの団体のイベントも載せられます（「他団体の疑い」のチェックを省きます）。中間支援団体・いせ市民活動センター用。空欄・いいえ は、チェックします。");
  ngWords_(ss); // NGワードのシートを準備する（なければ、最初の案を入れる）
  repSheet_(ss); // 通報のシートを準備する
  const msg = "安全対策の準備ができました。\n・団体マスタの「" + ORG_SET_OTHERPOST + "」の列に、はい／いいえ を入れてください（空欄は、チェックする）。\n・「NGワード」「通報」のシートを確認してください。";
  console.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* 画面が使えないときは、何もしない */ }
}

/** 他団体のイベントの疑いの理由（なければ、空の配列） */
function ownerCheck_(ss, orgId, orgName, texts, flyerUrl) {
  const reasons = [];
  try {
    if (orgFlag_(ss, orgId, ORG_SET_OTHERPOST)) return reasons; // 他団体の投稿を認めた団体は、チェックしない
    const own = ownerCore_(orgName);
    const same = function (a, b) { return a.length >= 2 && b.length >= 2 && (a.indexOf(b) >= 0 || b.indexOf(a) >= 0); };
    if (flyerUrl && own.length >= 2) {
      const org = CacheService.getScriptCache().get(flyerOrganizerKey_(flyerUrl));
      if (org) {
        const parts = org.split(/[、,，\/／]/).map(function (x) { return ownerCore_(x); }).filter(Boolean);
        if (parts.length && !parts.some(function (c) { return same(own, c); })) reasons.push("チラシの主催者「" + org + "」が、登録団体名「" + orgName + "」と合いません");
      }
    }
    const body = ngNorm_((texts || []).join("\n"));
    const names = orgNames_(ss);
    Object.keys(names).forEach(function (id) {
      if (id === orgId) return;
      const c = ownerCore_(names[id]);
      if (c.length >= 4 && !same(own, c) && body.indexOf(c) >= 0) reasons.push("ほかの登録団体「" + names[id] + "」の名前が入っています");
    });
  } catch (e) { console.error(e); }
  return reasons;
}

/** 登録・修正のときの、自動チェック（NGワード＋他団体の疑い）。にかかった内容の一覧（なければ、空の配列） */
function safetyCheck_(ss, org, texts, flyerUrl) {
  const hits = ngCheck_(ss, texts).map(function (w) { return "NGワード「" + w + "」"; });
  return hits.concat(ownerCheck_(ss, org.id, org.name, texts, flyerUrl).map(function (r) { return "他団体の疑い：" + r; }));
}

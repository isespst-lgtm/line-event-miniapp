/**
 * 新しいイベントのLINE配信（毎週 火曜・金曜に、まとめて配信）と、公開されたときの案内メール
 *
 * 動き:
 *  ■ 30分ごと（broadcastNewEvents。間隔は BROADCAST_EVERY_MIN）
 *     - 新しい団体を、「団体管理」シートに追加する
 *     - イベントが「公開」になったら、団体の担当者へ、申込リンク・QRコード・次のLINE配信の日をメールする
 *       （R列「公開案内メール」に記録。この列は、初回の実行のときに、自動で作られる。そのとき、すでに公開中のイベントには、送らない）
 *  ■ 毎週 火曜・金曜の午前10時（broadcastDigest）
 *     - 事務局のお知らせ（「お知らせ」シートで、配信OK・まとめ配信に載せる）があれば、カードの先頭に付ける（gas_notice.gs）。
 *       お知らせを希望した人（配信先シートのE列「はい」）にだけ、載せる。お知らせだけを希望した人にも、お知らせだけを送る
 *     - まだ配信していない「公開」中のイベントを、1通のメッセージ（横にめくるカード）に、まとめて、配信に同意した人へ送る
 *       （配信の範囲が「全て」の人には全部、団体IDを選んだ人には、その団体のイベントだけ。人ごとに、見るイベントだけを入れる）
 *     - 団体ホームの設定に従う（LINE新着配信を「しない」団体は配信しない／チラシを付けるか／ひとこと）
 *     - 団体管理シートの「月の配信通数上限」に達する団体のイベントは、配信を保留する（T列「配信メモ」に理由。月が変わると、再び対象）
 *     - 送ったら、イベントの Q列（配信済）に、日時と人数を記録し、「配信記録」シートに通数を記録する
 *
 * 通数の数え方:
 *  - 団体ごとの通数は、「そのイベントを届けた人数」で数える（その団体の分として、団体ホームに表示し、上限の判定に使う）。
 *  - 実際のLINEの通数は、まとめて送るぶん、これより少ない（1回の配信で、1人に、1通）。
 *    実際の通数は、「配信記録」シートの、団体ID「（全体）」の行に、記録する。
 *
 * 事前の準備:
 *  - LINE公式アカウント（Messaging API）の「チャネルアクセストークン（長期）」を、
 *    Apps Script の［プロジェクトの設定］>［スクリプト プロパティ］に、名前 LINE_CHANNEL_TOKEN で保存する（コードには書かない）
 *  - setupBroadcastTrigger（30分ごと）と、setupDigestTrigger（火・金）を、それぞれ1回だけ実行する
 *
 * テストするとき: スクリプト プロパティに DRY_RUN = 1 を入れると、送らずにログだけ出す
 */

const EV_SHEET = "イベント";
const SUBS_SHEET = "配信先";
const EV_COL_BROADCAST = 17; // Q列（配信済）
const EV_COL_PUBMAIL = 18;   // R列（公開案内メール）
const EV_COL_NOTE = 20;      // T列（配信メモ：配信を保留した理由）
const PUBMAIL_HEAD = "公開案内メール";
const NOTE_HEAD = "配信メモ";
/** 投稿の最後に付ける一文（登録団体が登録した内容であることを示す。LINEの配信・SNS投稿の両方で使う） */
function postedByLine_(org) { return "この投稿は、登録団体（" + org + "）が登録した内容です。"; }

const MINIAPP_BASE_URL = "https://miniapp.line.me/2012666624-U4bc3Mu9"; // 開発用。本番に切り替えるときは変更
const DELIVERY_DAYS = [2, 5];  // 配信する曜日（1=月 2=火 3=水 4=木 5=金 6=土 7=日）
const DELIVERY_HOUR = 10;      // 配信する時刻（時）。setupDigestTrigger の時刻も、この値
const DIGEST_MAX_EVENTS = 40;  // 1回の配信に入れるイベントの数の上限（超えた分は、次の配信）

const BROADCAST_EVERY_MIN = 30; // 公開案内メール・団体管理の更新・SNS依頼の作成を、確認する間隔（分。1・5・10・15・30 のどれか）。短すぎると、Googleの1日の実行時間の上限に近づく

/** 実行すると、すでにあるトリガーを消して、上の間隔で、作り直す（何度実行しても、1本だけになる） */
function setupBroadcastTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "broadcastNewEvents") ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger("broadcastNewEvents").timeBased().everyMinutes(BROADCAST_EVERY_MIN).create();
}

/** 毎週 火曜・金曜の午前10時に、まとめ配信を動かすトリガーを作る（1回だけ実行。やり直すと、作り直す） */
function setupDigestTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === "broadcastDigest") ScriptApp.deleteTrigger(t);
  });
  const names = { 1: ScriptApp.WeekDay.MONDAY, 2: ScriptApp.WeekDay.TUESDAY, 3: ScriptApp.WeekDay.WEDNESDAY, 4: ScriptApp.WeekDay.THURSDAY,
    5: ScriptApp.WeekDay.FRIDAY, 6: ScriptApp.WeekDay.SATURDAY, 7: ScriptApp.WeekDay.SUNDAY };
  DELIVERY_DAYS.forEach(function (d) {
    ScriptApp.newTrigger("broadcastDigest").timeBased().onWeekDay(names[d]).atHour(DELIVERY_HOUR).create();
  });
}

/** 次のLINE配信の日 {date: "yyyy-MM-dd", label: "11月28日（金）"}。配信の時刻を過ぎていたら、その次の日 */
function nextDelivery_(now) {
  const tz = "Asia/Tokyo";
  now = now || new Date();
  const wd = ["日", "月", "火", "水", "木", "金", "土"];
  const hour = parseInt(Utilities.formatDate(now, tz, "H"), 10);
  for (let k = 0; k <= 8; k++) {
    const d = new Date(now.getTime() + k * 86400000);
    const u = parseInt(Utilities.formatDate(d, tz, "u"), 10); // 1=月 … 7=日
    if (DELIVERY_DAYS.indexOf(u) < 0) continue;
    if (k === 0 && hour >= DELIVERY_HOUR) continue;
    return { date: Utilities.formatDate(d, tz, "yyyy-MM-dd"),
             label: parseInt(Utilities.formatDate(d, tz, "M"), 10) + "月" + parseInt(Utilities.formatDate(d, tz, "d"), 10) + "日（" + wd[u % 7] + "）" };
  }
  return { date: "", label: "" };
}

/** 30分ごと：団体管理シートの更新と、公開案内メール */
function broadcastNewEvents() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const evSheet = ss.getSheetByName(EV_SHEET);
    const last = evSheet.getLastRow();
    try { syncAdminPanel_(ss); } catch (e) { console.error("団体管理シートの更新に失敗: " + e); } // 新しい団体を、設定パネルに追加する
    try { svcReflect_(ss); } catch (e) { console.error("サービス申込の反映に失敗: " + e); } // 「完了」にした申込を、団体マスタ・契約に反映する
    try { snsQueueSync_(ss); snsArm_(ss, 1); } catch (e) { console.error("SNS投稿の依頼の作成に失敗: " + e); } // 公開されたイベントのSNS投稿を、依頼として足す
    if (last < 2) return;

    const width = Math.min(Math.max(19, EV_COL_PUBMAIL, evSheet.getLastColumn()), evSheet.getMaxColumns());
    const firstPubMailRun = String(evSheet.getRange(1, EV_COL_PUBMAIL).getValue()).trim() !== PUBMAIL_HEAD;
    if (firstPubMailRun) evSheet.getRange(1, EV_COL_PUBMAIL).setValue(PUBMAIL_HEAD);
    const rows = evSheet.getRange(2, 1, last - 1, width).getValues();
    const orgSet = orgSettingsMap_(ss);
    const panel = panelMap_(ss);
    const tz = "Asia/Tokyo";

    rows.forEach(function (r, i) {
      const eventId = String(r[0] || "").trim();
      const orgId = String(r[1] || "").trim();
      if (!eventId || String(r[10] || "").trim() !== "公開") return;
      if (panel[orgId] && !panel[orgId].active) return; // 利用停止中の団体
      const os = orgSet[orgId] || { line: true, flyer: true, note: "" };
      if (r[EV_COL_PUBMAIL - 1]) return;
      const cell = evSheet.getRange(i + 2, EV_COL_PUBMAIL);
      if (firstPubMailRun) {
        cell.setValue("（導入前のため送信なし）");
      } else if (os.email && !isPastEvent_(r[3])) {
        if (sendPublishMail_(os.email, eventId, orgId, r, os.line)) cell.setValue(Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm"));
      }
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * そのイベントの、配信に使う分野（10分野の中から）。
 *  イベントに分野が選ばれていれば、それを使う → なければ、団体の活動分野 → どちらもなければ「その他」
 *  （分野が空のままだと、「分野で選んだ人」の誰にも届かなくなるため。「その他」を選んだ人に届く）
 */
function eventFields_(evFieldCell, orgSettings) {
  const ev = parseFields_(evFieldCell);
  if (ev.length) return ev;
  const og = orgSettings && orgSettings.fields ? orgSettings.fields : [];
  return og.length ? og : ["その他"];
}

/**
 * まとめ配信の計画（計算だけ。LINEには送らない）
 *  cands : [{ id, orgId }]（配信したい順）   subs : loadSubscribers_ の結果
 *  limits: { 団体ID: 月の配信通数上限（0または未設定は、上限なし） }   used: { 団体ID: 今月すでに送った通数 }
 *  noticeIds: 今回のまとめ配信に載せる、事務局のお知らせのID（省略可）。お知らせを希望した人（s.notice）に、イベントの前に付ける
 * 戻り値: { keep: [イベントID], holds: { イベントID: 理由 }, noTarget: [イベントID], groups: [{ ids: [イベントID], nids: [お知らせID], users: [LINEユーザーID] }] }
 *  - 送り先が0人のイベントは、noTarget（印を付けず、次回に回す）
 *  - 団体の月の上限を超えるイベントは、holds（保留）
 *  - 同じイベントの組み合わせを見る人どうしを、1つの groups にまとめる（まとめて1回の送信にできる）
 */
function planDigest_(cands, subs, limits, used, noticeIds) {
  noticeIds = noticeIds || [];
  const fieldsOf = {};
  cands.forEach(function (c) { fieldsOf[c.id] = c.fields || []; });
  // その人が、そのイベントを受け取るか（全て／選んだ団体／選んだ活動分野）
  const wants = function (s, id, orgId) {
    return s.all || s.orgs.indexOf(orgId) >= 0 || (s.fields || []).some(function (f) { return fieldsOf[id].indexOf(f) >= 0; });
  };
  const usedNow = {};
  Object.keys(used || {}).forEach(function (k) { usedNow[k] = used[k]; });
  const keep = [], holds = {}, noTarget = [], orgOf = {};
  cands.forEach(function (c) {
    const n = subs.filter(function (s) { return s.ev !== false && wants(s, c.id, c.orgId); }).length;
    if (n === 0) { noTarget.push(c.id); return; }
    const lim = (limits && limits[c.orgId]) || 0;
    const u = usedNow[c.orgId] || 0;
    if (lim > 0 && u + n > lim) { holds[c.id] = "月の配信通数の上限（" + lim + "通）のため保留"; return; }
    usedNow[c.orgId] = u + n;
    keep.push(c.id);
    orgOf[c.id] = c.orgId;
  });
  const map = {};
  const groups = [];
  subs.forEach(function (s) {
    const ids = s.ev === false ? [] : keep.filter(function (id) { return wants(s, id, orgOf[id]); });
    const nids = s.notice === true ? noticeIds : [];
    if (!ids.length && !nids.length) return;
    const key = ids.join(",") + "|" + nids.join(",");
    if (!map[key]) { map[key] = { ids: ids, nids: nids, users: [] }; groups.push(map[key]); }
    map[key].users.push(s.id);
  });
  return { keep: keep, holds: holds, noTarget: noTarget, groups: groups };
}

/**
 * 指定したイベント1件だけを、いますぐ、LINEで配信する（毎週 火曜・金曜のまとめ配信を待たないとき）。
 * ふだんの配信と同じ決まり（団体の設定・送り先・月の通数上限）に従い、配信したら、配信済みの印を付ける（あとの、まとめ配信では、重複しない）。
 * 事務局のお知らせは、載せない。
 */
function broadcastOneEvent(eventId) {
  broadcastDigest({ only: [String(eventId || "").trim()] });
}

/** evt_043 だけを、いますぐ、LINEで配信する（ほかのイベントには、使うとき、上の broadcastOneEvent("イベントID") を、同じように呼ぶ関数を足す） */
function broadcastEvt043Now() { broadcastOneEvent("evt_043"); }

/** 毎週 火曜・金曜：まだ配信していない公開中のイベントを、まとめて、LINEで配信する（opt.only に、イベントIDの一覧を渡すと、そのイベントだけ） */
function broadcastDigest(opt) {
  const only = opt && opt.only && opt.only.length ? opt.only : null; // トリガーから呼ばれたときは、イベントの情報が渡されるので、only がない
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty("LINE_CHANNEL_TOKEN");
  const dryRun = props.getProperty("DRY_RUN") === "1";
  if (!token && !dryRun) { console.log("LINE_CHANNEL_TOKEN が未設定です"); return; }
  console.log("broadcastDigest 開始" + (dryRun ? "（DRY_RUN）" : ""));

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { console.log("ほかの処理が動いているため、今回は実行しません"); return; }
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const evSheet = ss.getSheetByName(EV_SHEET);
    const subSheet = ss.getSheetByName(SUBS_SHEET);
    const last = evSheet.getLastRow();
    if (evSheet.getMaxColumns() < EV_COL_NOTE) evSheet.insertColumnsAfter(evSheet.getMaxColumns(), EV_COL_NOTE - evSheet.getMaxColumns());
    if (String(evSheet.getRange(1, EV_COL_NOTE).getValue()).trim() !== NOTE_HEAD) evSheet.getRange(1, EV_COL_NOTE).setValue(NOTE_HEAD);

    const rows = last < 2 ? [] : evSheet.getRange(2, 1, last - 1, Math.min(EV_COL_APPLY_MEMO, evSheet.getMaxColumns())).getValues();
    const subs = loadSubscribers_(subSheet);
    const orgSet = orgSettingsMap_(ss);
    const panel = panelMap_(ss);
    const names = orgNames_(ss); // 利用中の団体の名前
    const tz = "Asia/Tokyo";
    const nowStr = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm");

    // 配信したいイベントを集める
    let cands = [];
    rows.forEach(function (r, i) {
      const id = String(r[0] || "").trim();
      const orgId = String(r[1] || "").trim();
      if (!id || String(r[10] || "").trim() !== "公開") return;
      if (only && only.indexOf(id) < 0) return;           // 指定したイベントだけ
      if (panel[orgId] && !panel[orgId].active) return; // 利用停止中の団体
      if (r[EV_COL_BROADCAST - 1]) return;               // 配信済み（または、配信しない設定で印済み）
      if (isPastEvent_(r[3])) return;
      const os = orgSet[orgId] || { line: true, flyer: true, note: "" };
      if (!os.line) { evSheet.getRange(i + 2, EV_COL_BROADCAST).setValue("団体の設定により配信しない"); return; }
      cands.push({ id: id, orgId: orgId, row: i + 2, r: r, os: os, org: names[orgId] || "", fields: eventFields_(r[EV_COL_FIELD - 1], os) }); // イベントに分野が選ばれていれば、それを使う。なければ、団体の活動分野。どちらもなければ「その他」
    });
    const notices = only ? [] : pendingNotices_(ss); // 事務局のお知らせ（イベントの前に付ける。イベント指定のときは、付けない）
    if (!cands.length && !notices.length) { console.log("配信するものがありません（未配信の公開イベント 0件・まとめ配信に載せるお知らせ 0件）"); return; }
    const t = function (v) { return v instanceof Date ? v.getTime() : (new Date(String(v).replace(/\//g, "-")).getTime() || 0); };
    cands.sort(function (a, b) { return t(a.r[3]) - t(b.r[3]) || (a.id < b.id ? -1 : 1); });
    cands = cands.slice(0, DIGEST_MAX_EVENTS);

    // 団体ごとの、今月の通数と上限
    const used = {}, limits = {};
    cands.forEach(function (c) {
      if (used[c.orgId] === undefined) used[c.orgId] = sendStats_(ss, c.orgId).month;
      limits[c.orgId] = panel[c.orgId] ? panel[c.orgId].sendLimit : 0;
    });
    const plan = planDigest_(cands, subs, limits, used, notices.map(function (n) { return n.id; }));
    const nById = {};
    notices.forEach(function (n) { nById[n.id] = n; });
    const byId = {};
    cands.forEach(function (c) { byId[c.id] = c; });

    // 保留の理由を、T列に残す（保留が解けたら消す）
    cands.forEach(function (c) {
      const cell = evSheet.getRange(c.row, EV_COL_NOTE);
      if (plan.holds[c.id]) cell.setValue(nowStr + " " + plan.holds[c.id]);
      else if (String(c.r[EV_COL_NOTE - 1] || "").trim()) cell.setValue("");
    });
    plan.noTarget.forEach(function (id) { console.log("送り先なし（印は付けません） " + id); });

    if (dryRun) {
      console.log("DRY_RUN 配信するイベント: " + plan.keep.join(",") + " / 保留: " + JSON.stringify(plan.holds) +
        " / お知らせ: " + notices.map(function (n) { return n.id; }).join(",") +
        " / グループ: " + plan.groups.map(function (g) { return g.ids.length + "件+お知らせ" + g.nids.length + "件→" + g.users.length + "人"; }).join(", "));
      return;
    }
    if (!plan.groups.length) return;

    // 送る
    const sentBy = {}, failed = {}, nSentBy = {}, nFailed = {};
    let realTotal = 0;
    plan.groups.forEach(function (g) {
      const evs = g.ids.map(function (id) { return byId[id]; });
      const nts = g.nids.map(function (id) { return nById[id]; });
      const variants = [];
      if (evs.some(function (c) { return c.os.flyer && flyerUrls_(c.r[8]); }) || nts.some(function (n) { return n.image; })) variants.push(digestMessages_(evs, nts, true));
      variants.push(digestMessages_(evs, nts, false));
      variants.push(digestTexts_(evs, nts));
      for (let k = 0; k < g.users.length; k += 500) {
        const chunk = g.users.slice(k, k + 500);
        let ok = false;
        for (let v = 0; v < variants.length && !ok; v++) {
          const res = pushMulticast_(token, chunk, variants[v]);
          if (res.getResponseCode() === 200) ok = true;
          else console.error("まとめ配信に失敗（方式 " + (v + 1) + "/" + variants.length + "）: " + res.getResponseCode() + " " + res.getContentText());
        }
        if (ok) {
          realTotal += chunk.length;
          g.ids.forEach(function (id) { sentBy[id] = (sentBy[id] || 0) + chunk.length; });
          g.nids.forEach(function (id) { nSentBy[id] = (nSentBy[id] || 0) + chunk.length; });
        } else {
          g.ids.forEach(function (id) { failed[id] = true; });
          g.nids.forEach(function (id) { nFailed[id] = true; });
        }
      }
    });

    // 記録する（失敗したイベントには、印を付けず、次回やり直す。途中まで送った人には、重複しうる）
    plan.keep.forEach(function (id) {
      const c = byId[id];
      const n = sentBy[id] || 0;
      if (n > 0) logSend_(ss, c.orgId, id, "新着配信", n);
      if (!failed[id] && n > 0) evSheet.getRange(c.row, EV_COL_BROADCAST).setValue(nowStr + " / " + n + "人（まとめ配信）");
    });
    // お知らせにも、配信した印を付ける（失敗があれば、印を付けず、次回やり直す）
    notices.forEach(function (n) {
      const c = nSentBy[n.id] || 0;
      if (c > 0) logSend_(ss, "（事務局）", n.id, "事務局のお知らせ", c);
      if (c > 0 && !nFailed[n.id]) noticeMarkSent_(ss, n, nowStr, c);
    });
    logSend_(ss, "（全体）", "", "まとめ配信（実通数）", realTotal);
  } finally {
    lock.releaseLock();
  }
}

function pushMulticast_(token, to, messages) {
  return UrlFetchApp.fetch("https://api.line.me/v2/bot/message/multicast", {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + token },
    payload: JSON.stringify({ to: to, messages: messages }),
    muteHttpExceptions: true
  });
}

/**
 * チラシ画像のURLから、LINEの画像メッセージ用のURLを作る
 *  - Googleドライブの共有URL（…/file/d/ID/view や …open?id=ID）は、画像の表示用URLに変換する
 *    （共有を「リンクを知っている全員」にしておく必要がある。Googleの公式な方法ではないので、将来使えなくなる可能性がある）
 *  - それ以外の https:// のURLは、そのまま使う（JPEG / PNG のみ）
 *  - 空欄・URLでない値（「（空欄でOK）」など）は、チラシなしとして扱う
 */
function flyerUrls_(raw) {
  const u = String(raw || "").trim();
  if (!/^https:\/\//.test(u)) return null;
  const m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || u.match(/drive\.google\.com\/.*[?&]id=([\w-]+)/);
  if (m) {
    const base = "https://lh3.googleusercontent.com/d/" + m[1];
    return { original: base + "=w2048", preview: base + "=w600" };
  }
  return { original: u, preview: u };
}

/**
 * 配信先を読む。B列は「全て」、団体ID、「分野:子育て・教育」など（カンマ区切り）。空欄や旧形式は「全て」とみなす
 *  ev     : D列が「有効」（新着イベントの配信を受け取る）
 *  notice : E列が「はい」（事務局からのお知らせを受け取る）
 * どちらも受け取らない行は、返さない
 */
function loadSubscribers_(sh) {
  if (!sh || sh.getLastRow() < 2) return [];
  const cols = Math.min(5, sh.getMaxColumns());
  return sh.getRange(2, 1, sh.getLastRow() - 1, cols).getValues()
    .map(function (r) {
      const tokens = String(r[1] || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
      const orgs = tokens.filter(function (x) { return /^org_\d+$/.test(x); });
      const fields = tokens.filter(function (x) { return x.indexOf("分野:") === 0; }).map(function (x) { return x.slice(3); });
      return { id: String(r[0]).trim(), all: tokens.indexOf("全て") >= 0 || (orgs.length === 0 && fields.length === 0), orgs: orgs, fields: fields,
               ev: String(r[3]).trim() === "有効", notice: String(r[4] || "").trim() === "はい" };
    })
    .filter(function (s) { return s.id && (s.ev || s.notice); });
}


/** イベントの「詳細」を、配信用に短くする（改行を空白にして、120文字まで） */
function detailSummary_(v) {
  const t = String(v || "").replace(/\s+/g, " ").trim();
  return t.length > 120 ? t.slice(0, 120) + "…" : t;
}

function isPastEvent_(v) {
  const evDate = v instanceof Date ? v : new Date(String(v).replace(/\//g, "-") + "T23:59:59+09:00");
  return !isNaN(evDate.getTime()) && evDate.getTime() < Date.now();
}

/** まとめ配信の、イベント1件ぶんのカード（Flexのバブル） */
function digestBubble_(c, withHero) {
  const tz = "Asia/Tokyo";
  const r = c.r;
  const d = r[3] instanceof Date ? Utilities.formatDate(r[3], tz, "yyyy/MM/dd") : String(r[3] || "");
  const applyUrl = MINIAPP_BASE_URL + "?event_id=" + c.id + "&org_id=" + c.orgId;
  const body = [];
  if (c.org) body.push({ type: "text", text: "主催：" + c.org, size: "xs", color: "#2e7d5b", weight: "bold", wrap: true });
  body.push({ type: "text", text: String(r[2] || "（無題）"), weight: "bold", size: "md", wrap: true });
  body.push({ type: "text", text: "日時：" + d + (r[4] ? " " + r[4] : ""), size: "sm", wrap: true, color: "#555555" });
  body.push({ type: "text", text: "場所：" + String(r[5] || "未定"), size: "sm", wrap: true, color: "#555555" });
  const summary = detailSummary_(r[9]);
  if (summary) body.push({ type: "text", text: summary, size: "sm", wrap: true, margin: "md" });
  if (c.os.note) body.push({ type: "text", text: "主催団体より：" + c.os.note, size: "sm", wrap: true, color: "#8a4b00" });
  if (applyLine_(r)) body.push({ type: "text", text: applyLine_(r), size: "sm", wrap: true, weight: "bold", color: "#1f6b48" });
  if (c.org) body.push({ type: "text", text: postedByLine_(c.org), size: "xs", wrap: true, color: "#888888", margin: "md" }); // 投稿の責任が、登録団体にあることを、分かるように
  const buttons = [{ type: "button", style: "primary", color: "#2e7d5b", action: { type: "uri", label: applyButtonLabel_(r), uri: applyUrl } }];
  const video = String(r[18] || "").trim(); // S列（動画URL）
  if (/^https:\/\/\S+$/.test(video) && video.length <= 1000) {
    buttons.push({ type: "button", style: "secondary", action: { type: "uri", label: "動画を見る", uri: video } });
  }
  const home = String(r[20] || "").trim(); // U列（主催団体のホームページ）
  if (/^https:\/\/\S+$/.test(home) && home.length <= 1000) {
    buttons.push({ type: "button", style: "link", action: { type: "uri", label: "主催団体のホームページ", uri: home } });
  }
  const bubble = {
    type: "bubble", size: "kilo",
    body: { type: "box", layout: "vertical", spacing: "sm", contents: body },
    footer: { type: "box", layout: "vertical", spacing: "sm", contents: buttons }
  };
  const fl = withHero && c.os.flyer ? flyerUrls_(r[8]) : null; // 団体の設定で、チラシを付けないこともできる
  if (fl) bubble.hero = { type: "image", url: fl.preview, size: "full", aspectRatio: "20:13", aspectMode: "cover" };
  return bubble;
}

/** 最後のカード：配信の設定・停止と、イベント一覧へのボタン */
function digestFooterBubble_() {
  return {
    type: "bubble", size: "kilo",
    body: { type: "box", layout: "vertical", spacing: "md", contents: [
      { type: "text", text: "新着イベントの配信について", weight: "bold", size: "md", wrap: true },
      { type: "text", text: "新着イベントは、毎週 火曜・金曜に、まとめてお届けしています。", size: "sm", wrap: true, color: "#555555" }
    ] },
    footer: { type: "box", layout: "vertical", spacing: "sm", contents: [
      { type: "button", style: "secondary", action: { type: "uri", label: "公開中のイベント一覧", uri: MINIAPP_BASE_URL + "?page=events" } },
      { type: "button", style: "link", action: { type: "uri", label: "配信の設定・停止", uri: MINIAPP_BASE_URL + "?page=settings" } }
    ] }
  };
}

/** まとめ配信のメッセージ（カルーセル。1つに10件まで。お知らせを先頭に、続けてイベント） */
function digestMessages_(evs, nts, withHero) {
  const items = (nts || []).map(function (n) { return { b: noticeBubble_(n, withHero, false), t: n.title, notice: true }; })
    .concat(evs.map(function (c) { return { b: digestBubble_(c, withHero), t: String(c.r[2] || ""), notice: false }; }));
  const msgs = [];
  for (let k = 0; k < items.length; k += 10) {
    const part = items.slice(k, k + 10);
    const bubbles = part.map(function (x) { return x.b; });
    if (k + 10 >= items.length) bubbles.push(digestFooterBubble_());
    const hasN = part.some(function (x) { return x.notice; });
    const title = (hasN ? "【お知らせ・新着イベント】" : "【新着イベント】") + part.map(function (x) { return x.t; }).join("、");
    msgs.push({ type: "flex", altText: title.slice(0, 380), contents: { type: "carousel", contents: bubbles } });
  }
  return msgs;
}

/** 文字だけの、まとめ配信（カードが送れなかったとき用） */
function digestTexts_(evs, nts) {
  const tz = "Asia/Tokyo";
  const nBlocks = (nts || []).map(function (n) { return noticeText_(n); });
  const blocks = nBlocks.concat(evs.map(function (c) {
    const r = c.r;
    const d = r[3] instanceof Date ? Utilities.formatDate(r[3], tz, "yyyy/MM/dd") : String(r[3] || "");
    const summary = detailSummary_(r[9]);
    return ["■ " + String(r[2] || ""), "日時：" + d + (r[4] ? " " + r[4] : ""), "場所：" + String(r[5] || "未定")]
      .concat(c.org ? ["主催：" + c.org] : []).concat(summary ? ["内容：" + summary] : [])
      .concat(c.os.note ? ["主催団体より：" + c.os.note] : [])
      .concat(applyLine_(r) ? [applyLine_(r)] : [])
      .concat([applyButtonLabel_(r) + "：", MINIAPP_BASE_URL + "?event_id=" + c.id + "&org_id=" + c.orgId])
      .concat(c.org ? [postedByLine_(c.org)] : []).join("\n");
  }));
  const foot = "配信の設定・停止：\n" + MINIAPP_BASE_URL + "?page=settings\n公開中のイベント一覧：\n" + MINIAPP_BASE_URL + "?page=events";
  const msgs = [];
  let cur = evs.length ? "【新着イベント】" : "【お知らせ】";
  blocks.forEach(function (b) {
    if ((cur + "\n\n" + b).length > 4300 && msgs.length < 4) { msgs.push({ type: "text", text: cur }); cur = b; }
    else cur += "\n\n" + b;
  });
  msgs.push({ type: "text", text: (cur + "\n\n" + foot).slice(0, 4900) });
  return msgs;
}

/** QRコードの画像（PNG）を作る。外部のQRコード作成サービスに、申込リンクのURLだけを渡す（個人情報は渡さない）。失敗したら null */
function makeQrBlob_(url) {
  try {
    const res = UrlFetchApp.fetch("https://api.qrserver.com/v1/create-qr-code/?size=500x500&margin=12&format=png&data=" + encodeURIComponent(url),
      { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return null;
    const blob = res.getBlob();
    if (String(blob.getContentType()).indexOf("image/png") !== 0) return null;
    return blob.setName("QR_" + url.split("event_id=")[1].split("&")[0] + ".png");
  } catch (err) {
    console.error("QRコードの作成に失敗: " + err);
    return null;
  }
}

/** 公開されたイベントの、申込リンクとQRコードを、団体の担当者へメールする。送れたら true */
function sendPublishMail_(to, eventId, orgId, r, lineOn) {
  const tz = "Asia/Tokyo";
  const url = MINIAPP_BASE_URL + "?event_id=" + eventId + "&org_id=" + orgId;
  const title = String(r[2] || "");
  const d = r[3] instanceof Date ? Utilities.formatDate(r[3], tz, "yyyy/MM/dd") : String(r[3] || "");
  const qr = makeQrBlob_(url);
  const nd = nextDelivery_();
  const deliveryLine = lineOn === false
    ? "LINEの新着配信は、団体の設定で、止めています（団体ホームの「設定」で、変えられます）。"
    : "LINEの新着配信は、毎週 火曜・金曜の午前" + DELIVERY_HOUR + "時に、まとめて送ります。このイベントは、次の配信（" + nd.label + "）で、お届けします。";
  let snsText = "", snsHtml = "";
  try { // SNS投稿を希望しているときは、投稿の予定を知らせる
    const sl = snsLine_(snsStatusMap_(SpreadsheetApp.getActiveSpreadsheet())[eventId] || [], r);
    if (sl) {
      snsText = "■ SNS投稿\n" + sl + "\n（指定の日時ごろに、自動で投稿します。事務局の確認がまだのものは、確認が済んでから投稿します。日時を変えたいときは、事務局へご連絡ください）\n\n";
      snsHtml = "<p><b>■ SNS投稿</b><br>" + escHtml_(sl) + "<br>（指定の日時ごろに、自動で投稿します。事務局の確認がまだのものは、確認が済んでから投稿します。日時を変えたいときは、事務局へご連絡ください）</p>";
    }
  } catch (e) { console.error("SNS投稿の予定の取得に失敗: " + e); }
  const text =
    "「" + title + "」が、公開されました。\n" +
    "日時：" + d + " " + String(r[4] || "") + "\n" +
    "場所：" + String(r[5] || "") + "\n\n" +
    "さあ、どんどん参加者を募りましょう！\n下のリンクやQRコードを、チラシ・SNS・ホームページなどで、ご案内ください。\n" + deliveryLine + "\n\n" +
    snsText +
    "■ 申込のリンク（チラシ・SNS・ホームページなどで、ご案内ください）\n" + url + "\n\n" +
    (qr ? "■ QRコード\nこのメールに、QRコードの画像（PNG）を添付しています。チラシに載せたり、印刷して掲示したりできます。\n\n" : "") +
    "・申込者は、LINEで、このリンクを開いて、申し込みます。\n" +
    (applyLine_(r) ? "・このイベントの" + applyLine_(r) + "。ミニアプリ以外で申し込んだ方の情報は、団体で、直接、受け取ってください（このリンクを開くと、申込方法が表示されます）。\n" : "") +
    "・申込者の一覧は、団体ホームで見られます。\n" + ORG_HOME_URL + "\n\n" +
    "特定非営利活動法人いせコンビニネット　おいない事務局\noinai@e-ise.net";
  const opt = { name: MAIL_SENDER_NAME, replyTo: MAIL_REPLY_TO };
  if (qr) {
    opt.attachments = [qr];
    opt.htmlBody = "<p>「" + escHtml_(title) + "」が、公開されました。<br>日時：" + escHtml_(d + " " + String(r[4] || "")) + "<br>場所：" + escHtml_(String(r[5] || "")) + "</p>" +
      "<p><b>さあ、どんどん参加者を募りましょう！</b><br>下のリンクやQRコードを、チラシ・SNS・ホームページなどで、ご案内ください。<br>" + escHtml_(deliveryLine) + "</p>" +
      snsHtml +
      "<p><b>■ 申込のリンク</b>（チラシ・SNS・ホームページなどで、ご案内ください）<br><a href=\"" + url + "\">" + url + "</a></p>" +
      "<p><b>■ QRコード</b>（画像を添付しています。チラシに載せたり、印刷して掲示したりできます）<br><img src=\"cid:qrcode\" width=\"220\" height=\"220\" alt=\"QRコード\"></p>" +
      "<p>・申込者は、LINEで、このリンクを開いて、申し込みます。<br>" + (applyLine_(r) ? "・このイベントの" + escHtml_(applyLine_(r)) + "。ミニアプリ以外で申し込んだ方の情報は、団体で、直接、受け取ってください。<br>" : "") + "・申込者の一覧は、<a href=\"" + ORG_HOME_URL + "\">団体ホーム</a>で見られます。</p>" +
      "<p>特定非営利活動法人いせコンビニネット　おいない事務局<br>oinai@e-ise.net</p>";
    opt.inlineImages = { qrcode: qr };
  }
  try {
    MailApp.sendEmail(to, "【おいない】イベントが公開されました：" + title, text, opt);
    return true;
  } catch (err) {
    console.error("公開案内メールに失敗 " + eventId + ": " + err);
    return false;
  }
}

function escHtml_(s) {
  return String(s).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]; });
}

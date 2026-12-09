/**
 * 事務局の「設定パネル」（スプレッドシートの「団体管理」シート）と、LINE配信の記録（「配信記録」シート）
 *
 * 団体ごとに、次のことを、事務局が、シートの上で決める（白い欄が、入力する欄。灰色の欄は、自動計算なので、編集しない）:
 *   C 利用状況       「利用中」／「停止」…… 停止にすると、団体ホームに入れず、イベントも登録できない。
 *                    ミニアプリの配信設定の団体一覧にも出ない。新着イベントの配信もしない。
 *                    （すでに公開中のイベントの申込の受付は、そのまま。止めたいときは、イベントシートで、非公開か中止にする）
 *   D 信頼団体       「はい」…… 団体ホーム・フォームから登録したイベントが、事務局の確認なしで、すぐ「公開」になる。
 *                    （内容を直したときも、確認待ちに戻らない。「いいえ」が、既定）
 *   E 月の投稿上限   1か月に登録できるイベント数（登録日で数える）。空欄は、上限なし。
 *   F 契約の種類     「お試し」／「半年」／「年間」／「免除」。期間・料金・投稿数は、「料金表」シートで決める（変更できる）
 *                      既定：お試し＝1か月・無料・8回まで／半年＝6か月・6,600円（税込）・24回まで／年間＝12か月・11,000円（税込）・50回まで
 *                      免除 … 期限なし・無料・回数の制限なし（事務局が、特別に認めた団体）
 *                      新しい団体は、自動で「お試し」になり、開始日は、追加された日
 *   G 契約の開始日   契約の開始日（例：2026-12-01）。お試しから、半年・年間に変えるときは、新しい開始日を入れる（投稿数は、開始日から数え直す）
 *   H 契約の終了日   自動計算（開始日から、期間ぶん後の前日）
 *   I 契約料金       自動計算（税込。「料金表」シートの金額）
 *   J 契約の状況     自動計算：お試し中／契約中／まもなく期限（30日以内）／期限切れ／未設定／免除
 *   K 期間中の登録数 自動計算：開始日から終了日までに、団体が登録したイベントの数
 *   L 契約の残り投稿数 自動計算：契約の投稿数の上限まで、あと何回、登録できるか（無制限のときは「無制限」）
 *   M 今月の登録数   自動計算
 *   N 今月のLINE配信 自動計算：今月、この団体のために送ったLINEの通数（「配信記録」シートの合計）
 *   O 支払い状況     事務局の記録用（未請求／請求済／入金済／免除）
 *   P メモ           事務局の記録用
 *   Q 月の配信通数上限  1か月に、その団体のイベントを、LINEで届けられる人数の合計（通数）。空欄・0は、上限なし。
 *                    上限に達すると、その団体の新しいイベントは、LINEの配信を保留する（月が変わると、再び対象。申込の受付や、
 *                    ミニアプリの一覧への表示は、そのまま）。中止・キャンセルの連絡は、上限に関係なく送る。
 *
 * 期限が切れた（J が「期限切れ」の）団体と、契約の投稿数の上限に達した団体は、新しいイベントを、登録できなくなる
 * （すでに公開中のイベントは、そのまま）。期限切れで止める動きは、下の BLOCK_WHEN_EXPIRED を false にすると、止められる。
 *
 * ※ 請求書の発行や、消費税・インボイスの扱いは、別に、税理士さんと決めてください。
 * ※ 新しい団体は、10分ごとの処理で、自動で、このシートに追加される（すぐ見たいときは、setupAdminPanel を実行）。
 * ※ 古い形の「団体管理」シートがあるときは、「団体管理_旧…」という名前に変えて残し、新しいシートに、
 *    利用状況・信頼団体・月の上限・支払い状況・メモを引き継ぐ。
 */

const ADMIN_SHEET = "団体管理";
const SENDLOG_SHEET = "配信記録";
const BLOCK_WHEN_EXPIRED = true; // 契約の期限が切れた団体は、新しいイベントを登録できない
const MIN_DAYS_BEFORE_EVENT = 7; // イベントは、開催日の、この日数より前に、登録する（LINE配信と申込の期間を確保するため）
const PRICE_SHEET = "料金表";
// 「料金表」シートを最初に作るときの値（あとは、シートの上で、自由に変えられる。0は「無制限」）
const PLANS_DEFAULT = [
  ["お試し", 1, 0, 8],
  ["半年", 6, 6600, 24],
  ["年間", 12, 11000, 50],
  ["免除", 0, 0, 0]
];
const ADMIN_HEAD = ["団体ID", "団体名", "利用状況", "信頼団体", "月の投稿上限", "契約の種類", "契約の開始日", "契約の終了日",
  "契約料金（円・税込）", "契約の状況", "期間中の登録数", "契約の残り投稿数", "今月の登録数", "今月のLINE配信（通）", "支払い状況", "メモ", "月の配信通数上限"];

/** 1回だけ実行する（またはいつでも実行してよい）。シートを作り、団体を追加し、入力欄の選択肢を整える */
function setupAdminPanel() {
  syncAdminPanel_(SpreadsheetApp.getActiveSpreadsheet());
}

/** 新しい形の「団体管理」シートか（12列目の見出しで見分ける） */
function isNewPanel_(sh) {
  return String(sh.getRange(1, 12).getValue()).trim() === "契約の残り投稿数";
}

/** 「料金表」シートを作る（なければ）。プラン名・期間（か月）・料金（円・税込）・期間中の投稿上限（0＝無制限）。事務局が、自由に変えられる */
function ensurePriceSheet_(ss) {
  let sh = ss.getSheetByName(PRICE_SHEET);
  if (sh) return sh;
  sh = ss.insertSheet(PRICE_SHEET);
  sh.getRange(1, 1, 1, 4).setValues([["プラン", "期間（か月）", "料金（円・税込）", "期間中の投稿上限（0＝無制限）"]]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
  sh.getRange(2, 1, PLANS_DEFAULT.length, 4).setValues(PLANS_DEFAULT);
  sh.getRange(1, 1).setNote("プラン名（お試し・半年・年間・免除）は、変えないでください。期間・料金・投稿上限は、自由に変えられます。変えると、団体管理シートに、すぐ反映されます（すでに契約中の団体にも、新しい金額・回数が使われます）。");
  sh.getRange(2, 3, PLANS_DEFAULT.length, 1).setNumberFormat("#,##0");
  sh.setColumnWidth(1, 90); sh.setColumnWidth(2, 90); sh.setColumnWidth(3, 120); sh.setColumnWidth(4, 160);
  sh.setFrozenRows(1);
  return sh;
}

/** 「料金表」シートの内容 {プラン名: {months, fee, postLimit}}。シートがないときは、既定の値 */
function planTable_(ss) {
  const sh = ss.getSheetByName(PRICE_SHEET);
  const m = {};
  const rows = sh && sh.getLastRow() >= 2 ? rv_(sh, 2, 1, sh.getLastRow() - 1, 4) : PLANS_DEFAULT;
  rows.forEach(function (r) {
    const name = String(r[0]).trim();
    if (!name) return;
    m[name] = { months: parseInt(r[1], 10) || 0, fee: parseInt(r[2], 10) || 0, postLimit: parseInt(r[3], 10) || 0 };
  });
  return m;
}

function addMonths_(d, n) {
  const t = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
  return new Date(t.getFullYear(), t.getMonth(), Math.min(d.getDate(), last));
}

function syncAdminPanel_(ss) {
  ensureSendLog_(ss);
  ensurePriceSheet_(ss);
  let sh = ss.getSheetByName(ADMIN_SHEET);
  const carry = {};
  if (sh && !isNewPanel_(sh)) {
    // 古い形のシート：中身を覚えて、名前を変えて残し、新しく作り直す
    const newer = String(sh.getRange(1, 7).getValue()).trim() === "契約の開始日"; // 途中の形（16列）か、最初の形（18列）か
    if (sh.getLastRow() >= 2) {
      rv_(sh, 2, 1, sh.getLastRow() - 1, 18).forEach(function (r) {
        const id = String(r[0]).trim();
        if (id) carry[id] = { active: r[2], trusted: r[3], limit: r[4], pay: newer ? r[14] : r[16], memo: newer ? r[15] : r[17] };
      });
    }
    sh.setName(ADMIN_SHEET + "_旧" + Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyyMMdd-HHmm"));
    sh = null;
  }
  if (!sh) {
    sh = ss.insertSheet(ADMIN_SHEET);
    sh.getRange(1, 1, 1, ADMIN_HEAD.length).setValues([ADMIN_HEAD]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
    sh.setFrozenRows(1);
    sh.setColumnWidth(2, 220);
    const notes = {
      3: "利用中／停止。停止にすると、団体ホームに入れず、イベントも登録できず、新着の配信もされません。",
      4: "はい にすると、この団体のイベントは、事務局の確認なしで、すぐ公開されます。",
      5: "1か月に登録できるイベント数。空欄は上限なし。",
      6: "お試し／半年／年間／免除。期間・料金・投稿数は、「料金表」シートで変えられます。",
      7: "契約の開始日（例：2026-12-01）。お試しは、団体が追加された日が入ります。半年・年間に変えるときは、新しい開始日を入れてください。",
      8: "自動計算（編集しない）。開始日から、期間ぶん後の前日。",
      9: "自動計算（編集しない）。税込。「料金表」シートの金額です。",
      10: "自動計算（編集しない）。期限切れの団体は、新しいイベントを登録できません。",
      11: "自動計算（編集しない）。開始日から終了日までに登録したイベントの数。",
      12: "自動計算（編集しない）。契約の投稿数の上限まで、あと何回登録できるか。",
      14: "自動計算（編集しない）。今月送ったLINEの通数（「配信記録」シートの合計）。",
      15: "事務局の記録用（未請求／請求済／入金済／免除）。",
      17: "1か月に、その団体のイベントをLINEで届けられる人数の合計（通数）。空欄＝標準（基本200通。団体マスタで「SNS投稿」が「はい」なら＋50、「チラシで投稿」が「はい」なら＋50）。数字を入れると、その数字を優先します。0＝上限なし。上限に達すると、その月は、新しいイベントの配信を保留します。"
    };
    Object.keys(notes).forEach(function (c) { sh.getRange(1, +c).setNote(notes[c]); });
    // 入力欄の選択肢（200行ぶん）
    const rule = function (list) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(); };
    sh.getRange(2, 3, 200, 1).setDataValidation(rule(["利用中", "停止"]));
    sh.getRange(2, 4, 200, 1).setDataValidation(rule(["いいえ", "はい"]));
    sh.getRange(2, 6, 200, 1).setDataValidation(rule(PLANS_DEFAULT.map(function (x) { return x[0]; })));
    sh.getRange(2, 15, 200, 1).setDataValidation(rule(["未請求", "請求済", "入金済", "免除"]));
    sh.getRange(2, 5, 200, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireNumberGreaterThanOrEqualTo(0).setAllowInvalid(false).build());
    sh.getRange(2, 7, 200, 2).setNumberFormat("yyyy-mm-dd");
    // 自動計算の欄は、見出しとメモで示す（行の背景は塗らない。シートの交互の背景色を、そのまま使う）
    // 期限が近い・切れているときは、色を付ける
    const jRange = sh.getRange(2, 10, 200, 1);
    sh.setConditionalFormatRules([
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("期限切れ").setBackground("#f4c7c3").setRanges([jRange]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("まもなく期限").setBackground("#fce8b2").setRanges([jRange]).build(),
      SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("未設定").setBackground("#fce8b2").setRanges([jRange]).build()
    ]);
  }

  // Q列「月の配信通数上限」がない古い形のシートには、追加する
  if (String(sh.getRange(1, 17).getValue()).trim() !== "月の配信通数上限") {
    sh.getRange(1, 17).setValue("月の配信通数上限").setFontWeight("bold").setBackground("#e8f0e8").setWrap(true)
      .setNote("1か月に、その団体のイベントをLINEで届けられる人数の合計（通数）。空欄＝標準（基本200通。団体マスタで「SNS投稿」が「はい」なら＋50、「チラシで投稿」が「はい」なら＋50）。数字を入れると、その数字を優先します。0＝上限なし。上限に達すると、その月は、新しいイベントの配信を保留します。");
    sh.getRange(2, 17, 200, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireNumberGreaterThanOrEqualTo(0).setAllowInvalid(false).build());
  }

  // 団体マスタにいて、このシートにいない団体を、追加する。団体名は、いつも最新にする
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  const last = org.getLastRow();
  if (last <= FORM_ORG_HEADER_ROW) return;
  const orgs = rv_(org, FORM_ORG_HEADER_ROW + 1, 1, last - FORM_ORG_HEADER_ROW, 2)
    .filter(function (r) { return String(r[0]).trim(); });
  const have = {};
  const pl = sh.getLastRow();
  if (pl >= 2) {
    rv_(sh, 2, 1, pl - 1, 2).forEach(function (r, i) { have[String(r[0]).trim()] = i + 2; });
  }
  const today = new Date();
  orgs.forEach(function (r) {
    const id = String(r[0]).trim(), name = String(r[1]).trim();
    if (have[id]) {
      if (String(sh.getRange(have[id], 2).getValue()) !== name) sh.getRange(have[id], 2).setValue(name);
      return;
    }
    const row = Math.max(sh.getLastRow(), 1) + 1;
    const c = carry[id] || {};
    sh.getRange(row, 1, 1, 7).setValues([[id, name, c.active || "利用中", c.trusted || "いいえ", c.limit || "", "お試し", today]]);
    const ev = "'" + SHEET_EVENT + "'!";
    const lg = "'" + SENDLOG_SHEET + "'!";
    const thisM = 'DATE(YEAR(TODAY()),MONTH(TODAY()),1)';
    const nextM = 'EDATE(' + thisM + ',1)';
    const pt = "'" + PRICE_SHEET + "'!$A:$D";
    sh.getRange(row, 8).setFormula('=IF(OR($F' + row + '="免除",$G' + row + '=""),"",EDATE($G' + row + ',IFERROR(VLOOKUP($F' + row + ',' + pt + ',2,FALSE),0))-1)');
    sh.getRange(row, 9).setFormula('=IFERROR(VLOOKUP($F' + row + ',' + pt + ',3,FALSE),0)');
    sh.getRange(row, 10).setFormula('=IF($F' + row + '="免除","免除",IF($G' + row + '="","未設定",IF(TODAY()>$H' + row + ',"期限切れ",IF($F' + row + '="お試し","お試し中",IF($H' + row + '-TODAY()<=30,"まもなく期限","契約中")))))');
    sh.getRange(row, 11).setFormula('=IF(OR($G' + row + '="",$H' + row + '=""),"",COUNTIFS(' + ev + '$B:$B,$A' + row + ',' + ev + '$L:$L,">="&$G' + row + ',' + ev + '$L:$L,"<="&$H' + row + '))');
    sh.getRange(row, 12).setFormula('=IF(OR($K' + row + '="",IFERROR(VLOOKUP($F' + row + ',' + pt + ',4,FALSE),0)=0),"無制限",MAX(VLOOKUP($F' + row + ',' + pt + ',4,FALSE)-$K' + row + ',0))');
    sh.getRange(row, 13).setFormula('=COUNTIFS(' + ev + '$B:$B,$A' + row + ',' + ev + '$L:$L,">="&' + thisM + ',' + ev + '$L:$L,"<"&' + nextM + ')');
    sh.getRange(row, 14).setFormula('=SUMIFS(' + lg + '$E:$E,' + lg + '$B:$B,$A' + row + ',' + lg + '$A:$A,">="&' + thisM + ',' + lg + '$A:$A,"<"&' + nextM + ')');
    sh.getRange(row, 15).setValue(c.pay || "未請求");
    if (c.memo) sh.getRange(row, 16).setValue(c.memo);
  });
}

// 月の配信通数の上限（標準）。団体管理シートのQ列が空欄のときに使う。Q列に数字を入れると、その数字を優先する（0＝上限なし）
const SEND_LIMIT_BASE = 200;     // 基本
const SEND_LIMIT_PLUS_SNS = 50;  // 「SNS投稿」が「はい」の団体に、足す
const SEND_LIMIT_PLUS_AI = 50;   // 「チラシで投稿」（チラシの読み取り）が「はい」の団体に、足す

/** 団体マスタの {団体ID: {sns, ai, nolimit}}（「はい」かどうか）。列がなければ、すべて false */
function orgOptFlags_(ss) {
  const m = {};
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  if (!sh || sh.getLastRow() <= FORM_ORG_HEADER_ROW) return m;
  const cs = orgCol_(sh, ORG_SET_SNS, false), ca = orgCol_(sh, ORG_SET_AI, false), cn = orgCol_(sh, ORG_SET_NOLIMIT, false);
  const w = Math.max(cs || 0, ca || 0, cn || 0, 1);
  rv_(sh, FORM_ORG_HEADER_ROW + 1, 1, sh.getLastRow() - FORM_ORG_HEADER_ROW, w).forEach(function (r) {
    const id = String(r[0]).trim();
    if (!id) return;
    const yes = function (c) { return c > 0 && String(r[c - 1]).trim() === "はい"; };
    m[id] = { sns: yes(cs), ai: yes(ca), nolimit: yes(cn) };
  });
  return m;
}

/**
 * {団体ID: {active, trusted, limit, plan, start, end, status, postLimit, sendLimit, fee}}
 * シートがない、または、団体がまだ載っていないときは、既定（利用中・確認あり・上限なし・契約は未設定＝制限しない）
 */
function panelMap_(ss) {
  const sh = ss.getSheetByName(ADMIN_SHEET);
  const m = {};
  if (!sh || sh.getLastRow() < 2 || !isNewPanel_(sh)) return m;
  const now = new Date();
  const plans = planTable_(ss);
  const flags = orgOptFlags_(ss);
  rv_(sh, 2, 1, sh.getLastRow() - 1, 17).forEach(function (r) {
    const id = String(r[0]).trim();
    if (!id) return;
    const plan = String(r[5]).trim();
    const def = plans[plan];
    const start = r[6] instanceof Date ? r[6] : null;
    let end = null, status = "未設定";
    if (plan === "免除") {
      status = "免除";
    } else if (def && start) {
      end = addMonths_(start, def.months);
      end = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1, 23, 59, 59);
      if (now.getTime() > end.getTime()) status = "期限切れ";
      else if (plan === "お試し") status = "お試し中";
      else status = (end.getTime() - now.getTime()) <= 30 * 86400000 ? "まもなく期限" : "契約中";
    }
    m[id] = {
      active: String(r[2]).trim() !== "停止",
      trusted: String(r[3]).trim() === "はい",
      limit: parseInt(r[4], 10) > 0 ? parseInt(r[4], 10) : 0,
      plan: plan, start: start, end: end, status: status,
      sendLimit: sendLimitOf_(r[16], flags[id]),
      postLimit: def ? def.postLimit : 0, fee: def ? def.fee : 0
    };
  });
  return m;
}

/** 月の配信通数の上限（0＝上限なし）。Q列に数字があればそれ（0は上限なし）。空欄なら、標準（基本＋SNS投稿＋チラシ読み取り）。「制限を外す」団体は、上限なし */
function sendLimitOf_(raw, fl) {
  fl = fl || {};
  if (fl.nolimit) return 0;
  const t = String(raw === null || raw === undefined ? "" : raw).trim();
  if (t !== "") { const n = parseInt(t, 10); return n > 0 ? n : 0; }
  return SEND_LIMIT_BASE + (fl.sns ? SEND_LIMIT_PLUS_SNS : 0) + (fl.ai ? SEND_LIMIT_PLUS_AI : 0);
}

function orgPanel_(ss, orgId) {
  return panelMap_(ss)[orgId] || { active: true, trusted: false, limit: 0, plan: "", start: null, end: null, status: "未設定", postLimit: 0, sendLimit: SEND_LIMIT_BASE, fee: 0 };
}

/** 今月（日本時間）に、その団体が登録したイベントの数（状態にかかわらず）。「イベント」シートのL列（登録日）で数える */
function monthPostCount_(ss, orgId) {
  const ym = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM");
  return countPosts_(ss, orgId, function (d) { return Utilities.formatDate(d, "Asia/Tokyo", "yyyy-MM") === ym; });
}

/** 契約期間（開始日〜終了日）に、その団体が登録したイベントの数 */
function periodPostCount_(ss, orgId, start, end) {
  const tz = "Asia/Tokyo";
  const a = Utilities.formatDate(start, tz, "yyyy-MM-dd"), b = Utilities.formatDate(end, tz, "yyyy-MM-dd");
  return countPosts_(ss, orgId, function (d) {
    const s = Utilities.formatDate(d, tz, "yyyy-MM-dd");
    return s >= a && s <= b;
  });
}

function countPosts_(ss, orgId, test) {
  const ev = ss.getSheetByName(SHEET_EVENT);
  if (ev.getLastRow() < 2) return 0;
  let n = 0;
  rv_(ev, 2, 1, ev.getLastRow() - 1, 12).forEach(function (r) {
    if (String(r[1]).trim() !== orgId || !String(r[0]).trim()) return;
    const d = r[11] instanceof Date ? r[11] : new Date(String(r[11]).replace(/\//g, "-"));
    if (!isNaN(d.getTime()) && test(d)) n++;
  });
  return n;
}

/**
 * 新しいイベントを登録してよいかを調べる。登録できないときは { error, limit } を返す（できるときは null）
 *   expired … 契約の期限が切れている  plan_limit … 契約の投稿数の上限に達した  limit_reached … 月の投稿上限に達した
 */
function postBlock_(ss, orgId, panel) {
  if (noLimit_(ss, orgId)) return null; // 団体マスタ「制限を外す（実験用）」＝はい の団体は、制限なし
  if (!linePlanOn_(ss, orgId)) return { error: "read_only" }; // 「読むだけ」のプランは、イベントを登録できない
  if (panel.plan === SG_PLAN) { // 単発コース：期限も、契約の投稿数もない。月の投稿上限（事務局が決めたとき）だけ、効く
    if (panel.limit > 0 && monthPostCount_(ss, orgId) >= panel.limit) return { error: "limit_reached", limit: panel.limit };
    return null;
  }
  if (BLOCK_WHEN_EXPIRED && panel.status === "期限切れ") return { error: "expired" };
  if (panel.postLimit > 0 && panel.start && panel.end &&
      periodPostCount_(ss, orgId, panel.start, panel.end) >= panel.postLimit) {
    return { error: "plan_limit", limit: panel.postLimit };
  }
  if (panel.limit > 0 && monthPostCount_(ss, orgId) >= panel.limit) return { error: "limit_reached", limit: panel.limit };
  return null;
}

/** 開催日が、登録する日から、MIN_DAYS_BEFORE_EVENT 日より近いか（近すぎるときは true） */
function eventTooSoon_(dateObj) {
  const tz = "Asia/Tokyo";
  const min = Utilities.formatDate(new Date(Date.now() + MIN_DAYS_BEFORE_EVENT * 86400000), tz, "yyyy-MM-dd");
  return Utilities.formatDate(dateObj, tz, "yyyy-MM-dd") < min;
}

/** 団体マスタ「LINE投稿」が「いいえ」（読むだけのプラン）でなければ true（列がない・空欄・「はい」は、true） */
function linePlanOn_(ss, orgId) {
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  if (!sh || sh.getLastRow() <= FORM_ORG_HEADER_ROW) return true;
  const c = orgCol_(sh, ORG_SET_LINEPLAN, false);
  if (!c) return true;
  const rows = rv_(sh, FORM_ORG_HEADER_ROW + 1, 1, sh.getLastRow() - FORM_ORG_HEADER_ROW, c);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]).trim() === orgId) return String(rows[i][c - 1]).trim() !== "いいえ";
  return true;
}

function blockLabel_(error) {
  return ({ read_only: "読むだけのプラン", expired: "契約の期限切れ", plan_limit: "契約の投稿数の上限", limit_reached: "月の投稿上限" })[error] || error;
}


// ===== LINE配信の記録（「配信記録」シート）=====
// LINEの料金は「送信の回数 × 送り先の人数」で数える。送れた人数を、1回の送信ごとに、ここへ記録する。
// 団体ホームで、団体ごとの、今月・先月の通数を表示するために使う（個人情報は、記録しない）

function ensureSendLog_(ss) {
  let sh = ss.getSheetByName(SENDLOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(SENDLOG_SHEET);
    sh.getRange(1, 1, 1, 5).setValues([["日時", "団体ID", "イベントID", "種類", "通数"]]).setFontWeight("bold").setBackground("#e8f0e8");
    sh.setFrozenRows(1);
    sh.getRange(2, 1, 1000, 1).setNumberFormat("yyyy-mm-dd hh:mm");
  }
  return sh;
}

/** 送れた通数（送り先の人数）を記録する。kind: 新着配信／中止の連絡／キャンセルの連絡 */
function logSend_(ss, orgId, eventId, kind, count) {
  if (!(count > 0)) return;
  try {
    ensureSendLog_(ss).appendRow([new Date(), orgId, eventId, kind, count]);
  } catch (err) {
    console.error("配信記録に失敗: " + err);
  }
}

/** その団体の、今月・先月・これまでの通数と、イベントごとの通数 {month, last, total, byEvent} */
function sendStats_(ss, orgId) {
  const out = { month: 0, last: 0, total: 0, byEvent: {} };
  const sh = ss.getSheetByName(SENDLOG_SHEET);
  if (!sh || sh.getLastRow() < 2) return out;
  const tz = "Asia/Tokyo";
  const now = new Date();
  const ym = Utilities.formatDate(now, tz, "yyyy-MM");
  const lm = Utilities.formatDate(new Date(now.getFullYear(), now.getMonth() - 1, 1), tz, "yyyy-MM");
  rv_(sh, 2, 1, sh.getLastRow() - 1, 5).forEach(function (r) {
    if (String(r[1]).trim() !== orgId) return;
    const n = parseInt(r[4], 10) || 0;
    const d = r[0] instanceof Date ? r[0] : new Date(String(r[0]).replace(/\//g, "-"));
    const k = isNaN(d.getTime()) ? "" : Utilities.formatDate(d, tz, "yyyy-MM");
    if (k === ym) out.month += n;
    if (k === lm) out.last += n;
    out.total += n;
    const id = String(r[2]).trim();
    if (id) out.byEvent[id] = (out.byEvent[id] || 0) + n;
  });
  return out;
}

/**
 * 単発コース（使った分だけ）
 *
 * 契約（団体管理シートの「契約の種類」）が「単発」の団体は、基本料金なしで、使うたびに、料金がかかる。
 *   ・初回の登録料（500円・税込・1回だけ）は、ほかの団体と同じ（サービス申込シートで管理）
 *   ・読み取り＋LINE投稿 … チラシをAIが読み取って、イベントを登録するたびに  1,000円（LINEの配信を含む）
 *   ・読み取り＋SNS投稿  … チラシをAIが読み取って、SNS投稿を付けて登録するたびに  1,000円（FacebookとInstagram、片方でも両方でも、1イベントにつき。LINEの配信はしない）
 *   金額は、「単発料金表」シートで、変えられる（項目の名前は、変えない）。
 *
 * 流れ
 *   ・団体ホームに、「単発コース」の欄が出る。コース（読み取り＋LINE投稿／読み取り＋SNS投稿）を選んで、料金を確かめながら、そのつど、チラシから投稿する。
 *   ・使った分は、「単発利用」シートに、1回ごとに、自動で残る（日時・団体・項目・イベントID・金額・請求月・請求状況）。
 *   ・請求は、月ごとにまとめる。事務局ホームの「単発コースの利用料（月ごと）」に、団体ごと・月ごとの合計が出る。
 *     請求したら「請求済」、入金を確認したら「入金済」のボタンを押す（押し間違えは、戻せる）。
 *   ・読み取りやSNSの月の上限（オプション料金表の「月の上限」）は、単発コースにも、使いすぎを防ぐために、そのまま効く。
 *
 * 単発コースにする方法
 *   ・サービス申込（apply.html）で「単発コース」を選んでもらい、事務局が処理ページで「単発コース」のまま「OK」を押す。
 *   ・または、団体管理シートの「契約の種類」を「単発」にする（契約の開始日は、空欄のまま）。
 *   ・初回だけ、setupSingle（初期設定にも入っている）を実行して、料金表と利用のシートを作る。
 */

const SG_PLAN = "単発";
const SG_PRICE_SHEET = "単発料金表";
const SG_USE_SHEET = "単発利用";
const SG_USE_HEAD = ["日時", "団体ID", "団体名", "項目", "イベントID", "金額（円・税込）", "請求月", "請求状況", "メモ"];
const SG_STATES = ["未請求", "請求済", "入金済"];
const SG_ITEM_LINE = "読み取り＋LINE投稿", SG_ITEM_SNS = "読み取り＋SNS投稿";
const SG_NOLINE_MARK = "SNS投稿コースのため、LINEの配信はしない"; // イベントシートの「配信済」列に入れる（まとめ配信の対象から外す）
const SG_ITEMS = [
  [SG_ITEM_LINE, 1000, "チラシの文章をAIが読み取って要約し、イベントを登録して、LINEで配信する（登録するたび）"],
  [SG_ITEM_SNS, 1000, "チラシの文章をAIが読み取って要約し、FacebookとInstagramに投稿する（イベント1件につき。片方でも、両方でも。LINEの配信はしない）"]
];

/** 1回だけ実行：単発コースに必要なシートを作る（何度実行しても同じ） */
function setupSingle() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  sgEnsureSheets_(ss);
  const ad = ss.getSheetByName(ADMIN_SHEET);
  if (ad) {
    const list = [SVC_TRIAL_PLAN, SVC_PAID_PLAN, "半年", "年間", "免除", SG_PLAN];
    ad.getRange(2, 6, 500, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build());
  }
  const msg = "単発コースの準備ができました。\n・「単発料金表」シート：金額は、ここで変えられます（項目の名前は、変えないでください）。\n・「単発利用」シート：使った分が、自動で残ります。\n・団体管理シートの「契約の種類」に、「単発」が選べるようになりました。";
  console.log(msg);
  setupAlert_(msg);
}

function sgEnsureSheets_(ss) {
  let pr = ss.getSheetByName(SG_PRICE_SHEET);
  if (!pr) {
    pr = ss.insertSheet(SG_PRICE_SHEET);
    pr.getRange(1, 1, 1, 3).setValues([["項目", "料金（円・税込）", "内容"]]).setFontWeight("bold").setBackground("#e8f0e8");
    pr.setFrozenRows(1);
    pr.getRange(2, 1, SG_ITEMS.length, 3).setValues(SG_ITEMS);
    pr.getRange(2, 2, SG_ITEMS.length, 1).setNumberFormat("#,##0");
    [120, 130, 480].forEach(function (w, i) { pr.setColumnWidth(i + 1, w); });
    pr.getRange(1, 1).setNote("項目の名前（読み取り＋LINE投稿・読み取り＋SNS投稿）は、変えないでください。料金は、自由に変えられます（変えると、そのあとの利用から、新しい金額になります）。");
  }
  // 古い項目（通常投稿・読み取り・SNS投稿）が残っているときは、新しい2項目に、書き換える
  if (pr.getLastRow() >= 2) {
    const names = rv_(pr, 2, 1, pr.getLastRow() - 1, 1).map(function (r) { return String(r[0]).trim(); });
    if (names.indexOf(SG_ITEM_LINE) < 0 || names.indexOf(SG_ITEM_SNS) < 0) {
      pr.getRange(2, 1, Math.max(pr.getLastRow() - 1, 1), 3).clearContent();
      pr.getRange(2, 1, SG_ITEMS.length, 3).setValues(SG_ITEMS);
      pr.getRange(2, 2, SG_ITEMS.length, 1).setNumberFormat("#,##0");
    }
  }
  let us = ss.getSheetByName(SG_USE_SHEET);
  if (!us) {
    us = ss.insertSheet(SG_USE_SHEET);
    us.getRange(1, 1, 1, SG_USE_HEAD.length).setValues([SG_USE_HEAD]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
    us.setFrozenRows(1);
    [140, 80, 160, 90, 90, 110, 80, 90, 260].forEach(function (w, i) { us.setColumnWidth(i + 1, w); });
    us.getRange(2, 7, 2000, 1).setNumberFormat("@"); // 請求月（2026-12）を、日付に変えられないように
    us.getRange(2, 8, 2000, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(SG_STATES, true).setAllowInvalid(false).build());
    us.getRange(1, 1).setNote("自動で入る記録です。請求状況は、事務局ホームの「単発コースの利用料（月ごと）」のボタンで変えます（シートで直接変えてもかまいません）。");
  }
  return { price: pr, use: us };
}

/** いまの単発料金 { 読み取り＋LINE投稿, 読み取り＋SNS投稿 }（シートがなければ、既定の金額） */
function sgPrices_(ss) {
  const out = {};
  SG_ITEMS.forEach(function (it) { out[it[0]] = it[1]; });
  const sh = ss.getSheetByName(SG_PRICE_SHEET);
  if (sh && sh.getLastRow() >= 2) {
    rv_(sh, 2, 1, sh.getLastRow() - 1, 2).forEach(function (r) {
      const k = String(r[0]).trim(), v = parseInt(r[1], 10);
      if (out.hasOwnProperty(k) && v >= 0) out[k] = v;
    });
  }
  return out;
}

/** 団体の契約の種類が「単発」か */
function sgIsSingle_(ss, orgId) {
  const ad = ss.getSheetByName(ADMIN_SHEET);
  const row = ad ? svcAdminRow_(ad, orgId) : 0;
  return !!row && String(ad.getRange(row, 6).getValue()).trim() === SG_PLAN;
}

/** 使った分を、1行、記録する。単発コースの団体のときだけ呼ぶ。記録した金額を返す */
function sgCharge_(ss, orgId, orgName, item, evId, memo) {
  const sheets = sgEnsureSheets_(ss);
  const price = sgPrices_(ss)[item] || 0;
  const now = new Date();
  const tz = "Asia/Tokyo";
  sheets.use.appendRow([Utilities.formatDate(now, tz, "yyyy-MM-dd HH:mm"), orgId, orgName || "", item, evId || "", price, Utilities.formatDate(now, tz, "yyyy-MM"), "未請求", memo || ""]);
  return price;
}

/** 団体ホームに出す、単発コースの情報 { on, prices, month:{ total, counts } } */
function sgInfo_(ss, orgId) {
  if (!sgIsSingle_(ss, orgId)) return { on: false };
  const tz = "Asia/Tokyo";
  const month = Utilities.formatDate(new Date(), tz, "yyyy-MM");
  const counts = {}, total = { v: 0 };
  const sh = ss.getSheetByName(SG_USE_SHEET);
  if (sh && sh.getLastRow() >= 2) {
    rv_(sh, 2, 1, sh.getLastRow() - 1, 7).forEach(function (r) {
      if (String(r[1]).trim() !== orgId || sgMonthOf_(r[6]) !== month) return;
      counts[String(r[3]).trim()] = (counts[String(r[3]).trim()] || 0) + 1;
      total.v += parseInt(r[5], 10) || 0;
    });
  }
  return { on: true, prices: sgPrices_(ss), month: month, total: total.v, counts: counts, regFee: SVC_REG_FEE };
}

function sgMonthOf_(v) { return v instanceof Date ? Utilities.formatDate(v, "Asia/Tokyo", "yyyy-MM") : String(v || "").trim(); }

/** 事務局ホームに出す、月ごとの請求 { todo, done }。団体・月・請求状況ごとに、まとめる */
function sgBillingData_(ss) {
  const sh = ss.getSheetByName(SG_USE_SHEET);
  const out = { todo: [], done: [] };
  if (!sh || sh.getLastRow() < 2) return out;
  const nowMonth = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM");
  const yen = function (n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); };
  const groups = {}, order = [];
  rv_(sh, 2, 1, sh.getLastRow() - 1, 8).forEach(function (r) {
    const org = String(r[1]).trim(), month = sgMonthOf_(r[6]), st = String(r[7]).trim() || "未請求";
    if (!/^org_\d+$/.test(org) || !/^\d{4}-\d{2}$/.test(month)) return;
    const key = month + "|" + org + "|" + st;
    if (!groups[key]) { groups[key] = { month: month, org: org, name: String(r[2]).trim(), state: st, total: 0, counts: {} }; order.push(key); }
    const g = groups[key];
    g.total += parseInt(r[5], 10) || 0;
    g.counts[String(r[3]).trim()] = (g.counts[String(r[3]).trim()] || 0) + 1;
  });
  order.sort().reverse().forEach(function (key) {
    const g = groups[key];
    const parts = Object.keys(g.counts).map(function (k) { return k + " " + g.counts[k] + "回"; }).join("・");
    const item = {
      kind: "sg", id: g.month + "|" + g.org, from: g.state, title: (g.name || g.org) + "（" + g.month + "分）", state: g.state,
      sub: parts + "／合計 " + yen(g.total) + "円（税込）" + (g.month === nowMonth && g.state === "未請求" ? "／今月分：月末に、まとめて請求" : "")
    };
    if (g.state === "未請求") { item.acts = [{ to: "請求済", label: "請求済にする" }, { to: "入金済", label: "入金済にする" }]; out.todo.push(item); }
    else if (g.state === "請求済") { item.acts = [{ to: "入金済", label: "入金済にする" }]; out.todo.push(item); }
    else { item.acts = [{ to: "請求済", label: "請求済に戻す", undo: true }]; out.done.push(item); }
  });
  out.done = out.done.slice(0, 5);
  return out;
}

/** 月ごと・団体ごとの請求状況を、まとめて変える（from の状態の行だけ）。変えた行数を返す */
function sgSetState_(ss, month, orgId, from, to) {
  const sh = ss.getSheetByName(SG_USE_SHEET);
  if (!sh || sh.getLastRow() < 2) return 0;
  const n = sh.getLastRow() - 1;
  const rows = sh.getRange(2, 1, n, 9).getValues();
  const today = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd");
  let c = 0;
  rows.forEach(function (r, i) {
    if (String(r[1]).trim() !== orgId || sgMonthOf_(r[6]) !== month || (String(r[7]).trim() || "未請求") !== from) return;
    sh.getRange(i + 2, 8).setValue(to);
    const memo = String(r[8] || "").trim();
    sh.getRange(i + 2, 9).setValue((memo ? memo + " / " : "") + today + " " + to);
    c++;
  });
  return c;
}

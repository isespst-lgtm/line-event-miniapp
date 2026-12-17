/**
 * オプションサービス（有料）：「チラシで投稿」（AIでチラシを読み取る）と「SNS投稿」（FacebookとInstagramにも投稿する）
 *
 * ■ 料金の決め方（事務局が、シートの上で、自由に変えられる）
 *   「オプション料金表」シート … オプションごとに、3か月の料金（円・税込）と、月の利用上限（回。0は無制限）
 *     ・チラシで投稿（AI読み取り）… 上限は、1団体が1か月にAIで読み取れる回数（読み取りを始めた回数。登録しなくても数える）
 *     ・SNS投稿（Facebook・Instagram）… 上限は、1か月に、SNSへ投稿を依頼できる回数。1回 ＝ 1イベント × 1つのSNS
 *       （FacebookとInstagramの両方に投稿すると、2回分）
 *     ※ シートを作ったときの金額は、仮の値です。決まった金額に、書き換えてください。
 *
 * ■ 団体ごとの契約（団体マスタの列。メニューの設定で、列とリスト入力が作られる）
 *   「チラシで投稿」 … はい で、団体ホームに「チラシで投稿」が出る
 *   「SNS投稿」      … はい で、イベント登録の画面に、「FacebookやInstagramにも投稿する」の選択が出る
 *
 * ■ SNS投稿の流れ
 *   1. 団体が、イベント登録のときに、投稿先（Facebook／Instagram）を選ぶ（イベントシートのV列「SNS投稿希望」に記録される）
 *   2. 事務局が確認して、イベントを「公開」にする（信頼団体は、すぐ公開される）
 *   3. 10分ごとの処理が、「SNS投稿」シートに、投稿の依頼を、1行ずつ作る（状態：確認待ち。「SNS設定」で、確認なしにもできる）。投稿の文章と画像のURLも入る
 *      事務局が、文章と画像を見て、よければ「待ち」にする（gas_sns.gs）。団体マスタの「SNS確認を省く」が「はい」の団体は、確認なしで、すぐ「待ち」になる
 *   4. 実際に投稿するのは、Make のシナリオ（別途、作る）。「待ち」の行を、gas_sns.gs のつなぎ口から受け取り、投稿し、状態・投稿日時・投稿URLを書き戻す
 *      （Make のシナリオができるまでは、「待ち」のまま、たまっていきます。事務局が手で投稿して、状態を「投稿済み」にしてもよい）
 *   ・Instagramは、画像が必要。チラシの画像がないイベントには、Instagramを選べない
 *   ・SNSに出した投稿は、取り消しが難しいので、公開前の確認を、省かないこと
 *
 * ■ メニュー
 *   ・オプションの設定を準備する（1回）… 料金表、団体マスタの列、SNS投稿シート、イベントシートのV列を作る
 *   ・オプションの今月の利用を集計する … 「オプション利用」シートに、団体ごとの、今月の利用回数と、請求額の目安を出す
 *
 * ※ 請求書の発行や、消費税・インボイスの扱いは、別に、税理士さんと決めてください。
 */

const OPT_SHEET = "オプション料金表";
const OPT_AI = "チラシで投稿（AI読み取り）";
const OPT_SNS = "SNS投稿（Facebook・Instagram）";
const OPT_DEFAULT = [[OPT_AI, 2000, 30], [OPT_SNS, 3000, 10]]; // 3か月あたりの料金（円・税込）/ 月の上限（回）
const ORG_SET_SNS = "SNS投稿";                 // 団体マスタの列。「はい」で、SNS投稿が使える
const ORG_SET_NOLIMIT = "制限を外す（実験用）"; // 団体マスタの列。「はい」の団体は、契約の期限・投稿数・月の投稿上限、AI読み取りの月の上限、書き直しの1日の上限、SNS投稿の月の上限を、すべて無視する（実験・試用のための、一時的な設定。終わったら「いいえ」か空欄に戻す）
const ORG_SET_SNS_TRUST = "SNS確認を省く";     // 団体マスタの列。「はい」の団体は、SNS投稿の、事務局の確認なしで、すぐ「待ち」になる（通常の「信頼団体」とは、別）
const SNS_SHEET = "SNS投稿";
const SNS_HEAD = ["依頼ID", "依頼日時", "イベントID", "団体ID", "SNS", "状態", "投稿の文章", "画像のURL", "申込リンク", "投稿日時", "投稿のURL", "メモ", "投稿予定日時"];
const SNS_STATES = ["確認待ち", "待ち", "投稿中", "投稿済み", "失敗", "取消"];
const SNS_PLATFORMS = ["Facebook", "Instagram"];
const EV_COL_SNS = 22;                         // イベントシートのV列（SNS投稿希望）
const EV_COL_SNSAT = 24;                       // イベントシートのX列（SNS投稿日時。「Facebook=2026-12-05 21:00,Instagram=…」。投稿先ごとに1件）
const EV_SNSAT_HEAD = "SNS投稿日時";
const EV_SNS_HEAD = "SNS投稿希望";
const OPT_SUMMARY_SHEET = "オプション利用";

/** 1回だけ実行：オプションに必要なシート・列を用意する（何度実行しても同じ） */
function setupOptions() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  optionSheet_(ss);
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  const rule = function (list) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(); };
  [ORG_SET_AI, ORG_SET_SNS, ORG_SET_SNS_TRUST, ORG_SET_NOLIMIT].forEach(function (t) {
    const c = orgCol_(org, t, true);
    org.getRange(FORM_ORG_HEADER_ROW + 1, c, 500, 1).setDataValidation(rule(["はい", "いいえ"]));
  });
  let sh = ss.getSheetByName(SNS_SHEET);
  if (!sh) {
    sh = ss.insertSheet(SNS_SHEET);
    sh.getRange(1, 1, 1, SNS_HEAD.length).setValues([SNS_HEAD]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
    sh.setFrozenRows(1);
    [80, 130, 80, 80, 90, 80, 380, 220, 260, 130, 260, 200].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
    sh.getRange(2, 6, 2000, 1).setDataValidation(rule(SNS_STATES));
    sh.getRange(2, 7, 2000, 1).setWrap(true);
  }
  const ev = ss.getSheetByName(SHEET_EVENT);
  if (ev.getMaxColumns() < EV_COL_SNS) ev.insertColumnsAfter(ev.getMaxColumns(), EV_COL_SNS - ev.getMaxColumns());
  if (String(ev.getRange(1, EV_COL_SNS).getValue()).trim() !== EV_SNS_HEAD) ev.getRange(1, EV_COL_SNS).setValue(EV_SNS_HEAD);
  const msg = "オプションの設定を準備しました。\n・「オプション料金表」シートの金額は、仮の値です。書き換えてください。\n・契約する団体は、団体マスタの「" + ORG_SET_AI + "」「" + ORG_SET_SNS + "」列を「はい」にしてください。";
  console.log(msg);
  setupAlert_(msg);
}

function optionSheet_(ss) {
  let sh = ss.getSheetByName(OPT_SHEET);
  if (sh) return sh;
  sh = ss.insertSheet(OPT_SHEET);
  sh.getRange(1, 1, 1, 3).setValues([["オプション", "3か月の料金（円・税込）", "月の利用上限（回。0＝無制限）"]]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
  sh.getRange(2, 1, OPT_DEFAULT.length, 3).setValues(OPT_DEFAULT);
  sh.getRange(2, 2, OPT_DEFAULT.length, 1).setNumberFormat("#,##0");
  sh.getRange(1, 1).setNote("オプション名は、変えないでください。金額と上限は、自由に変えられます（変えると、すぐ反映されます）。いまの金額は、仮の値です。\nチラシで投稿＝AIで読み取る回数の上限／SNS投稿＝1イベント×1SNSを1回と数えます。");
  sh.setColumnWidth(1, 240); sh.setColumnWidth(2, 130); sh.setColumnWidth(3, 190);
  sh.setFrozenRows(1);
  return sh;
}

/** {オプション名: {fee, limit}}。シートがないときは、既定の値 */
function optionTable_(ss) {
  const sh = ss.getSheetByName(OPT_SHEET);
  const rows = sh && sh.getLastRow() >= 2 ? rv_(sh, 2, 1, sh.getLastRow() - 1, 3) : OPT_DEFAULT;
  const m = {};
  rows.forEach(function (r) {
    const name = String(r[0]).trim();
    if (name) m[name] = { fee: parseInt(r[1], 10) || 0, limit: Math.max(parseInt(r[2], 10) || 0, 0) };
  });
  return m;
}

/** オプションの月の上限（0＝無制限）。表にない行は、既定の値 */
function optionLimit_(ss, name) {
  const t = optionTable_(ss);
  if (t[name]) return t[name].limit;
  const d = OPT_DEFAULT.filter(function (x) { return x[0] === name; })[0];
  return d ? d[2] : 0;
}

function flyerAiLimit_(ss) { return optionLimit_(ss, OPT_AI); }

/** 団体マスタで、その団体の「SNS投稿」が「はい」か */
/** お試し（1か月無料）の期間中か。期間中は、LINE投稿・チラシで投稿が使える。終わると、申込のとおりに戻る。※SNS投稿は、お試しでも自動では使えない（事務局が、団体マスタの「SNS投稿」を「はい」にしたときだけ） */
function trialFull_(ss, orgId) { try { return orgPanel_(ss, orgId).status === "お試し中"; } catch (e) { return false; } }
function snsOn_(ss, orgId) { return orgFlag_(ss, orgId, ORG_SET_SNS) || sgIsSingle_(ss, orgId); } // 単発コースの団体は、使うたびに料金がかかる形で、使える（gas_single.gs）

/** 団体マスタで、その団体の、指定した列（見出し）が「はい」か。列がなければ false */
/** 制限を外している団体か（実験用） */
function noLimit_(ss, orgId) { return orgFlag_(ss, orgId, ORG_SET_NOLIMIT); }
/** 団体ごとの、オプションの月の上限（0＝無制限）。「制限を外す」団体は、0 */
function limitFor_(ss, orgId, name) { return noLimit_(ss, orgId) ? 0 : optionLimit_(ss, name); }

function orgFlag_(ss, orgId, title) {
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  const c = orgCol_(sh, title, false);
  if (!c || sh.getLastRow() <= FORM_ORG_HEADER_ROW) return false;
  const rows = rv_(sh, FORM_ORG_HEADER_ROW + 1, 1, sh.getLastRow() - FORM_ORG_HEADER_ROW, c);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]).trim() === orgId) return String(rows[i][c - 1]).trim() === "はい";
  return false;
}

/** 「Facebook,Instagram」のような文字列から、使える投稿先だけを取り出す */
function snsParse_(v) {
  const out = [];
  String(v || "").split(/[,、]/).map(function (x) { return x.trim(); }).forEach(function (x) {
    if (SNS_PLATFORMS.indexOf(x) >= 0 && out.indexOf(x) < 0) out.push(x);
  });
  return out;
}

/** 「Facebook=2026-12-05 21:00,Instagram=2026-12-06 12:00」から、{Facebook: "2026-12-05 21:00", …} を取り出す（T区切りも可） */
function snsAtParse_(v) {
  const out = {};
  String(v || "").split(/[,、]/).forEach(function (x) {
    const m = x.trim().match(/^(\S+?)=(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/);
    if (!m || SNS_PLATFORMS.indexOf(m[1]) < 0) return;
    const p = function (n) { return ("0" + n).slice(-2); };
    out[m[1]] = m[2] + "-" + p(m[3]) + "-" + p(m[4]) + " " + p(m[5]) + ":" + m[6];
  });
  return out;
}

function snsAtFormat_(obj) {
  return SNS_PLATFORMS.filter(function (p) { return obj[p]; }).map(function (p) { return p + "=" + obj[p]; }).join(",");
}

/** 日時の指定がないときの、既定（公開の翌日 21:00。開催日より後になるときは、開催日の21:00） */
function snsDefaultAt_(evDate) {
  const tz = "Asia/Tokyo";
  const t = Utilities.formatDate(new Date(Date.now() + 86400000), tz, "yyyy-MM-dd");
  const e = evDate instanceof Date ? Utilities.formatDate(evDate, tz, "yyyy-MM-dd") : String(evDate || "").replace(/\//g, "-").slice(0, 10);
  return (e && /^\d{4}-\d{2}-\d{2}$/.test(e) && e < t ? e : t) + " 21:00";
}

/** イベント1件・投稿先1つの、投稿予定日時（指定があればそれ、なければ既定）。"2026-12-05 21:00" */
function snsPlanFor_(evRow, platform) {
  const at = snsAtParse_(evRow[EV_COL_SNSAT - 1]);
  return at[platform] || snsDefaultAt_(evRow[3]);
}

/** "2026-12-05 21:00" を、「12月5日（金）21:00ごろ」にする */
function snsAtLabel_(v) {
  const ms = snsMs_(v);
  if (!ms) return "";
  const tz = "Asia/Tokyo", wd = ["日", "月", "火", "水", "木", "金", "土"], d = new Date(ms);
  return parseInt(Utilities.formatDate(d, tz, "M"), 10) + "月" + parseInt(Utilities.formatDate(d, tz, "d"), 10) + "日（" + wd[parseInt(Utilities.formatDate(d, tz, "u"), 10) % 7] + "）" + Utilities.formatDate(d, tz, "H:mm") + "ごろ";
}

/** 今月、その団体が、SNS投稿を依頼した回数（今月登録したイベントの、投稿先の数。中止したイベントは数えない） */
function snsUsed_(ss, orgId) {
  const ev = ss.getSheetByName(SHEET_EVENT);
  if (!ev || ev.getLastRow() < 2 || ev.getMaxColumns() < EV_COL_SNS) return 0;
  const month = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM");
  let n = 0;
  rv_(ev, 2, 1, ev.getLastRow() - 1, EV_COL_SNS).forEach(function (r) {
    if (String(r[1]).trim() !== orgId || String(r[10]).trim() === "中止") return;
    const d = r[11] instanceof Date ? Utilities.formatDate(r[11], "Asia/Tokyo", "yyyy-MM") : String(r[11]).slice(0, 7);
    if (d === month) n += snsParse_(r[EV_COL_SNS - 1]).length;
  });
  return n;
}

/** 団体ホームに返す、SNS投稿の情報 */
function snsInfo_(ss, orgId) {
  if (!snsOn_(ss, orgId)) return { on: false };
  return { on: true, used: snsUsed_(ss, orgId), limit: limitFor_(ss, orgId, OPT_SNS), platforms: SNS_PLATFORMS };
}

/**
 * 公開されたイベントのうち、SNS投稿を希望しているものを、「SNS投稿」シートに、依頼として足す（10分ごとの処理から呼ばれる）。
 * 同じイベント・同じSNSの依頼は、1回だけ作る。
 */
function snsQueueSync_(ss) {
  const sh = ss.getSheetByName(SNS_SHEET);
  const ev = ss.getSheetByName(SHEET_EVENT);
  if (!sh || !ev || ev.getLastRow() < 2 || ev.getMaxColumns() < EV_COL_SNS) return;
  if (String(sh.getRange(1, SNS_HEAD.length).getValue()).trim() !== SNS_HEAD[SNS_HEAD.length - 1]) sh.getRange(1, SNS_HEAD.length).setValue(SNS_HEAD[SNS_HEAD.length - 1]).setFontWeight("bold").setBackground("#e8f0e8"); // 「投稿予定日時」の見出し
  const have = {};
  if (sh.getLastRow() >= 2) rv_(sh, 2, 1, sh.getLastRow() - 1, 5).forEach(function (r) { have[String(r[2]).trim() + "|" + String(r[4]).trim()] = true; });
  let seq = 0;
  if (sh.getLastRow() >= 2) rv_(sh, 2, 1, sh.getLastRow() - 1, 1).forEach(function (r) { const m = String(r[0]).match(/^sns_(\d+)$/); if (m) seq = Math.max(seq, parseInt(m[1], 10)); });
  const panel = panelMap_(ss);
  const names = orgNames_(ss);
  const tz = "Asia/Tokyo";
  const now = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm");
  const add = [], atWrite = [];
  rv_(ev, 2, 1, ev.getLastRow() - 1, EV_COL_SNSAT).forEach(function (r, ri) {
    const id = String(r[0]).trim(), orgId = String(r[1]).trim();
    if (!id || String(r[10]).trim() !== "公開" || isPastEvent_(r[3])) return;
    if (panel[orgId] && !panel[orgId].active) return;
    const plats = snsParse_(r[EV_COL_SNS - 1]);
    if (!plats.length) return;
    const d = r[3] instanceof Date ? Utilities.formatDate(r[3], tz, "yyyy/MM/dd") : String(r[3] || "");
    const link = MINIAPP_BASE_URL + "?event_id=" + id + "&org_id=" + orgId;
    const home = String(r[EV_COL_HOME - 1] || "").trim();
    const summary = detailSummary_(r[9]);
    const text = [String(r[2] || ""), "", "日時：" + d + (r[4] ? " " + r[4] : ""), "場所：" + String(r[5] || "未定")]
      .concat(names[orgId] ? ["主催：" + names[orgId]] : []).concat(summary ? ["", summary] : [])
      .concat(["", "詳細・お申し込み（LINE）：", link]).concat(/^https:\/\/\S+$/.test(home) ? ["主催団体のホームページ：", home] : [])
      .concat(names[orgId] ? ["", postedByLine_(names[orgId])] : []).join("\n");
    const fl = flyerUrls_(r[8]);
    const at = snsAtParse_(r[EV_COL_SNSAT - 1]);
    let atChanged = false;
    plats.forEach(function (p) {
      if (have[id + "|" + p]) return;
      const noImg = p === "Instagram" && !fl;
      if (!at[p]) { at[p] = snsDefaultAt_(r[3]); atChanged = true; } // 日時を決めていないときは、公開の翌日21:00（イベントシートにも、残す）
      seq++;
      add.push(["sns_" + ("00" + seq).slice(-3), now, id, orgId, p, noImg ? "失敗" : snsInitialState_(ss, orgId), text, fl ? fl.original : "", link, "", "", noImg ? "画像がないため、Instagramには投稿できません" : "", at[p]]);
    });
    if (atChanged) atWrite.push([ri + 2, snsAtFormat_(at)]);
  });
  if (atWrite.length) {
    if (ev.getMaxColumns() < EV_COL_SNSAT) ev.insertColumnsAfter(ev.getMaxColumns(), EV_COL_SNSAT - ev.getMaxColumns());
    if (String(ev.getRange(1, EV_COL_SNSAT).getValue()).trim() !== EV_SNSAT_HEAD) ev.getRange(1, EV_COL_SNSAT).setValue(EV_SNSAT_HEAD);
    atWrite.forEach(function (w) { ev.getRange(w[0], EV_COL_SNSAT).setNumberFormat("@").setValue(w[1]); });
  }
  if (add.length) {
    sh.getRange(sh.getLastRow() + 1, 1, add.length, SNS_HEAD.length).setValues(add);
  }
}

/** 今月の、団体ごとの利用回数と請求額の目安を、「オプション利用」シートに出す（実行するたびに、作り直す） */
function optionSummary() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const t = optionTable_(ss);
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  const month = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy年M月");
  const head = ["団体ID", "団体名", "チラシで投稿", "今月のAI読み取り（回）", "チラシ取込 3か月の料金（円）", "SNS投稿", "今月のSNS投稿（回）", "SNS投稿 3か月の料金（円）", "オプション3か月の料金の合計（円・税込）"];
  const rows = [];
  if (org.getLastRow() > FORM_ORG_HEADER_ROW) {
    const cai = orgCol_(org, ORG_SET_AI, false), csns = orgCol_(org, ORG_SET_SNS, false);
    const w = Math.max(FORM_ORG_COL_CODE, cai, csns);
    rv_(org, FORM_ORG_HEADER_ROW + 1, 1, org.getLastRow() - FORM_ORG_HEADER_ROW, w).forEach(function (r) {
      const id = String(r[0]).trim();
      if (!id) return;
      const ai = cai && String(r[cai - 1]).trim() === "はい", sns = csns && String(r[csns - 1]).trim() === "はい";
      if (!ai && !sns) return;
      const aiFee = ai ? (t[OPT_AI] ? t[OPT_AI].fee : 0) : 0, snsFee = sns ? (t[OPT_SNS] ? t[OPT_SNS].fee : 0) : 0;
      rows.push([id, String(r[1]).trim(), ai ? "はい" : "", ai ? flyerAiUsed_(ss, id) : "", aiFee || "", sns ? "はい" : "", sns ? snsUsed_(ss, id) : "", snsFee || "", aiFee + snsFee]);
    });
  }
  let sh = ss.getSheetByName(OPT_SUMMARY_SHEET);
  if (sh) sh.clear(); else sh = ss.insertSheet(OPT_SUMMARY_SHEET);
  sh.getRange(1, 1).setValue(month + "の、オプションの利用（実行した時点の数字。請求の前に、もう一度、実行してください）");
  sh.getRange(2, 1, 1, head.length).setValues([head]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
  if (rows.length) {
    sh.getRange(3, 1, rows.length, head.length).setValues(rows);
    sh.getRange(3, 5, rows.length, 1).setNumberFormat("#,##0");
    sh.getRange(3, 8, rows.length, 2).setNumberFormat("#,##0");
    sh.getRange(rows.length + 3, 8, 1, 1).setValue("合計");
    sh.getRange(rows.length + 3, 9, 1, 1).setFormula("=SUM(I3:I" + (rows.length + 2) + ")").setNumberFormat("#,##0");
  }
  sh.setColumnWidth(2, 220);
  ss.setActiveSheet(sh);
}

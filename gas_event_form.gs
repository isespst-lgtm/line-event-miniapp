/**
 * 登録団体のイベント登録フォーム（Googleフォーム）と、スプレッドシートへの取り込み
 *
 * 動き:
 *  1. 団体が、フォームに「登録コード」とイベントの内容を入力して送信する
 *  2. 登録コードが「団体マスタ」のH列と合い、団体のステータスが「利用中」なら、
 *     「イベント」シートに行を追加する（公開ステータスは「確認待ち」）
 *  3. 当団体（ICN）が内容を確認して、K列を「公開」に変えると、申込の受付と LINE 配信が始まる
 *  - 登録コードが合わない送信は、イベントシートには入れない（「登録申請ログ」に記録する）
 *
 * 使い方（初回だけ）:
 *  1. 「団体マスタ」の H2 に「登録コード」と入力する（見出し）
 *  2. issueRegistrationCodes を実行する → 団体マスタのH列に、団体ごとの登録コードが入る
 *     （団体IDの行で、H列が空の行にだけ入る。すでにある行は変えない）
 *     形式: 発行した日時-ランダムな10文字（例: 20261121-2035-K7M2QX9TBA）
 *  3. setupEventForm を1回だけ実行する → フォームが作られ、取り込みのトリガーが付く
 *     実行ログに、団体に配るフォームのURLが出る
 *  - 団体には、フォームのURLと、その団体の登録コードを渡す（コードは他の団体に教えない）
 *
 * 注意: このスクリプトは、スプレッドシートに紐づいた Apps Script に入れる。
 *       フォームは、実行したアカウントのドライブに作られる。
 */

const FORM_EV_SHEET = "イベント";
const FORM_ORG_SHEET = "団体マスタ";
const FORM_LOG_SHEET = "登録申請ログ";
const FORM_ORG_HEADER_ROW = 2;          // 団体マスタの見出しの行（データは次の行から）
const FORM_ORG_COL_CODE = 8;            // 団体マスタ H列（登録コード）
const FORM_STATUS_PENDING = "確認待ち";
const FORM_TZ = "Asia/Tokyo";

// フォームの質問のタイトル（取り込みで、このタイトルで値を探す。変えるときは両方そろえる）
const Q = {
  code: "登録コード",
  title: "イベント名",
  date: "開催日",
  time: "開催時間（例：10:00-12:00）",
  place: "場所",
  cap: "定員（人）",
  deadline: "申込締切",
  detail: "詳細（内容・持ち物・注意事項など）",
  flyer: "チラシ画像のURL（任意）"
};

/** 団体マスタのH列に、登録コードを発行する（空の行だけ） */
function issueRegistrationCodes() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(FORM_ORG_SHEET);
  const last = sh.getLastRow();
  if (last <= FORM_ORG_HEADER_ROW) return;
  const n = last - FORM_ORG_HEADER_ROW;
  const ids = sh.getRange(FORM_ORG_HEADER_ROW + 1, 1, n, 1).getValues();
  const codes = sh.getRange(FORM_ORG_HEADER_ROW + 1, FORM_ORG_COL_CODE, n, 1).getValues();
  const used = {};
  codes.forEach(function (c) { if (String(c[0]).trim()) used[String(c[0]).trim()] = true; });
  // 先頭に、発行した日時（例: 20261121-2035-）を付けて、いつ頃登録したかわかるようにする
  const prefix = Utilities.formatDate(new Date(), FORM_TZ, "yyyyMMdd-HHmm") + "-";
  let made = 0;
  for (let i = 0; i < n; i++) {
    if (!String(ids[i][0]).trim() || String(codes[i][0]).trim()) continue;
    let code;
    do { code = prefix + randomCode_(10); } while (used[code]);
    used[code] = true;
    codes[i][0] = code;
    made++;
  }
  sh.getRange(FORM_ORG_HEADER_ROW + 1, FORM_ORG_COL_CODE, n, 1).setNumberFormat("@").setValues(codes);
  console.log("登録コードを " + made + " 件発行しました");
}

function randomCode_(len) {
  // 紛らわしい文字（0/O, 1/I/l など）は使わない
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < len; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

/** フォームを作って、送信時に取り込むトリガーを付ける（1回だけ実行） */
function setupEventForm() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty("EVENT_FORM_ID")) {
    console.log("すでに作成済みです。URL: " + FormApp.openById(props.getProperty("EVENT_FORM_ID")).getPublishedUrl());
    return;
  }

  const form = FormApp.create("イベント登録フォーム");
  form.setDescription(
    "登録団体の方が、イベントを登録するためのフォームです。\n" +
    "送信後、事務局（いせコンビニネット）が内容を確認してから公開します。公開までお待ちください。\n" +
    "登録コードは、事務局からお知らせしたものを入力してください。他の団体には教えないでください。");
  form.setCollectEmail(false);
  form.setLimitOneResponsePerUser(false);
  form.setConfirmationMessage("登録を受け付けました。事務局が確認してから公開します。");

  form.addTextItem().setTitle(Q.code).setRequired(true);
  form.addTextItem().setTitle(Q.title).setRequired(true);
  form.addDateItem().setTitle(Q.date).setRequired(true);
  form.addTextItem().setTitle(Q.time).setHelpText("例：10:00-12:00（決まっていなければ空欄でも構いません）");
  form.addTextItem().setTitle(Q.place).setRequired(true);

  const capItem = form.addTextItem().setTitle(Q.cap).setRequired(true)
    .setHelpText("1〜1000の数字で入力してください。参加人数の合計で数えます。");
  capItem.setValidation(FormApp.createTextValidation()
    .setHelpText("1〜1000の半角数字で入力してください")
    .requireNumberBetween(1, 1000).build());

  form.addDateItem().setTitle(Q.deadline).setRequired(true)
    .setHelpText("この日の終わりまで申し込めます。");
  form.addParagraphTextItem().setTitle(Q.detail);

  const flyerItem = form.addTextItem().setTitle(Q.flyer)
    .setHelpText("画像（JPEG/PNG）をGoogleドライブに置き、共有を「リンクを知っている全員」にして、そのリンクを貼ってください。PDFは使えません。");
  flyerItem.setValidation(FormApp.createTextValidation()
    .setHelpText("https:// で始まるURLを入力してください")
    .requireTextMatchesPattern("^https://.+").build());

  ScriptApp.newTrigger("onEventFormSubmit").forForm(form).onFormSubmit().create();
  props.setProperty("EVENT_FORM_ID", form.getId());

  console.log("フォームを作成しました");
  console.log("団体に配るURL: " + form.getPublishedUrl());
  console.log("フォームの編集用URL（事務局用）: " + form.getEditUrl());
}

/** フォーム送信時の取り込み（トリガーから呼ばれる） */
function onEventFormSubmit(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    console.error("ロックを取得できませんでした。送信は取り込まれていません");
    return;
  }
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const v = readResponse_(e.response);
    const code = String(v[Q.code] || "").trim();
    const title = String(v[Q.title] || "").trim();

    const org = findOrgByCode_(ss, code);
    if (!org) {
      log_(ss, "", "却下（登録コード不一致、または利用中でない）", "", title, "");
      return;
    }

    const date = parseDate_(v[Q.date]);
    const deadline = parseDate_(v[Q.deadline]);
    const cap = parseInt(String(v[Q.cap] || "").replace(/[^0-9]/g, ""), 10);
    if (!title || !date || !deadline || !(cap >= 1)) {
      log_(ss, org.id, "却下（入力内容に不備）", "", title, "必須項目か数字・日付を確認してください");
      return;
    }

    if (eventTooSoon_(date)) {
      log_(ss, org.id, "却下（開催日が近すぎる）", "", title, "開催日は、登録日の " + MIN_DAYS_BEFORE_EVENT + " 日以上あとにしてください");
      mailAdmin_("【イベント登録】開催日が近いため、取り込みませんでした: " + title,
        org.name + "（" + org.id + "）のフォーム送信は、開催日が、登録日から " + MIN_DAYS_BEFORE_EVENT + " 日以内のため、取り込んでいません。\n団体には、開催日の " + MIN_DAYS_BEFORE_EVENT + " 日以上前に、登録してもらうよう、ご連絡ください。");
      return;
    }
    const ev = ss.getSheetByName(FORM_EV_SHEET);
    const blk = postBlock_(ss, org.id, org.panel); // 契約の期限・お試しの件数・月の上限
    if (blk) {
      log_(ss, org.id, "却下（" + blockLabel_(blk.error) + "）", "", title, blk.limit ? "上限 " + blk.limit + "件" : "");
      mailAdmin_("【イベント登録】" + blockLabel_(blk.error) + "のため、取り込みませんでした: " + title,
        org.name + "（" + org.id + "）のフォーム送信は、「" + blockLabel_(blk.error) + "」のため、取り込んでいません。\n必要なら、団体管理シートで、契約や上限を直して、団体に、もう一度送ってもらってください。");
      return;
    }
    const evId = nextEventId_(ev);
    const row = firstEmptyRow_(ev);
    const flyer = String(v[Q.flyer] || "").trim();
    const ngHits = safetyCheck_(ss, org, [title, String(v[Q.detail] || ""), String(v[Q.place] || "")], flyer); // 自動チェック（NGワード・他団体の疑い。gas_safety.gs）
    const formStatus = (org.panel.trusted && !ngHits.length) ? "公開" : FORM_STATUS_PENDING;
    const today = new Date();

    // A〜L列（A:イベントID B:団体ID C:イベント名 D:開催日 E:開催時間 F:場所 G:定員 H:申込締切 I:チラシ画像URL J:詳細 K:公開ステータス L:登録日）
    ev.getRange(row, 5).setNumberFormat("@");
    ev.getRange(row, 1, 1, 12).setValues([[
      evId, org.id, title, date, String(v[Q.time] || "").trim(), String(v[Q.place] || "").trim(),
      cap, deadline, flyer, String(v[Q.detail] || "").trim(), formStatus, today
    ]]);
    ev.getRange(row, 4).setNumberFormat("yyyy-mm-dd");
    ev.getRange(row, 8).setNumberFormat("yyyy-mm-dd");
    ev.getRange(row, 12).setNumberFormat("yyyy-mm-dd");
    setCountFormulas_(ev, row);

    if (formStatus === "公開") {
      log_(ss, org.id, "受付（信頼団体のため、すぐ公開）", evId, title, "");
      mailAdmin_("【イベント登録】信頼団体のイベントを公開しました: " + title,
        org.name + "（" + org.id + "）が、イベント " + evId + " を登録し、確認なしで公開されました。\n問題があれば、イベントシートで、非公開か中止にしてください。\n\n" + ss.getUrl());
    } else {
      log_(ss, org.id, "受付（確認待ち）", evId, title, ngHits.length ? "自動チェック：" + ngHits.join("、") : "");
      notifyAdmin_(ss, org, evId, title);
      if (ngHits.length) mailAdmin_("【自動チェック】確認のときに、ご注意ください: " + title, "イベント " + evId + " が、自動チェックにかかりました。\nにかかった内容：" + ngHits.join("、") + "\n" + (org.panel.trusted ? "（信頼団体ですが、自動チェックのため、確認待ちにしました）\n" : "") + "\n" + ss.getUrl());
    }
  } catch (err) {
    console.error(err);
  } finally {
    lock.releaseLock();
  }
}

function readResponse_(response) {
  const out = {};
  response.getItemResponses().forEach(function (ir) {
    out[ir.getItem().getTitle()] = ir.getResponse();
  });
  return out;
}

function findOrgByCode_(ss, code) {
  if (!code) return null;
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  const last = sh.getLastRow();
  if (last <= FORM_ORG_HEADER_ROW) return null;
  const rows = sh.getRange(FORM_ORG_HEADER_ROW + 1, 1, last - FORM_ORG_HEADER_ROW, FORM_ORG_COL_CODE).getValues();
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const c = String(r[FORM_ORG_COL_CODE - 1]).trim();
    if (c && c === code && String(r[5]).trim() === "利用中") {
      const panel = orgPanel_(ss, String(r[0]).trim()); // 事務局の設定パネル
      if (!panel.active) return null;
      return { id: String(r[0]).trim(), name: String(r[1]).trim(), panel: panel };
    }
  }
  return null;
}

function parseDate_(s) {
  const m = String(s || "").match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!m) return null;
  return Utilities.parseDate(m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2), FORM_TZ, "yyyy-MM-dd");
}

function nextEventId_(ev) {
  const last = ev.getLastRow();
  let max = 0;
  if (last >= 2) {
    ev.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) {
      const m = String(r[0]).match(/^evt_(\d+)$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
  }
  return "evt_" + ("00" + (max + 1)).slice(-3);
}

function firstEmptyRow_(ev) {
  const last = ev.getLastRow();
  const a = last >= 1 ? ev.getRange(1, 1, last, 1).getValues() : [];
  let r = a.length;
  while (r > 0 && !String(a[r - 1][0]).trim()) r--;
  return r + 1;
}

/** M列（現在の申込数）・N列（残席）の数式を入れる */
function setCountFormulas_(ev, row) {
  ev.getRange(row, 13).setFormula('=SUMIFS(申込者!H:H,申込者!B:B,A' + row + ',申込者!K:K,"申込済")');
  ev.getRange(row, 14).setFormula("=G" + row + "-M" + row);
}

function log_(ss, orgId, result, evId, title, note) {
  let sh = ss.getSheetByName(FORM_LOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(FORM_LOG_SHEET);
    sh.appendRow(["日時", "団体ID", "結果", "イベントID", "イベント名", "備考"]);
  }
  sh.appendRow([Utilities.formatDate(new Date(), FORM_TZ, "yyyy-MM-dd HH:mm"), orgId, result, evId, title, note]);
}

function notifyAdmin_(ss, org, evId, title) {
  try {
    const to = OFFICE_MAIL || Session.getEffectiveUser().getEmail();
    if (!to) return;
    MailApp.sendEmail(to, "【イベント登録】確認待ち: " + title,
      org.name + "（" + org.id + "）から、イベントの登録がありました。\n\n" +
      "イベントID: " + evId + "\nイベント名: " + title + "\n\n" +
      "■ 処理するページ（このURLを開いて、内容を見て、「公開する」か「見送る」を押すだけです。事務局以外には、教えないでください）\n" + evAdmUrl_(evId) + staffHomeMailLine_() + "\n\n" +
      "（シートで処理するときは、イベントシートの「公開ステータス」を「公開」に変えると、申込の受付とLINE配信が始まります）\n" +
      ss.getUrl());
  } catch (err) {
    console.error("通知メールの送信に失敗: " + err);
  }
}

/**
 * 登録団体の登録申請フォーム（Googleフォーム）と、自動登録／確認待ちの振り分け
 *
 * 動き:
 *  1. 団体が、フォームに、団体の情報と、定款または会則・決算書のリンクを入力して送信する
 *  2. 「団体申請」シートに1行追加し、自動判定する
 *     - NPO法人・一般社団法人・一般財団法人・社会福祉法人で、法人番号が正しく、国税庁の法人番号公表サイト(Web-API)の名称・所在地と合う場合 → 自動で登録する
 *       （団体マスタに追加し、登録コードとイベント登録フォームのURLを、申請者にメールで送る）
 *     - それ以外、または確認できなかった場合 → 状態「要確認」にして、ICNにメールで知らせる
 *  3. ICNが、定款・会則と決算書を見て問題なければ、「団体申請」シートの「状態」を「承認」に変える
 *     → 自動で、団体マスタに追加して、登録コードを申請者にメールで送る
 *     見送る場合は「却下」にする（自動のメールは送らない。必要なら個別に連絡する）
 *
 * 前提:
 *  - gas_event_form.gs（イベント登録フォーム）と、同じプロジェクトに入れる（randomCode_ などを共有する）
 *  - 団体マスタの H2 が「登録コード」になっている
 *
 * 使い方（初回だけ）:
 *  1. setupOrgForm を1回だけ実行する → フォーム、「団体申請」シート、トリガーが作られる
 *     実行ログに、団体に配る申請フォームのURLが出る
 *  2. （任意）国税庁の「アプリケーションID」を取得したら、スクリプト プロパティ NTA_APP_ID に保存する
 *     → 法人（NPO法人・一般社団法人・社会福祉法人など）の自動登録が使えるようになる。未設定の間は、すべて「要確認」になる
 *     （https://www.houjin-bangou.nta.go.jp/webapi/ で、利用の届出をする）
 *
 * 注意: 法人番号公表サイトとの照合部分は、アプリケーションIDがないと、動作を確認できていない。
 *       最初は、必ず結果を見ながら運用する。
 */

const ORG_APP_SHEET = "団体申請";
const ORG_FORM_PROP = "ORG_FORM_ID";
const TERMS_URL = "https://isespst-lgtm.github.io/line-event-miniapp/terms.html"; // 公開後に有効になる
// 自動登録する地域（所在地の、市区町村の名前に含まれていれば対象。足したり減らしたりしてよい）
const ORG_AUTO_AREAS = ["伊勢市", "鳥羽市", "志摩市", "玉城町", "度会町", "南伊勢町", "大紀町", "明和町"];
// 法人番号の照会で、自動で登録してよい法人（団体の種類の先頭の言葉 → 国税庁の公表名称に入っているはずの言葉）。足したり減らしたりしてよい
const ORG_AUTO_KINDS = [
  { type: "特定非営利活動法人", marks: ["特定非営利活動法人"] },
  { type: "一般社団法人・一般財団法人", marks: ["一般社団法人", "一般財団法人"] },
  { type: "社会福祉法人", marks: ["社会福祉法人"] }
];
const ORG_TYPES = [
  "特定非営利活動法人（NPO法人）",
  "一般社団法人・一般財団法人",
  "社会福祉法人",
  "任意団体（自治会、サークル、ボランティア団体など）",
  "その他"
];

const OQ = {
  name: "団体名",
  type: "団体の種類",
  number: "法人番号（法人の方のみ・半角数字13桁）",
  address: "活動の拠点の所在地",
  activity: "主な活動内容",
  rep: "代表者のお名前",
  contact: "ご担当者のお名前",
  email: "ご担当者のメールアドレス",
  phone: "ご担当者の電話番号",
  rules: "定款または会則（Googleドライブの共有リンク、またはWebページのURL）",
  finance: "直近の決算書（Googleドライブの共有リンク、またはWebページのURL）",
  home: "団体のホームページ（またはFacebook・InstagramなどのSNS）のURL",
  agree1: "非営利であることの確認",
  agree2: "利用規約への同意"
};

// 団体申請シートの列（1始まり）
const OC = { at: 1, appId: 2, name: 3, type: 4, number: 5, address: 6, activity: 7, rep: 8, contact: 9, email: 10, phone: 11,
             rules: 12, finance: 13, auto: 14, reason: 15, status: 16, orgId: 17, done: 18, home: 19, memo: 20 };

/** フォームと、団体申請シート、トリガーを作る（1回だけ実行） */
function setupOrgForm() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(ORG_FORM_PROP)) {
    console.log("すでに作成済みです。URL: " + FormApp.openById(props.getProperty(ORG_FORM_PROP)).getPublishedUrl());
    return;
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const form = FormApp.create("登録団体 登録申請フォーム");
  form.setDescription(
    "地域イベント情報発信サービス「おいない」で、イベントを登録・発信したい団体の方の申請フォームです（運営：特定非営利活動法人いせコンビニネット）。\n" +
    "定款または会則、決算書をもとに、非営利の団体であることを確認します。NPO法人・一般社団法人・社会福祉法人などで、法人番号の情報と合う場合は、すぐに登録コードをメールでお送りします。それ以外の場合は、事務局が確認してから、メールでご連絡します。\n" +
    "書類は、Googleドライブに置いて、共有を「リンクを知っている全員」にしたうえで、リンクを貼ってください。\n" +
    ORG_FEE_NOTE + "\n" +
    "利用規約：" + TERMS_URL);
  form.setCollectEmail(false);
  form.setLimitOneResponsePerUser(false);
  form.setConfirmationMessage("申請を受け付けました。メールをご確認ください（迷惑メールフォルダに入る場合があります）。");

  form.addTextItem().setTitle(OQ.name).setRequired(true);
  form.addMultipleChoiceItem().setTitle(OQ.type).setChoiceValues(ORG_TYPES).setRequired(true);
  form.addTextItem().setTitle(OQ.number).setHelpText("NPO法人など、法人の方は入力してください。任意団体の方は空欄で構いません。")
    .setValidation(FormApp.createTextValidation().setHelpText("半角数字13桁で入力してください").requireTextMatchesPattern("^[0-9]{13}$").build());
  form.addTextItem().setTitle(OQ.address).setRequired(true).setHelpText("例：三重県○○市○○町1-2-3");
  form.addParagraphTextItem().setTitle(OQ.activity).setRequired(true);
  form.addTextItem().setTitle(OQ.rep).setRequired(true);
  form.addTextItem().setTitle(OQ.contact).setRequired(true);
  form.addTextItem().setTitle(OQ.email).setRequired(true).setHelpText("登録コードなどを、このアドレスにお送りします。")
    .setValidation(FormApp.createTextValidation().setHelpText("メールアドレスの形式で入力してください").requireTextIsEmail().build());
  form.addTextItem().setTitle(OQ.phone).setRequired(true);
  form.addTextItem().setTitle(OQ.rules).setHelpText("NPO法人・一般社団法人・社会福祉法人などで、法人番号を入力した方は、空欄でも構いません。")
    .setValidation(FormApp.createTextValidation().setHelpText("https:// で始まるURLを入力してください").requireTextMatchesPattern("^https://.+").build());
  form.addTextItem().setTitle(OQ.finance).setHelpText("NPO法人・一般社団法人・社会福祉法人などで、法人番号を入力した方は、空欄でも構いません。")
    .setValidation(FormApp.createTextValidation().setHelpText("https:// で始まるURLを入力してください").requireTextMatchesPattern("^https://.+").build());
  addOrgHomeQuestion_(form);
  form.addCheckboxItem().setTitle(OQ.agree1)
    .setChoiceValues(["収益を構成員に分配せず、政治・宗教の勧誘を主たる目的とする団体ではありません"]).setRequired(true);
  form.addCheckboxItem().setTitle(OQ.agree2)
    .setChoiceValues(["利用規約（" + TERMS_URL + "）に同意します"]).setRequired(true);

  ScriptApp.newTrigger("onOrgFormSubmit").forForm(form).onFormSubmit().create();
  ScriptApp.newTrigger("onOrgSheetEdit").forSpreadsheet(ss).onEdit().create();
  props.setProperty(ORG_FORM_PROP, form.getId());

  let sh = ss.getSheetByName(ORG_APP_SHEET);
  if (!sh) {
    sh = ss.insertSheet(ORG_APP_SHEET);
    sh.appendRow(["受付日時", "申請ID", "団体名", "団体の種類", "法人番号", "所在地", "活動内容", "代表者", "担当者", "メール", "電話",
                  "定款・会則", "決算書", "自動判定", "判定の理由", "状態", "団体ID", "処理日時", "ホームページ"]);
    sh.getRange(2, OC.status, 998, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(["自動承認", "要確認", "承認", "却下"], true).build());
  }
  console.log("フォームを作成しました");
  console.log("団体に配る申請フォームのURL: " + form.getPublishedUrl());
  console.log("フォームの編集用URL（事務局用）: " + form.getEditUrl());
}

/** 申請フォームの説明と、登録完了メールに載せる、登録料のご案内 */
const ORG_FEE_NOTE = "【登録料について】はじめての登録には、登録料（500円・税込・初回のみ）がかかります。お支払い方法は、登録後に、事務局からご案内します。";

/**
 * すでに作ってある申請フォームの説明に、登録料のご案内を足す（1回だけ実行）。すでにあれば、足さない
 */
function addFeeNoteToExistingForm() {
  const id = PropertiesService.getScriptProperties().getProperty(ORG_FORM_PROP);
  if (!id) { console.log("申請フォームが、まだ作られていません（setupOrgForm を実行してください）"); return; }
  const form = FormApp.openById(id);
  const d = form.getDescription() || "";
  if (d.indexOf("【登録料について】") >= 0) { console.log("すでに、足されています。"); return; }
  const k = d.lastIndexOf("利用規約：");
  form.setDescription(k >= 0 ? d.slice(0, k) + ORG_FEE_NOTE + "\n" + d.slice(k) : d + "\n" + ORG_FEE_NOTE);
  console.log("説明に、登録料のご案内を足しました。");
}

/** 「団体のホームページ」の質問（任意）を、フォームに足す。すでにあれば、足さない */
function addOrgHomeQuestion_(form) {
  const has = form.getItems().some(function (it) { return it.getTitle() === OQ.home; });
  if (has) return false;
  const item = form.addTextItem().setTitle(OQ.home)
    .setHelpText("任意。イベントを見て参加を考えている方が、団体のことを知るために、イベントのページとLINEに、リンクを載せます（イベントごとに、変えられます）。")
    .setValidation(FormApp.createTextValidation().setHelpText("https:// で始まるURLを入力してください").requireTextMatchesPattern("^https://\\S+$").build());
  return item;
}

/**
 * すでに作ってある申請フォームに、「団体のホームページ」の質問を足す（1回だけ実行）。
 * 質問は、フォームの、いちばん下に付きます。同意のチェックの前に動かしたいときは、フォームの編集画面で、ドラッグしてください。
 */
function addHomeQuestionToExistingForm() {
  const id = PropertiesService.getScriptProperties().getProperty(ORG_FORM_PROP);
  if (!id) { console.log("申請フォームが、まだ作られていません（setupOrgForm を実行してください）"); return; }
  const form = FormApp.openById(id);
  console.log(addOrgHomeQuestion_(form) ? "質問を足しました。" : "すでに、足されています。");
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ORG_APP_SHEET);
  if (sh) { if (sh.getMaxColumns() < OC.home) sh.insertColumnsAfter(sh.getMaxColumns(), OC.home - sh.getMaxColumns()); sh.getRange(1, OC.home).setValue("ホームページ"); }
}

/** 申請フォームの送信時（トリガーから呼ばれる） */
function onOrgFormSubmit(e) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { console.error("ロックを取得できませんでした。申請は取り込まれていません"); return; }
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const v = readResponse_(e.response);
    const sh = ss.getSheetByName(ORG_APP_SHEET);
    const now = new Date();
    const row = sh.getLastRow() + 1;
    const appId = "app_" + ("00" + (row - 1)).slice(-3);
    const s = function (k) { return String(v[k] || "").trim(); };

    const email = normMail_(s(OQ.email));
    const verdict = judgeOrg_(ss, v);
    sh.getRange(row, 1, 1, 18).setValues([[
      now, appId, s(OQ.name), s(OQ.type), s(OQ.number), s(OQ.address), s(OQ.activity), s(OQ.rep), s(OQ.contact), email, s(OQ.phone),
      s(OQ.rules), s(OQ.finance), verdict.auto ? "自動OK" : "要確認", verdict.reason, verdict.auto ? "自動承認" : "要確認", "", ""
    ]]);
    sh.getRange(row, OC.at).setNumberFormat("yyyy-mm-dd hh:mm");
    if (s(OQ.home)) {
      if (sh.getMaxColumns() < OC.home) sh.insertColumnsAfter(sh.getMaxColumns(), OC.home - sh.getMaxColumns());
      sh.getRange(row, OC.home).setValue(s(OQ.home));
    }

    if (verdict.auto) {
      const reg = registerOrg_(ss, { name: s(OQ.name), contact: s(OQ.contact), email: email, home: homeClean_(s(OQ.home)) });
      sh.getRange(row, OC.orgId).setValue(reg.orgId);
      sh.getRange(row, OC.done).setValue(Utilities.formatDate(new Date(), FORM_TZ, "yyyy-MM-dd HH:mm"));
      mailRegistered_(ss, s(OQ.name), s(OQ.contact), email, reg);
      if (mailLooksWrong_(email)) mailAdmin_("【団体登録】メールアドレスを確認してください: " + s(OQ.name), "「" + s(OQ.name) + "」が申請したメールアドレス「" + email + "」は、半角の英数字だけの形ではないため、登録コードのメールが届いていない可能性があります。申請者に、別の方法で、ご連絡ください。");
      mailAdmin_("【団体登録】自動で登録しました: " + s(OQ.name),
        s(OQ.name) + "（" + reg.orgId + "）を、自動で登録しました。\n理由：" + verdict.reason + "\n\n" + ss.getUrl());
    } else {
      mailAdmin_("【団体登録】確認をお願いします: " + s(OQ.name),
        s(OQ.name) + " から、登録の申請がありました。\n自動で登録できなかった理由：" + verdict.reason + "\n\n" +
        "定款・会則: " + (s(OQ.rules) || "なし") + "\n決算書: " + (s(OQ.finance) || "なし") + "\n\n" +
        "■ 処理するページ（このURLを開いて、内容を見て、「承認して登録する」か「見送る」を押すだけです。事務局以外には、教えないでください）\n" + orgAdmUrl_(appId) + staffHomeMailLine_() + "\n\n" +
        "（シートで処理するときは、「団体申請」シートの「状態」を「承認」にしてください。登録コードが、自動でメールで送られます）\n" + ss.getUrl());
      sendMail_(email, "【おいない】登録申請を受け付けました",
        s(OQ.contact) + " 様\n\n「" + s(OQ.name) + "」の登録申請を受け付けました。\n事務局で、内容を確認します。確認が済みましたら、あらためてメールでご連絡します。\n" +
        "（確認には、数日かかる場合があります）\n\n特定非営利活動法人いせコンビニネット");
    }
  } catch (err) {
    console.error(err);
  } finally {
    lock.releaseLock();
  }
}

/** 団体申請シートの「状態」が「承認」に変えられたとき（トリガーから呼ばれる） */
function onOrgSheetEdit(e) {
  try {
    if (!e || !e.range) return;
    const sh = e.range.getSheet();
    if (sh.getName() !== ORG_APP_SHEET) return;
    if (e.range.getColumn() > OC.status || e.range.getLastColumn() < OC.status) return;
    const lock = LockService.getScriptLock();
    if (!lock.tryLock(30000)) return;
    try {
      const ss = e.source;
      for (let r = e.range.getRow(); r <= e.range.getLastRow(); r++) {
        if (r < 2) continue;
        const row = sh.getRange(r, 1, 1, 18).getValues()[0];
        if (String(row[OC.status - 1]).trim() !== "承認" || String(row[OC.orgId - 1]).trim()) continue; // 登録済みは何もしない
        const name = String(row[OC.name - 1]).trim();
        const contact = String(row[OC.contact - 1]).trim();
        const email = normMail_(row[OC.email - 1]);
        if (!name || !email) continue;
        if (email !== String(row[OC.email - 1]).trim()) sh.getRange(r, OC.email).setValue(email); // 整えた形に直す
        const reg = registerOrg_(ss, { name: name, contact: contact, email: email, home: homeClean_(sh.getRange(r, OC.home).getValue()) });
        sh.getRange(r, OC.orgId).setValue(reg.orgId);
        sh.getRange(r, OC.done).setValue(Utilities.formatDate(new Date(), FORM_TZ, "yyyy-MM-dd HH:mm"));
        mailRegistered_(ss, name, contact, email, reg);
        if (mailLooksWrong_(email)) {
          mailAdmin_("【団体登録】メールアドレスを確認してください: " + name, "「" + name + "」の、メールアドレス「" + email + "」は、半角の英数字だけの形ではないため、登録コードのメールが届いていない可能性があります。\n団体マスタの、メールアドレスを直して、登録コードを、別の方法でお伝えください。");
        }
      }
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    console.error(err);
  }
}

/** 自動で登録してよいか判定する（NPO法人・一般社団法人・一般財団法人・社会福祉法人で、法人番号の公開情報と合うときだけ true） */
function judgeOrg_(ss, v) {
  const type = String(v[OQ.type] || "");
  const name = String(v[OQ.name] || "").trim();
  const email = String(v[OQ.email] || "").trim().toLowerCase();
  const number = String(v[OQ.number] || "").normalize("NFKC").replace(/\D/g, "");

  const kind = ORG_AUTO_KINDS.filter(function (k) { return type.indexOf(k.type) === 0; })[0]; // 自動登録の対象の法人（NPO法人・一般社団法人・社会福祉法人など）
  if (!kind) {
    return { auto: false, reason: "団体の種類が「" + type + "」のため、書類による確認が必要です" };
  }
  if (!/^\d{13}$/.test(number)) return { auto: false, reason: "法人番号が入力されていません（13桁）" };
  if (!houjinCheckDigitOk_(number)) return { auto: false, reason: "法人番号 " + number + " が正しくありません（チェックデジットの不一致）" };

  // 同じ法人番号や、同じメールアドレスの登録が、すでにあるときは、自動で登録しない
  const app = ss.getSheetByName(ORG_APP_SHEET);
  if (app && app.getLastRow() >= 2) {
    const rows = app.getRange(2, 1, app.getLastRow() - 1, OC.status).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][OC.number - 1]).normalize("NFKC").replace(/\D/g, "") === number &&
          (String(rows[i][OC.status - 1]) === "自動承認" || String(rows[i][OC.status - 1]) === "承認")) {
        return { auto: false, reason: "同じ法人番号で、すでに登録されています" };
      }
    }
  }
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  if (org && org.getLastRow() > FORM_ORG_HEADER_ROW) {
    const mails = org.getRange(FORM_ORG_HEADER_ROW + 1, 4, org.getLastRow() - FORM_ORG_HEADER_ROW, 1).getValues();
    for (let i = 0; i < mails.length; i++) {
      if (String(mails[i][0]).trim().toLowerCase() === email) return { auto: false, reason: "同じメールアドレスの団体が、すでに登録されています" };
    }
  }

  const appId = PropertiesService.getScriptProperties().getProperty("NTA_APP_ID");
  if (!appId) return { auto: false, reason: "法人番号の自動照合が未設定です（NTA_APP_ID）。法人番号公表サイトで確認してください" };

  const res = lookupHoujin_(appId, number);
  if (!res.ok) return { auto: false, reason: res.reason };

  if (res.closed) return { auto: false, reason: "法人番号公表サイトで、閉鎖等の情報があります" };
  if (!kind.marks.some(function (m) { return res.name.indexOf(m) >= 0; })) {
    return { auto: false, reason: "公表サイトの名称「" + res.name + "」が、選ばれた団体の種類（" + kind.type + "）と合いません" };
  }
  if (coreName_(res.name) !== coreName_(name)) {
    return { auto: false, reason: "団体名が、公表サイトの名称「" + res.name + "」と合いません" };
  }
  const place = res.pref + res.city;
  if (!ORG_AUTO_AREAS.some(function (a) { return place.indexOf(a) >= 0; })) {
    return { auto: false, reason: "公表サイトの所在地「" + place + "」が、自動で登録する地域の外です" };
  }
  return { auto: true, reason: "法人番号 " + number + "：名称「" + res.name + "」・所在地「" + place + "」が公表サイトと一致" };
}

/** 法人番号公表サイトのWeb-API（法人番号を指定して取得）。XML形式で受け取り、名称・所在地・閉鎖の有無を返す */
function lookupHoujin_(appId, number) {
  try {
    const url = "https://api.houjin-bangou.nta.go.jp/4/num?id=" + encodeURIComponent(appId) +
      "&number=" + number + "&type=12&history=0";
    const r = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return { ok: false, reason: "法人番号公表サイトの照会に失敗しました（" + r.getResponseCode() + "）" };
    const root = XmlService.parse(r.getContentText()).getRootElement();
    const corps = root.getChildren("corporation");
    if (corps.length === 0) return { ok: false, reason: "法人番号 " + number + " が、公表サイトで見つかりません" };
    const c = corps[0];
    const t = function (n) { const el = c.getChild(n); return el ? el.getText().trim() : ""; };
    return { ok: true, name: t("name"), pref: t("prefectureName"), city: t("cityName"), closed: !!t("closeDate") };
  } catch (err) {
    console.error(err);
    return { ok: false, reason: "法人番号公表サイトの照会でエラーが出ました" };
  }
}

/** 法人番号（13桁）のチェックデジットを確認する */
function houjinCheckDigitOk_(n) {
  const d = String(n).split("").map(Number);
  if (d.length !== 13) return false;
  let sum = 0;
  for (let k = 1; k <= 12; k++) sum += d[13 - k] * (k % 2 === 1 ? 1 : 2);
  return d[0] === 9 - (sum % 9);
}

/** 団体名から、法人の種類の表記を取り除いて比べる */
function coreName_(s) {
  return String(s || "").normalize("NFKC").replace(/\s/g, "")
    .replace(/認定特定非営利活動法人|特定非営利活動法人|NPO法人|ＮＰＯ法人|[（(]特非[）)]|特非|一般社団法人|一般財団法人|公益社団法人|公益財団法人|社会福祉法人/gi, "").toLowerCase();
}

/** 団体マスタに追加して、団体IDと登録コードを返す */
function registerOrg_(ss, o) {
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  const last = sh.getLastRow();
  let max = 0;
  const used = {};
  if (last > FORM_ORG_HEADER_ROW) {
    sh.getRange(FORM_ORG_HEADER_ROW + 1, 1, last - FORM_ORG_HEADER_ROW, FORM_ORG_COL_CODE).getValues().forEach(function (r) {
      const m = String(r[0]).match(/^org_(\d+)$/);
      if (m) max = Math.max(max, parseInt(m[1], 10));
      if (String(r[FORM_ORG_COL_CODE - 1]).trim()) used[String(r[FORM_ORG_COL_CODE - 1]).trim()] = true;
    });
  }
  const orgId = "org_" + ("00" + (max + 1)).slice(-3);
  const prefix = Utilities.formatDate(new Date(), FORM_TZ, "yyyyMMdd-HHmm") + "-";
  let code;
  do { code = prefix + randomCode_(10); } while (used[code]);

  const row = Math.max(last, FORM_ORG_HEADER_ROW) + 1;
  sh.getRange(row, FORM_ORG_COL_CODE).setNumberFormat("@");
  sh.getRange(row, 1, 1, FORM_ORG_COL_CODE).setValues([[
    orgId, o.name, o.contact, o.email, "", "利用中", Utilities.formatDate(new Date(), FORM_TZ, "yyyy-MM-dd"), code
  ]]);
  if (o.home) sh.getRange(row, orgCol_(sh, ORG_HOME_COL, true)).setValue(o.home);
  return { orgId: orgId, code: code };
}

/** ホームページのURL。https:// で始まる、空白のないものだけ（それ以外は ""） */
function homeClean_(v) {
  const u = String(v || "").trim();
  return /^https:\/\/\S+$/.test(u) && u.length <= 500 ? u : "";
}

function mailRegistered_(ss, orgName, contact, email, reg) {
  sendMail_(email, "【おいない】登録団体として登録しました",
    contact + " 様\n\n「" + orgName + "」を、登録団体として登録しました。ようこそ「おいない」へ！\n\n" +
    "■ 団体ホーム（イベントの登録・申込者の確認は、ここから行います）\n" + ORG_HOME_URL + "\n\n" +
    "■ 登録コード（団体ホームを開くときに入力します。他の団体や第三者には、教えないでください）\n" + reg.code + "\n\n" +
    "団体ホームを開いて、登録コードを入力すると、イベントを登録できます。\n\n" +
    "■ 最初に、この2つを設定してください（団体ホームの右上の「設定」から、1〜2分で終わります）\n" +
    "  ・活動分野（分野でイベントを探している人に、届きやすくなります。選ばないと、「その他」の扱いになります）\n" +
    "  ・団体のホームページ（またはSNS）のURL（イベントのページとLINEに、リンクが載ります。任意です）\n" +
    "  団体ホームの上に、「はじめの設定」として、まだのものが表示されます。両方そろうと、表示は消えます。\n\n" +
    "登録されたイベントは、事務局が内容を確認してから、公開します。\n" +
    "※はじめての登録には、登録料（500円・税込・初回のみ）がかかります。お支払い方法は、事務局から、別にご案内します。\n" +
    "このメールは、削除せずに、保存してください。\n\n" +
    "特定非営利活動法人いせコンビニネット　おいない事務局\n" + MAIL_REPLY_TO);
}

// メールの送信者の表示名と、返信先（送信元のアドレスは、スクリプトを実行するGoogleアカウントのまま）
const MAIL_SENDER_NAME = "いせコンビニネット おいない事務局";
const MAIL_REPLY_TO = "oinai@e-ise.net";
// 事務局への通知メール（団体登録・イベント登録の確認待ちなど）の送り先。空欄にすると、スクリプトを実行するGoogleアカウントに送る
const OFFICE_MAIL = "oinai@e-ise.net";

/** メールアドレスを整える（全角の「＠」「．」、ハイフンに似た記号を、半角に直す。前後の空白を除く） */
function normMail_(m) {
  return String(m || "").trim().replace(/[＠]/g, "@").replace(/[．。]/g, ".").replace(/[\u2010-\u2015\u2212\u30fc\uff0d]/g, "-").replace(/\s+/g, "");
}

/** 半角英数字などだけでできていないアドレス（届かない可能性が高い）か */
function mailLooksWrong_(m) {
  return !/^[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)+$/.test(m);
}

function sendMail_(to, subject, body) {
  try {
    MailApp.sendEmail(to, subject, body, { name: MAIL_SENDER_NAME, replyTo: MAIL_REPLY_TO });
  } catch (err) { console.error("メール送信に失敗: " + err); }
}

function mailAdmin_(subject, body) {
  const to = OFFICE_MAIL || Session.getEffectiveUser().getEmail();
  if (to) sendMail_(to, subject, body);
}


// ---------------------------------------------------------------- 事務局の処理ページ（orgadmin.html）
// 団体の登録申請が「要確認」のとき、事務局へのメールに、その申請だけを開く専用のURLを付ける。
// 合言葉（トークン）は、申請IDと、スクリプト プロパティ SVC_ADMIN_KEY から作る（サービス申込の処理ページと、同じキー）。
// キーを消すと、これまでのURLは、すべて使えなくなる。個人情報が見えるので、URLは、他の人に教えない。
const ORG_ADMIN_PAGE_URL = "https://isespst-lgtm.github.io/line-event-miniapp/orgadmin.html";

function orgAdmToken_(id) {
  const sig = Utilities.computeHmacSha256Signature("orgadm|" + id, svcAdmKey_());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, "").slice(0, 32);
}
function orgAdmUrl_(id) { return ORG_ADMIN_PAGE_URL + "?id=" + encodeURIComponent(id) + "&t=" + orgAdmToken_(id); }

/** 合言葉を確かめる。問題があれば { err }、よければ { ss, sh, rowNo, id } */
function orgAdmAuth_(p) {
  const cache = CacheService.getScriptCache();
  const fails = parseInt(cache.get("svcadm_fail") || "0", 10);
  if (fails >= 20) return { err: "busy" };
  const id = String(p.id || "").trim(), t = String(p.t || "").trim();
  if (!/^app_\d+$/.test(id) || !t || t !== orgAdmToken_(id)) {
    cache.put("svcadm_fail", String(fails + 1), 600);
    return { err: "unauthorized" };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(ORG_APP_SHEET);
  if (!sh || sh.getLastRow() < 2) return { err: "not_found" };
  const ids = sh.getRange(2, OC.appId, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]).trim() === id) return { ss: ss, sh: sh, rowNo: i + 2, id: id };
  return { err: "not_found" };
}

function orgAdmEnsureMemoCol_(sh) {
  if (sh.getMaxColumns() < OC.memo) sh.insertColumnsAfter(sh.getMaxColumns(), OC.memo - sh.getMaxColumns());
  if (String(sh.getRange(1, OC.memo).getValue()).trim() !== "事務局のメモ") sh.getRange(1, OC.memo).setValue("事務局のメモ");
}

function orgAdmWebUrl_(v) {
  const u = String(v || "").trim();
  return /^https?:\/\/\S+$/.test(u) ? u : "";
}

/** 処理ページに出す、申請の内容 */
function orgAdmData_(ss, sh, rowNo) {
  orgAdmEnsureMemoCol_(sh);
  const r = sh.getRange(rowNo, 1, 1, OC.memo).getValues()[0];
  const g = function (k) { return r[OC[k] - 1]; };
  const at = g("at") instanceof Date ? Utilities.formatDate(g("at"), FORM_TZ, "yyyy-MM-dd HH:mm") : String(g("at"));
  const done = g("done") instanceof Date ? Utilities.formatDate(g("done"), FORM_TZ, "yyyy-MM-dd HH:mm") : String(g("done") || "");
  const name = String(g("name")).trim(), email = String(g("email")).trim();
  // すでに登録されている、同じ名前・同じメールの団体（二重の登録を防ぐための、お知らせ）
  const dupes = [];
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  if (org && org.getLastRow() > FORM_ORG_HEADER_ROW) {
    rv_(org, FORM_ORG_HEADER_ROW + 1, 1, org.getLastRow() - FORM_ORG_HEADER_ROW, 4).forEach(function (o) {
      const id = String(o[0]).trim();
      if (!id) return;
      const sameName = name && coreName_(o[1]) === coreName_(name);
      const sameMail = email && String(o[3]).trim().toLowerCase() === email.toLowerCase();
      if (sameName || sameMail) dupes.push({ id: id, name: String(o[1]), why: (sameName ? "団体名が同じ" : "") + (sameName && sameMail ? "・" : "") + (sameMail ? "メールが同じ" : "") });
    });
  }
  return {
    id: String(g("appId")), at: at, name: name, type: String(g("type")), number: String(g("number")), address: String(g("address")),
    activity: String(g("activity")), rep: String(g("rep")), contact: String(g("contact")), email: email, phone: String(g("phone")),
    rules: orgAdmWebUrl_(g("rules")), rulesText: String(g("rules")), finance: orgAdmWebUrl_(g("finance")), financeText: String(g("finance")),
    home: String(g("home") || ""), auto: String(g("auto")), reason: String(g("reason")), status: String(g("status")),
    orgId: String(g("orgId") || "").trim(), done: done, memo: String(g("memo") || ""),
    mailWrong: mailLooksWrong_(normMail_(email)), dupes: dupes
  };
}

function orgAdmGet_(p) {
  const au = orgAdmAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  return out_({ ok: true, data: orgAdmData_(au.ss, au.sh, au.rowNo) });
}

/**
 * 処理する。decision: approve（承認して登録する）／reject（見送る）／hold（要確認のまま、メモだけ残す）
 * 承認：団体マスタに追加し、登録コードを、申請者にメールで送る（mail=1 のとき）。
 * 見送り：状態を「却下」にする。mail=1 のときは、書いた理由を、申請者にメールで送る。
 */
function orgAdmProcess_(p) {
  const au = orgAdmAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return out_({ ok: false, error: "busy", msg: "ほかの処理が動いています。少し待って、もう一度、押してください。" });
  try {
    const ss = au.ss, sh = au.sh, rowNo = au.rowNo;
    orgAdmEnsureMemoCol_(sh);
    const decision = String(p.decision || "");
    const memo = String(p.memo || "").trim().slice(0, 300);
    const now = Utilities.formatDate(new Date(), FORM_TZ, "yyyy-MM-dd HH:mm");
    const cur = sh.getRange(rowNo, 1, 1, OC.memo).getValues()[0];
    const curOrgId = String(cur[OC.orgId - 1] || "").trim();
    const mail = String(p.mail) === "1";
    const mailRe = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
    const bad = function (m) { return out_({ ok: false, error: "invalid", msg: m }); };

    if (decision === "hold") {
      sh.getRange(rowNo, OC.memo).setValue(memo);
      return out_({ ok: true, msg: "メモを保存しました。状態は、「" + String(cur[OC.status - 1]) + "」のままです。" });
    }
    if (curOrgId) return out_({ ok: false, error: "done", msg: "この申請は、すでに登録されています（団体ID：" + curOrgId + "）。やり直しはできません。" });

    if (decision === "reject") {
      const reason = String(p.reason || "").trim().slice(0, 500);
      if (mail && !reason) return bad("申請者にメールで知らせるときは、見送る理由を、書いてください（メールを送らないときは、「メールを送る」のチェックを外してください）。");
      const email = normMail_(cur[OC.email - 1]);
      sh.getRange(rowNo, OC.status).setValue("却下");
      sh.getRange(rowNo, OC.done).setValue(now);
      sh.getRange(rowNo, OC.memo).setValue(memo || (reason ? "見送りの理由：" + reason : ""));
      let ms = "申請者には、メールを送っていません。";
      if (mail && mailRe.test(email)) {
        sendMail_(email, "【おいない】登録申請について",
          String(cur[OC.contact - 1]).trim() + " 様\n\n「" + String(cur[OC.name - 1]).trim() + "」の、登録のお申し込みを、ありがとうございます。\n" +
          "事務局で確認しましたが、今回は、登録を見送らせていただくことになりました。\n\n■ 理由\n" + reason + "\n\n" +
          "ご不明な点や、内容を直して、もう一度、お申し込みいただく場合は、このメールに返信してください。\n\n特定非営利活動法人いせコンビニネット　おいない事務局\n" + MAIL_REPLY_TO);
        ms = "申請者に、見送りのメールを送りました。";
      } else if (mail) ms = "メールアドレスが正しくないため、メールは送れていません。別の方法で、ご連絡ください。";
      return out_({ ok: true, msg: "見送りにしました（状態：却下）。\n" + ms });
    }

    if (decision !== "approve") return bad("処理の種類が、正しくありません。");

    // 承認：画面で直した、団体名・担当者・メール・ホームページを、反映して登録する
    const name = String(p.name || "").trim(), contact = String(p.contact || "").trim();
    const email = normMail_(p.email);
    const home = String(p.home || "").trim();
    if (!name || name.length > 100) return bad("団体名を、入れてください（100文字まで）。");
    if (!contact || contact.length > 50) return bad("担当者名を、入れてください（50文字まで）。");
    if (!mailRe.test(email) || email.length > 100) return bad("メールアドレスが、正しくありません。");
    if (home && !homeClean_(home)) return bad("ホームページは、https:// で始まるURLを入れるか、空欄にしてください。");
    sh.getRange(rowNo, OC.name).setValue(name);
    sh.getRange(rowNo, OC.contact).setValue(contact);
    sh.getRange(rowNo, OC.email).setValue(email);
    if (home) sh.getRange(rowNo, OC.home).setValue(home);
    const reg = registerOrg_(ss, { name: name, contact: contact, email: email, home: homeClean_(home) });
    sh.getRange(rowNo, OC.status).setValue("承認");
    sh.getRange(rowNo, OC.orgId).setValue(reg.orgId);
    sh.getRange(rowNo, OC.done).setValue(now);
    sh.getRange(rowNo, OC.memo).setValue(memo);
    let ms = "登録コードの、メールは、送っていません（団体マスタのH列に、登録コードがあります）。";
    if (mail) {
      mailRegistered_(ss, name, contact, email, reg);
      ms = "申請者に、登録コードのメールを送りました。";
      if (mailLooksWrong_(email)) ms += "\n※メールアドレスが、半角の英数字だけの形ではないため、届いていない可能性があります。別の方法で、ご連絡ください。";
    }
    return out_({ ok: true, msg: "登録しました。\n団体：" + reg.orgId + " " + name + "\n" + ms + "\n\n次に：登録料（初回500円）を、団体に案内します。入金を確認したら、「サービス申込」の処理ページで、登録料の入金を「入金済」にします。" });
  } catch (err) {
    console.error(err);
    return out_({ ok: false, error: "error", msg: "処理できませんでした：" + err });
  } finally {
    lock.releaseLock();
  }
}

/** メニュー：選んだ団体申請の、事務局の処理ページのURLを、表示する */
function orgShowAdminUrl() {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), ui = SpreadsheetApp.getUi();
  const sh = ss.getActiveSheet();
  if (sh.getName() !== ORG_APP_SHEET) { ui.alert("「" + ORG_APP_SHEET + "」シートの、申請の行を選んでから、もう一度、実行してください。"); return; }
  const id = String(sh.getRange(sh.getActiveRange().getRow(), OC.appId).getValue()).trim();
  if (!/^app_\d+$/.test(id)) { ui.alert("申請の行（2行目以降）を選んでください。"); return; }
  ui.alert("この申請（" + id + "）の、処理ページのURLです。\n（個人情報が見えるページです。事務局以外には、教えないでください）\n\n" + orgAdmUrl_(id));
}

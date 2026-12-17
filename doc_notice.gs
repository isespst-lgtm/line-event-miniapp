/**
 * おいない事務局からのお知らせ（住民向け・団体向け）
 *
 * 事務局が、スプレッドシートの「お知らせ」シートに書いて、送ります。
 *
 * ■ 「お知らせ」シートの項目（setupNoticeSheet で、シートが作られます）
 *   A ID            自動（編集しない）
 *   B タイトル       40文字まで
 *   C 本文          300文字まで（LINEのカードには、先頭の約140文字が出ます。全文は、ミニアプリの「お知らせ」ページに出ます）
 *   D 画像のURL      任意。JPEGまたはPNG（Googleドライブの共有リンクも使えます）
 *   E〜H ボタン      任意。ボタン名（20文字まで）とURL（https://）。2つまで
 *   I 対象          住民向け／団体向け／両方
 *   J 送り方         まとめ配信に載せる／今すぐ配信／掲示のみ
 *                     まとめ配信に載せる … 次の火曜・金曜のまとめ配信の、いちばん前に、カードを足す（追加の通数なし）
 *                     今すぐ配信         … 緊急用。メニューから、確認のうえ、すぐ、全員に送る（通数がかかる）
 *                     掲示のみ           … LINEには送らず、ミニアプリの「お知らせ」ページ（団体向けは団体ホーム）にだけ載せる
 *   K 掲示の終了日    任意。この日を過ぎると、掲示から消える。空欄は、ずっと載る
 *   L 状態          下書き／配信OK／配信済み／取り下げ
 *                     「配信OK」にしたものだけが、送られる・掲示される。下書きと取り下げは、どこにも出ない
 *   M〜O 自動        LINE配信日時、LINE通数、団体メール送信日時
 *   P メモ          事務局の記録用
 *   Q 配信予定日時    任意。「2026-12-01 09:00」のように入れる（日付だけでも可＝その日の0:00）。
 *                     空欄 … いつもどおり（すぐ）
 *                     まとめ配信に載せる … この日時が来るまで、まとめ配信に載せない
 *                     掲示のみ           … この日時から、掲示に出る
 *                     今すぐ配信         … この日時に、自動で配信される（10分おきに確認。setupNoticeTrigger を1回実行しておく）
 *                                          空欄のときは、これまでどおり、メニューから手動で送る
 *
 * ■ メニュー「おいない事務局」（スプレッドシートを開くと、上に出る。お知らせの行を選んでから使う）
 *   ・新しいお知らせを、入力する（ポップアップ）… 入力画面が開き、タイトル・本文・画像・ボタン・対象・送り方・配信予定日時などを入れて保存する。
 *     保存すると、「お知らせ」シートに1行足される（シートに直接書いてもよい）
 *   ・選んだお知らせを、直す（ポップアップ）… シートで行を選んでから開くと、その内容が入った状態で、直せる
 *   ・選んだお知らせを、テスト配信（自分のLINE）… 本番の前に、見え方を確認する。送り先は、スクリプト プロパティ NOTICE_TEST_IDS
 *     （LINEユーザーIDを、カンマ区切りで入れる。自分のIDは、「配信先」シートの、自分の行のA列にある）
 *   ・選んだお知らせを、今すぐ配信（緊急）… 送り方が「今すぐ配信」の行。送る人数を確認してから、送る
 *   ・選んだお知らせを、団体にメールする … 対象が「団体向け」「両方」の行。利用中の団体の、担当者のメールへ送る
 *   ・お知らせシートを準備する … シートがないときに作る
 *
 * ■ 受け取る人
 *   ・LINEのお知らせは、ミニアプリの配信設定で「事務局からのお知らせも受け取る」を選んだ人だけに、送る（「配信先」シートのE列が「はい」）。
 *   ・団体向けは、団体ホームの上に掲示し、メニューから、メールでも送れる。
 */

const NOTICE_SHEET = "お知らせ";
const NOTICE_HEAD = ["ID", "タイトル", "本文", "画像のURL", "ボタン1の名前", "ボタン1のURL", "ボタン2の名前", "ボタン2のURL",
  "対象", "送り方", "掲示の終了日", "状態", "LINE配信日時", "LINE通数", "団体メール送信日時", "メモ", "配信予定日時"];
const NOTICE_TARGETS = ["住民向け", "団体向け", "両方"];
const NOTICE_MODES = ["まとめ配信に載せる", "今すぐ配信", "掲示のみ"];
const NOTICE_STATUSES = ["下書き", "配信OK", "配信済み", "取り下げ"];
const NOTICE_MAX_IN_DIGEST = 5; // 1回のまとめ配信に載せるお知らせの数の上限（超えた分は、次の配信）
const NOTICE_BODY_IN_CARD = 140; // LINEのカードに出す本文の長さ

function onOpen() {
  SpreadsheetApp.getUi().createMenu("おいない事務局")
    .addItem("新しいお知らせを、入力する（ポップアップ）", "noticeOpenNew")
    .addItem("選んだお知らせを、直す（ポップアップ）", "noticeOpenEdit")
    .addSeparator()
    .addItem("選んだお知らせを、テスト配信（自分のLINE）", "noticeTestSend")
    .addItem("選んだお知らせを、今すぐ配信（緊急）", "noticeSendNow")
    .addItem("選んだお知らせを、団体にメールする", "noticeMailOrgs")
    .addSeparator()
    .addItem("初期設定を、まとめて実行する（やり直しても安全）", "setupAllFromMenu")
    .addItem("設定の状態（トリガー・秘密の値の有無）を、確認する", "checkSetupFromMenu")
    .addSeparator()
    .addItem("予約配信の確認を、30分おきに動かす（1回だけ実行）", "setupNoticeTrigger")
    .addItem("お知らせシートを準備する", "setupNoticeSheet")
    .addItem("選ぶ列を、リスト入力にする（1回だけ実行）", "setupDropdowns")
    .addItem("見出しを、入れる人ごとに色分けする（黄＝団体・利用者／灰＝自動／緑＝事務局）", "markOwnership")
    .addItem("オプション（AI読み取り・SNS投稿）の設定を準備する（1回）", "setupOptions")
    .addItem("オプションの、今月の利用を集計する", "optionSummary")
    .addItem("SNS投稿の設定を準備する（1回）", "setupSnsSettings")
    .addItem("SNS投稿：次に渡される内容を、確認する", "snsPreview")
    .addItem("SNS投稿：「投稿中」のまま止まった依頼を、待ちに戻す", "snsResetStuck")
    .addToUi();
  // 申込・登録の作業は、別のメニューにまとめる
  SpreadsheetApp.getUi().createMenu("おいない 申込・登録")
    .addItem("事務局ホームのURLを、表示する（処理待ちの一覧）", "staffShowHomeUrl")
    .addSeparator()
    .addItem("選んだ申込を、処理する（ポップアップ）", "svcOpenProcess")
    .addSeparator()
    .addSubMenu(SpreadsheetApp.getUi().createMenu("個別の処理ページのURL（メールが見つからないとき）")
      .addItem("選んだ申込の、処理ページのURLを、表示する", "svcShowAdminUrl")
      .addItem("選んだ団体申請の、処理ページのURLを、表示する", "orgShowAdminUrl")
      .addItem("選んだイベントの、処理ページのURLを、表示する", "evShowAdminUrl"))
    .addItem("「完了」にした申込を、団体マスタに反映する", "svcReflectNow")
    .addToUi();
  // データのリセット（元に戻せない。実行の前に、コピーを作り、確認の入力を求める。gas_reset.gs）
  SpreadsheetApp.getUi().createMenu("おいない リセット")
    .addItem("登録団体を、すべて消す", "resetOrgFromMenu")
    .addItem("個人の配信登録を、すべて消す", "resetPersonFromMenu")
    .addItem("イベントと申込を、すべて消す", "resetEventFromMenu")
    .addItem("サービス申込を、すべて消す", "resetServiceFromMenu")
    .addSeparator()
    .addItem("上の4つを、すべて消す", "resetAllFromMenu")
    .addToUi();
}

/** 「お知らせ」シートを作る（なければ）。入力欄の選択肢も整える */
function setupNoticeSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(NOTICE_SHEET);
  if (sh) { noticeEnsureIds_(ss); return; }
  sh = ss.insertSheet(NOTICE_SHEET);
  sh.getRange(1, 1, 1, NOTICE_HEAD.length).setValues([NOTICE_HEAD]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
  sh.setFrozenRows(1);
  const w = [60, 220, 380, 220, 110, 220, 110, 220, 80, 130, 100, 90, 120, 80, 120, 200, 140];
  w.forEach(function (x, i) { sh.setColumnWidth(i + 1, x); });
  const rule = function (list) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(); };
  sh.getRange(2, 9, 200, 1).setDataValidation(rule(NOTICE_TARGETS));
  sh.getRange(2, 10, 200, 1).setDataValidation(rule(NOTICE_MODES));
  sh.getRange(2, 12, 200, 1).setDataValidation(rule(NOTICE_STATUSES));
  sh.getRange(2, 11, 200, 1).setNumberFormat("yyyy-mm-dd");
  sh.getRange(2, 3, 200, 1).setWrap(true);
  // 自動の列は、見出しとメモで示す（行の背景は塗らない。シートの交互の背景色を、そのまま使う）
  const notes = {
    1: "自動（編集しない）",
    2: "40文字まで",
    3: "300文字まで。LINEのカードには、先頭の約140文字が出ます。全文は、ミニアプリの「お知らせ」ページに出ます。",
    4: "任意。JPEGまたはPNG。Googleドライブの共有リンクも使えます（共有は「リンクを知っている全員」）。",
    5: "任意。20文字まで。URLとセットで入れます。",
    6: "任意。https:// で始まるURL。",
    9: "住民向け（LINE・ミニアプリ）／団体向け（団体ホーム・メール）／両方",
    10: "まとめ配信に載せる＝次の火・金に、カードを足す（追加の通数なし）／今すぐ配信＝緊急用。メニューから送る／掲示のみ＝LINEには送らない",
    11: "任意。この日を過ぎると、掲示から消えます。空欄は、ずっと載ります。",
    12: "「配信OK」にしたものだけが、送られる・掲示されます。",
    13: "自動（編集しない）", 14: "自動（編集しない）。届けた人数", 15: "自動（編集しない）"
  };
  Object.keys(notes).forEach(function (c) { sh.getRange(1, +c).setNote(notes[c]); });
  sh.appendRow(["", "（例）年末年始の事務局のお休みについて", "事務局は、12月29日〜1月3日まで、お休みです。イベントのご相談は、1月4日以降にお願いします。",
    "", "くわしく見る", "https://example.com/", "", "", "住民向け", "まとめ配信に載せる", "", "下書き", "", "", "", "これは例です。消すか、書き換えてください"]);
  noticeEnsureIds_(ss);
  noticeEnsureCols_(ss);
}

/** 既存のシートにも、「配信予定日時」の列（Q）を足す（なければ）。日時の形式と、説明のメモも付ける */
function noticeEnsureCols_(ss) {
  const sh = ss.getSheetByName(NOTICE_SHEET);
  if (!sh) return;
  if (sh.getMaxColumns() < NOTICE_HEAD.length) sh.insertColumnsAfter(sh.getMaxColumns(), NOTICE_HEAD.length - sh.getMaxColumns());
  const c = NOTICE_HEAD.length;
  if (String(sh.getRange(1, c).getValue()).trim() === NOTICE_HEAD[c - 1]) return;
  sh.getRange(1, c).setValue(NOTICE_HEAD[c - 1]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
  sh.setColumnWidth(c, 140);
  sh.getRange(2, c, 200, 1).setNumberFormat("yyyy-mm-dd hh:mm");
  sh.getRange(1, c).setNote("任意。例：2026-12-01 09:00（日付だけなら、その日の0:00）。\n空欄＝すぐ。まとめ配信／掲示のみ＝この日時から有効。今すぐ配信＝この日時に、自動で配信（10分おきに確認）。");
}

/** IDが空の行に、ID（notice_001 …）を付ける */
function noticeEnsureIds_(ss) {
  const sh = ss.getSheetByName(NOTICE_SHEET);
  if (!sh || sh.getLastRow() < 2) return;
  const n = sh.getLastRow() - 1;
  const vals = rv_(sh, 2, 1, n, 2);
  let max = 0;
  vals.forEach(function (r) { const m = String(r[0]).match(/^notice_(\d+)$/); if (m) max = Math.max(max, parseInt(m[1], 10)); });
  let changed = false;
  vals.forEach(function (r) {
    if (!String(r[0]).trim() && String(r[1]).trim()) { max++; r[0] = "notice_" + ("00" + max).slice(-3); changed = true; }
  });
  if (changed) sh.getRange(2, 1, n, 1).setValues(vals.map(function (r) { return [r[0]]; }));
}

/** 「お知らせ」シートの全行 */
function noticeAll_(ss) {
  const sh = ss.getSheetByName(NOTICE_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  noticeEnsureCols_(ss);
  noticeEnsureIds_(ss);
  const out = [];
  rv_(sh, 2, 1, sh.getLastRow() - 1, NOTICE_HEAD.length).forEach(function (r, i) {
    if (!String(r[0]).trim()) return;
    out.push({
      row: i + 2, id: String(r[0]).trim(), title: String(r[1] || "").trim(), body: String(r[2] || "").trim(), image: String(r[3] || "").trim(),
      b1: { label: String(r[4] || "").trim(), url: String(r[5] || "").trim() }, b2: { label: String(r[6] || "").trim(), url: String(r[7] || "").trim() },
      target: String(r[8] || "").trim(), mode: String(r[9] || "").trim(), until: r[10] instanceof Date ? r[10] : null,
      status: String(r[11] || "").trim(), lineAt: r[12], count: r[13], mailAt: r[14], at: r[16] instanceof Date ? r[16] : null
    });
  });
  return out;
}

/** 入力内容を調べる。問題があれば、その説明（なければ ""） */
function noticeCheck_(n) {
  const isUrl = function (u) { return /^https:\/\/\S+$/.test(u) && u.length <= 1000; };
  if (!n.title || n.title.length > 40) return "タイトルは、1〜40文字で入れてください";
  if (!n.body || n.body.length > 300) return "本文は、1〜300文字で入れてください";
  if (n.image && !isUrl(n.image)) return "画像のURLは、https:// で始まるものにしてください";
  const bs = [["ボタン1", n.b1], ["ボタン2", n.b2]];
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i][1];
    if (!b.label && !b.url) continue;
    if (!b.label || !b.url) return bs[i][0] + "は、名前とURLの、両方を入れてください";
    if (b.label.length > 20) return bs[i][0] + "の名前は、20文字までです";
    if (!isUrl(b.url)) return bs[i][0] + "のURLは、https:// で始まるものにしてください";
  }
  if (NOTICE_TARGETS.indexOf(n.target) < 0) return "対象を選んでください";
  if (NOTICE_MODES.indexOf(n.mode) < 0) return "送り方を選んでください";
  return "";
}

function noticeVisible_(n, todayStr) {
  if (n.status !== "配信OK" && n.status !== "配信済み") return false;
  if (n.until && Utilities.formatDate(n.until, "Asia/Tokyo", "yyyy-MM-dd") < todayStr) return false;
  if (n.at && n.at.getTime() > Date.now()) return false; // 配信予定日時の前は、出さない
  return !noticeCheck_(n);
}

/**
 * ミニアプリ・団体ホームに出す、お知らせの一覧（新しいものが先）
 *  who: "res"（住民向け・両方）／"org"（団体向け・両方）
 */
function noticeBoard_(ss, who) {
  const today = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd");
  const want = who === "org" ? ["団体向け", "両方"] : ["住民向け", "両方"];
  const list = noticeAll_(ss).filter(function (n) { return want.indexOf(n.target) >= 0 && noticeVisible_(n, today); });
  list.reverse();
  return list.slice(0, 30).map(function (n) {
    const buttons = [n.b1, n.b2].filter(function (b) { return b.label && b.url; });
    return { id: n.id, title: n.title, body: n.body, image: n.image ? flyerForView_(n.image) : "", buttons: buttons,
             date: n.lineAt instanceof Date ? Utilities.formatDate(n.lineAt, "Asia/Tokyo", "yyyy-MM-dd") : "" };
  });
}

/** 次のまとめ配信に載せるお知らせ（配信OK・まとめ配信に載せる・住民向け／両方。最大 NOTICE_MAX_IN_DIGEST 件） */
function pendingNotices_(ss) {
  return noticeAll_(ss).filter(function (n) {
    if (n.status !== "配信OK" || n.mode !== "まとめ配信に載せる" || n.target === "団体向け") return false;
    if (n.at && n.at.getTime() > Date.now()) return false; // 配信予定日時の前は、載せない
    const err = noticeCheck_(n);
    if (err) console.error("お知らせ " + n.id + " は、内容に問題があるため、配信しません: " + err);
    return !err;
  }).slice(0, NOTICE_MAX_IN_DIGEST);
}

/** 配信した印を付ける */
function noticeMarkSent_(ss, n, nowStr, count) {
  const sh = ss.getSheetByName(NOTICE_SHEET);
  sh.getRange(n.row, 12).setValue("配信済み");
  sh.getRange(n.row, 13, 1, 2).setValues([[nowStr, count]]);
}

/** LINEのカード（Flexのバブル）。urgent=true は、「重要」の見た目（今すぐ配信用） */
function noticeBubble_(n, withHero, urgent) {
  const truncated = n.body.length > NOTICE_BODY_IN_CARD;
  const body = [
    { type: "text", text: urgent ? "【重要】おいない事務局からのお知らせ" : "おいない事務局からのお知らせ", size: "xs", weight: "bold", wrap: true, color: urgent ? "#c0392b" : "#2e7d5b" },
    { type: "text", text: n.title, weight: "bold", size: "md", wrap: true },
    { type: "text", text: truncated ? n.body.slice(0, NOTICE_BODY_IN_CARD) + "…" : n.body, size: "sm", wrap: true, margin: "md" }
  ];
  const buttons = [];
  if (n.b1.label && n.b1.url) buttons.push({ type: "button", style: "primary", color: urgent ? "#c0392b" : "#2e7d5b", action: { type: "uri", label: n.b1.label, uri: n.b1.url } });
  if (n.b2.label && n.b2.url) buttons.push({ type: "button", style: "secondary", action: { type: "uri", label: n.b2.label, uri: n.b2.url } });
  if (truncated || !buttons.length) buttons.push({ type: "button", style: "link", action: { type: "uri", label: "お知らせの全文を見る", uri: MINIAPP_BASE_URL + "?page=news" } });
  const bubble = { type: "bubble", size: "kilo", body: { type: "box", layout: "vertical", spacing: "sm", contents: body },
                   footer: { type: "box", layout: "vertical", spacing: "sm", contents: buttons } };
  const fl = withHero && n.image ? flyerUrls_(n.image) : null;
  if (fl) bubble.hero = { type: "image", url: fl.preview, size: "full", aspectRatio: "20:13", aspectMode: "cover" };
  return bubble;
}

/** 文字だけの、お知らせ（カードが送れなかったとき用） */
function noticeText_(n) {
  const lines = ["■ おいない事務局からのお知らせ", n.title, "", n.body];
  [n.b1, n.b2].forEach(function (b) { if (b.label && b.url) lines.push("", b.label + "：", b.url); });
  return lines.join("\n");
}

function noticeSingleMessages_(n, withHero, urgent) {
  return [{ type: "flex", altText: ((urgent ? "【重要】" : "【お知らせ】") + n.title).slice(0, 380), contents: noticeBubble_(n, withHero, urgent) }];
}

/** 配信先のうち、お知らせを希望した人（配信先シートのE列が「はい」）のLINEユーザーID */
function noticeRecipients_(ss) {
  return loadSubscribers_(ss.getSheetByName(SUBS_SHEET)).filter(function (s) { return s.notice; }).map(function (s) { return s.id; });
}

/** 選んでいる行のお知らせ。選べていないときは、画面に知らせて null */
function noticeSelected_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  const sh = ss.getActiveSheet();
  if (sh.getName() !== NOTICE_SHEET) { ui.alert("「" + NOTICE_SHEET + "」シートの、送りたいお知らせの行を選んでから、もう一度、実行してください。"); return null; }
  const row = sh.getActiveRange().getRow();
  const n = noticeAll_(ss).filter(function (x) { return x.row === row; })[0];
  if (!n) { ui.alert("お知らせの行（2行目以降）を選んでから、もう一度、実行してください。"); return null; }
  return n;
}

/** テスト配信を送る（NOTICE_TEST_IDS のLINEだけ）。画面は出さず、{ok, msg} を返す（メニューにも、事務局ホームにも使う） */
function noticeTestRun_(n) {
  const err = noticeCheck_(n);
  if (err) return { ok: false, msg: "このお知らせは、まだ送れません：\n" + err };
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty("LINE_CHANNEL_TOKEN");
  const ids = String(props.getProperty("NOTICE_TEST_IDS") || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
  if (!token) return { ok: false, msg: "LINE_CHANNEL_TOKEN が、スクリプト プロパティに入っていません。" };
  if (!ids.length) return { ok: false, msg: "テストの送り先が、決まっていません。\nスクリプト プロパティ NOTICE_TEST_IDS に、自分のLINEユーザーID（「配信先」シートの、自分の行のA列）を入れてください（複数は、カンマ区切り）。" };
  const urgent = n.mode === "今すぐ配信";
  const head = { type: "text", text: "【テスト配信】本番では、次のように届きます（送り方：" + n.mode + "）。" };
  let res = pushMulticast_(token, ids, [head].concat(noticeSingleMessages_(n, true, urgent)));
  if (res.getResponseCode() !== 200) res = pushMulticast_(token, ids, [head].concat(noticeSingleMessages_(n, false, urgent)));
  if (res.getResponseCode() !== 200) res = pushMulticast_(token, ids, [head, { type: "text", text: noticeText_(n) }]);
  return res.getResponseCode() === 200
    ? { ok: true, msg: "テスト配信を送りました（" + ids.length + "人）。LINEで、見え方を確認してください。\n（画像が出ないときは、画像の共有が「リンクを知っている全員」か、確認してください）" }
    : { ok: false, msg: "送れませんでした。\n" + res.getResponseCode() + " " + res.getContentText().slice(0, 200) };
}

/** 本番の前の、テスト配信（メニュー） */
function noticeTestSend() {
  const n = noticeSelected_();
  if (!n) return;
  SpreadsheetApp.getUi().alert(noticeTestRun_(n).msg);
}

/** 緊急用：すぐ、お知らせを希望した全員へ送る（人数を確認してから） */
function noticeSendNow() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const n = noticeSelected_();
  if (!n) return;
  const err = noticeCheck_(n);
  if (err) { ui.alert("このお知らせは、まだ送れません：\n" + err); return; }
  if (n.status !== "配信OK") { ui.alert("状態が「配信OK」の行だけ、送れます（いまの状態：" + (n.status || "空欄") + "）。"); return; }
  if (n.mode !== "今すぐ配信") { ui.alert("送り方が「今すぐ配信」の行だけ、ここから送れます（いまの送り方：" + (n.mode || "空欄") + "）。\n「まとめ配信に載せる」は、次の火曜・金曜に、自動で配信されます。"); return; }
  if (n.target === "団体向け") { ui.alert("対象が「団体向け」です。LINEには送りません。団体には、「団体にメールする」を使ってください。"); return; }
  const props = PropertiesService.getScriptProperties();
  const token = props.getProperty("LINE_CHANNEL_TOKEN");
  if (!token) { ui.alert("LINE_CHANNEL_TOKEN が、スクリプト プロパティに入っていません。"); return; }
  const ids = noticeRecipients_(ss);
  if (!ids.length) { ui.alert("お知らせの配信を希望している人が、いません。"); return; }
  const ok = ui.alert("今すぐ配信の確認",
    "「" + n.title + "」を、お知らせの配信を希望している " + ids.length + " 人に、LINEで、今すぐ送ります。\n" +
    "LINEの通数は、" + ids.length + " 通かかります。送ったあとは、取り消せません。\n\n" +
    "テスト配信で、見え方は、確認しましたか？ 送ってよいですか？", ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { ui.alert("ほかの処理が動いています。少し待って、もう一度、実行してください。"); return; }
  try {
    const r = noticePush_(ss, n, token, ids);
    ui.alert(r.failedAt ? "途中で失敗しました。" + r.sent + " 人には、届いています。\n" + r.failedAt + "\n（状態は、「配信OK」のままです。再実行すると、全員に、もう一度送られます）"
      : "送りました（" + r.sent + " 人）。状態を「配信済み」にしました。");
  } finally {
    lock.releaseLock();
  }
}

/** お知らせを、全員（ids）に送る。成功したら「配信済み」にする。{sent, failedAt} を返す */
function noticePush_(ss, n, token, ids) {
  let sent = 0, failedAt = "";
  const variants = [noticeSingleMessages_(n, true, true), noticeSingleMessages_(n, false, true), [{ type: "text", text: "【重要】\n" + noticeText_(n) }]];
  if (!n.image) variants.shift();
  for (let k = 0; k < ids.length; k += 500) {
    const chunk = ids.slice(k, k + 500);
    let res = null;
    for (let v = 0; v < variants.length; v++) {
      res = pushMulticast_(token, chunk, variants[v]);
      if (res.getResponseCode() === 200) break;
    }
    if (res.getResponseCode() === 200) sent += chunk.length;
    else { failedAt = res.getResponseCode() + " " + res.getContentText().slice(0, 200); break; }
  }
  const nowStr = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm");
  if (sent > 0) {
    logSend_(ss, "（全体）", n.id, "事務局のお知らせ（今すぐ配信）", sent);
    if (!failedAt) noticeMarkSent_(ss, n, nowStr, sent);
  }
  return { sent: sent, failedAt: failedAt };
}

/** 10分おきに動く：「今すぐ配信」で、配信予定日時が来た「配信OK」のお知らせを、自動で送る（失敗しても、くり返し送らない） */
function noticeRunScheduled() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  const dryRun = props.getProperty("DRY_RUN") === "1";
  const due = noticeAll_(ss).filter(function (n) {
    return n.status === "配信OK" && n.mode === "今すぐ配信" && n.target !== "団体向け" && n.at && n.at.getTime() <= Date.now() && !noticeCheck_(n);
  });
  if (!due.length) return;
  const token = props.getProperty("LINE_CHANNEL_TOKEN");
  if (!token) { console.error("LINE_CHANNEL_TOKEN がないため、予約配信できません"); return; }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) { console.log("ほかの処理が動いているため、予約配信は、次回に回します"); return; }
  try {
    due.forEach(function (n) {
      const ids = noticeRecipients_(ss);
      if (dryRun) { console.log("DRY_RUN 予約配信: " + n.id + " 「" + n.title + "」→ " + ids.length + "人"); return; }
      if (!ids.length) { console.log("お知らせの配信を希望している人がいません: " + n.id); return; }
      const r = noticePush_(ss, n, token, ids);
      if (r.failedAt) {
        // 二重送信を防ぐため、状態を「下書き」に戻して、メモに残す
        const sh = ss.getSheetByName(NOTICE_SHEET);
        sh.getRange(n.row, 12).setValue("下書き");
        sh.getRange(n.row, 16).setValue("予約配信が途中で失敗（" + r.sent + "人に送信済み）: " + r.failedAt);
        console.error("予約配信に失敗: " + n.id + " " + r.failedAt);
      } else console.log("予約配信しました: " + n.id + " " + r.sent + "人");
    });
  } finally {
    lock.releaseLock();
  }
}

/** 予約配信の確認を、10分おきに動かす（1回だけ実行。すでにあれば、作り直さない） */
function setupNoticeTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "noticeRunScheduled") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("noticeRunScheduled").timeBased().everyMinutes(30).create();
  setupAlert_("設定しました（30分おき）。「今すぐ配信」で、配信予定日時を入れたお知らせが、その時刻の、あと30分以内に、自動で配信されます。");
}

/** 団体向けメールの送り先（利用中の団体の担当者のメール。重複なし） */
function noticeOrgMailTargets_(ss) {
  const panel = panelMap_(ss);
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  const to = [];
  if (org && org.getLastRow() > FORM_ORG_HEADER_ROW) {
    rv_(org, FORM_ORG_HEADER_ROW + 1, 1, org.getLastRow() - FORM_ORG_HEADER_ROW, 6).forEach(function (r) {
      const id = String(r[0]).trim(), mail = String(r[3]).trim();
      if (!id || String(r[5]).trim() !== "利用中" || (panel[id] && !panel[id].active)) return;
      if (/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(mail) && to.indexOf(mail) < 0) to.push(mail);
    });
  }
  return to;
}

/** 団体メールを送れるお知らせか調べる。問題があれば、その説明（なければ ""） */
function noticeOrgMailCheck_(n) {
  const err = noticeCheck_(n);
  if (err) return "このお知らせは、まだ送れません：\n" + err;
  if (n.status !== "配信OK" && n.status !== "配信済み") return "状態が「配信OK」のお知らせだけ、送れます（いまの状態：" + (n.status || "空欄") + "）。";
  if (n.target === "住民向け") return "対象が「住民向け」です。団体向けのお知らせ（または「両方」）を選んでください。";
  return "";
}

/** 団体へメールを送る（to は、メールアドレスの一覧）。{sent, failed} を返し、送った日時を、お知らせシートに残す */
function noticeOrgMailSend_(ss, n, to) {
  const lines = [n.title, "", n.body];
  [n.b1, n.b2].forEach(function (b) { if (b.label && b.url) lines.push("", "■ " + b.label, b.url); });
  lines.push("", "※ 団体ホームの上にも、同じお知らせが出ています。", ORG_HOME_URL, "", "特定非営利活動法人いせコンビニネット　おいない事務局", MAIL_REPLY_TO);
  let sent = 0;
  to.forEach(function (addr) {
    try { MailApp.sendEmail(addr, "【おいない事務局より】" + n.title, lines.join("\n"), { name: MAIL_SENDER_NAME, replyTo: MAIL_REPLY_TO }); sent++; }
    catch (e) { console.error("お知らせメールに失敗 " + addr + ": " + e); }
  });
  ss.getSheetByName(NOTICE_SHEET).getRange(n.row, 15).setValue(Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm") + " / " + sent + "件");
  return { sent: sent, failed: to.length - sent };
}

/** 団体向け：利用中の団体の、担当者のメールへ、お知らせを送る（人数を確認してから） */
function noticeMailOrgs() {
  const ui = SpreadsheetApp.getUi();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const n = noticeSelected_();
  if (!n) return;
  const err = noticeOrgMailCheck_(n);
  if (err) { ui.alert(err); return; }
  if (n.mailAt) {
    const again = ui.alert("すでに送っています", "このお知らせは、すでに団体へメールで送っています。もう一度、送りますか？", ui.ButtonSet.YES_NO);
    if (again !== ui.Button.YES) return;
  }
  const to = noticeOrgMailTargets_(ss);
  if (!to.length) { ui.alert("送り先の団体（利用中）が、いません。"); return; }
  const quota = MailApp.getRemainingDailyQuota();
  if (quota < to.length) { ui.alert("今日のメールの送信できる数（残り " + quota + " 通）が、足りません（必要：" + to.length + " 通）。明日、もう一度、実行してください。"); return; }
  const ok = ui.alert("団体へメールの確認", "「" + n.title + "」を、利用中の団体の担当者 " + to.length + " 件に、メールで送ります。\n送ってよいですか？", ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  const r = noticeOrgMailSend_(ss, n, to);
  ui.alert(r.sent + " 件、送りました" + (r.failed ? "（" + r.failed + " 件は、失敗しました。ログを確認してください）" : "") + "。");
}

// ===== ポップアップの入力画面 =====

function noticeOpenNew() { noticeShowForm_(null); }

function noticeOpenEdit() {
  const n = noticeSelected_();
  if (n) noticeShowForm_(n);
}

function noticeShowForm_(n) {
  const fmt = function (d, f) { return d instanceof Date ? Utilities.formatDate(d, "Asia/Tokyo", f) : ""; };
  const init = n ? {
    row: n.row, title: n.title, body: n.body, image: n.image, b1l: n.b1.label, b1u: n.b1.url, b2l: n.b2.label, b2u: n.b2.url,
    target: n.target, mode: n.mode, until: fmt(n.until, "yyyy-MM-dd"), status: n.status, at: fmt(n.at, "yyyy-MM-dd'T'HH:mm"), memo: noticeMemo_(n.row)
  } : { row: 0, title: "", body: "", image: "", b1l: "", b1u: "", b2l: "", b2u: "", target: "住民向け", mode: "まとめ配信に載せる", until: "", status: "下書き", at: "", memo: "" };
  const opt = function (list, cur) { return list.map(function (x) { return '<option' + (x === cur ? " selected" : "") + '>' + x + '</option>'; }).join(""); };
  const html = '<!DOCTYPE html><html><head><base target="_top"><meta charset="utf-8"><style>' +
    'body{font-family:sans-serif;font-size:14px;margin:12px;color:#222}label{display:block;margin-top:10px;font-weight:bold}' +
    'input,textarea,select{width:100%;box-sizing:border-box;padding:6px;font-size:14px;border:1px solid #bbb;border-radius:4px}' +
    '.h{font-weight:normal;color:#666;font-size:12px}.two{display:flex;gap:8px}.two>div{flex:1}' +
    'button{padding:9px 16px;font-size:14px;border-radius:6px;border:1px solid #2e7d5b;background:#2e7d5b;color:#fff;cursor:pointer}button.c{background:#fff;color:#2e7d5b}' +
    '#err{color:#c0392b;margin-top:10px;white-space:pre-wrap}.box{background:#f3f8f5;border-radius:6px;padding:8px;margin-top:10px}</style></head><body>' +
    '<label>タイトル <span class="h">（40文字まで）</span></label><input id="title" maxlength="40">' +
    '<label>本文 <span class="h">（300文字まで）</span></label><textarea id="body" rows="5" maxlength="300"></textarea>' +
    '<label>画像 <span class="h">（任意。下のボタンで、パソコン・スマホの画像を選べます）</span></label>' +
    '<input id="imgfile" type="file" accept="image/*" style="border:0;padding:0"> <span id="imgst" class="h"></span>' +
    '<img id="imgprev" style="display:none;max-width:200px;max-height:140px;margin-top:6px;border:1px solid #ccc;border-radius:4px">' +
    '<div class="h" style="margin-top:6px">画像のURL（選ぶと、自動で入ります。URLを直接入れてもかまいません）</div><input id="image">' +
    '<div class="two"><div><label>ボタン1の名前 <span class="h">（任意・20文字）</span></label><input id="b1l" maxlength="20"></div><div><label>ボタン1のURL</label><input id="b1u"></div></div>' +
    '<div class="two"><div><label>ボタン2の名前</label><input id="b2l" maxlength="20"></div><div><label>ボタン2のURL</label><input id="b2u"></div></div>' +
    '<div class="two"><div><label>対象</label><select id="target">' + opt(NOTICE_TARGETS, init.target) + '</select></div>' +
    '<div><label>送り方</label><select id="mode">' + opt(NOTICE_MODES, init.mode) + '</select></div></div>' +
    '<div class="box"><label style="margin-top:0">配信予定日時（投稿予約） <span class="h">空欄＝すぐ</span></label><input id="at" type="datetime-local">' +
    '<div class="h">まとめ配信＝この日時から、まとめ配信に載る／掲示のみ＝この日時から掲示／今すぐ配信＝この日時に、自動で配信（10分おきに確認）。<br>配信するには、状態を「配信OK」にしてください。</div></div>' +
    '<div class="two"><div><label>掲示の終了日 <span class="h">（任意）</span></label><input id="until" type="date"></div>' +
    '<div><label>状態</label><select id="status">' + opt(NOTICE_STATUSES, init.status) + '</select></div></div>' +
    '<label>メモ <span class="h">（事務局の記録用）</span></label><input id="memo">' +
    '<div id="err"></div><p><button id="save">保存する</button> <button class="c" onclick="google.script.host.close()">やめる</button></p>' +
    '<script>var D=' + JSON.stringify(init).replace(/</g, "\\u003c") + ';' +
    '["title","body","image","b1l","b1u","b2l","b2u","at","until","memo"].forEach(function(k){document.getElementById(k).value=D[k]||"";});' +
    'var busy=false;document.getElementById("imgfile").onchange=function(){var f=this.files&&this.files[0];if(!f)return;' +
    'var st=document.getElementById("imgst"),sv=document.getElementById("save");st.textContent="読み込み中…";busy=true;sv.disabled=true;' +
    'var fin=function(m){st.textContent=m;busy=false;sv.disabled=false;};' +
    'var rd=new FileReader();rd.onerror=function(){fin("読み込めませんでした");};rd.onload=function(){var im=new Image();im.onerror=function(){fin("画像として開けませんでした（JPEG・PNGにしてください）");};' +
    'im.onload=function(){var M=1600,w=im.width,h=im.height,k=Math.min(1,M/Math.max(w,h));var c=document.createElement("canvas");c.width=Math.round(w*k);c.height=Math.round(h*k);' +
    'var x=c.getContext("2d");x.fillStyle="#fff";x.fillRect(0,0,c.width,c.height);x.drawImage(im,0,0,c.width,c.height);' +
    'var u=c.toDataURL("image/jpeg",0.85);var p=document.getElementById("imgprev");p.src=u;p.style.display="block";st.textContent="アップロード中…";' +
    'google.script.run.withSuccessHandler(function(r){if(r.ok){document.getElementById("image").value=r.url;fin("アップロードしました");}else{fin(r.msg);}})' +
    '.withFailureHandler(function(e){fin("アップロードできませんでした: "+e);}).noticeUploadImage(u.split(",")[1]);};im.src=rd.result;};rd.readAsDataURL(f);};' +
    'document.getElementById("save").onclick=function(){if(busy)return;var b=this;var o={row:D.row};' +
    '["title","body","image","b1l","b1u","b2l","b2u","target","mode","at","until","status","memo"].forEach(function(k){o[k]=document.getElementById(k).value;});' +
    'b.disabled=true;document.getElementById("err").textContent="";' +
    'google.script.run.withSuccessHandler(function(r){if(r.ok){google.script.host.close();}else{document.getElementById("err").textContent=r.msg;b.disabled=false;}})' +
    '.withFailureHandler(function(e){document.getElementById("err").textContent="保存できませんでした: "+e;b.disabled=false;}).noticeSave(o);};' +
    '<\/script></body></html>';
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(html).setWidth(600).setHeight(700), n ? "お知らせを直す" : "新しいお知らせ");
}

function noticeMemo_(row) {
  return String(SpreadsheetApp.getActiveSpreadsheet().getSheetByName(NOTICE_SHEET).getRange(row, 16).getValue() || "");
}

/** ポップアップから呼ばれる：入力を調べて、「お知らせ」シートに保存する */
function noticeSave(o) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  setupNoticeSheet();
  noticeEnsureCols_(ss);
  const t = function (v) { return String(v || "").trim(); };
  const n = { title: t(o.title), body: t(o.body), image: t(o.image), b1: { label: t(o.b1l), url: t(o.b1u) }, b2: { label: t(o.b2l), url: t(o.b2u) }, target: t(o.target), mode: t(o.mode) };
  const err = noticeCheck_(n);
  if (err) return { ok: false, msg: err };
  if (NOTICE_STATUSES.indexOf(t(o.status)) < 0) return { ok: false, msg: "状態を選んでください" };
  let until = "", at = "";
  if (t(o.until)) { until = new Date(t(o.until) + "T00:00:00+09:00"); if (isNaN(until)) return { ok: false, msg: "掲示の終了日が、正しくありません" }; }
  if (t(o.at)) {
    at = new Date(t(o.at).length === 10 ? t(o.at) + "T00:00:00+09:00" : t(o.at) + ":00+09:00");
    if (isNaN(at)) return { ok: false, msg: "配信予定日時が、正しくありません" };
    if (t(o.status) === "配信OK" && at.getTime() < Date.now() - 60000 && n.mode === "今すぐ配信")
      return { ok: false, msg: "配信予定日時が、過ぎています。「今すぐ配信」で、過去の日時にすると、すぐに自動で配信されます。\n日時を直すか、空欄にして、メニューから手動で送ってください。" };
  }
  const sh = ss.getSheetByName(NOTICE_SHEET);
  const row = +o.row;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, msg: "ほかの処理が動いています。少し待って、もう一度、保存してください。" };
  try {
    const main = [n.title, n.body, n.image, n.b1.label, n.b1.url, n.b2.label, n.b2.url, n.target, n.mode, until, t(o.status)];
    if (row >= 2) {
      sh.getRange(row, 2, 1, main.length).setValues([main]);
      sh.getRange(row, 16).setValue(t(o.memo));
      sh.getRange(row, 17).setValue(at);
    } else {
      const r = sh.getLastRow() + 1;
      sh.getRange(r, 2, 1, main.length).setValues([main]);
      sh.getRange(r, 16).setValue(t(o.memo));
      sh.getRange(r, 17).setValue(at);
      noticeEnsureIds_(ss);
    }
    sh.getRange(row >= 2 ? row : sh.getLastRow(), 11).setNumberFormat("yyyy-mm-dd");
    sh.getRange(row >= 2 ? row : sh.getLastRow(), 17).setNumberFormat("yyyy-mm-dd hh:mm");
  } finally {
    lock.releaseLock();
  }
  try { ss.toast(row >= 2 ? "お知らせを、直しました。" : "お知らせを、保存しました。", "おいない事務局", 5); } catch (e) {}
  return { ok: true };
}

/** ポップアップから呼ばれる：選んだ画像（JPEG・base64）を、Googleドライブの「おいない_チラシ」フォルダに保存して、URLを返す */
function noticeUploadImage(b64) {
  try {
    const bytes = Utilities.base64Decode(String(b64 || ""));
    if (!bytes.length) return { ok: false, msg: "画像が空です" };
    if (bytes.length > 4 * 1024 * 1024) return { ok: false, msg: "画像が大きすぎます（4MBまで）。小さい画像を選んでください" };
    const stamp = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyyMMdd-HHmmss");
    const file = flyerFolder_().createFile(Utilities.newBlob(bytes, "image/jpeg", "notice_" + stamp + ".jpg"));
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { console.error("共有の設定に失敗: " + e); }
    return { ok: true, url: "https://drive.google.com/file/d/" + file.getId() + "/view?usp=sharing" };
  } catch (e) {
    console.error("お知らせ画像の保存に失敗: " + e);
    return { ok: false, msg: "保存できませんでした: " + e };
  }
}

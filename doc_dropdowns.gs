/**
 * スプレッドシートの、選んで入れる列を、リスト（プルダウン）にする
 *
 * 使い方: メニュー「おいない事務局」→「選ぶ列を、リスト入力にする」を、1回だけ実行する（何度実行しても、同じ）。
 *   （メニューが出ないときは、スクリプトエディタで setupDropdowns を実行する）
 *   既存のデータは、変わりません。リストにない値が入っているセルには、赤い印が出ます（直すか、そのままでもかまいません）。
 *
 * 対象:
 *   団体マスタ  … F ステータス（利用中／停止）、申込通知メール・LINE新着配信・LINEにチラシを付ける（する／しない）、チラシで投稿（はい／いいえ）
 *   イベント    … K 公開ステータス（公開／非公開／確認待ち／中止／却下）
 *   申込者      … K 状態（申込済／キャンセル）
 *   配信先      … D 状態（有効／停止）、E お知らせ（はい／いいえ）
 *   （団体管理・お知らせ・団体申請は、すでにリスト入力になっています）
 *
 * 「だれが入れる列か」を、見てわかるようにする（markOwnership。setupDropdowns の最後に、あわせて実行される）
 *   ・見出しが黄色 … 団体・利用者が、自分で入れる・設定する列。事務局は、直接変えない（変えると、本人の設定が上書きされる）。
 *                    手で変えようとすると、警告が出る（「このまま編集」を押せば、変えられる）
 *   ・見出しが灰色 … 自動で入る列。編集しない。同じく、警告が出る
 *   ・見出しが緑   … 事務局が入れる列（リスト入力の多くは、こちら）
 *   ※ スクリプトが書き込むときは、警告は出ない。
 */
function setupDropdowns() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rule = function (list) { return SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build(); };
  const done = [];
  const apply = function (sh, col, firstRow, rows, list) {
    if (!sh || col < 1) return;
    if (sh.getMaxRows() < firstRow + rows - 1) sh.insertRowsAfter(sh.getMaxRows(), firstRow + rows - 1 - sh.getMaxRows());
    sh.getRange(firstRow, col, rows, 1).setDataValidation(rule(list));
    done.push(sh.getName() + " " + String(sh.getRange(firstRow - 1, col).getValue()).trim() + "（" + list.join("／") + "）");
  };

  // 団体マスタ（見出しは2行目、データは3行目から）
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  if (org) {
    const first = FORM_ORG_HEADER_ROW + 1;
    apply(org, 6, first, 500, ["利用中", "停止"]);
    [ORG_SET_NOTIFY, ORG_SET_LINE, ORG_SET_FLYER].forEach(function (t) { apply(org, orgCol_(org, t, true), first, 500, ["する", "しない"]); });
    [ORG_SET_AI, ORG_SET_SNS, ORG_SET_SNS_TRUST, ORG_SET_NOLIMIT].forEach(function (t) { apply(org, orgCol_(org, t, true), first, 500, ["はい", "いいえ"]); });
  }
  apply(ss.getSheetByName(SHEET_EVENT), 11, 2, 2000, ["公開", "非公開", "確認待ち", "中止", "却下"]);
  apply(ss.getSheetByName(SHEET_APPLY), 11, 2, 5000, ["申込済", "キャンセル"]);
  const subs = ss.getSheetByName(SHEET_SUBS);
  apply(subs, 4, 2, 5000, ["有効", "停止"]);
  apply(subs, 5, 2, 5000, ["はい", "いいえ"]);

  try { markOwnership(); done.push("見出しの色分けと、編集の警告（黄色＝団体・利用者が入れる／灰色＝自動）"); } catch (e) { console.error("色分けに失敗: " + e); }

  console.log("リスト入力にしました:\n" + done.join("\n"));
  setupAlert_("リスト入力にしました。\n\n" + done.join("\n"));
}

const OWN_USER = "#ffd966", OWN_AUTO = "#c9c9c9", OWN_STAFF = "#b6d7a8";
const OWN_TAG = "おいない：入力の担当";

/**
 * 見出しの色と、メモ、編集の警告で、列ごとの「入れる人」を示す（何度実行しても同じ）。
 *  黄色＝団体・利用者が入れる　灰色＝自動　緑＝事務局が入れる。黄色と灰色の列は、手で変えようとすると警告が出る。
 */
function markOwnership() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const NOTE_USER = "団体・利用者が、自分で入れる（設定する）列です。事務局は、直接変えないでください（変えると、本人の設定が上書きされます）。";
  const NOTE_AUTO = "自動で入る列です。編集しないでください。";
  const NOTE_STAFF = "事務局が入れる列です。";
  // 各シートの、見出しの行と、列の分け方。列は、見出しの名前か、列番号（1始まり）で指定する
  const spec = [
    { sheet: FORM_ORG_SHEET, head: FORM_ORG_HEADER_ROW,
      user: [3, 4, ORG_SET_NOTIFY, ORG_SET_NOTIFY_TO, ORG_SET_LINE, ORG_SET_FLYER, ORG_SET_NOTE, ORG_SET_FIELD, ORG_HOME_COL],
      auto: [1, 7, 8], staff: [6, ORG_SET_AI, ORG_SET_SNS, ORG_SET_SNS_TRUST, ORG_SET_NOLIMIT] },
    { sheet: SHEET_SUBS, head: 1, user: [1, 2, 3, 4, 5, 6], auto: [], staff: [] },
    { sheet: SHEET_APPLY, head: 1, user: [2, 3, 4, 5, 6, 7, 8, 9, 10, 12], auto: [1], staff: [11] },
    { sheet: SHEET_EVENT, head: 1, user: [3, 4, 5, 6, 7, 8, 9, 10, 19, EV_COL_HOME, EV_COL_SNS], auto: [1, 12, 13, 14, 17, 18, 20], staff: [11] },
    { sheet: ORG_APP_SHEET, head: 1, user: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 19], auto: [1, 2, 14, 15, 17, 18], staff: [16] }
  ];
  spec.forEach(function (sp) {
    const sh = ss.getSheetByName(sp.sheet);
    if (!sh) return;
    console.log("  色分け：" + sp.sheet);
    const heads = sh.getRange(sp.head, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0].map(function (x) { return String(x).trim(); });
    const toCol = function (c) { return typeof c === "number" ? c : heads.indexOf(c) + 1; };
    // 前に付けた警告を、いったん消す
    sh.getProtections(SpreadsheetApp.ProtectionType.RANGE).forEach(function (pr) { if (pr.getDescription() === OWN_TAG) pr.remove(); });
    // 色とメモは、列ごと。警告（保護）は、時間がかかるので、隣り合う列を、ひとまとめにして、付ける
    const paint = function (cols, color, note, protect) {
      const cs = cols.map(toCol).filter(function (c) { return c >= 1 && c <= sh.getMaxColumns(); }).sort(function (a, b) { return a - b; });
      cs.forEach(function (c) { sh.getRange(sp.head, c).setBackground(color).setNote(note); });
      if (!protect || sh.getMaxRows() <= sp.head) return;
      let k = 0;
      while (k < cs.length) {
        let e = k;
        while (e + 1 < cs.length && cs[e + 1] === cs[e] + 1) e++;
        sh.getRange(sp.head + 1, cs[k], sh.getMaxRows() - sp.head, e - k + 1).protect().setDescription(OWN_TAG).setWarningOnly(true);
        k = e + 1;
      }
    };
    paint(sp.staff, OWN_STAFF, NOTE_STAFF, false);
    paint(sp.user, OWN_USER, NOTE_USER, true);
    paint(sp.auto, OWN_AUTO, NOTE_AUTO, true);
  });
  setupAlert_("見出しに、色分けと、メモを付けました。\n\n黄色＝団体・利用者が入れる列（手で変えると警告が出ます）\n灰色＝自動で入る列（同じく警告）\n緑＝事務局が入れる列");
}

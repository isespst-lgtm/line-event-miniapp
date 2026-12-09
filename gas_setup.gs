/**
 * 初期設定を、まとめて行う（setupAll）と、設定の状態を確認する（checkSetup）
 *
 * ■ setupAll（初回、または、別のスプレッドシートに作り直すとき）
 *   ・これまで、ひとつずつ実行していた setup… を、決まった順番で、まとめて実行する。
 *   ・すべて、やり直しても安全（すでにあるシート・フォーム・トリガーは、足さない、または、作り直すだけ）。
 *   ・ひとつが失敗しても、残りは続ける。最後に、結果の一覧を、実行ログ（と、スプレッドシートの画面）に出す。
 *   ・メニューの「おいない事務局」からも、実行できる。
 *
 * ■ checkSetup（いつでも）
 *   ・トリガーと、スクリプト プロパティ（秘密の値）が、そろっているかを、確認する。値は、表示しない（有無だけ）。
 *
 * ※ スクリプト プロパティは、値を、事務局が入れる必要がある（このファイルでは、作らない）。
 *   LINE_CHANNEL_TOKEN … LINE公式アカウントの配信用
 *   SHARED_SECRET      … Make との合言葉（Make のシナリオの「secret」と同じ値）
 *   ANTHROPIC_API_KEY  … チラシの読み取り（オプション）を使うとき
 *   NTA_APP_ID         … NPO法人の自動登録（法人番号の自動照合）を使うとき（任意）
 *   SVC_ADMIN_KEY      … 事務局の処理ページの鍵。なければ、自動で作られる
 */

/** 実行する順番（シートを作るもの → フォーム → 選択肢 → トリガー） */
const SETUP_STEPS = [
  ["お知らせシート", "setupNoticeSheet"],
  ["オプション（AI・SNS）の設定", "setupOptions"],
  ["SNS投稿の設定", "setupSnsSettings"],
  ["チラシ読み取りの準備", "setupFlyerAi"],
  ["団体管理シート", "setupAdminPanel"],
  ["単発コースの準備", "setupSingle"],
  ["イベント登録フォーム", "setupEventForm"],
  ["団体の登録申請フォーム", "setupOrgForm"],
  ["選ぶ列のリスト入力", "setupDropdowns"],
  ["トリガー：新着イベントの確認", "setupBroadcastTrigger"],
  ["トリガー：まとめ配信（火・金）", "setupDigestTrigger"],
  ["トリガー：利用のない団体への案内", "setupNudgeTrigger"],
  ["トリガー：お知らせの予約配信", "setupNoticeTrigger"],
  ["トリガー：チラシ通知メール", "setupFlyerMailTrigger"],
  ["トリガー：個人情報の自動削除", "setupPurgeTrigger"]
];

/** setupAll の実行中は、個々の設定が出す確認の画面（alert）を、出さない（出すと、ひとつずつ閉じるまで、止まってしまうため） */
var SETUP_QUIET_ = false;

/** 設定の関数が出す確認の画面。setupAll の実行中は、出さない。画面が使えない場所では、何もしない */
function setupAlert_(msg) {
  if (SETUP_QUIET_) return;
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { /* 画面が使えないときは、何もしない */ }
}

/**
 * 初期設定を、まとめて実行する。
 * ・Apps Script のエディタから実行すると、結果は「実行ログ」に出る（画面の確認は出さない。出すと、閉じるまで、実行が終わらないため）。
 * ・スプレッドシートのメニューからは、setupAllFromMenu が、最後に、結果を画面にも出す。
 */
function setupAll() { return setupRun_(false); }
function setupAllFromMenu() { return setupRun_(true); }

function setupRun_(showAlert) {
  const g = (typeof globalThis !== "undefined") ? globalThis : this;
  const lines = [];
  let ng = 0;
  SETUP_QUIET_ = true;
  try {
    SETUP_STEPS.forEach(function (st) {
      const label = st[0], fn = st[1];
      try {
        if (typeof g[fn] !== "function") throw new Error("関数 " + fn + " が見つかりません（ファイルが入っているか、確認してください）");
        console.log("▶ 実行中：" + label);
        g[fn]();
        console.log("✔ 完了：" + label);
        lines.push("OK   " + label);
      } catch (err) {
        ng++;
        lines.push("NG   " + label + "：" + (err && err.message ? err.message : err));
      }
    });
  } finally {
    SETUP_QUIET_ = false;
  }
  lines.push("");
  lines.push(setupCheckText_());
  const head = ng ? "初期設定：" + ng + "件が、うまくいきませんでした（NGの行を、確認してください）" : "初期設定：すべて、できました";
  const text = head + "\n\n" + lines.join("\n");
  console.log(text);
  if (showAlert) { try { SpreadsheetApp.getUi().alert(text); } catch (e) {} }
}

/** 設定の状態を確認する（エディタからは、実行ログに出す。メニューからは、画面にも出す） */
function checkSetup() { console.log(setupCheckText_()); }
function checkSetupFromMenu() {
  const text = setupCheckText_();
  console.log(text);
  try { SpreadsheetApp.getUi().alert(text); } catch (e) {}
}

/** トリガーと、スクリプト プロパティの、有無を、文章にする（値は、出さない） */
function setupCheckText_() {
  const props = PropertiesService.getScriptProperties();
  const has = function (k) { return !!props.getProperty(k); };
  const handlers = {};
  ScriptApp.getProjectTriggers().forEach(function (t) { handlers[t.getHandlerFunction()] = (handlers[t.getHandlerFunction()] || 0) + 1; });
  const trg = [
    ["broadcastNewEvents", "新着イベントの確認"], ["broadcastDigest", "まとめ配信（火・金）"], ["nudgeUnusedOrgs", "利用のない団体への案内"],
    ["noticeRunScheduled", "お知らせの予約配信"], ["checkNewEventsAndSendFlyer", "チラシ通知メール"], ["purgeOldApplicants", "個人情報の自動削除"],
    ["onOrgFormSubmit", "団体登録フォームの受け取り"], ["onOrgSheetEdit", "団体申請シートの承認"], ["onEventFormSubmit", "イベント登録フォームの受け取り"]
  ];
  const out = ["【トリガー】"];
  trg.forEach(function (t) { out.push((handlers[t[0]] ? "あり " : "なし ") + t[1] + (handlers[t[0]] > 1 && t[0] !== "broadcastDigest" ? "（" + handlers[t[0]] + "個。重複していないか、確認）" : "")); });
  out.push("");
  out.push("【スクリプト プロパティ（有無だけ）】");
  [["LINE_CHANNEL_TOKEN", "LINE配信用のトークン", true], ["SHARED_SECRET", "Make との合言葉", true],
   ["ANTHROPIC_API_KEY", "チラシの読み取り（オプションを使うなら）", false], ["NTA_APP_ID", "NPO法人の自動登録（任意）", false],
   ["SVC_ADMIN_KEY", "事務局の処理ページの鍵（なければ、自動で作られる）", false]].forEach(function (p) {
    out.push((has(p[0]) ? "あり " : (p[2] ? "なし【要設定】 " : "なし ")) + p[0] + "：" + p[1]);
  });
  out.push(props.getProperty("DRY_RUN") === "1"
    ? "【注意】DRY_RUN が「1」です。LINEの配信（まとめ配信・予約配信）は、送らずに、ログだけ出します。本番では、スクリプト プロパティの DRY_RUN を、消してください"
    : "DRY_RUN：なし（配信は、実際に送られます）");
  out.push("");
  out.push("【ファイル（入っているか）】");
  const g = (typeof globalThis !== "undefined") ? globalThis : this;
  const files = [
    ["gas_setup", "setupAll"], ["gas_notice", "setupNoticeSheet"], ["gas_options", "setupOptions"], ["gas_sns", "setupSnsSettings"],
    ["gas_dropdowns", "setupDropdowns"], ["gas_flyer_ai", "setupFlyerAi"], ["gas_flyer_mail", "setupFlyerMailTrigger"], ["gas_purge", "setupPurgeTrigger"],
    ["gas_admin_panel", "setupAdminPanel"], ["gas_broadcast", "setupBroadcastTrigger"], ["gas_nudge", "setupNudgeTrigger"],
    ["gas_event_form", "setupEventForm"], ["gas_event_info", "eventList_"], ["gas_event_admin", "evAdmToken_"], ["gas_apply_api", "upsertSubscriber_"],
    ["gas_org_form", "setupOrgForm"], ["gas_org_home", "applyMethods_"], ["gas_service_apply", "svcApply_"], ["gas_staff_home", "staffHomeToken_"], ["gas_single", "sgPrices_"]
  ];
  const lost = files.filter(function (f) { return typeof g[f[1]] !== "function"; });
  out.push(lost.length ? "足りないファイル：" + lost.map(function (f) { return f[0] + ".gs"; }).join("、") + "（ほかのファイルに、上書きしていないか、確認）" : "すべて、入っています（" + files.length + "ファイル）");
  return out.join("\n");
}

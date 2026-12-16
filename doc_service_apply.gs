/**
 * サービスの利用申込（団体向け）。サービス案内ページ（service.html）の「申し込む」ボタン → 申込ページ（apply.html）→ ここ
 *
 * ※お試し（1か月無料）は、団体につき最初の1回だけ。契約の種類が入っている団体が、オプションを追加しても、お試しは付かない（契約は、そのまま）。
 * ※お試しの期間中（団体管理シートの契約が「お試し」で、期間内）は、LINE投稿・チラシ取込が、申込にかかわらず、自動で使える（gas_options.gs の trialFull_）。SNS投稿は、自動では使えない（事務局が、団体マスタの「SNS投稿」を「はい」にしたときだけ）。終わると、団体マスタの「はい／いいえ」（申込のとおり）に戻る。読むだけ・単発コースには、お試しは付かない
 * ■ プラン（料金は、すべて 3か月あたり・税込。有料プランは、はじめの1か月が無料）
 *   1 読むだけ            … 無料（団体登録して、イベント情報を見るだけ）
 *   2 単発コース          … 基本料金なし。読み取り＋LINE投稿 1,000円／読み取り＋SNS投稿 1,000円（1イベントごと・月ごとに請求。gas_single.gs）
 *   3 LINE投稿            … 2,000円（イベントを登録して、LINEで配信する）
 *   4 オプション①チラシ取込 … 3 にプラス 2,000円（チラシの画像・PDFを読み取って、登録を楽にする）
 *   5 オプション②SNS投稿   … 3 にプラス 3,000円（FacebookとInstagramへ、日時を決めて投稿する）
 *   ※金額を変えるときは、下の SVC_PRICE と、service.html・apply.html・案内チラシの文面を、そろえて直す（事務局の「オプション料金表」シートも）
 *
 * ■ 流れ
 *   1. 申込ページで入力 → 「サービス申込」シートに1行ふえる（状態：受付）
 *   2. 事務局に、申込のメールが届く。申込者にも、受付のメールが届く（返信は、事務局へ）
 *   3. 受け付けたときに、団体マスタを自動で照合する（P列「団体マスタの照合」）
 *        ・団体IDが入っていて、一致 → 「登録済み：org_005 ○○」
 *        ・団体IDがない → 団体名・メールアドレスが同じ団体を、「候補」として全部並べる（メールだけでは、決めつけない。同じ人が、複数の団体に関わることがあるため）
 *        ・どれもない → 「未登録（新規）」。申込者への受付メールに、団体登録フォームの案内が入る
 *   4. 事務局が、必要なら団体ID（F列）を直して、状態を「完了」にする
 *   5. 「完了」で、団体IDが、団体マスタと一致している行だけ、自動で団体マスタに反映される（30分ごと・または、メニューから）
 *        ・「チラシで投稿」「SNS投稿」の列を、申込のとおりに「はい」「いいえ」にする
 *        ・LINE投稿（有料）… 団体管理シートの契約を「お試し」（開始日＝反映した日）にし、お試しの終了日（1か月後）をシートに書く
 *        ・読むだけ … 団体マスタの2つの列を「いいえ」にする（契約は、そのまま）
 *      反映した日時は、Q列に残る。団体IDが決まっていない行は、反映しない（事務局が、F列に団体IDを入れると、次の機会に反映される）

 * ■ 初回の登録料（500円・税込・1回だけ。はじめて登録する団体だけ。プラン料金とは別）
 *   ・受け付けたとき、団体マスタの照合で決める：未登録（新規）→ 500円・未入金／団体IDが一致 → 不要／候補あり・IDが見つからない → 要確認
 *   ・シートの「初回登録料（円）」「登録料の入金」列に残る。事務局が、入金を確認したら、「登録料の入金」を「入金済」にする（振込などの確認は、事務局が行う）
 *   ・ポップアップで処理するときに、「登録料」の欄で、要・不要と入金状況を決められる（新しい団体として登録を選ぶと、「要」になる）
 *   ・登録料を免除するとき：「登録料の入金」を「免除」にし、「免除の理由」（いせ市民活動センター登録団体／その他：自由記入）を残す（ポップアップで選べる）。「不要」は、登録済みの団体など、そもそもかからない場合
 *   ・登録料が未入金でも、利用の設定（完了）は、できる（止めたいときは、入金を確認してから、処理する）
 *   ※お試しのあと（3か月の契約）への切り替えは、団体管理シートで、契約の種類を「3か月」にして、新しい開始日を入れる（事務局が行う）
 *
 * ■ 守り
 *   ・公開のページから呼ばれるので、合言葉は使えない。代わりに、見えない欄（ハニーポット）・同じメールの回数制限・全体の回数制限・文字数と形式の確認をする
 *   ・申込の内容は、「サービス申込」シートにだけ残す。個人情報（氏名・メール）は、申込の対応のためだけに使う
 */

const SVC_SHEET = "サービス申込";
const SVC_HEAD = ["受付ID", "受付日時", "団体名", "担当者名", "メールアドレス", "団体ID（登録済みの場合）", "プラン", "オプション①チラシ取込", "オプション②SNS投稿", "3か月の料金（円・税込）", "お試し（1か月）", "ご要望・ご質問", "状態", "お試しの終了日", "事務局のメモ", "団体マスタの照合", "マスタ反映日時", "初回登録料（円）", "登録料の入金", "免除の理由"];
const SVC_REG_FEE = 500;                          // 初回の登録料（円・税込）。はじめて登録する団体だけ、1回
const SVC_FEE_STATES = ["未入金", "入金済", "不要", "免除", "要確認"];
const SVC_WAIVE_REASONS = ["いせ市民活動センター登録団体", "その他（自由記入）"]; // 登録料を免除する理由（ポップアップで選ぶ。「その他」は、理由を書く） // 「登録料の入金」列の選択肢
const SVC_PRICE = { line: 2000, chirashi: 2000, sns: 3000 }; // 3か月あたり（円・税込）
const SVC_STATES = ["受付", "対応中", "完了", "見送り"];
const SVC_LIMIT_PER_EMAIL = 3;   // 同じメールアドレスで、1時間に受け付ける回数
const SVC_LIMIT_PER_HOUR = 40;   // 全体で、1時間に受け付ける回数

function svcApi_(p) {
  const action = String(p.action || "");
  if (action === "svc_adm_get") return svcAdmGet_(p);       // 事務局の処理ページ：申込の内容を取る
  if (action === "svc_adm_process") return svcAdmProcess_(p); // 事務局の処理ページ：処理する
  if (action === "svc_org_get") return orgAdmGet_(p);         // 事務局の処理ページ（団体の登録申請）：申請の内容を取る（gas_org_form.gs）
  if (action === "svc_org_process") return orgAdmProcess_(p); // 事務局の処理ページ（団体の登録申請）：承認・見送り
  if (action === "svc_ev_get") return evAdmGet_(p);           // 事務局の処理ページ（イベントの公開確認）：内容を取る（gas_event_admin.gs）
  if (action === "svc_ev_process") return evAdmProcess_(p);   // 事務局の処理ページ（イベントの公開確認）：公開・見送り
  if (action === "svc_home_get") return staffHomeGet_(p);     // 事務局ホーム：処理待ちの一覧（gas_staff_home.gs）
  if (action === "svc_home_notice") return staffHomeNotice_(p); // 事務局ホーム：お知らせの作成・直し・状態・テスト・今すぐ配信
  if (action === "svc_home_pay") return staffHomePay_(p);     // 事務局ホーム：料金の収受（入金済・請求済）の記録
  if (action !== "svc_apply") return out_({ ok: false, error: "unknown" });
  return svcApply_(p);
}

function svcApply_(p) {
  // ハニーポット（人には見えない欄。入っていたら、機械による送信）
  if (String(p.website || "").trim() !== "") return out_({ ok: true, id: "svc_000" }); // 成功を装って、何もしない

  const orgName = svcClean_(p.org_name, 60), contact = svcClean_(p.contact, 40), email = svcClean_(p.email, 100).toLowerCase();
  const orgId = svcClean_(p.org_id, 20), note = svcClean_(p.note, 500, true);
  const plan = String(p.plan || "").trim();
  if (!orgName || !contact) return out_({ ok: false, error: "invalid", field: !orgName ? "団体名" : "担当者名" });
  if (!/^[^\s@<>"'`,;]+@[^\s@<>"'`,;]+\.[^\s@<>"'`,;]+$/.test(email)) return out_({ ok: false, error: "invalid", field: "メールアドレス" });
  if (plan !== "read" && plan !== "line" && plan !== "single") return out_({ ok: false, error: "invalid", field: "プラン" });
  if (orgId && !/^org_\d+$/.test(orgId)) return out_({ ok: false, error: "invalid", field: "団体ID" });
  if (String(p.agree || "") !== "1") return out_({ ok: false, error: "invalid", field: "個人情報の扱いへの同意" });
  const chirashi = plan === "line" && String(p.chirashi || "") === "1";
  const sns = plan === "line" && String(p.sns || "") === "1";

  // 回数の制限
  const cache = CacheService.getScriptCache();
  const hour = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyyMMddHH");
  const kAll = "svc_all_" + hour;
  const kMail = "svc_" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email + hour)).slice(0, 20);
  if (parseInt(cache.get(kAll) || "0", 10) >= SVC_LIMIT_PER_HOUR || parseInt(cache.get(kMail) || "0", 10) >= SVC_LIMIT_PER_EMAIL) return out_({ ok: false, error: "busy" });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: "busy" });
  let id = "";
  let match = { kind: "new", text: "未登録（新規）" };
  let fee = ["", ""];
  try { match = svcMatch_(SpreadsheetApp.getActiveSpreadsheet(), orgId, orgName, email); } catch (e) { console.error("団体マスタの照合に失敗: " + e); match = { kind: "error", text: "（照合できませんでした）" }; }
  fee = svcFeeFor_(match);
  const total = plan === "line" ? SVC_PRICE.line + (chirashi ? SVC_PRICE.chirashi : 0) + (sns ? SVC_PRICE.sns : 0) : 0;
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = svcSheet_(ss);
    // すでに、同じ内容で、申し込んでいないか（同じメールアドレスの申込だけを見る。ほかの人の申込の内容は、出さない）
    const dup = svcAlready_(sh, orgId, orgName, email, plan, chirashi, sns);
    if (dup) return out_({ ok: false, error: "already", state: dup.state, id: dup.id });
    let seq = 0;
    if (sh.getLastRow() >= 2) sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().forEach(function (r) { const m = String(r[0]).match(/^svc_(\d+)$/); if (m) seq = Math.max(seq, parseInt(m[1], 10)); });
    id = "svc_" + ("000" + (seq + 1)).slice(-3);
    const row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, SVC_HEAD.length).setValues([[
      id, Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm"), orgName, contact, email, orgId,
      plan === "line" ? "LINE投稿" : plan === "single" ? "単発コース" : "読むだけ", chirashi ? "はい" : "", sns ? "はい" : "", total || "",
      plan === "line" ? "1か月無料" : "", note, "受付", "", "", match.text, "", fee[0], fee[1], ""
    ]]);
    sh.getRange(row, 5).setNumberFormat("@").setValue(email); // メールが、自動で変換されないように
  } finally {
    lock.releaseLock();
  }
  cache.put(kAll, String(parseInt(cache.get(kAll) || "0", 10) + 1), 3700);
  cache.put(kMail, String(parseInt(cache.get(kMail) || "0", 10) + 1), 3700);

  // メール（失敗しても、申込は受け付けている）
  try { svcMail_(id, { orgName: orgName, contact: contact, email: email, orgId: orgId, plan: plan, chirashi: chirashi, sns: sns, total: total, note: note, match: match, fee: fee }); }
  catch (e) { console.error("申込メールの送信に失敗: " + e); }
  return out_({ ok: true, id: id });
}

/**
 * すでに、同じ内容で、申し込んでいるか調べる。同じメールアドレスで、同じプランの申込（状態：受付・対応中・完了）があれば返す。
 * LINE投稿は、チラシ取込・SNS投稿のオプションも、すでに申し込んだ範囲に入っているときだけ、「すでに」とする（足りないオプションがあれば、申し込める）
 * 見送りの申込は、数えない。
 */
function svcAlready_(sh, orgId, orgName, email, plan, chirashi, sns) {
  if (sh.getLastRow() < 2) return null;
  const planName = plan === "line" ? "LINE投稿" : plan === "single" ? "単発コース" : "読むだけ";
  const nm = svcNorm_(orgName);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 13).getValues();
  let found = null;
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    const st = String(r[12]).trim();
    if (st !== "受付" && st !== "対応中" && st !== "完了") continue;
    if (String(r[4]).trim().toLowerCase() !== email) continue;
    if (String(r[6]).trim() !== planName) continue;
    const rid = String(r[5]).trim();
    if (!(orgId && rid ? orgId === rid : svcNorm_(r[2]) === nm)) continue;
    if (plan === "line" && ((chirashi && String(r[7]).trim() !== "はい") || (sns && String(r[8]).trim() !== "はい"))) continue; // 足りないオプションがある
    if (!found || st === "完了") found = { state: st, id: String(r[0]).trim() };
    if (st === "完了") break;
  }
  return found;
}

/** 入力の文字を整える（制御文字を除く・長さを制限）。multi=true で、改行を残す */
function svcClean_(v, max, multi) {
  let s = String(v == null ? "" : v);
  s = multi ? s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "") : s.replace(/[\u0000-\u001F\u007F]/g, " ");
  return s.trim().slice(0, max);
}

function svcSheet_(ss) {
  let sh = ss.getSheetByName(SVC_SHEET);
  if (sh) {
    if (sh.getLastColumn() < SVC_HEAD.length) {
      sh.getRange(1, 1, 1, SVC_HEAD.length).setValues([SVC_HEAD]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
      sh.getRange(2, 19, 1000, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(SVC_FEE_STATES, true).setAllowInvalid(false).build());
    }
    return sh;
  }
  sh = ss.insertSheet(SVC_SHEET);
  sh.getRange(1, 1, 1, SVC_HEAD.length).setValues([SVC_HEAD]).setFontWeight("bold").setBackground("#e8f0e8").setWrap(true);
  sh.setFrozenRows(1);
  [70, 130, 180, 110, 200, 120, 90, 110, 110, 110, 100, 300, 70, 110, 250, 300, 130, 90, 90, 220].forEach(function (w, i) { sh.setColumnWidth(i + 1, w); });
  sh.getRange(2, 13, 1000, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(SVC_STATES, true).setAllowInvalid(false).build());
  sh.getRange(2, 12, 1000, 1).setWrap(true);
  sh.getRange(2, 19, 1000, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(SVC_FEE_STATES, true).setAllowInvalid(false).build());
  return sh;
}

function svcPlanText_(a) {
  if (a.plan === "read") return "1 読むだけ（無料）";
  if (a.plan === "single") return "2 単発コース（基本料金なし／使ったときだけ：読み取り＋LINE投稿 1,000円・読み取り＋SNS投稿 1,000円（税込・1イベントごと）。月ごとにまとめて請求）";
  return "3 LINE投稿（3か月 " + SVC_PRICE.line.toLocaleString() + "円）" +
    (a.chirashi ? "\n  ＋ 4 オプション①チラシ取込（3か月 +" + SVC_PRICE.chirashi.toLocaleString() + "円）" : "") +
    (a.sns ? "\n  ＋ 5 オプション②SNS投稿（3か月 +" + SVC_PRICE.sns.toLocaleString() + "円）" : "");
}

function svcMail_(id, a) {
  const office = OFFICE_MAIL || Session.getEffectiveUser().getEmail();
  const planText = svcPlanText_(a);
  const feeLine = a.fee && a.fee[1] === "未入金" ? "\n初回の登録料：" + SVC_REG_FEE + "円（税込・1回だけ）。お支払い方法は、事務局から、ご案内します。"
    : a.fee && a.fee[1] === "要確認" ? "\nはじめて登録する団体は、初回の登録料（" + SVC_REG_FEE + "円・税込・1回だけ）がかかります（すでに登録済みの団体は、かかりません）。" : "";
  const money = (a.plan === "line" ? "3か月の料金：" + a.total.toLocaleString() + "円（税込）／ はじめの1か月は無料（お試し）" : a.plan === "single" ? "プランの料金：基本料金なし（使ったぶんだけ、月ごとにまとめて請求）" : "プランの料金：無料") + feeLine;
  const sender = "地域イベント情報発信「おいない」";

  MailApp.sendEmail({
    to: office, name: sender, replyTo: a.email,
    subject: "【おいない】サービスの利用申込がありました（" + id + "）",
    body: "サービスの利用申込がありました。「サービス申込」シートにも、記録しています。\n\n" +
      "受付ID：" + id + "\n団体名：" + a.orgName + "\n担当者：" + a.contact + "\nメール：" + a.email +
      "\n団体ID：" + (a.orgId || "（未入力）") + "\n団体マスタの照合：" + (a.match ? a.match.text : "") + "\n初回の登録料：" + (a.fee && a.fee[1] ? (a.fee[0] ? a.fee[0] + "円 " : "") + a.fee[1] : "") + "\n\nプラン：\n" + planText + "\n" + money +
      "\n\nご要望・ご質問：\n" + (a.note || "（なし）") +
      "\n\n次にすること：" + svcNext_(a.match) + "\n\n■ 処理するページ（このURLを開いて、団体・登録料・プランを選んで、「OK」を押すだけです。事務局以外には、教えないでください）\n" + svcAdmUrl_(id) + staffHomeMailLine_() + "\n\n（このメールに返信すると、申込者へ届きます）"
  });

  MailApp.sendEmail({
    to: a.email, name: sender, replyTo: office,
    subject: "【おいない】サービスのお申し込みを受け付けました（" + id + "）",
    body: a.contact + " 様\n\nこのたびは、地域イベント情報発信「おいない」に、お申し込みいただき、ありがとうございます。\n" +
      "次の内容で、受け付けました。\n\n受付ID：" + id + "\n団体名：" + a.orgName + "\n\nプラン：\n" + planText + "\n" + money + "\n\n" +
      "■ このあとの流れ\n" +
      "1. 事務局が、内容を確認します（通常、数日以内に、ご連絡します）。\n" +
      "2. " + svcRegGuide_(a.match) + "\n" +
      "3. " + (a.plan === "line" ? "ご利用開始から1か月は、無料でお試しいただけます。お試しのあとも続けるかどうかは、そのときに、あらためてご確認します（自動では、お支払いは、始まりません）。" + (a.chirashi && a.sns ? "" : "\n   お試しの期間中は、チラシ取込・SNS投稿のオプションも、無料でお試しいただけます。ご希望の場合は、このメールに、ご返信ください。") : "「読むだけ」は、無料です。") + "\n\n" +
      "ご不明な点は、このメールに、そのままご返信ください。\n\n" +
      "――――――――――\n" + sender + "\n運営：特定非営利活動法人いせコンビニネット\n" + office + "\n" +
      "※このメールに心当たりがない場合は、お手数ですが、破棄してください。"
  });
}


/** 事務局への「次にすること」（照合の結果しだい） */
function svcNext_(m) {
  const k = m ? m.kind : "";
  if (k === "id") return "団体IDが一致しています。申込者へ連絡し、シートの状態を「完了」にすると、団体マスタ・契約に、自動で反映されます。";
  if (k === "candidates") return "同じ団体名・メールの団体が見つかりました（上の「照合」）。申込者に確認して、正しい団体IDを、シートのF列に入れてから、状態を「完了」にしてください（団体IDがないと、反映されません）。";
  if (k === "badid") return "入力された団体IDが、団体マスタにありません。申込者に確認して、F列を直してください。";
  return "新しい団体です。団体登録フォームで申請してもらい（承認で、登録コードが自動で届きます）、団体IDが決まったら、シートのF列に入れて、状態を「完了」にしてください。";
}

/** 申込者への受付メールの、「このあと」の2番目の文 */
function svcRegGuide_(m) {
  const k = m ? m.kind : "";
  if (k === "id" || k === "candidates") return "ご利用の設定をして、お知らせします（すでに登録済みの団体の場合、登録コードは、これまでのものをお使いください）。";
  let url = "";
  try { url = FormApp.openById(PropertiesService.getScriptProperties().getProperty(ORG_FORM_PROP)).getPublishedUrl(); } catch (e) {}
  return "まだ団体の登録がお済みでない場合は、先に、団体登録のお申し込みをお願いします" + (url ? "：\n    " + url : "") + "\n   （承認されると、登録コードがメールで届きます。すでにお済みの場合は、このメールに、団体IDをご返信ください）";
}

/** 全角・半角・空白・大文字小文字をそろえる（団体名の比較用） */
function svcNorm_(v) {
  return String(v || "").normalize("NFKC").replace(/[\s　]+/g, "").replace(/(特定非営利活動法人|NPO法人|一般社団法人|一般財団法人|認定特定非営利活動法人)/g, "").toLowerCase();
}

/**
 * 団体マスタとの照合。{kind: "id"|"candidates"|"badid"|"new", text, orgs:[{id,name}]}
 * ・団体IDがあれば、それで決める。ない場合は、団体名・メールアドレスが同じ団体を、「候補」として全部出す（決めつけない）
 */
function svcMatch_(ss, orgId, orgName, email) {
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  if (!sh || sh.getLastRow() <= FORM_ORG_HEADER_ROW) return { kind: orgId ? "badid" : "new", text: orgId ? "団体IDが見つかりません（要確認）：" + orgId : "未登録（新規）", orgs: [] };
  const rows = rv_(sh, FORM_ORG_HEADER_ROW + 1, 1, sh.getLastRow() - FORM_ORG_HEADER_ROW, 4);
  if (orgId) {
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][0]).trim() === orgId) return { kind: "id", text: "登録済み：" + orgId + " " + String(rows[i][1]).trim() + "（団体IDで一致）", orgs: [{ id: orgId, name: String(rows[i][1]).trim() }] };
    }
    return { kind: "badid", text: "団体IDが見つかりません（要確認）：" + orgId, orgs: [] };
  }
  const nm = svcNorm_(orgName), em = String(email || "").trim().toLowerCase();
  const found = [], seen = {};
  rows.forEach(function (r) {
    const id = String(r[0]).trim();
    if (!id) return;
    const why = [];
    if (nm && svcNorm_(r[1]) === nm) why.push("団体名一致");
    if (em && String(r[3]).trim().toLowerCase() === em) why.push("メール一致");
    if (why.length && !seen[id]) { seen[id] = true; found.push({ id: id, name: String(r[1]).trim(), why: why.join("・") }); }
  });
  if (!found.length) return { kind: "new", text: "未登録（新規）", orgs: [] };
  return { kind: "candidates", text: "候補：" + found.map(function (f) { return f.id + " " + f.name + "（" + f.why + "）"; }).join(" ／ ") + "（要確認。団体IDをF列に入れてください）", orgs: found };
}

// ---------------------------------------------------------------- 団体マスタ・契約への反映

const SVC_TRIAL_PLAN = "お試し";
const SVC_PAID_PLAN = "3か月";
const SVC_NO_TRIAL_MEMO = "契約済みの団体のため、お試し（無料）は付けていません（契約は、そのまま）";

/** 「料金表」シートに、「3か月」の行がなければ足す（期間3か月・2,000円・投稿数は無制限）。団体管理シートの選択肢にも足す */
function svcEnsurePlan_(ss) {
  const pr = ensurePriceSheet_(ss);
  const last = pr.getLastRow();
  const names = last >= 2 ? rv_(pr, 2, 1, last - 1, 1).map(function (r) { return String(r[0]).trim(); }) : [];
  if (names.indexOf(SVC_PAID_PLAN) < 0) {
    pr.getRange(last + 1, 1, 1, 4).setValues([[SVC_PAID_PLAN, 3, SVC_PRICE.line, 0]]);
    pr.getRange(last + 1, 3).setNumberFormat("#,##0");
  }
  const ad = ss.getSheetByName(ADMIN_SHEET);
  if (ad) {
    const list = [SVC_TRIAL_PLAN, SVC_PAID_PLAN, "半年", "年間", "免除", SG_PLAN];
    ad.getRange(2, 6, 200, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(list, true).setAllowInvalid(false).build());
  }
}

/**
 * 状態が「完了」で、団体IDが団体マスタと一致している申込を、団体マスタ・団体管理に反映する（まだ反映していないものだけ）。
 * 30分ごとの配信処理から呼ばれる。メニューからも実行できる。戻り値は、反映した件数
 */
function svcReflect_(ss, info) {
  const sh = ss.getSheetByName(SVC_SHEET);
  if (!sh || sh.getLastRow() < 2) return 0;
  svcSheet_(ss);
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  if (!org || org.getLastRow() <= FORM_ORG_HEADER_ROW) return 0;
  const rows = rv_(sh, 2, 1, sh.getLastRow() - 1, SVC_HEAD.length);
  let n = 0;
  rows.forEach(function (r, i) {
    if (String(r[12]).trim() !== "完了" || String(r[16]).trim()) return;
    const id = String(r[5]).trim();
    if (svcApplyRow_(ss, sh, i + 2, null) !== null) n++;
    else if (info) info.skipped.push((i + 2) + "行目（" + String(r[0]) + " " + String(r[2]) + "）：" + (/^org_\d+$/.test(id) ? "団体ID「" + id + "」が、団体マスタにありません" : "F列の団体IDが、空（または形が違います）"));
  });
  return n;
}

/**
 * 申込シートの1行（団体ID・プラン・オプションは、行の内容どおり）を、団体マスタ・団体管理に反映する。
 * 団体IDが団体マスタにないときは、何もしないで null。反映したら、メモ（"" または説明）を返す。
 * startDate … お試しの開始日（Date。省略で、今日）
 */
function svcApplyRow_(ss, sh, rowNo, startDate) {
  const org = ss.getSheetByName(FORM_ORG_SHEET);
  if (!org || org.getLastRow() <= FORM_ORG_HEADER_ROW) return null;
  const r = sh.getRange(rowNo, 1, 1, SVC_HEAD.length).getValues()[0];
  const tz = "Asia/Tokyo";
  const orgId = String(r[5]).trim();
  if (!/^org_\d+$/.test(orgId)) return null;
  const orgRow = svcOrgRow_(org, orgId);
  if (!orgRow) return null;
  const single = String(r[6]).trim() === "単発コース";
  const paid = String(r[6]).trim() === "LINE投稿";
  const chi = String(r[7]).trim() === "はい", sns = String(r[8]).trim() === "はい";
  const setFlag = function (title, on) { org.getRange(orgRow, orgCol_(org, title, true)).setValue(on ? "はい" : "いいえ"); };
  setFlag(ORG_SET_LINEPLAN, paid || single); // 「読むだけ」は「いいえ」（団体ホームの、LINE発信設定とイベント登録が、使えなくなる）
  setFlag(ORG_SET_AI, paid && chi);
  setFlag(ORG_SET_SNS, paid && sns);
  let memo = "";
  if (single) { // 単発コース：団体管理の契約の種類を「単発」に（期限なし・お試しなし）
    try { sgEnsureSheets_(ss); } catch (e) { console.error(e); }
    syncAdminPanel_(ss);
    const ad1 = ss.getSheetByName(ADMIN_SHEET), arow1 = svcAdminRow_(ad1, orgId);
    if (!arow1) memo = "団体管理シートに団体が見つかりません（契約は、手で設定してください）";
    else {
      ad1.getRange(arow1, 6, 1, 2).setValues([[SG_PLAN, ""]]);
      sh.getRange(rowNo, 11).setValue("");
      sh.getRange(rowNo, 14).setValue("");
      memo = "単発コースにしました";
    }
    sh.getRange(rowNo, 17).setValue(Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm") + "（" + memo + "）");
    return memo;
  }
  // お試しを使ったことがあるか＝この団体の、ほかの申込の行に、お試しの記録があるか（団体管理シートは、新しい団体を、はじめから「お試し」にするため、シートの契約の種類だけでは、判断できない）
  const trialUsed = svcTrialUsed_(sh, rowNo, orgId);
  if (!paid && !single) {
    // 「読むだけ」：自動で入った「お試し」は、使っていないので、外す（あとで、LINE投稿に変えるときに、お試しが付く）
    const ad0 = ss.getSheetByName(ADMIN_SHEET);
    const arow0 = svcAdminRow_(ad0, orgId);
    if (arow0 && !trialUsed && String(ad0.getRange(arow0, 6).getValue()).trim() === SVC_TRIAL_PLAN) {
      ad0.getRange(arow0, 6, 1, 2).clearContent();
      memo = "自動で入っていた「お試し」を外しました（読むだけのため）";
    }
  }
  if (paid) {
    svcEnsurePlan_(ss);
    const start = startDate instanceof Date ? startDate : new Date();
    syncAdminPanel_(ss); // 団体マスタの新しい団体を、団体管理シートに足す
    const ad = ss.getSheetByName(ADMIN_SHEET);
    const arow = svcAdminRow_(ad, orgId);
    if (arow) {
      const cur = String(ad.getRange(arow, 6).getValue()).trim();
      // お試しは、団体につき、最初の1回だけ。契約の種類が、すでに入っている団体（お試し・3か月など）は、契約を変えない。
      // （同じ申込を、やり直して処理するとき＝この行に、お試しの終了日が、すでにあるときだけは、お試しの開始日を、直せる）
      if (cur && !(cur === SVC_TRIAL_PLAN && (String(r[13]).trim() || !trialUsed))) {
        sh.getRange(rowNo, 11).setValue("お試しなし（契約済み）");
        sh.getRange(rowNo, 14).setValue("");
        memo = SVC_NO_TRIAL_MEMO;
      } else {
        ad.getRange(arow, 6, 1, 2).setValues([[SVC_TRIAL_PLAN, start]]);
        sh.getRange(rowNo, 14).setValue(Utilities.formatDate(addMonths_(start, 1), tz, "yyyy-MM-dd"));
        memo = "お試し開始";
      }
    } else memo = "団体管理シートに団体が見つかりません（契約は、手で設定してください）";
  }
  sh.getRange(rowNo, 17).setValue(Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm") + (memo ? "（" + memo + "）" : ""));
  return memo;
}

/** この団体の、ほかの申込の行（rowNo 以外）に、お試し（1か月無料）の記録があるか */
function svcTrialUsed_(sh, rowNo, orgId) {
  if (sh.getLastRow() < 2) return false;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, SVC_HEAD.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (i + 2 === rowNo || String(rows[i][5]).trim() !== orgId) continue;
    if (String(rows[i][10]).trim() === "1か月無料" || String(rows[i][13]).trim()) return true;
  }
  return false;
}

function svcOrgRow_(org, orgId) {
  const rows = rv_(org, FORM_ORG_HEADER_ROW + 1, 1, org.getLastRow() - FORM_ORG_HEADER_ROW, 1);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]).trim() === orgId) return i + FORM_ORG_HEADER_ROW + 1;
  return 0;
}

function svcAdminRow_(ad, orgId) {
  if (!ad || ad.getLastRow() < 2) return 0;
  const rows = rv_(ad, 2, 1, ad.getLastRow() - 1, 1);
  for (let i = 0; i < rows.length; i++) if (String(rows[i][0]).trim() === orgId) return i + 2;
  return 0;
}

/** メニュー用：完了にした申込を、いますぐ、団体マスタに反映する */
function svcReflectNow() {
  const info = { skipped: [] };
  const n = svcReflect_(SpreadsheetApp.getActiveSpreadsheet(), info);
  const msg = "団体マスタに反映した申込：" + n + " 件" + (info.skipped.length ? "\n\n反映できなかった「完了」の行（" + info.skipped.length + " 件）：\n" + info.skipped.slice(0, 10).join("\n") + "\n\n→ 「サービス申込：選んだ申込を、処理する（ポップアップ）」で、団体を選んで、処理してください。" : "\n（対象は、団体IDが入っていて、団体マスタと一致する、「完了」の行です。反映済みの行は、数えません）");
  console.log(msg);
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) {}
}


// ---------------------------------------------------------------- 事務局の処理ページ（admin.html）
// 申込のメールに、この申込だけを開く、専用のURLを付ける。URLの合言葉（トークン）は、申込IDと、スクリプト プロパティ SVC_ADMIN_KEY から作る
// （メールを受け取った事務局だけが開ける。キーを消すと、これまでのURLは、すべて使えなくなる）。個人情報が見えるので、URLは、他の人に教えない。
const ADMIN_PAGE_URL = "https://isespst-lgtm.github.io/line-event-miniapp/admin.html";

function svcAdmKey_() {
  const props = PropertiesService.getScriptProperties();
  let k = props.getProperty("SVC_ADMIN_KEY");
  if (!k) { k = Utilities.getUuid() + Utilities.getUuid(); props.setProperty("SVC_ADMIN_KEY", k); }
  return k;
}
function svcAdmToken_(id) {
  const sig = Utilities.computeHmacSha256Signature("svcadm|" + id, svcAdmKey_());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, "").slice(0, 32);
}
function svcAdmUrl_(id) { return ADMIN_PAGE_URL + "?id=" + encodeURIComponent(id) + "&t=" + svcAdmToken_(id); }

/** 合言葉を確かめる。問題があれば { err }、よければ { ss, sh, rowNo, id } */
function svcAdmAuth_(p) {
  const cache = CacheService.getScriptCache();
  const fails = parseInt(cache.get("svcadm_fail") || "0", 10);
  if (fails >= 20) return { err: "busy" };
  const id = String(p.id || "").trim(), t = String(p.t || "").trim();
  if (!/^svc_\d+$/.test(id) || !t || t !== svcAdmToken_(id)) {
    cache.put("svcadm_fail", String(fails + 1), 600);
    return { err: "unauthorized" };
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SVC_SHEET);
  if (!sh || sh.getLastRow() < 2) return { err: "not_found" };
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]).trim() === id) return { ss: ss, sh: sh, rowNo: i + 2, id: id };
  return { err: "not_found" };
}

function svcAdmGet_(p) {
  const au = svcAdmAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  svcSheet_(au.ss);
  return out_({ ok: true, data: svcDialogData_(au.ss, au.sh, au.rowNo) });
}

function svcAdmProcess_(p) {
  const au = svcAdmAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const r = svcProcess({
    row: au.rowNo, org: String(p.org || ""), plan: String(p.plan || ""), chirashi: String(p.chirashi) === "1", sns: String(p.sns) === "1",
    start: String(p.start || ""), fee: String(p.fee || ""), waive: String(p.waive || ""), waivetext: String(p.waivetext || ""),
    mail: String(p.mail) === "1", memo: String(p.memo || "")
  });
  return out_(r);
}

/** メニュー：選んだ申込の、事務局の処理ページのURLを、表示する */
function svcShowAdminUrl() {
  const ss = SpreadsheetApp.getActiveSpreadsheet(), ui = SpreadsheetApp.getUi();
  const sh = ss.getActiveSheet();
  if (sh.getName() !== SVC_SHEET) { ui.alert("「" + SVC_SHEET + "」シートの、申込の行を選んでから、もう一度、実行してください。"); return; }
  const id = String(sh.getRange(sh.getActiveRange().getRow(), 1).getValue()).trim();
  if (!/^svc_\d+$/.test(id)) { ui.alert("申込の行（2行目以降）を選んでください。"); return; }
  ui.alert("この申込（" + id + "）の、処理ページのURLです。\n（個人情報が見えるページです。事務局以外には、教えないでください）\n\n" + svcAdmUrl_(id));
}

// ---------------------------------------------------------------- 事務局：選んだ申込を、ポップアップで処理する

/** メニュー：「サービス申込」シートで申込の行を選んでから実行 → ポップアップで確認・入力 → OK で、登録・反映・完了まで */
function svcOpenProcess() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  const sh = ss.getActiveSheet();
  if (sh.getName() !== SVC_SHEET) { ui.alert("「" + SVC_SHEET + "」シートの、処理したい申込の行を選んでから、もう一度、実行してください。"); return; }
  const rowNo = sh.getActiveRange().getRow();
  if (rowNo < 2 || !String(sh.getRange(rowNo, 1).getValue()).trim()) { ui.alert("申込の行（2行目以降）を選んでから、もう一度、実行してください。"); return; }
  const data = svcDialogData_(ss, sh, rowNo);
  const html = '<!DOCTYPE html><html><head><base target="_top"><meta charset="utf-8"><style>' +
    'body{font-family:sans-serif;font-size:14px;margin:12px;color:#222}h3{margin:14px 0 6px;font-size:15px;color:#1f7a55}' +
    '.box{background:#f3f8f5;border-radius:6px;padding:8px 10px;line-height:1.6}label.o{display:block;margin:5px 0;padding:6px 8px;border:1px solid #cfe3d8;border-radius:6px;cursor:pointer}' +
    'input[type=text],input[type=date],textarea{width:100%;box-sizing:border-box;padding:6px;font-size:14px;border:1px solid #bbb;border-radius:4px}' +
    '.h{color:#666;font-size:12px}.warn{background:#fff3cd;border-radius:6px;padding:8px;margin:8px 0;font-size:13px}' +
    'button{padding:10px 18px;font-size:14px;border-radius:6px;border:1px solid #2e7d5b;background:#2e7d5b;color:#fff;cursor:pointer}button.c{background:#fff;color:#2e7d5b}' +
    '#msg{margin-top:10px;white-space:pre-wrap}.err{color:#c0392b}.ok{color:#1f7a55;font-weight:bold}</style></head><body>' +
    '<h3>申込の内容</h3><div class="box" id="info"></div><div id="warn"></div>' +
    '<h3>① どの団体ですか</h3><div id="orgs"></div>' +
    '<h3>② 初回の登録料（500円・はじめて登録する団体だけ）</h3><div class="box"><select id="fee"><option>未入金</option><option>入金済</option><option>不要</option><option>免除</option><option>要確認</option></select> <span class="h">「新しい団体として登録」を選ぶと、「未入金」になります。入金は、事務局が確認してから、「入金済」に。「免除」は、理由を選びます。</span>' +
    '<div id="waivebox" style="display:none;margin-top:8px"><b>免除の理由</b><br><select id="waive"></select><input type="text" id="waivetext" placeholder="理由を書いてください（「その他」のとき）" style="margin-top:6px;display:none"></div></div>' +
    '<h3>③ プラン <span class="h">（申込者の希望。必要なら、直せます）</span></h3>' +
    '<label class="o"><input type="radio" name="plan" value="read"> 1　読むだけ（無料）</label>' +
    '<label class="o"><input type="radio" name="plan" value="single"> 2　単発コース（基本料金なし・使ったときだけ。月ごとにまとめて請求）</label>' +
    '<label class="o"><input type="radio" name="plan" value="line"> 3　LINE投稿（3か月 2,000円・はじめの1か月は無料）</label>' +
    '<label class="o" style="margin-left:22px"><input type="checkbox" id="chirashi"> 4　＋チラシ取込（＋2,000円）</label>' +
    '<label class="o" style="margin-left:22px"><input type="checkbox" id="sns"> 5　＋SNS投稿（＋3,000円）</label>' +
    '<div id="trialbox"><h3>④ お試し（1か月）の開始日</h3><input type="date" id="start"></div>' +
    '<h3>⑤ 申込者へのメール</h3><label class="o"><input type="checkbox" id="mail" checked> 設定が済んだことを、申込者にメールで知らせる</label>' +
    '<h3>メモ <span class="h">（事務局の記録用）</span></h3><input type="text" id="memo">' +
    '<div id="msg"></div><p><button id="go">OK（登録して、完了にする）</button> <button class="c" onclick="google.script.host.close()">やめる</button></p>' +
    '<script>var D=' + JSON.stringify(data).replace(/</g, "\\u003c") + ';' +
    'function E(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;",\'"\':"&quot;"}[c];});}' +
    'var $=function(i){return document.getElementById(i);};' +
    '$("info").innerHTML="受付ID："+E(D.id)+"（"+E(D.at)+"）<br>団体名："+E(D.name)+"<br>担当者："+E(D.contact)+"　メール："+E(D.email)+"<br>ご要望："+E(D.note||"（なし）");' +
    'if(D.reflected)$("warn").innerHTML="<div class=\\"warn\\">この申込は、すでに反映済みです（"+E(D.reflected)+"）。もう一度OKを押すと、設定を、上書きします。</div>";' +
    'var h="";if(D.cur&&D.cur.kind==="id")h+="<label class=\\"o\\"><input type=\\"radio\\" name=\\"org\\" value=\\""+E(D.orgId)+"\\" checked> "+E(D.cur.text)+"</label>";' +
    'else if(D.orgId)h+="<div class=\\"warn\\">入力された団体ID「"+E(D.orgId)+"」は、団体マスタに、ありません。</div>";' +
    'D.cands.forEach(function(c){if(D.cur&&D.cur.kind==="id"&&c.id===D.orgId)return;h+="<label class=\\"o\\"><input type=\\"radio\\" name=\\"org\\" value=\\""+E(c.id)+"\\"> 登録済み：<b>"+E(c.id)+" "+E(c.name)+"</b>　<span class=\\"h\\">（"+E(c.why)+"）</span></label>";});' +
    'h+="<label class=\\"o\\"><input type=\\"radio\\" name=\\"org\\" value=\\"__new\\"> 新しい団体として、いま登録する　<span class=\\"h\\">（登録コードが、申込者に、メールで届きます。団体の確認は、事務局で済ませてから）</span></label>";' +
    'h+="<label class=\\"o\\"><input type=\\"radio\\" name=\\"org\\" value=\\"__hand\\"> 団体IDを、手で入れる：<input type=\\"text\\" id=\\"hand\\" placeholder=\\"org_012\\" style=\\"width:130px\\"></label>";' +
    '$("orgs").innerHTML=h;$("fee").value=D.fee||"要確認";var wsel=$("waive"),wv=D.waive||"",lastR=D.reasons[D.reasons.length-1];D.reasons.forEach(function(x){var o=document.createElement("option");o.textContent=x;wsel.appendChild(o);});if(wv){if(D.reasons.indexOf(wv)>=0)wsel.value=wv;else{wsel.value=lastR;$("waivetext").value=wv.replace(/^その他[：:]/,"");}}function wref(){$("waivebox").style.display=$("fee").value==="免除"?"block":"none";$("waivetext").style.display=wsel.value===lastR?"block":"none";}$("fee").onchange=wref;wsel.onchange=wref;wref();document.querySelectorAll("input[name=org]").forEach(function(e){e.onchange=function(){if($("fee").value==="免除"){}else if(e.value==="__new")$("fee").value="未入金";else if(e.value!=="__hand"&&D.fee==="未入金")$("fee").value="不要";};});' +
    'document.querySelector("input[name=plan][value="+D.plan+"]").checked=true;$("chirashi").checked=D.chirashi;$("sns").checked=D.sns;$("start").value=D.start;$("memo").value=D.memo||"";' +
    'function ref(){var p=document.querySelector("input[name=plan]:checked").value;$("chirashi").disabled=$("sns").disabled=(p!=="line");if(p!=="line"){$("chirashi").checked=false;$("sns").checked=false;}$("trialbox").style.display=p==="line"?"block":"none";}' +
    'document.querySelectorAll("input[name=plan]").forEach(function(e){e.onchange=ref;});ref();' +
    '$("go").onclick=function(){var b=this,m=$("msg");m.className="";m.textContent="";var o=document.querySelector("input[name=org]:checked");if(!o){m.className="err";m.textContent="どの団体か、選んでください。";return;}' +
    'var v=o.value,hand=$("hand").value.trim();if(v==="__hand"){if(!/^org_\\d+$/.test(hand)){m.className="err";m.textContent="団体IDは、org_012 のような形で入れてください。";return;}v=hand;}' +
    'var q={row:D.row,org:v,plan:document.querySelector("input[name=plan]:checked").value,chirashi:$("chirashi").checked,sns:$("sns").checked,start:$("start").value,fee:$("fee").value,waive:$("waive").value,waivetext:$("waivetext").value,mail:$("mail").checked,memo:$("memo").value};' +
    'b.disabled=true;m.textContent="処理しています…";' +
    'google.script.run.withSuccessHandler(function(r){if(r.ok){m.className="ok";m.textContent=r.msg;b.style.display="none";}else{m.className="err";m.textContent=r.msg;b.disabled=false;}})' +
    '.withFailureHandler(function(e){m.className="err";m.textContent="処理できませんでした: "+e;b.disabled=false;}).svcProcess(q);};' +
    '<\/script></body></html>';
  ui.showModalDialog(HtmlService.createHtmlOutput(html).setWidth(640).setHeight(760), "申込を処理する（" + data.id + "）");
}

/** 申込の1行の、処理画面（ポップアップ・事務局の処理ページ）に出す内容 */
function svcDialogData_(ss, sh, rowNo) {
  svcSheet_(ss);
  const r = sh.getRange(rowNo, 1, 1, SVC_HEAD.length).getValues()[0];
  const orgId = String(r[5]).trim(), name = String(r[2]).trim(), email = String(r[4]).trim();
  const cur = orgId ? svcMatch_(ss, orgId, name, email) : null;
  const cand = svcMatch_(ss, "", name, email).orgs; // 団体名・メールが同じ団体
  return {
    row: rowNo, id: String(r[0]), at: svcFmt_(r[1]), name: name, contact: String(r[3]), email: email, note: String(r[11]),
    plan: String(r[6]).trim() === "LINE投稿" ? "line" : String(r[6]).trim() === "単発コース" ? "single" : "read", chirashi: String(r[7]).trim() === "はい", sns: String(r[8]).trim() === "はい",
    orgId: orgId, cur: cur ? { kind: cur.kind, text: cur.text } : null,
    cands: cand.map(function (c) { return { id: c.id, name: c.name, why: c.why || "" }; }),
    state: String(r[12]).trim(), reflected: String(r[16]).trim(), memo: String(r[14]), fee: String(r[18] || "").trim() || svcFeeFor_(cur || svcMatch_(ss, "", name, email))[1], feeAmt: SVC_REG_FEE, waive: String(r[19] || "").trim(), reasons: SVC_WAIVE_REASONS,
    start: Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd")
  };
}

function svcFmt_(v) { return v instanceof Date ? Utilities.formatDate(v, "Asia/Tokyo", "yyyy-MM-dd HH:mm") : String(v || ""); }

/** ポップアップから呼ばれる：団体の確定（必要なら新規登録）→ 申込の行を更新 → 反映 → 「完了」 → 申込者にメール */
function svcProcess(q) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SVC_SHEET);
  const rowNo = parseInt(q.row, 10);
  if (!sh || !(rowNo >= 2) || !String(sh.getRange(rowNo, 1).getValue()).trim()) return { ok: false, msg: "申込の行が、見つかりません。" };
  if (q.plan !== "read" && q.plan !== "line" && q.plan !== "single") return { ok: false, msg: "プランを選んでください。" };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, msg: "ほかの処理が動いています。少し待って、もう一度、OKを押してください。" };
  try {
    svcSheet_(ss);
    const r = sh.getRange(rowNo, 1, 1, SVC_HEAD.length).getValues()[0];
    const name = String(r[2]).trim(), contact = String(r[3]).trim(), email = String(r[4]).trim();
    const tz = "Asia/Tokyo";
    let orgId = String(q.org || "").trim(), reg = null, note = [];
    if (orgId === "__new") {
      if (!name || !email) return { ok: false, msg: "団体名かメールアドレスが空です。" };
      reg = registerOrg_(ss, { name: name, contact: contact, email: normMail_(email), home: "" });
      orgId = reg.orgId;
      note.push("新しい団体として登録しました（" + orgId + "）");
    } else {
      if (!/^org_\d+$/.test(orgId)) return { ok: false, msg: "団体IDが正しくありません。" };
      if (!svcOrgRow_(ss.getSheetByName(FORM_ORG_SHEET), orgId)) return { ok: false, msg: "団体ID「" + orgId + "」は、団体マスタにありません。" };
    }
    let start = new Date();
    if (q.plan === "line" && String(q.start || "").trim()) {
      start = new Date(String(q.start).trim() + "T00:00:00+09:00");
      if (isNaN(start.getTime())) return { ok: false, msg: "お試しの開始日が、正しくありません。" };
    }
    const chi = q.plan === "line" && !!q.chirashi, sns = q.plan === "line" && !!q.sns;
    const total = q.plan === "line" ? SVC_PRICE.line + (chi ? SVC_PRICE.chirashi : 0) + (sns ? SVC_PRICE.sns : 0) : "";
    sh.getRange(rowNo, 6).setValue(orgId);
    sh.getRange(rowNo, 7, 1, 5).setValues([[q.plan === "line" ? "LINE投稿" : q.plan === "single" ? "単発コース" : "読むだけ", chi ? "はい" : "", sns ? "はい" : "", total, q.plan === "line" ? "1か月無料" : ""]]);
    sh.getRange(rowNo, 13).setValue("完了");
    const feeSt = SVC_FEE_STATES.indexOf(String(q.fee)) >= 0 ? String(q.fee) : "要確認";
    let reason = "";
    if (feeSt === "免除") {
      const w = String(q.waive || "").trim(), wt = String(q.waivetext || "").trim();
      if (SVC_WAIVE_REASONS.indexOf(w) < 0) return { ok: false, msg: "免除の理由を選んでください。" };
      if (w === SVC_WAIVE_REASONS[SVC_WAIVE_REASONS.length - 1]) {
        if (!wt) return { ok: false, msg: "免除の理由（その他）を、書いてください。" };
        reason = "その他：" + wt.slice(0, 100);
      } else reason = w;
    }
    sh.getRange(rowNo, 18, 1, 3).setValues([[feeSt === "未入金" || feeSt === "入金済" ? SVC_REG_FEE : "", feeSt, reason]]);
    sh.getRange(rowNo, 17).setValue(""); // 反映し直す
    const memo = svcApplyRow_(ss, sh, rowNo, start);
    if (memo === null) return { ok: false, msg: "団体マスタへの反映ができませんでした（団体IDを、ご確認ください）。" };
    const trialOn = q.plan === "line" && memo !== SVC_NO_TRIAL_MEMO;
    if (memo) note.push(memo);
    const m = String(q.memo || "").trim();
    if (m !== String(r[14])) sh.getRange(rowNo, 15).setValue(m);
    let mailMsg = "";
    if (q.mail) {
      try { svcDoneMail_(ss, { name: name, contact: contact, email: normMail_(email), orgId: orgId, plan: q.plan, chirashi: chi, sns: sns, total: total, reg: reg, start: start, fee: feeSt, trial: trialOn }); mailMsg = "申込者に、メールで知らせました。"; }
      catch (e) { console.error("完了メールに失敗: " + e); mailMsg = "（申込者へのメールは、送れませんでした。別の方法で、お知らせください）"; }
    } else if (reg) mailMsg = "（新しく登録した団体の登録コードは、メールで送っていません。団体マスタのH列を見て、お知らせください）";
    if (feeSt === "免除") note.push("初回の登録料は、免除（" + reason + "）");
    if (feeSt === "未入金") note.push("初回の登録料 " + SVC_REG_FEE + "円は、未入金です（入金を確認したら、シートの「登録料の入金」を「入金済」に）");
    return { ok: true, msg: "完了しました。\n団体：" + orgId + " " + name + "\n" + (note.length ? note.join("／") + "\n" : "") + (trialOn ? "お試しの終了日：" + Utilities.formatDate(addMonths_(start, 1), tz, "yyyy-MM-dd") + "\n" : "") + mailMsg };
  } catch (e) {
    console.error(e);
    return { ok: false, msg: "処理できませんでした: " + e };
  } finally {
    lock.releaseLock();
  }
}

/** 申込者への、完了のメール。新しい団体は、登録コードのメール（団体登録と同じもの）も、送る */
function svcDoneMail_(ss, a) {
  if (a.reg) mailRegistered_(ss, a.name, a.contact, a.email, a.reg);
  const office = OFFICE_MAIL || Session.getEffectiveUser().getEmail();
  const planText = svcPlanText_({ plan: a.plan, chirashi: a.chirashi, sns: a.sns });
  const tz = "Asia/Tokyo";
  const trial = a.plan === "line" && a.trial ? "お試し（無料）の期間：" + Utilities.formatDate(a.start, tz, "yyyy年M月d日") + " 〜 " + Utilities.formatDate(new Date(addMonths_(a.start, 1).getTime() - 86400000), tz, "yyyy年M月d日") + "\nお試しのあとも続けるかどうかは、そのときに、あらためて、ご確認します（自動では、お支払いは、始まりません）。\n" + "お試しの期間中は、LINE投稿・チラシ取込を、無料でお使いいただけます（追加のお申し込みは、いりません）。SNS投稿は、ご希望の場合に、事務局が、別に、設定します。お試しのあとは、お申し込みの内容に戻ります。\n" + "\n" : "";
  MailApp.sendEmail({
    to: a.email, name: "地域イベント情報発信「おいない」", replyTo: office,
    subject: "【おいない】ご利用の設定が、できました",
    body: a.contact + " 様\n\nお申し込みの内容で、ご利用の設定をしました。\n\n団体：" + a.name + "（" + a.orgId + "）\n\nプラン：\n" + planText + "\n\n" + trial +
      (a.fee === "未入金" ? "■ 初回の登録料\n" + SVC_REG_FEE + "円（税込・1回だけ）です。お支払い方法は、事務局から、あらためて、ご案内します。\n\n" : "") +
      "■ 団体ホーム（イベントの登録は、ここから）\n" + ORG_HOME_URL + "\n" + (a.reg ? "登録コードは、別にお送りしたメールに、書いてあります。\n" : "登録コードは、これまでと同じものを、お使いください。\n") +
      "\nご不明な点は、このメールに、そのままご返信ください。\n\n特定非営利活動法人いせコンビニネット　おいない事務局\n" + office
  });
}


/** 照合の結果から、初回の登録料と入金の状態を決める。[金額 or "", 状態] */
function svcFeeFor_(m) {
  const k = m ? m.kind : "";
  if (k === "id") return ["", "不要"];
  if (k === "new") return [SVC_REG_FEE, "未入金"];
  return ["", "要確認"];
}

/**
 * 団体ホーム用API（登録団体が、自分の団体の情報を見る・設定する・イベントを直す）
 *
 * 呼び出し: gas_apply_api.gs の doPost へ POST
 *   団体ホーム（org.html）: action=org_home / org_settings / org_event / org_event_create / org_event_status / org_cancel, code=登録コード
 *   ミニアプリの配信設定（index.html）: action=sub_get / sub_set, id_token=LINEのIDトークン
 *   doPost の先頭付近（const p = ...; の次の行）に、次の1行を入れておく:
 *     if (/^(org|sub)_/.test(String(p.action || ""))) return orgApi_(p);
 *
 * 団体マスタには、次の見出しが、自動で追加される（H列の右に作られる）:
 *   申込通知メール、通知先メール、LINE新着配信、LINEにチラシを付ける、LINE一言メッセージ
 *   （する／しない の項目は、空欄のとき「する」）
 *
 * 守り: 登録コードの入力ミスが、10分間に合計20回を超えたら、いったん受け付けない（総当たり対策）。
 *       LINEユーザーIDは返さない。自団体のイベント・申込者以外は、読むことも、直すこともできない。
 */

const ORG_SET_NOTIFY = "申込通知メール";
const ORG_SET_NOTIFY_TO = "通知先メール";
const ORG_FIRST_LOGIN = "初回ログイン"; // 団体が、はじめて団体ホームを開いた日時（自動で記録。空欄の団体は、次に開いたときに、ようこその表示が出る）
const ORG_SET_LINE = "LINE新着配信";
const ORG_SET_LINEPLAN = "LINE投稿";     // 団体マスタの列。「いいえ」＝「読むだけ」のプラン（LINEの配信設定・イベント登録を使わない）。空欄・「はい」は、LINE投稿が使える
const ORG_SET_FLYER = "LINEにチラシを付ける"; // する／しない。空欄は「する」
const ORG_HOME_COL = "ホームページ";           // 団体マスタの列。登録のときに聞いた、団体のホームページ（またはSNS）のURL。イベント登録の入力欄の初期値になる
const EV_COL_HOME = 21;                       // イベントシートのU列（ホームページのURL）
const EV_HOME_HEAD = "ホームページ";
// 申込方法（イベントシートの Y〜AC 列）。空欄＝ミニアプリで申込（これまでどおり）
const EV_COL_APPLY = 25;                      // Y列：申込方法（app,mail,url,tel,none をカンマ区切り。複数可。none は単独）
const EV_COL_APPLY_MAIL = 26;                 // Z列：申込のメールアドレス（mail を選んだとき）
const EV_COL_APPLY_URL = 27;                  // AA列：申込のURL（url を選んだとき）
const EV_COL_APPLY_TEL = 28;                  // AB列：申込の電話番号（tel を選んだとき）
const EV_COL_APPLY_MEMO = 29;                 // AC列：申込のメモ（受付時間・窓口・その他の方法を、文章で）
const APPLY_METHODS = ["app", "mail", "url", "tel", "none"];
/** イベントの行から、申込方法の一覧を返す（空欄は、["app"]） */
function applyMethods_(r) { return applyListFrom_(r[EV_COL_APPLY - 1]); }
/** 「app,mail」のような文字列から、申込方法の一覧を作る（空欄は ["app"]。none は単独） */
function applyListFrom_(v) {
  const t = String(v || "").split(/[,、]/).map(function (x) { return x.trim(); })
    .filter(function (x, i, a) { return APPLY_METHODS.indexOf(x) >= 0 && a.indexOf(x) === i; });
  if (t.indexOf("none") >= 0) return ["none"];
  return t.length ? t : ["app"];
}
/** 申込方法の入力を調べる。問題がなければ ""、あれば、その項目名を返す */
function applyCheck_(L, mail, url, tel, memo) {
  if (L.indexOf("mail") >= 0 && (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(mail) || mail.length > 100)) return "申込のメールアドレス";
  if (L.indexOf("url") >= 0 && (!/^https:\/\/\S+$/.test(url) || url.length > 500)) return "申込のURL（https:// で始まるもの）";
  if (L.indexOf("tel") >= 0 && !/^[0-9+\-() ]{6,20}$/.test(tel)) return "申込の電話番号（数字とハイフンで）";
  if (memo.length > 100) return "申込のメモ（100文字まで）";
  return "";
}
// 団体ごとの、申込方法の初期値（団体マスタの列。新しいイベントを登録するとき、はじめから選ばれる）
const ORG_SET_APPLY = "申込方法の初期値", ORG_SET_APPLY_MAIL = "申込メールの初期値", ORG_SET_APPLY_URL = "申込URLの初期値", ORG_SET_APPLY_TEL = "申込電話の初期値", ORG_SET_APPLY_MEMO = "申込メモの初期値";
/** 公開してよい、申込方法の情報（ミニアプリの画面・配信用） */
function applyInfo_(r) {
  const m = applyMethods_(r);
  return { methods: m,
    mail: m.indexOf("mail") >= 0 ? String(r[EV_COL_APPLY_MAIL - 1] || "").trim() : "",
    url: m.indexOf("url") >= 0 ? String(r[EV_COL_APPLY_URL - 1] || "").trim() : "",
    tel: m.indexOf("tel") >= 0 ? String(r[EV_COL_APPLY_TEL - 1] || "").trim() : "",
    memo: String(r[EV_COL_APPLY_MEMO - 1] || "").trim() };
}
/** LINEの配信・SNSに添える、申込方法の短い説明（ミニアプリだけのときは、空） */
function applyLine_(r) {
  const m = applyMethods_(r);
  if (m.length === 1 && m[0] === "app") return "";
  if (m[0] === "none") return "申込：不要（当日、そのままご参加ください）";
  const names = { app: "ミニアプリ", mail: "メール", url: "申込ページ", tel: "電話" };
  return "申込方法：" + m.map(function (x) { return names[x]; }).join("・");
}
/** 配信のボタンの名前 */
function applyButtonLabel_(r) {
  const m = applyMethods_(r);
  if (m[0] === "none") return "詳細を見る（申込不要）";
  if (m.indexOf("app") < 0) return "詳細・申込方法を見る";
  return "詳細・お申し込み";
}
const EV_COL_FIELD = 23;                      // イベントシートのW列（このイベントの分野。「、」区切り。空欄は、団体の活動分野を使う）
const EV_FIELD_HEAD = "分野";
const ORG_SET_FIELD = "活動分野";             // 団体の活動分野（ORG_FIELDS から、3つまで。「、」区切り）
const ORG_FIELDS = ["子育て・教育", "福祉・健康", "防災・安全", "文化・芸術", "スポーツ", "環境", "産業・まちづくり", "IT・デジタル", "中間支援", "その他"];
const ORG_FIELDS_MAX = 3;                    // 1団体が選べる活動分野の数

/** 活動分野の文字列（「、」区切り）→ 配列（一覧にあるものだけ） */
function parseFields_(v) {
  return String(v || "").split(/[、,]/).map(function (x) { return x.trim(); })
    .filter(function (x, i, a) { return ORG_FIELDS.indexOf(x) >= 0 && a.indexOf(x) === i; });
}
const ORG_SET_NOTE = "LINE一言メッセージ";     // 配信の文面に添える、短いひとこと（80文字まで）
const ORG_HOME_URL = "https://isespst-lgtm.github.io/line-event-miniapp/org.html";

function orgApi_(p) {
  const a = String(p.action || "");
  if (a === "org_home") { rvOn_(); try { return orgHome_(p); } finally { rvOff_(); } } // 団体ホームの表示のあいだだけ、シートの読み込みを、使い回す（速くするため）
  if (a === "org_settings") return orgSaveSettings_(p);
  if (a === "org_home_url") return orgSaveHomeUrl_(p); // イベントの登録画面から、団体のホームページのURLだけを登録する
  if (a === "org_event") return orgSaveEvent_(p);
  if (a === "org_event_create") return orgCreateEvent_(p);
  if (a === "org_flyer_read") return orgFlyerRead_(p); // チラシ画像から、AIで、イベントの内容を読み取る（gas_flyer_ai.gs）
  if (a === "org_flyer_restyle") return orgFlyerRestyle_(p); // 「詳細」の文章を、選んだスタイルで書き直す（画像は、読み直さない。gas_flyer_ai.gs）
  if (a === "org_event_status") return orgSetEventStatus_(p);
  if (a === "org_cancel") return orgCancelApplicant_(p);
  if (a === "sub_get") return subGet_(p);   // LINEの利用者が、自分の配信設定を見る
  if (a === "sub_set") return subSet_(p);   // LINEの利用者が、自分の配信設定を変える
  if (a === "rep_event") return repEvent_(p); // LINEの利用者が、イベントを通報する（gas_safety.gs）
  return out_({ ok: false, error: "invalid" });
}

/** 登録コードで団体を探す。見つからないときは失敗を数える */
function orgAuth_(p) {
  const cache = CacheService.getScriptCache();
  const fails = parseInt(cache.get("orghome_fail") || "0", 10);
  if (fails >= 20) return { err: "busy" };
  const code = String(p.code || "").trim();
  if (!code || code.length > 64) return { err: "invalid" };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  const last = sh.getLastRow();
  if (last > FORM_ORG_HEADER_ROW) {
    const rows = rv_(sh, FORM_ORG_HEADER_ROW + 1, 1, last - FORM_ORG_HEADER_ROW, FORM_ORG_COL_CODE);
    for (let i = 0; i < rows.length; i++) {
      if (String(rows[i][FORM_ORG_COL_CODE - 1]).trim() === code && String(rows[i][5]).trim() === "利用中") {
        const panel = orgPanel_(ss, String(rows[i][0]).trim()); // 事務局の設定パネル（団体管理シート）
        if (!panel.active) return { err: "suspended" };
        return {
          ss: ss, sh: sh, row: FORM_ORG_HEADER_ROW + 1 + i, panel: panel,
          org: { id: String(rows[i][0]).trim(), name: String(rows[i][1]).trim(), contact: String(rows[i][2]).trim(), email: String(rows[i][3]).trim() }
        };
      }
    }
  }
  cache.put("orghome_fail", String(fails + 1), 600);
  return { err: "unauthorized" };
}

/** 団体マスタの、見出し名から列番号を返す。create=true で、なければ作る */
// ── 読み込みの使い回し（団体ホームの表示のあいだだけ有効。書き込みの前後で、古い内容を使わないよう、書くときは rvClear_ を呼ぶ）
var RV_ = null;
function rvOn_() { RV_ = {}; }
function rvOff_() { RV_ = null; }
function rvClear_(sh) { if (RV_) delete RV_[sh.getName()]; }
/** sh.getRange(r, c, nr, nc).getValues() の代わり。有効なときは、シートを1回だけ丸ごと読み、あとは、そこから切り出す */
function rv_(sh, r, c, nr, nc) {
  if (!RV_) return sh.getRange(r, c, nr, nc).getValues();
  const key = sh.getName();
  let m = RV_[key];
  if (!m) { const lr = sh.getLastRow(); m = RV_[key] = lr >= 1 ? sh.getRange(1, 1, lr, sh.getMaxColumns()).getValues() : []; }
  const out = [];
  for (let i = 0; i < nr; i++) {
    const row = m[r - 1 + i] || [], o = [];
    for (let j = 0; j < nc; j++) { const v = row[c - 1 + j]; o.push(v === undefined ? "" : v); }
    out.push(o);
  }
  return out;
}

function orgCol_(sh, title, create) {
  const lastC = Math.max(sh.getLastColumn(), FORM_ORG_COL_CODE);
  const heads = rv_(sh, FORM_ORG_HEADER_ROW, 1, 1, lastC)[0];
  for (let i = 0; i < heads.length; i++) if (String(heads[i]).trim() === title) return i + 1;
  if (!create) return 0;
  sh.getRange(FORM_ORG_HEADER_ROW, lastC + 1).setValue(title);
  rvClear_(sh);
  return lastC + 1;
}

/** 全団体の設定 {団体ID: {notify, notifyTo, line, email}}（空欄は、既定の「する」） */
function orgSettingsMap_(ss) {
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  const map = {};
  const last = sh.getLastRow();
  if (last <= FORM_ORG_HEADER_ROW) return map;
  const cn = orgCol_(sh, ORG_SET_NOTIFY, false), ct = orgCol_(sh, ORG_SET_NOTIFY_TO, false), cl = orgCol_(sh, ORG_SET_LINE, false);
  const chome = orgCol_(sh, ORG_HOME_COL, false);
  const clp = orgCol_(sh, ORG_SET_LINEPLAN, false);
  const cf = orgCol_(sh, ORG_SET_FLYER, false), cnote = orgCol_(sh, ORG_SET_NOTE, false), cfield = orgCol_(sh, ORG_SET_FIELD, false), cai = orgCol_(sh, ORG_SET_AI, false);
  const cap1 = orgCol_(sh, ORG_SET_APPLY, false), cap2 = orgCol_(sh, ORG_SET_APPLY_MAIL, false), cap3 = orgCol_(sh, ORG_SET_APPLY_URL, false), cap4 = orgCol_(sh, ORG_SET_APPLY_TEL, false), cap5 = orgCol_(sh, ORG_SET_APPLY_MEMO, false);
  const w = Math.max(FORM_ORG_COL_CODE, cn, ct, cl, cf, cnote, cfield, cai, chome, clp, cap1, cap2, cap3, cap4, cap5);
  rv_(sh, FORM_ORG_HEADER_ROW + 1, 1, last - FORM_ORG_HEADER_ROW, w).forEach(function (r) {
    const id = String(r[0]).trim();
    if (!id) return;
    map[id] = {
      email: String(r[3]).trim(),
      notify: !(cn && String(r[cn - 1]).trim() === "しない"),
      notifyTo: ct ? String(r[ct - 1]).trim() : "",
      line: !(cl && String(r[cl - 1]).trim() === "しない"),
      linePlan: !(clp && String(r[clp - 1]).trim() === "いいえ"),
      flyer: !(cf && String(r[cf - 1]).trim() === "しない"),
      note: cnote ? String(r[cnote - 1]).trim() : "",
      flyerAi: cai ? String(r[cai - 1]).trim() === "はい" : false,
      home: chome ? String(r[chome - 1]).trim() : "",
      apply: (function () { const L = applyListFrom_(cap1 ? r[cap1 - 1] : ""); const g = function (c) { return c ? String(r[c - 1] || "").trim() : ""; };
        return { methods: L, mail: g(cap2), url: g(cap3), tel: g(cap4), memo: g(cap5) }; })(),
      fields: cfield ? parseFields_(r[cfield - 1]) : []
    };
  });
  return map;
}

function orgHome_(p) {
  const au = orgAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const ss = au.ss, org = au.org;
  const tz = "Asia/Tokyo";
  const fmtD = function (v) { return v instanceof Date ? Utilities.formatDate(v, tz, "yyyy/MM/dd") : String(v || ""); };
  const isoD = function (v) { return v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : ""; };

  // 申込者（B:イベントID C:団体ID D:氏名 E:ふりがな F:電話 G:メール H:人数 I:備考 J:申込日時 K:状態）
  const apSh = ss.getSheetByName(SHEET_APPLY);
  const apRows = apSh.getLastRow() >= 2 ? rv_(apSh, 2, 1, apSh.getLastRow() - 1, 12) : [];
  const byEvent = {};
  apRows.forEach(function (r) {
    if (String(r[2]).trim() !== org.id) return; // 自団体の分だけ
    const id = String(r[1]).trim();
    (byEvent[id] = byEvent[id] || []).push({
      reg: String(r[0]), name: String(r[3]), kana: String(r[4]), phone: String(r[5]), email: String(r[6]),
      party: parseInt(r[7], 10) || 0, note: String(r[8] || ""),
      at: r[9] instanceof Date ? Utilities.formatDate(r[9], tz, "yyyy-MM-dd HH:mm") : String(r[9] || ""),
      status: String(r[10])
    });
  });

  // イベント（A:ID B:団体ID C:名前 D:開催日 E:時間 F:場所 G:定員 H:締切 I:チラシ J:詳細 K:公開ステータス）
  const evSh = ss.getSheetByName(SHEET_EVENT);
  const evRows = evSh.getLastRow() >= 2 ? rv_(evSh, 2, 1, evSh.getLastRow() - 1, Math.min(EV_COL_APPLY_MEMO, evSh.getMaxColumns())) : [];
  const snsMap = snsStatusMap_(ss); // イベントごとの、SNS投稿の状況
  const events = [];
  const stats = sendStats_(ss, org.id); // LINEに送った通数
  const next = nextDelivery_();           // 次のLINE配信の日
  evRows.forEach(function (r) {
    if (String(r[1]).trim() !== org.id || !String(r[0]).trim()) return;
    const id = String(r[0]).trim();
    const list = byEvent[id] || [];
    let used = 0;
    list.forEach(function (a) { if (a.status === "申込済") used += a.party; });
    const cap = parseInt(r[6], 10) || 0;
    events.push({
      id: id, title: String(r[2]), date: fmtD(r[3]), time: String(r[4] || ""), place: String(r[5] || ""),
      capacity: cap, used: used, remaining: cap > 0 ? Math.max(cap - used, 0) : null,
      deadline: fmtD(r[7]), status: String(r[10] || ""), applicants: list, line_sent: stats.byEvent[id] || 0, line_status: lineStatus_(r, next), sns_line: snsLine_(snsMap[id] || [], r),
      link: MINIAPP_BASE_URL + "?event_id=" + id + "&org_id=" + org.id, // 申込リンク（公開中のイベントで表示）
      edit: { title: String(r[2]), date: isoD(r[3]), time: String(r[4] || ""), place: String(r[5] || ""), capacity: cap,
              deadline: isoD(r[7]), detail: String(r[9] || ""), flyer: String(r[8] || ""), video: String(r[18] || ""), link: String(r[EV_COL_HOME - 1] || ""), fields: parseFields_(r[EV_COL_FIELD - 1]), apply: applyInfo_(r) }
    });
  });
  events.reverse(); // 新しいものを上に

  // 初めて団体ホームを開いたか（団体マスタの「初回ログイン」列に、日時を記録する。記録するのは、はじめの1回だけ）
  let first = false;
  try {
    const c = orgCol_(au.sh, ORG_FIRST_LOGIN, true);
    if (au.sh.getMaxColumns() < c) au.sh.insertColumnsAfter(au.sh.getMaxColumns(), c - au.sh.getMaxColumns());
    const cell = au.sh.getRange(au.row, c);
    rvClear_(au.sh);
    if (!String(cell.getValue()).trim()) { cell.setValue(Utilities.formatDate(new Date(), tz, "yyyy-MM-dd HH:mm")); first = true; }
  } catch (err) { console.error("初回ログインの記録に失敗: " + err); }

  const st = orgSettingsMap_(ss)[org.id] || { notify: true, notifyTo: "", line: true, linePlan: true, flyer: true, note: "", fields: [], flyerAi: false };
  return out_({ ok: true, first_visit: first, org: { id: org.id, name: org.name, contact: org.contact, email: org.email },
                settings: { notify: st.notify, notifyTo: st.notifyTo, line: st.line, flyer: st.flyer, note: st.note, fields: st.fields, home: st.home || "", apply: st.apply || { methods: ["app"], mail: "", url: "", tel: "", memo: "" } },
                field_list: ORG_FIELDS, field_max: ORG_FIELDS_MAX,
                flyer_ai: flyerAiOn_(ss, org.id) ? { on: true, used: flyerAiUsed_(ss, org.id), limit: limitFor_(ss, org.id, OPT_AI), restyle_left: noLimit_(ss, org.id) ? null : Math.max(0, FLYER_RESTYLE_PER_DAY - flyerRestyleToday_(ss, org.id)), styles: flyerStyleList_(), lengths: flyerLengthList_() } : { on: false },
                sns: snsInfo_(ss, org.id),
                plans: { line: st.linePlan !== false, sns: snsOn_(ss, org.id) }, single: sgInfo_(ss, org.id), // 契約しているサービス（団体ホームの設定の出し分けに使う）
                miniapp_settings_url: MINIAPP_BASE_URL + "?page=settings", // LINEミニアプリの「配信設定」を開くURL
                line: { month: stats.month, last: stats.last, total: stats.total, limit: au.panel.sendLimit || 0,
                        next: next.label, days: DELIVERY_DAYS, hour: DELIVERY_HOUR },
                contract: contractInfo_(ss, org.id, au.panel), notices: noticeBoard_(ss, "org"), events: events });
}

/** 「SNS投稿」シートから、イベントごとの {SNS名, 状態} の一覧を作る {イベントID: [{sns, state}]} */
function snsStatusMap_(ss) {
  const m = {};
  const sh = ss.getSheetByName(SNS_SHEET);
  if (!sh || sh.getLastRow() < 2) return m;
  const all = rv_(sh, 2, 1, sh.getLastRow() - 1, 13).map(function (r) { return { id: String(r[0]).trim(), ev: String(r[2]).trim(), sns: String(r[4]).trim(), state: String(r[5]).trim(), at: r[12] }; });
    all.forEach(function (x) {
    if (x.ev) (m[x.ev] = m[x.ev] || []).push({ sns: x.sns, state: x.state, when: x.state === "待ち" || x.state === "確認待ち" ? snsAtLabel_(x.at) : "" });
  });
  return m;
}

/** イベントごとの、SNS投稿の状況（団体ホームに表示する文章。SNSを希望したイベントだけ） */
function snsLine_(rows, r) {
  const want = snsParse_(r[EV_COL_SNS - 1]);
  if (!want.length) return "";
  const label = { "確認待ち": "事務局の確認待ち", "待ち": "投稿待ち", "投稿中": "投稿中", "投稿済み": "投稿済み", "失敗": "投稿できませんでした", "取消": "取り消されました（投稿されません）" };
  return want.map(function (p) {
    const row = rows.filter(function (x) { return x.sns === p; })[0];
    if (!row) {
      const plan = snsAtLabel_(snsPlanFor_(r, p));
      return p + "：" + (String(r[10] || "").trim() === "公開" ? "投稿の準備中" : "公開されると、投稿の準備に入ります") + (plan ? "（" + plan + " 予定）" : "");
    }
    return p + "：" + (label[row.state] || row.state) + (row.when ? "（" + row.when + " 予定）" : "");
  }).join(" ／ ");
}

/** イベントごとの、LINE配信の状況（団体ホームに表示する文章） */
function lineStatus_(r, next) {
  if (String(r[10] || "").trim() !== "公開") return "";
  const q = String(r[16] || "").trim(), note = String(r[19] || "").trim();
  if (q) return q === "団体の設定により配信しない" ? "LINE配信：しない（設定）" : "LINE配信：" + q;
  if (isPastEvent_(r[3])) return "";
  if (note) return "LINE配信：保留（" + note.replace(/^\S+ \S+ /, "") + "）";
  return "LINE配信予定：" + next.label + " 午前" + DELIVERY_HOUR + "時";
}

/** 団体ホームに表示する、契約の状況（種類・期限・お試しの残り） */
function contractInfo_(ss, orgId, panel) {
  const fmt = function (d) { return d ? Utilities.formatDate(d, "Asia/Tokyo", "yyyy/MM/dd") : ""; };
  const c = { plan: panel.plan, status: panel.status, start: fmt(panel.start), end: panel.plan === "免除" ? "" : fmt(panel.end), post_limit: 0, post_left: null };
  if (panel.plan === SG_PLAN) { c.status = "単発コース"; c.start = ""; c.end = ""; c.single = true; return c; } // 単発コース：期間も、投稿の回数制限も、ない（使うたびに、料金）
  if (panel.status === "お試し中") c.trial_full = true; // お試し中は、フルサービス（団体ホームに表示）
  if (panel.postLimit > 0 && panel.start && panel.end) {
    c.post_limit = panel.postLimit;
    c.post_left = Math.max(panel.postLimit - periodPostCount_(ss, orgId, panel.start, panel.end), 0);
  }
  return c;
}

/** 設定の保存（担当者名・メール・申込通知・通知先・LINE新着配信） */
function orgSaveSettings_(p) {
  const au = orgAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const contact = String(p.contact || "").trim();
  const email = String(p.email || "").trim();
  const notifyTo = String(p.notify_to || "").trim();
  const mailRe = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
  if (!contact || contact.length > 50) return out_({ ok: false, error: "invalid", field: "担当者名" });
  if (!mailRe.test(email) || email.length > 100) return out_({ ok: false, error: "invalid", field: "メールアドレス" });
  if (notifyTo && (!mailRe.test(notifyTo) || notifyTo.length > 100)) return out_({ ok: false, error: "invalid", field: "通知先メール" });
  const notify = String(p.notify) === "1" ? "する" : "しない";
  const line = String(p.line) === "1" ? "する" : "しない";
  const flyer = String(p.flyer) === "1" ? "する" : "しない";
  const fields = parseFields_(p.fields);
  if (fields.length > ORG_FIELDS_MAX) return out_({ ok: false, error: "invalid", field: "活動分野（" + ORG_FIELDS_MAX + "つまで）" });
  const home = p.home === undefined ? undefined : String(p.home || "").trim(); // 団体のホームページ（またはSNS）のURL。空欄にもできる
  if (home && (!/^https:\/\/\S+$/.test(home) || home.length > 500)) return out_({ ok: false, error: "invalid", field: "団体のホームページのURL（https:// で始まるもの）" });
  let apL;
  const apMail = String(p.apply_mail || "").trim(), apUrl = String(p.apply_url || "").trim(), apTel = String(p.apply_tel || "").normalize("NFKC").trim(), apMemo = String(p.apply_memo || "").replace(/[\r\n]+/g, " ").trim();
  if (p.apply !== undefined) {
    apL = applyListFrom_(String(p.apply || ""));
    if (!String(p.apply || "").trim()) return out_({ ok: false, error: "invalid", field: "申込方法の初期値（1つ以上、選んでください）" });
    const bad = applyCheck_(apL, apMail, apUrl, apTel, apMemo);
    if (bad) return out_({ ok: false, error: "invalid", field: bad });
  }
  const note = String(p.line_note || "").replace(/[\r\n]+/g, " ").trim();
  if (note.length > 80) return out_({ ok: false, error: "invalid", field: "LINEのひとこと（80文字まで）" });
  if (/https?:|:\/\/|www\.|@/i.test(note)) return out_({ ok: false, error: "invalid", field: "LINEのひとこと（URLやメールアドレスは入れられません）" });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: "busy" });
  try {
    const sh = au.sh;
    const oldEmail = au.org.email;
    sh.getRange(au.row, 3).setValue(contact);
    sh.getRange(au.row, 4).setValue(email);
    sh.getRange(au.row, orgCol_(sh, ORG_SET_NOTIFY, true)).setValue(notify);
    sh.getRange(au.row, orgCol_(sh, ORG_SET_NOTIFY_TO, true)).setValue(notifyTo);
    sh.getRange(au.row, orgCol_(sh, ORG_SET_LINE, true)).setValue(line);
    sh.getRange(au.row, orgCol_(sh, ORG_SET_FLYER, true)).setValue(flyer);
    sh.getRange(au.row, orgCol_(sh, ORG_SET_NOTE, true)).setValue(note);
    if (p.fields !== undefined) sh.getRange(au.row, orgCol_(sh, ORG_SET_FIELD, true)).setValue(fields.join("、"));
    if (home !== undefined) sh.getRange(au.row, orgCol_(sh, ORG_HOME_COL, true)).setValue(home);
    if (apL) { // 申込方法の初期値（ミニアプリだけのときは、空欄）
      const only = apL.length === 1 && apL[0] === "app";
      if (sh.getMaxColumns() < sh.getLastColumn() + 5) sh.insertColumnsAfter(sh.getMaxColumns(), sh.getLastColumn() + 5 - sh.getMaxColumns()); // 列が足りないときは足す
      orgCol_(sh, ORG_SET_APPLY, true); orgCol_(sh, ORG_SET_APPLY_MAIL, true); orgCol_(sh, ORG_SET_APPLY_URL, true); orgCol_(sh, ORG_SET_APPLY_TEL, true); orgCol_(sh, ORG_SET_APPLY_MEMO, true);
      const c1 = orgCol_(sh, ORG_SET_APPLY, false), c2 = orgCol_(sh, ORG_SET_APPLY_MAIL, false), c3 = orgCol_(sh, ORG_SET_APPLY_URL, false), c4 = orgCol_(sh, ORG_SET_APPLY_TEL, false), c5 = orgCol_(sh, ORG_SET_APPLY_MEMO, false);
      sh.getRange(au.row, c1).setValue(only ? "" : apL.join(","));
      sh.getRange(au.row, c2).setValue(apL.indexOf("mail") >= 0 ? apMail : "");
      sh.getRange(au.row, c3).setValue(apL.indexOf("url") >= 0 ? apUrl : "");
      sh.getRange(au.row, c4).setNumberFormat("@").setValue(apL.indexOf("tel") >= 0 ? apTel : "");
      sh.getRange(au.row, c5).setValue(only ? "" : apMemo);
    }
    if (oldEmail && oldEmail.toLowerCase() !== email.toLowerCase()) {
      // 登録コードを使って、メールアドレスが変えられたことを、前のアドレスにも知らせる
      sendMail_(oldEmail, "【おいない】登録団体のメールアドレスが変更されました",
        "「" + au.org.name + "」の連絡先メールアドレスが、団体ホームで変更されました。\n心当たりがない場合は、すぐに事務局（oinai@e-ise.net）へご連絡ください。\n\n特定非営利活動法人いせコンビニネット");
    }
  } finally {
    lock.releaseLock();
  }
  return out_({ ok: true });
}

/** 団体のホームページ（またはSNS）のURLだけを、団体マスタに登録する（イベントの登録画面の「このURLを登録する」から） */
function orgSaveHomeUrl_(p) {
  const au = orgAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const home = String(p.home || "").trim();
  if (!/^https:\/\/\S+$/.test(home) || home.length > 500) return out_({ ok: false, error: "invalid", field: "団体のホームページのURL（https:// で始まるもの）" });
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: "busy" });
  try {
    au.sh.getRange(au.row, orgCol_(au.sh, ORG_HOME_COL, true)).setValue(home);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return out_({ ok: true });
}

/** イベントの内容の修正。タイトル・日時・場所・詳細・チラシを変えたときは、公開中なら「確認待ち」に戻す */
function orgSaveEvent_(p) {
  const au = orgAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const tz = "Asia/Tokyo";
  const eventId = String(p.event_id || "").trim();
  if (!/^evt_\d+$/.test(eventId)) return out_({ ok: false, error: "invalid" });

  const f = orgEventFields_(p);
  if (f.err) return out_(f.err);
  const title = f.title, dateIso = f.dateIso, time = f.time, place = f.place, detail = f.detail, flyer = f.flyer, video = f.video, link = f.link;
  const cap = f.cap, dateObj = f.dateObj, deadlineObj = f.deadlineObj;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: "busy" });
  try {
    const ss = au.ss;
    const evSh = ss.getSheetByName(SHEET_EVENT);
    const last = evSh.getLastRow();
    const vals = last >= 2 ? rv_(evSh, 2, 1, last - 1, Math.min(EV_COL_APPLY_MEMO, evSh.getMaxColumns())) : [];
    let idx = -1;
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === eventId && String(vals[i][1]).trim() === au.org.id) { idx = i; break; }
    }
    if (idx < 0) return out_({ ok: false, error: "not_found" });
    const old = vals[idx];
    const row = idx + 2;
    if (String(old[10]).trim() === "中止") return out_({ ok: false, error: "cancelled" });
    if (String(old[10]).trim() === "却下") return out_({ ok: false, error: "rejected" }); // 事務局が、公開を見送ったイベントは、修正できない（「コピーして登録」で、登録し直す）

    // 定員は、すでに申し込まれた人数より、減らせない
    const apSh = ss.getSheetByName(SHEET_APPLY);
    let used = 0;
    if (apSh.getLastRow() >= 2) {
      rv_(apSh, 2, 1, apSh.getLastRow() - 1, 11).forEach(function (r) {
        if (String(r[1]).trim() === eventId && String(r[10]).trim() === "申込済") used += parseInt(r[7], 10) || 0;
      });
    }
    if (cap > 0 && cap < used) return out_({ ok: false, error: "capacity_low", used: used });
    const oldIsoD = old[3] instanceof Date ? Utilities.formatDate(old[3], tz, "yyyy-MM-dd") : "";
    if (oldIsoD !== dateIso && eventTooSoon_(dateObj)) return out_({ ok: false, error: "too_soon", days: MIN_DAYS_BEFORE_EVENT }); // 開催日を変えるときも、同じルール
    if (flyer && flyer !== String(old[8] || "").trim()) { // チラシを変えたときだけ、確認する
      const fe = checkFlyer_(flyer);
      if (fe) return out_({ ok: false, error: "flyer_bad", reason: fe });
    }

    const oldIso = old[3] instanceof Date ? Utilities.formatDate(old[3], tz, "yyyy-MM-dd") : "";
    const changed = String(old[2]).trim() !== title || oldIso !== dateIso || String(old[4] || "").trim() !== time ||
      String(old[5] || "").trim() !== place || String(old[9] || "").trim() !== detail || String(old[8] || "").trim() !== flyer ||
      String(old[18] || "").trim() !== video || String(old[EV_COL_HOME - 1] || "").trim() !== link ||
      (f.applyList !== undefined && (applyMethods_(old).join(",") !== f.applyList.join(",") || String(old[EV_COL_APPLY_MAIL - 1] || "").trim() !== f.applyMail ||
        String(old[EV_COL_APPLY_URL - 1] || "").trim() !== f.applyUrl || String(old[EV_COL_APPLY_TEL - 1] || "").trim() !== f.applyTel || String(old[EV_COL_APPLY_MEMO - 1] || "").trim() !== f.applyMemo));

    evSh.getRange(row, 3).setValue(title);
    evSh.getRange(row, 4).setValue(dateObj).setNumberFormat("yyyy/mm/dd");
    evSh.getRange(row, 5).setValue(time);
    evSh.getRange(row, 6).setValue(place);
    evSh.getRange(row, 7).setValue(cap || "");
    evSh.getRange(row, 8).setValue(deadlineObj || "").setNumberFormat("yyyy/mm/dd");
    evSh.getRange(row, 9).setValue(flyer);
    evSh.getRange(row, 10).setValue(detail);
    ensureVideoHead_(evSh);
    writeApply_(evSh, row, f);
    evSh.getRange(row, 19).setValue(video);
    evSh.getRange(row, EV_COL_HOME).setValue(link);
    if (f.fields !== undefined) evSh.getRange(row, EV_COL_FIELD).setValue(f.fields.join("、")); // 分野だけの変更では、確認待ちには戻さない

    let republish = false;
    if (changed && !au.panel.trusted && (String(old[10]).trim() === "公開" || String(old[10]).trim() === "非公開")) {
      evSh.getRange(row, 11).setValue("確認待ち");
      republish = true;
      mailAdmin_("【イベント修正】確認をお願いします: " + title,
        au.org.name + "（" + au.org.id + "）が、公開中のイベント " + eventId + " の内容を修正しました。\n" +
        "■ 処理するページ（このURLを開いて、内容を見て、「公開する」か「見送る」を押すだけです。事務局以外には、教えないでください）\n" + evAdmUrl_(eventId) + staffHomeMailLine_() + "\n\n" +
        "（シートで処理するときは、「イベント」シートの公開ステータスを「公開」に戻してください）\n" + ss.getUrl());
    }
    // 信頼団体でも、自動チェックにかかったら、確認待ちに戻す（gas_safety.gs）
    if (au.panel.trusted && changed && String(old[10]).trim() === "公開") {
      const ngHits = safetyCheck_(ss, au.org, [title, detail, place], flyer);
      if (ngHits.length) {
        evSh.getRange(row, 11).setValue("確認待ち");
        republish = true;
        log_(ss, au.org.id, "自動チェックにかかったため、確認待ちに戻した（修正）", eventId, title, ngHits.join("、"));
        mailAdmin_("【自動チェック】信頼団体の修正を、確認待ちにしました: " + title,
          au.org.name + "（" + au.org.id + "）が、公開中のイベント " + eventId + " を修正し、自動チェックにかかったため、確認待ちに戻しました。\nにかかった内容：" + ngHits.join("、") + "\n\n" +
          "■ 処理するページ\n" + evAdmUrl_(eventId) + "\n\n" + ss.getUrl());
      }
    }
    SpreadsheetApp.flush();
    return out_({ ok: true, republish: republish });
  } finally {
    lock.releaseLock();
  }
}

/** 申込があったとき、団体に知らせるメール（団体の設定でオフにできる。個人情報は、氏名と人数だけ） */
function notifyOrgOfApply_(ss, orgId, eventTitle, name, party, remaining) {
  const st = orgSettingsMap_(ss)[orgId];
  if (!st || !st.notify) return;
  const to = st.notifyTo || st.email;
  if (!to) return;
  sendMail_(to, "【おいない】申込がありました: " + eventTitle,
    "「" + eventTitle + "」に、申込がありました。\n\n" +
    "申込者：" + name + " 様（" + party + "名）\n" +
    (remaining === null ? "" : "残り：" + remaining + "名\n") +
    "\n申込者の連絡先など、くわしい情報は、団体ホームでご確認ください。\n" + ORG_HOME_URL +
    "\n（このメールは、団体ホームの「設定」で、止めることができます）\n\n特定非営利活動法人いせコンビニネット");
}

/** LINEの新着配信を「しない」にしている団体のID一覧 {団体ID: true} */
function lineOffOrgs_(ss) {
  const m = orgSettingsMap_(ss);
  const off = {};
  Object.keys(m).forEach(function (id) { if (!m[id].line) off[id] = true; });
  return off;
}


// ===== ミニアプリの利用者（LINE）が、自分の配信設定を見る・変える =====
// LINEのIDトークンを、LINEのサーバーで検証して、本人のLINEユーザーIDを得る（Makeは通さない）。
// チャネルIDは、スクリプト プロパティ LIFF_CHANNEL_ID に入れる（未設定のときは、開発用の 2012666624）。
// 審査用・本番用のチャネルに切り替えるときは、このプロパティも切り替える。

function verifyLineIdToken_(idToken) {
  if (!idToken || idToken.length > 4000) return "";
  const cid = PropertiesService.getScriptProperties().getProperty("LIFF_CHANNEL_ID") || "2012666624";
  try {
    const res = UrlFetchApp.fetch("https://api.line.me/oauth2/v2.1/verify", {
      method: "post", payload: { id_token: idToken, client_id: cid }, muteHttpExceptions: true
    });
    if (res.getResponseCode() !== 200) return "";
    return String(JSON.parse(res.getContentText()).sub || "");
  } catch (err) {
    console.error(err);
    return "";
  }
}

/** {団体ID: 団体名}（利用中の団体だけ） */
function orgNames_(ss) {
  const sh = ss.getSheetByName(FORM_ORG_SHEET);
  const m = {};
  const last = sh.getLastRow();
  if (last <= FORM_ORG_HEADER_ROW) return m;
  const pm = panelMap_(ss);
  rv_(sh, FORM_ORG_HEADER_ROW + 1, 1, last - FORM_ORG_HEADER_ROW, 6).forEach(function (r) {
    const id = String(r[0]).trim();
    if (id && String(r[5]).trim() === "利用中" && (!pm[id] || pm[id].active)) m[id] = String(r[1]).trim();
  });
  return m;
}

function subTokens_(v) {
  const t = String(v || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
  return { all: t.indexOf("全て") >= 0, orgs: t.filter(function (x) { return /^org_\d+$/.test(x); }),
           fields: t.filter(function (x) { return x.indexOf("分野:") === 0; }).map(function (x) { return x.slice(3); })
                    .filter(function (x) { return ORG_FIELDS.indexOf(x) >= 0; }) };
}

function subGet_(p) {
  const uid = verifyLineIdToken_(String(p.id_token || ""));
  if (!uid) return out_({ ok: false, error: "unauthorized" });
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_SUBS);
  let registered = false, mode = "off", have = [], notice = false, haveFields = [];
  if (sh && sh.getLastRow() >= 2) {
    const vals = rv_(sh, 2, 1, sh.getLastRow() - 1, Math.min(5, sh.getMaxColumns()));
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() !== uid) continue;
      registered = true;
      const t = subTokens_(vals[i][1]);
      have = t.orgs;
      haveFields = t.fields;
      mode = String(vals[i][3]).trim() !== "有効" ? "off" : (t.all ? "all" : t.fields.length ? "field" : t.orgs.length ? "org" : "all");
      notice = String(vals[i][4] || "").trim() === "はい";
      break;
    }
  }
  const names = orgNames_(ss);
  const cur = String(p.org_id || "").trim();
  const ids = have.slice();
  if (/^org_\d+$/.test(cur) && ids.indexOf(cur) < 0) ids.push(cur);
  const orgs = ids.filter(function (id) { return names[id]; }).map(function (id) {
    return { id: id, name: names[id], selected: have.indexOf(id) >= 0 };
  });
  return out_({ ok: true, registered: registered, mode: mode, notice: notice, orgs: orgs, fields: ORG_FIELDS.map(function (f) { return { name: f, selected: haveFields.indexOf(f) >= 0 }; }) });
}

function subSet_(p) {
  const uid = verifyLineIdToken_(String(p.id_token || ""));
  if (!uid) return out_({ ok: false, error: "unauthorized" });
  const mode = String(p.mode || "");
  if (["all", "org", "field", "off"].indexOf(mode) < 0) return out_({ ok: false, error: "invalid" });
  const noticeOn = p.notice === undefined || p.notice === "" ? null : (String(p.notice) === "1");
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const names = orgNames_(ss);
  let ids = [];
  if (mode === "org") {
    ids = String(p.org_ids || "").split(",").map(function (x) { return x.trim(); })
      .filter(function (x, i, a) { return names[x] && a.indexOf(x) === i; });
    if (ids.length === 0) return out_({ ok: false, error: "no_org" });
  }
  let fl = [];
  if (mode === "field") {
    fl = parseFields_(p.fields);
    if (fl.length === 0) return out_({ ok: false, error: "no_field" });
  }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: "busy" });
  try {
    let sh = ss.getSheetByName(SHEET_SUBS);
    if (!sh) { sh = ss.insertSheet(SHEET_SUBS); sh.appendRow(["LINEユーザーID", "配信の範囲", "同意日時", "状態", "お知らせ", "お知らせ同意日時"]); }
    if (sh.getMaxColumns() < 6) sh.insertColumnsAfter(sh.getMaxColumns(), 6 - sh.getMaxColumns());
    if (String(sh.getRange(1, 5).getValue()).trim() !== "お知らせ") sh.getRange(1, 5, 1, 2).setValues([["お知らせ", "お知らせ同意日時"]]);
    const nowStr = Utilities.formatDate(new Date(), "Asia/Tokyo", "yyyy-MM-dd HH:mm");
    let row = 0;
    if (sh.getLastRow() >= 2) {
      const vals = rv_(sh, 2, 1, sh.getLastRow() - 1, 1);
      for (let i = 0; i < vals.length; i++) if (String(vals[i][0]).trim() === uid) { row = i + 2; break; }
    }
    if (mode === "off") {
      if (row) sh.getRange(row, 4).setValue("停止"); // 範囲と同意日時は残す
      else if (noticeOn === true) { sh.appendRow([uid, "全て", "", "停止", "", ""]); row = sh.getLastRow(); } // お知らせだけを希望する人
    } else {
      const value = mode === "all" ? "全て" : mode === "field" ? fl.map(function (f) { return "分野:" + f; }).join(",") : ids.join(",");
      if (row) sh.getRange(row, 2, 1, 3).setValues([[value, nowStr, "有効"]]);
      else { sh.appendRow([uid, value, nowStr, "有効", "", ""]); row = sh.getLastRow(); }
    }
    // 事務局からのお知らせの希望（notice が送られたときだけ変える）
    if (row && noticeOn !== null) {
      const cur = String(sh.getRange(row, 5).getValue()).trim();
      if (noticeOn && cur !== "はい") sh.getRange(row, 5, 1, 2).setValues([["はい", nowStr]]);
      else if (!noticeOn && cur === "はい") sh.getRange(row, 5).setValue("いいえ");
    }
  } finally {
    lock.releaseLock();
  }
  return out_({ ok: true });
}


// ===== イベントの登録（団体ホームから）・公開停止・中止・申込者のキャンセル =====

/** イベントの入力項目を調べる（登録と修正で共通）。問題があれば { err } を返す */
function orgEventFields_(p) {
  const tz = "Asia/Tokyo";
  const f = {
    title: String(p.title || "").trim(), dateIso: String(p.date || "").trim(), time: String(p.time || "").trim(),
    place: String(p.place || "").trim(), detail: String(p.detail || "").trim(), flyer: String(p.flyer || "").trim(), video: String(p.video || "").trim(), link: String(p.link || "").trim(),
    deadlineIso: String(p.deadline || "").trim(), cap: parseInt(p.capacity, 10),
    fields: p.fields === undefined ? undefined : parseFields_(p.fields), // このイベントの分野（団体の活動分野と同じ一覧から）
    apply: p.apply === undefined ? undefined : String(p.apply || ""), // 申込方法（app,mail,url,tel,none）
    applyMail: String(p.apply_mail || "").trim(), applyUrl: String(p.apply_url || "").trim(),
    applyTel: String(p.apply_tel || "").normalize("NFKC").trim(), applyMemo: String(p.apply_memo || "").replace(/[\r\n]+/g, " ").trim(),
    sns: snsParse_(p.sns), // SNS投稿の希望（Facebook・Instagram）。登録のときだけ使う
    snsAt: snsAtParse_(p.sns_at) // 投稿する日時（投稿先ごとに1件。空欄は、公開の翌日21:00）
  };
  const isoOk = function (x) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x)) return null;
    const d = Utilities.parseDate(x, tz, "yyyy-MM-dd");
    return Utilities.formatDate(d, tz, "yyyy-MM-dd") === x ? d : null;
  };
  const bad = function (field) { return { err: { ok: false, error: "invalid", field: field } }; };
  if (!f.title || f.title.length > 100) return bad("イベント名");
  f.dateObj = isoOk(f.dateIso);
  if (!f.dateObj) return bad("開催日");
  if (f.time.length > 30) return bad("開催時間");
  if (!f.place || f.place.length > 100) return bad("場所");
  // 申込方法：選ばなければ「ミニアプリで申込」。定員は、ミニアプリで受け付けるときだけ、必要
  const am = f.apply === undefined ? undefined : f.apply.split(/[,、]/).map(function (x) { return x.trim(); }).filter(function (x, i, a) { return APPLY_METHODS.indexOf(x) >= 0 && a.indexOf(x) === i; });
  if (am !== undefined && !am.length) return bad("申込方法（1つ以上、選んでください）");
  f.applyList = am === undefined ? undefined : (am.indexOf("none") >= 0 ? ["none"] : am);
  const useApp = f.applyList === undefined || f.applyList.indexOf("app") >= 0;
  if (useApp) { if (!(f.cap >= 1 && f.cap <= 1000)) return bad("定員"); }
  else if (isNaN(f.cap)) f.cap = 0; else if (f.cap < 0 || f.cap > 1000) return bad("定員");
  if (f.applyList) {
    if (f.applyList.indexOf("mail") >= 0 && (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(f.applyMail) || f.applyMail.length > 100)) return bad("申込のメールアドレス");
    if (f.applyList.indexOf("url") >= 0 && (!/^https:\/\/\S+$/.test(f.applyUrl) || f.applyUrl.length > 500)) return bad("申込のURL（https:// で始まるもの）");
    if (f.applyList.indexOf("tel") >= 0 && !/^[0-9+\-() ]{6,20}$/.test(f.applyTel)) return bad("申込の電話番号（数字とハイフンで）");
    if (f.applyMemo.length > 100) return bad("申込のメモ（100文字まで）");
  }
  f.deadlineObj = f.deadlineIso ? isoOk(f.deadlineIso) : null;
  if (f.deadlineIso && !f.deadlineObj) return bad("申込締切");
  if (f.detail.length > 2000) return bad("詳細");
  if (f.fields && f.fields.length > ORG_FIELDS_MAX) return bad("分野（" + ORG_FIELDS_MAX + "つまで）");
  if (f.flyer && (!/^https:\/\//.test(f.flyer) || f.flyer.length > 500)) return bad("チラシ画像のURL");
  const nowMs = Date.now();
  for (let i = 0; i < f.sns.length; i++) { // 投稿日時：いまより前は不可、開催日の翌日以降も不可
    const at = f.snsAt[f.sns[i]];
    if (!at) continue;
    if (snsMs_(at) < nowMs - 5 * 60000 || at.slice(0, 10) > f.dateIso) return bad(f.sns[i] + "の投稿日時（いまから、開催日までの間で、選んでください）");
  }
  if (f.video && (!/^https:\/\/\S+$/.test(f.video) || f.video.length > 500)) return bad("動画のURL");
  if (f.link && (!/^https:\/\/\S+$/.test(f.link) || f.link.length > 500)) return bad("ホームページのURL");
  return f;
}

/** イベントシートのS列の見出し（動画URL）を、なければ付ける */
/** 申込方法（Y〜AC列）を書く。ミニアプリだけ（既定）のときは、空欄のまま */
function writeApply_(sh, row, f) {
  if (f.applyList === undefined) return;
  const only = f.applyList.length === 1 && f.applyList[0] === "app";
  const L = f.applyList;
  sh.getRange(row, EV_COL_APPLY, 1, 5).setValues([[only ? "" : L.join(","),
    L.indexOf("mail") >= 0 ? f.applyMail : "", L.indexOf("url") >= 0 ? f.applyUrl : "", L.indexOf("tel") >= 0 ? f.applyTel : "", only ? "" : f.applyMemo]]);
  sh.getRange(row, EV_COL_APPLY_TEL).setNumberFormat("@").setValue(L.indexOf("tel") >= 0 ? f.applyTel : "");
}

function ensureVideoHead_(evSh) {
  if (evSh.getMaxColumns() < EV_COL_APPLY_MEMO) evSh.insertColumnsAfter(evSh.getMaxColumns(), EV_COL_APPLY_MEMO - evSh.getMaxColumns());
  const ah = ["申込方法", "申込メール", "申込URL", "申込電話", "申込メモ"];
  if (String(evSh.getRange(1, EV_COL_APPLY).getValue()).trim() !== ah[0]) evSh.getRange(1, EV_COL_APPLY, 1, 5).setValues([ah]);
  if (evSh.getMaxColumns() < EV_COL_FIELD) evSh.insertColumnsAfter(evSh.getMaxColumns(), EV_COL_FIELD - evSh.getMaxColumns()); // 列が足りないときは、足す
  if (String(evSh.getRange(1, EV_COL_FIELD).getValue()).trim() !== EV_FIELD_HEAD) evSh.getRange(1, EV_COL_FIELD).setValue(EV_FIELD_HEAD);
  if (String(evSh.getRange(1, EV_COL_HOME).getValue()).trim() !== EV_HOME_HEAD) evSh.getRange(1, EV_COL_HOME).setValue(EV_HOME_HEAD);
  if (String(evSh.getRange(1, 19).getValue()).trim() !== "動画URL") evSh.getRange(1, 19).setValue("動画URL");
}

/**
 * チラシ画像が、LINEで使えるかを、登録のときに調べる。使えないときは、団体に出す文章を返す（問題がなければ ""）。
 *  - JPEG または PNG（PDF・GIF・HEICなどは不可）
 *  - Googleドライブの画像は、LINE用の大きさに変換される。それ以外のURLは、1MB以下
 *  - 読み込めない（共有が「制限付き」など）ときは不可
 * 調べる途中で通信に失敗したときは、登録は止めない（配信のときは、画像が使えなければ、文字だけで送る）
 */
function checkFlyer_(raw) {
  const u = flyerUrls_(raw);
  if (!u) return "";
  const isDrive = u.original !== u.preview;
  try {
    const res = UrlFetchApp.fetch(u.original, { muteHttpExceptions: true, followRedirects: true });
    if (res.getResponseCode() !== 200) {
      return "チラシの画像を読み込めませんでした。URLが正しいか、Googleドライブの共有が「リンクを知っている全員」になっているかを、確認してください。";
    }
    const h = res.getHeaders();
    const ct = String(h["Content-Type"] || h["content-type"] || "").toLowerCase();
    if (!/^image\/(jpeg|png)/.test(ct)) {
      return "チラシは、JPEGまたはPNGの画像だけ使えます（PDF、GIF、HEICなどは使えません）。画像を、JPEGかPNGにして、もう一度、用意してください。";
    }
    if (!isDrive && res.getContent().length > 1000000) {
      return "チラシの画像が大きすぎます（1MB以下にしてください）。Googleドライブに入れて、共有リンクを貼ると、大きさは自動で調整されます。";
    }
  } catch (err) {
    console.error("チラシの確認に失敗（登録は止めません）: " + err);
  }
  return "";
}

/** 団体ホームから、イベントを新しく登録する（公開は、事務局の確認のあと） */
function orgCreateEvent_(p) {
  const au = orgAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const f = orgEventFields_(p);
  if (f.err) return out_(f.err);
  const sgCourse = String(p.sg_course || "").trim(); // 単発コースの団体だけ：line（読み取り＋LINE投稿）／sns（読み取り＋SNS投稿）
  let single = false;
  try { single = sgIsSingle_(au.ss, au.org.id); } catch (e) { console.error(e); }
  if (single) {
    if (sgCourse !== "line" && sgCourse !== "sns") return out_({ ok: false, error: "invalid", field: "単発コース（読み取り＋LINE投稿か、読み取り＋SNS投稿）" });
    if (sgCourse === "sns" && !f.sns.length) return out_({ ok: false, error: "invalid", field: "SNS投稿の投稿先（FacebookかInstagramを選んでください）" });
    if (sgCourse === "line") { f.sns = []; f.snsAt = {}; } // LINEのコースでは、SNS投稿は付けない
  }
  const tz = "Asia/Tokyo";
  const today = Utilities.parseDate(Utilities.formatDate(new Date(), tz, "yyyy-MM-dd"), tz, "yyyy-MM-dd");
  if (f.dateObj.getTime() < today.getTime()) return out_({ ok: false, error: "invalid", field: "開催日（過去の日付は登録できません）" });
  if (eventTooSoon_(f.dateObj)) return out_({ ok: false, error: "too_soon", days: MIN_DAYS_BEFORE_EVENT });
  const fe = checkFlyer_(f.flyer);
  if (fe) return out_({ ok: false, error: "flyer_bad", reason: fe });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: "busy" });
  try {
    const ss = au.ss;
    const ev = ss.getSheetByName(SHEET_EVENT);
    // 確認待ちが、たまりすぎないように（いたずらや入力ミスの連続登録を防ぐ）
    const last = ev.getLastRow();
    let pending = 0;
    if (last >= 2) {
      rv_(ev, 2, 1, last - 1, 11).forEach(function (r) {
        if (String(r[1]).trim() === au.org.id && String(r[10]).trim() === "確認待ち") pending++;
      });
    }
    if (pending >= 5) return out_({ ok: false, error: "too_many_pending" });
    // 事務局が決めた、月の投稿上限
    const blk = postBlock_(ss, au.org.id, au.panel); // 契約の期限・お試しの件数・月の上限
    if (blk) return out_({ ok: false, error: blk.error, limit: blk.limit });
    if (f.sns.length) { // SNS投稿のオプション
      if (!snsOn_(ss, au.org.id)) return out_({ ok: false, error: "sns_off" });
      if (f.sns.indexOf("Instagram") >= 0 && !f.flyer) return out_({ ok: false, error: "sns_need_image" });
      const snsLimit = limitFor_(ss, au.org.id, OPT_SNS), snsUsed = snsUsed_(ss, au.org.id);
      if (snsLimit > 0 && snsUsed + f.sns.length > snsLimit) return out_({ ok: false, error: "sns_limit", limit: snsLimit, used: snsUsed });
    }
    const ngHits = safetyCheck_(ss, au.org, [f.title, f.detail, f.place], f.flyer); // 自動チェック（NGワード・他団体の疑い。gas_safety.gs）。あたったら、信頼団体でも、確認待ち
    const status = (au.panel.trusted && !ngHits.length) ? "公開" : "確認待ち"; // 信頼団体は、事務局の確認なしで公開（NGワードがなければ）

    const evId = nextEventId_(ev);
    const row = firstEmptyRow_(ev);
    ev.getRange(row, 5).setNumberFormat("@");
    ev.getRange(row, 1, 1, 12).setValues([[
      evId, au.org.id, f.title, f.dateObj, f.time, f.place, f.cap || "", f.deadlineObj || "", f.flyer, f.detail, status, new Date()
    ]]);
    ev.getRange(row, 4).setNumberFormat("yyyy-mm-dd");
    ev.getRange(row, 8).setNumberFormat("yyyy-mm-dd");
    ev.getRange(row, 12).setNumberFormat("yyyy-mm-dd");
    ensureVideoHead_(ev);
    writeApply_(ev, row, f);
    ev.getRange(row, 19).setValue(f.video);
    ev.getRange(row, EV_COL_HOME).setValue(f.link);
    if (f.fields && f.fields.length) ev.getRange(row, EV_COL_FIELD).setValue(f.fields.join("、"));
    if (f.sns.length) {
      if (ev.getMaxColumns() < EV_COL_SNS) ev.insertColumnsAfter(ev.getMaxColumns(), EV_COL_SNS - ev.getMaxColumns());
      if (String(ev.getRange(1, EV_COL_SNS).getValue()).trim() !== EV_SNS_HEAD) ev.getRange(1, EV_COL_SNS).setValue(EV_SNS_HEAD);
      ev.getRange(row, EV_COL_SNS).setValue(f.sns.join(","));
      const chosen = {};
      f.sns.forEach(function (sp) { if (f.snsAt[sp]) chosen[sp] = f.snsAt[sp]; });
      if (Object.keys(chosen).length) {
        if (ev.getMaxColumns() < EV_COL_SNSAT) ev.insertColumnsAfter(ev.getMaxColumns(), EV_COL_SNSAT - ev.getMaxColumns());
        if (String(ev.getRange(1, EV_COL_SNSAT).getValue()).trim() !== EV_SNSAT_HEAD) ev.getRange(1, EV_COL_SNSAT).setValue(EV_SNSAT_HEAD);
        ev.getRange(row, EV_COL_SNSAT).setNumberFormat("@").setValue(snsAtFormat_(chosen)); // 団体が選んだ投稿日時（選ばなかった投稿先は、公開のあと、翌日21:00に決まる）
      }
    }
    setCountFormulas_(ev, row);
    if (single && sgCourse === "sns") ev.getRange(row, EV_COL_BROADCAST).setValue(SG_NOLINE_MARK); // SNS投稿コース：LINEの新着配信の対象にしない
    SpreadsheetApp.flush();
    if (status === "公開") {
      log_(ss, au.org.id, "受付（信頼団体のため、すぐ公開・団体ホーム）", evId, f.title, "");
      mailAdmin_("【イベント登録】信頼団体のイベントを公開しました: " + f.title,
        au.org.name + "（" + au.org.id + "）が、イベント " + evId + " を登録し、確認なしで公開されました（団体管理シートで、信頼団体になっています）。\n問題があれば、イベントシートで、非公開か中止にしてください。\n\n" + ss.getUrl());
    } else {
      log_(ss, au.org.id, "受付（確認待ち・団体ホーム）", evId, f.title, ngHits.length ? "自動チェック：" + ngHits.join("、") : "");
      if (au.panel.trusted && ngHits.length) {
        mailAdmin_("【自動チェック】信頼団体のイベントを、確認待ちにしました: " + f.title,
          au.org.name + "（" + au.org.id + "）が登録したイベント " + evId + " に、自動チェックにかかったため、公開せずに、確認待ちにしました。\nにかかった内容：" + ngHits.join("、") + "\n\n" +
          "■ 処理するページ（内容を見て、「公開する」か「見送る」を押すだけです）\n" + evAdmUrl_(evId) + "\n\n" + ss.getUrl());
      } else {
        notifyAdmin_(ss, { id: au.org.id, name: au.org.name }, evId, f.title);
        if (ngHits.length) mailAdmin_("【自動チェック】確認のときに、ご注意ください: " + f.title, "イベント " + evId + " が、自動チェックにかかりました。\nにかかった内容：" + ngHits.join("、") + "\n\n" + evAdmUrl_(evId));
      }
    }
    // 単発コースの団体は、登録したこのときに、料金を記録する（通常投稿。SNS投稿を付けたときは、SNS投稿も）
    let charged = 0;
    try {
      if (sgIsSingle_(ss, au.org.id)) {
        charged += sgCharge_(ss, au.org.id, au.org.name, sgCourse === "sns" ? SG_ITEM_SNS : SG_ITEM_LINE, evId, sgCourse === "sns" ? f.sns.join(",") : "");
      }
    } catch (e) { console.error("単発の記録に失敗: " + e); mailAdmin_("【要確認】単発コースの利用料を記録できませんでした", au.org.name + "（" + au.org.id + "）のイベント " + evId + " の利用料を、「単発利用」シートに記録できませんでした。手で足してください。\n" + e); }
    return out_({ ok: true, event_id: evId, published: status === "公開", charged: charged });
  } finally {
    lock.releaseLock();
  }
}

/** LINEで、複数の人へ、文字のメッセージを送る（友だちでない人には届かない）。送れた件数（送り先の数）を返す */
function orgLinePush_(userIds, text, ctx) {
  const token = PropertiesService.getScriptProperties().getProperty("LINE_CHANNEL_TOKEN");
  if (!token || !userIds.length) return { ok: false, sent: 0 };
  let sent = 0;
  for (let k = 0; k < userIds.length; k += 500) {
    const chunk = userIds.slice(k, k + 500);
    const res = pushMulticast_(token, chunk, [{ type: "text", text: text }]);
    if (res.getResponseCode() === 200) sent += chunk.length;
    else {
      console.error("LINEの連絡に失敗: " + res.getResponseCode() + " " + res.getContentText());
      if (ctx) logSend_(ctx.ss, ctx.orgId, ctx.eventId, ctx.kind, sent);
      return { ok: false, sent: sent };
    }
  }
  if (ctx) logSend_(ctx.ss, ctx.orgId, ctx.eventId, ctx.kind, sent); // 通数の記録（団体ホームに表示）
  return { ok: true, sent: sent };
}

function orgNoteOk_(note) {
  return note.length <= 100 && !/https?:|:\/\/|www\.|@/i.test(note);
}

/** 公開を止める（公開→非公開）／公開に戻す（非公開→公開）／中止にする。中止は、申込者へLINEで連絡もできる */
function orgSetEventStatus_(p) {
  const au = orgAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const eventId = String(p.event_id || "").trim();
  const op = String(p.op || "");
  if (!/^evt_\d+$/.test(eventId) || ["unpublish", "reopen", "cancel"].indexOf(op) < 0) return out_({ ok: false, error: "invalid" });
  const note = String(p.message || "").replace(/[\r\n]+/g, " ").trim();
  if (!orgNoteOk_(note)) return out_({ ok: false, error: "invalid", field: "ひとこと（100文字まで。URLやメールアドレスは入れられません）" });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: "busy" });
  try {
    const ss = au.ss;
    const tz = "Asia/Tokyo";
    const evSh = ss.getSheetByName(SHEET_EVENT);
    const last = evSh.getLastRow();
    const vals = last >= 2 ? rv_(evSh, 2, 1, last - 1, 12) : [];
    let idx = -1;
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === eventId && String(vals[i][1]).trim() === au.org.id) { idx = i; break; }
    }
    if (idx < 0) return out_({ ok: false, error: "not_found" });
    const r = vals[idx];
    const cur = String(r[10]).trim();
    const row = idx + 2;
    const title = String(r[2]);

    if (op === "unpublish") {
      if (cur !== "公開") return out_({ ok: false, error: "state" });
      evSh.getRange(row, 11).setValue("非公開");
    } else if (op === "reopen") {
      if (cur !== "非公開") return out_({ ok: false, error: "state" });
      evSh.getRange(row, 11).setValue("公開");
    } else {
      if (["公開", "非公開", "確認待ち"].indexOf(cur) < 0) return out_({ ok: false, error: "state" });
      evSh.getRange(row, 11).setValue("中止");
    }
    SpreadsheetApp.flush();
    log_(ss, au.org.id, "団体ホーム：" + ({ unpublish: "公開を止めた", reopen: "公開に戻した", cancel: "中止にした" })[op], eventId, title, "");

    let notified = 0, notifyFailed = false;
    if (op === "cancel" && String(p.notify) === "1") {
      const apSh = ss.getSheetByName(SHEET_APPLY);
      const ids = [];
      if (apSh.getLastRow() >= 2) {
        rv_(apSh, 2, 1, apSh.getLastRow() - 1, 12).forEach(function (a) {
          const id = String(a[11]).trim();
          if (String(a[1]).trim() === eventId && String(a[10]).trim() === "申込済" && id && ids.indexOf(id) < 0) ids.push(id);
        });
      }
      const d = r[3] instanceof Date ? Utilities.formatDate(r[3], tz, "yyyy/MM/dd") : String(r[3] || "");
      const text = ["【中止のお知らせ】", title, "日時：" + d + " " + String(r[4] || ""), "",
        "このイベントは、中止となりました。お申し込みいただいた皆さまには、ご迷惑をおかけします。"]
        .concat(note ? ["", "主催団体より：" + note] : [])
        .concat(["", "主催：" + au.org.name]).join("\n");
      const res = orgLinePush_(ids, text, { ss: ss, orgId: au.org.id, eventId: eventId, kind: "中止の連絡" });
      notified = res.sent;
      notifyFailed = ids.length > 0 && !res.ok;
    }
    return out_({ ok: true, notified: notified, notify_failed: notifyFailed });
  } finally {
    lock.releaseLock();
  }
}

/** 申込者を、キャンセルにする／申込済に戻す。キャンセルのときは、本人へLINEで連絡もできる */
function orgCancelApplicant_(p) {
  const au = orgAuth_(p);
  if (au.err) return out_({ ok: false, error: au.err });
  const regId = String(p.reg_id || "").trim();
  const op = String(p.op || "");
  if (!/^reg_\d+$/.test(regId) || ["cancel", "restore"].indexOf(op) < 0) return out_({ ok: false, error: "invalid" });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return out_({ ok: false, error: "busy" });
  try {
    const ss = au.ss;
    const tz = "Asia/Tokyo";
    const apSh = ss.getSheetByName(SHEET_APPLY);
    const last = apSh.getLastRow();
    const vals = last >= 2 ? rv_(apSh, 2, 1, last - 1, 12) : [];
    let idx = -1;
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === regId && String(vals[i][2]).trim() === au.org.id) { idx = i; break; } // 自団体の申込だけ
    }
    if (idx < 0) return out_({ ok: false, error: "not_found" });
    const a = vals[idx];
    const eventId = String(a[1]).trim();
    const lineId = String(a[11]).trim();
    const cur = String(a[10]).trim();
    const row = idx + 2;

    // イベントの情報
    const evSh = ss.getSheetByName(SHEET_EVENT);
    let ev = null;
    if (evSh.getLastRow() >= 2) {
      rv_(evSh, 2, 1, evSh.getLastRow() - 1, 12).some(function (r) { if (String(r[0]).trim() === eventId) { ev = r; return true; } return false; });
    }
    const title = ev ? String(ev[2]) : eventId;

    if (op === "cancel") {
      if (cur !== "申込済") return out_({ ok: false, error: "state" });
      apSh.getRange(row, 11).setValue("キャンセル");
    } else {
      if (cur !== "キャンセル") return out_({ ok: false, error: "state" });
      // 戻すときは、二重の申込と、定員を確認する
      let used = 0;
      for (let i = 0; i < vals.length; i++) {
        if (String(vals[i][1]).trim() !== eventId || String(vals[i][10]).trim() !== "申込済") continue;
        if (lineId && String(vals[i][11]).trim() === lineId) return out_({ ok: false, error: "duplicate" });
        used += parseInt(vals[i][7], 10) || 0;
      }
      const cap = ev ? parseInt(ev[6], 10) : 0;
      const party = parseInt(a[7], 10) || 0;
      if (cap > 0 && used + party > cap) return out_({ ok: false, error: "full", remaining: Math.max(cap - used, 0) });
      apSh.getRange(row, 11).setValue("申込済");
    }
    SpreadsheetApp.flush();
    log_(ss, au.org.id, "団体ホーム：申込を" + (op === "cancel" ? "キャンセルにした" : "申込済に戻した"), eventId, title, regId);

    let notified = 0, notifyFailed = false;
    if (op === "cancel" && String(p.notify) === "1" && lineId) {
      const d = ev && ev[3] instanceof Date ? Utilities.formatDate(ev[3], tz, "yyyy/MM/dd") : "";
      const res = orgLinePush_([lineId], ["【申込のキャンセルについて】", title, d ? "日時：" + d + " " + String(ev[4] || "") : "", "",
        "お申し込みを、主催団体（" + au.org.name + "）が、キャンセルとして扱いました。", "ご不明な点は、主催団体へ、お問い合わせください。"].filter(function (x, i) { return x !== "" || i === 3; }).join("\n"),
        { ss: ss, orgId: au.org.id, eventId: eventId, kind: "キャンセルの連絡" });
      notified = res.sent;
      notifyFailed = !res.ok;
    }
    return out_({ ok: true, notified: notified, notify_failed: notifyFailed });
  } finally {
    lock.releaseLock();
  }
}

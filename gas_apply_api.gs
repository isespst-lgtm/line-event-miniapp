/**
 * 申込受付API（Webアプリ）
 * Make から呼ばれ、チェックと「申込者」シートへの書き込みを1件ずつ（ロック付き）で行う。
 *
 * チェック内容:
 *  1. 共有シークレットの一致
 *  2. イベントが存在し、団体IDが一致し、公開ステータスが「公開」
 *  3. 申込締切を過ぎていない（締切日の終わりまで可）
 *  4. 同じLINEユーザーが同じイベントに「申込済」で既にいない
 *  5. 参加人数の合計（申込済）＋今回の人数 <= 定員
 *
 * 追加（配信）: consent=1 のとき、「配信先」シートに、LINEユーザーID・配信の範囲（全て／団体ID／分野）・同意日時を保存する
 *   scope は、"all"（すべて）／"org"（この主催団体を追加）／"field:子育て・教育,福祉・健康"（選んだ分野）。
 *   分野は、Make の項目を増やさなくてよいように、scope に入れて送る（Make は scope をそのまま渡す）。
 *
 * 分野の一覧は、団体ホームと同じ ORG_FIELDS（gas_org_home.gs）の10分野を使う。一覧は、そこ1か所だけで決める。
 *   旧8分野（子育て・健康・学び・講座・地域活動 …）が配信先シートに残っているときは、migrateSubscriberFields で、新しい分野に直す。
 *   分野の設定もれ（活動分野が空の団体）は、checkFieldSetup で調べる。
 *
 * 戻り値(JSON): { ok: true, remaining: 残席 }
 *   または { ok: false, error: "...", remaining?: 残席 }
 *   error: unauthorized / invalid / not_found / closed / duplicate / full / busy / server_error
 */

// 共有シークレット: Makeに設定するものと同じ文字列を、スクリプト プロパティ SHARED_SECRET に保存する（コードには書かない・他人に教えない）
const SHARED_SECRET = PropertiesService.getScriptProperties().getProperty("SHARED_SECRET") || "";

const SHEET_EVENT = "イベント";
const SHEET_APPLY = "申込者";
const MAX_PARTY = 20; // 1回の申込で受け付ける人数の上限

// 配信先シート。選べる分野は、団体ホームと同じ ORG_FIELDS（gas_org_home.gs の10分野）。ここには、別の一覧を持たない
const SHEET_SUBS = "配信先";

function doPost(e) {
  try {
    const p = (e && e.parameter) ? e.parameter : {};
    if (/^(org|sub|rep)_/.test(String(p.action || ""))) return orgApi_(p); // 団体ホーム・配信設定（gas_org_home.gs）
    if (/^sns_/.test(String(p.action || ""))) return snsApi_(p); // SNS投稿（Make用。gas_sns.gs）
    if (/^svc_/.test(String(p.action || ""))) return svcApi_(p); // サービスの利用申込（公開の申込ページから。gas_service_apply.gs）

    if (!SHARED_SECRET || SHARED_SECRET.indexOf("【") === 0 || p.secret !== SHARED_SECRET) {
      return out_({ ok: false, error: "unauthorized" });
    }

    const eventId = String(p.event_id || "").trim();
    const orgId = String(p.org_id || "").trim();
    const lineId = String(p.line_user_id || "").trim();
    const name = String(p.name || "").trim();
    const party = parseInt(p.party_size, 10);

    if (!/^evt_\d+$/.test(eventId) || !/^org_\d+$/.test(orgId) || !lineId || !name ||
        !(party >= 1 && party <= MAX_PARTY)) {
      return out_({ ok: false, error: "invalid" });
    }

    const lock = LockService.getScriptLock();
    if (!lock.tryLock(20000)) {
      return out_({ ok: false, error: "busy" });
    }
    try {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      const evSheet = ss.getSheetByName(SHEET_EVENT);
      const apSheet = ss.getSheetByName(SHEET_APPLY);

      // --- イベント検索（A:イベントID B:団体ID G:定員 H:申込締切 K:公開ステータス）
      const evValues = evSheet.getDataRange().getValues();
      let ev = null;
      for (let i = 1; i < evValues.length; i++) {
        if (String(evValues[i][0]).trim() === eventId) { ev = evValues[i]; break; }
      }
      if (!ev || String(ev[1]).trim() !== orgId || String(ev[10]).trim() !== "公開") {
        return out_({ ok: false, error: "not_found" });
      }
      // --- ミニアプリで申込を受け付けないイベント（メール・URL・電話・申込不要だけ）は、受け付けない
      if (applyMethods_(ev).indexOf("app") < 0) return out_({ ok: false, error: "closed" });

      // --- 締切（日付セル。空欄なら締切なし）
      const deadline = ev[7];
      if (deadline instanceof Date) {
        const end = new Date(deadline.getFullYear(), deadline.getMonth(), deadline.getDate(), 23, 59, 59);
        if (new Date() > end) return out_({ ok: false, error: "closed" });
      }

      // --- 申込済の集計（B:イベントID H:参加人数 K:ステータス L:LINEユーザーID）
      const apValues = apSheet.getDataRange().getValues();
      let used = 0;
      for (let i = 1; i < apValues.length; i++) {
        const r = apValues[i];
        if (String(r[1]).trim() !== eventId || String(r[10]).trim() !== "申込済") continue;
        if (String(r[11]).trim() === lineId) {
          return out_({ ok: false, error: "duplicate" });
        }
        used += parseInt(r[7], 10) || 0;
      }

      // --- 定員（参加人数の合計）。定員が空欄なら上限なし
      const cap = parseInt(ev[6], 10);
      let remaining = null;
      if (cap > 0) {
        remaining = cap - used;
        if (party > remaining) {
          return out_({ ok: false, error: "full", remaining: Math.max(remaining, 0) });
        }
      }

      // --- 書き込み（列順は 申込ID〜LINEユーザーID の12列）
      const now = new Date();
      const tz = "Asia/Tokyo";
      const regId = "reg_" + Utilities.formatDate(now, tz, "yyyyMMddHHmmss");
      apSheet.appendRow([
        regId, eventId, orgId, name,
        String(p.kana || ""), String(p.phone || ""), String(p.email || ""),
        party, String(p.note || ""),
        Utilities.formatDate(now, tz, "yyyy-MM-dd HH:mm"),
        "申込済", lineId
      ]);
      SpreadsheetApp.flush();

      // 団体への申込通知メール（団体の設定でオフにできる。失敗しても申込は成立させる）
      try {
        notifyOrgOfApply_(ss, orgId, String(ev[2]), name, party, remaining === null ? null : remaining - party);
      } catch (e3) {
        console.error("申込通知メールに失敗: " + e3);
      }

      // 配信の同意があるときだけ、配信先を保存する（失敗しても申込は成立させる）
      if (String(p.consent || "") === "1") {
        try {
          upsertSubscriber_(ss, lineId, String(p.scope || ""), orgId, Utilities.formatDate(now, tz, "yyyy-MM-dd HH:mm"));
        } catch (e2) {
          console.error("配信先の保存に失敗: " + e2);
        }
      }

      return out_({ ok: true, reg_id: regId, remaining: remaining === null ? null : remaining - party });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    console.error(err);
    return out_({ ok: false, error: "server_error" });
  }
}

/**
 * 配信先シートに、LINEユーザーIDで追加または更新する（列: LINEユーザーID / 配信の範囲 / 同意日時 / 状態）
 *  配信の範囲(B列): 「全て」、団体IDをカンマで区切ったもの（例: org_001,org_002）、または、「分野:子育て・教育,分野:福祉・健康」
 *  scope: "all"（すべての団体のイベント） / "org"（今回申し込んだイベントの主催団体のイベントだけ。すでに選んだ団体には、足す）
 *         / "field:分野1,分野2"（選んだ分野のイベントだけ。選んだ分野で、置き換える）
 *  分野が読めない（一覧にない・空）ときは、いまの設定を変えない（はじめての人は「全て」）
 */
function upsertSubscriber_(ss, lineId, scope, orgId, nowStr) {
  let sh = ss.getSheetByName(SHEET_SUBS);
  if (!sh) {
    sh = ss.insertSheet(SHEET_SUBS);
    sh.appendRow(["LINEユーザーID", "配信の範囲", "同意日時", "状態"]);
  }
  if (String(sh.getRange(1, 2).getValue()) !== "配信の範囲") sh.getRange(1, 2).setValue("配信の範囲");

  let row = 0;
  let current = "";
  const last = sh.getLastRow();
  if (last >= 2) {
    const vals = sh.getRange(2, 1, last - 1, 2).getValues();
    for (let i = 0; i < vals.length; i++) {
      if (String(vals[i][0]).trim() === lineId) { row = i + 2; current = String(vals[i][1] || "").trim(); break; }
    }
  }

  scope = String(scope || "").slice(0, 300);
  let value = "全て";
  if (scope === "org" && /^org_\d+$/.test(orgId)) {
    // すでに団体を選んでいる場合は、追加する。「全て」や分野だったときは、この団体だけにする
    const orgs = current.split(",").map(function (x) { return x.trim(); })
      .filter(function (x) { return /^org_\d+$/.test(x); });
    if (orgs.indexOf(orgId) < 0) orgs.push(orgId);
    value = orgs.join(",");
  } else if (scope.indexOf("field:") === 0) {
    const fl = parseFields_(scope.slice(6)); // ORG_FIELDS の10分野にあるものだけ（重複は除く）
    if (fl.length) value = fl.map(function (f) { return "分野:" + f; }).join(",");
    else value = current || "全て"; // 分野が読めないときは、いまの設定を変えない
  }

  if (row) {
    sh.getRange(row, 2, 1, 3).setValues([[value, nowStr, "有効"]]);
  } else {
    sh.appendRow([lineId, value, nowStr, "有効"]);
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ===== 分野の統一：旧8分野の移行と、設定もれの点検（事務局が、必要なときに、エディタから実行する） =====

/** 旧8分野 → 10分野 の対応（「文化・芸術」「スポーツ」「中間支援」「その他」は、名前が同じなので、そのまま） */
const LEGACY_FIELD_MAP = { "子育て": "子育て・教育", "学び・講座": "子育て・教育", "健康": "福祉・健康", "地域活動": "産業・まちづくり" };

/** 配信先の「配信の範囲」を、10分野に直す。{ value: 直したあとの文字列, changed: 変えたか, unknown: 対応のない分野名 } */
function legacyScopeToCurrent_(raw) {
  const tokens = String(raw || "").split(",").map(function (x) { return x.trim(); }).filter(Boolean);
  const out = [], unknown = [];
  let changed = false;
  tokens.forEach(function (t) {
    if (t.indexOf("分野:") !== 0) { out.push(t); return; }
    const name = t.slice(3);
    let to = name;
    if (ORG_FIELDS.indexOf(name) < 0) {
      if (LEGACY_FIELD_MAP.hasOwnProperty(name)) { to = LEGACY_FIELD_MAP[name]; changed = true; }
      else { unknown.push(name); out.push(t); return; } // 対応がないものは、そのまま残す（事務局が見る）
    }
    const tok = "分野:" + to;
    if (out.indexOf(tok) >= 0) { changed = true; return; } // 直した結果、同じ分野が重なったときは、1つにする
    out.push(tok);
  });
  return { value: out.join(","), changed: changed, unknown: unknown };
}

/** 数えるだけ（シートは、変えない）：配信先シートに残っている、旧8分野の人数を、ログに出す */
function previewMigrateSubscriberFields() { return migrateSubscriberFields_(false); }

/** 配信先シートの、旧8分野を、10分野に直す（何度実行しても、同じ結果）。直す前に、previewMigrateSubscriberFields で数えられる */
function migrateSubscriberFields() { return migrateSubscriberFields_(true); }

function migrateSubscriberFields_(apply) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_SUBS);
  let n = 0, unk = 0, total = 0;
  if (sh && sh.getLastRow() >= 2) {
    const rng = sh.getRange(2, 2, sh.getLastRow() - 1, 1);
    const vals = rng.getValues();
    total = vals.length;
    vals.forEach(function (r) {
      const x = legacyScopeToCurrent_(r[0]);
      if (x.unknown.length) unk++;
      if (x.changed) { n++; if (apply) r[0] = x.value; }
    });
    if (apply && n) rng.setValues(vals);
  }
  const msg = "配信先 " + total + "人のうち、旧い分野を新しい10分野に" + (apply ? "直しました：" : "直す必要があるのは：") + n + "人" +
    (unk ? "\n対応のない分野名が残っている人：" + unk + "人（配信先シートのB列を、確認してください）" : "");
  console.log(msg);
  try { setupAlert_(msg); } catch (e) { /* 画面が使えないときは、何もしない */ }
  return msg;
}

/**
 * 分野の設定もれを調べる（シートは、変えない）。
 *  ・活動分野が空の団体（その団体の、分野のないイベントは、「その他」として配信される）
 *  ・イベントにも団体にも分野がなく、「その他」として配信される、公開中のイベント
 */
function checkFieldSetup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const names = orgNames_(ss), set = orgSettingsMap_(ss);
  const hasOrgField = function (id) { return !!(set[id] && set[id].fields && set[id].fields.length); };
  const noField = Object.keys(names).filter(function (id) { return !hasOrgField(id); });
  const evSh = ss.getSheetByName(SHEET_EVENT);
  const asOther = [];
  if (evSh && evSh.getLastRow() >= 2) {
    evSh.getRange(2, 1, evSh.getLastRow() - 1, Math.min(EV_COL_FIELD, evSh.getMaxColumns())).getValues().forEach(function (r) {
      const id = String(r[0] || "").trim(), orgId = String(r[1] || "").trim();
      if (!id || String(r[10] || "").trim() !== "公開" || isPastEvent_(r[3])) return;
      if (parseFields_(r[EV_COL_FIELD - 1]).length || hasOrgField(orgId)) return;
      asOther.push(id + "（" + (names[orgId] || orgId) + "）");
    });
  }
  const msg = "活動分野が未設定の団体：" + noField.length + "団体" + (noField.length ? "\n  " + noField.map(function (id) { return names[id]; }).join("\n  ") : "") +
    "\n「その他」として配信される、公開中のイベント：" + asOther.length + "件" + (asOther.length ? "\n  " + asOther.join("\n  ") : "") +
    "\n\n団体ホームの「設定」で、活動分野を選んでもらうと、分野で選んだ人にも届きます。";
  console.log(msg);
  try { setupAlert_(msg); } catch (e) { /* 画面が使えないときは、何もしない */ }
  return msg;
}

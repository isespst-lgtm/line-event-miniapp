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
 * 追加（配信）: consent=1 のとき、「配信先」シートに、LINEユーザーID・配信の範囲（全て／団体ID）・同意日時を保存する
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

// 配信先シートと、選べる分野（index.html の選択肢と同じにする）
const SHEET_SUBS = "配信先";
const ALLOWED_INTERESTS = ["子育て", "健康", "学び・講座", "地域活動", "文化・芸術", "スポーツ", "中間支援", "その他"];

function doPost(e) {
  try {
    const p = (e && e.parameter) ? e.parameter : {};
    if (/^(org|sub)_/.test(String(p.action || ""))) return orgApi_(p); // 団体ホーム・配信設定（gas_org_home.gs）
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
 *  配信の範囲(B列): 「全て」、または、団体IDをカンマで区切ったもの（例: org_001,org_002）
 *  scope: "all"（すべての団体のイベント） / "org"（今回申し込んだイベントの主催団体のイベントだけ）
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

  let value = "全て";
  if (scope === "org" && /^org_\d+$/.test(orgId)) {
    // すでに団体を選んでいる場合は、追加する。「全て」や旧形式（分野）だったときは、この団体だけにする
    const orgs = current.split(",").map(function (x) { return x.trim(); })
      .filter(function (x) { return /^org_\d+$/.test(x); });
    if (orgs.indexOf(orgId) < 0) orgs.push(orgId);
    value = orgs.join(",");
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

/**
 * イベント情報の取得API（申込画面に、イベントの内容とチラシを表示するため）
 *
 * 呼び出し: （申込受付のWebアプリのURL）?event_id=evt_001&org_id=org_001   （GET）
 * 戻り値(JSON):
 *   { ok: true, event: { id, title, date, time, place, detail, capacity, remaining, deadline, flyer, video, state } }
 *   または { ok: false, error: "not_found" | "invalid" | "server_error" }
 *   state: "open"（受付中） / "closed"（締切後） / "full"（定員に達した）
 *
 * 返すのは、公開ステータスが「公開」のイベントの、公開してよい情報だけ（申込者の情報は含まない）。
 * 申込受付のWebアプリ（apply_api）と同じプロジェクトの、別ファイルとして入れる。
 * 入れたあと、［デプロイ］>［デプロイを管理］から、新バージョンでデプロイし直す。
 */

function doGet(e) {
  try {
    const p = (e && e.parameter) ? e.parameter : {};
    if (String(p.list || "") === "1") return eventList_(); // 公開中のイベント一覧（ミニアプリ・リッチメニュー用）
    if (String(p.news || "") === "1") return infoOut_({ ok: true, notices: noticeBoard_(SpreadsheetApp.getActiveSpreadsheet(), "res") }); // 事務局のお知らせ（住民向け）
    const eventId = String(p.event_id || "").trim();
    const orgId = String(p.org_id || "").trim();
    if (!/^evt_\d+$/.test(eventId) || !/^org_\d+$/.test(orgId)) {
      return infoOut_({ ok: false, error: "invalid" });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const tz = "Asia/Tokyo";
    const evValues = ss.getSheetByName("イベント").getDataRange().getValues();
    let ev = null;
    for (let i = 1; i < evValues.length; i++) {
      if (String(evValues[i][0]).trim() === eventId) { ev = evValues[i]; break; }
    }
    if (!ev || String(ev[1]).trim() !== orgId || String(ev[10]).trim() !== "公開") {
      return infoOut_({ ok: false, error: "not_found" });
    }

    const capacity = parseInt(ev[6], 10) || 0;
    let used = 0;
    const apValues = ss.getSheetByName("申込者").getDataRange().getValues();
    for (let i = 1; i < apValues.length; i++) {
      const r = apValues[i];
      if (String(r[1]).trim() === eventId && String(r[10]).trim() === "申込済") used += parseInt(r[7], 10) || 0;
    }
    const remaining = Math.max(0, capacity - used); // 定員が空欄（0）のときは、画面側で表示しない

    const fmt = function (v) {
      return v instanceof Date ? Utilities.formatDate(v, tz, "yyyy-MM-dd") : String(v || "");
    };
    const deadlineCell = ev[7];
    let state = "open";
    if (deadlineCell instanceof Date) {
      const end = new Date(deadlineCell.getFullYear(), deadlineCell.getMonth(), deadlineCell.getDate(), 23, 59, 59);
      if (new Date() > end) state = "closed";
    }
    if (state === "open" && capacity > 0 && remaining <= 0) state = "full";

    return infoOut_({
      ok: true,
      event: {
        id: eventId,
        title: String(ev[2] || ""),
        date: fmt(ev[3]),
        time: String(ev[4] || ""),
        place: String(ev[5] || ""),
        detail: String(ev[9] || ""),
        capacity: capacity,
        remaining: remaining,
        deadline: fmt(deadlineCell),
        flyer: flyerForView_(ev[8]),
        video: videoForView_(ev[18]), // S列（動画URL）
        link: /^https:\/\/\S+$/.test(String(ev[20] || "").trim()) ? String(ev[20]).trim() : "", // U列（主催団体のホームページ）
        state: state,
        apply: applyInfo_(ev) // 申込方法（methods: app / mail / url / tel / none、mail・url・tel・memo）
      }
    });
  } catch (err) {
    console.error(err);
    return infoOut_({ ok: false, error: "server_error" });
  }
}

/** 画面に表示するチラシ画像のURL（画像として表示できそうなURLだけ返す。なければ空） */
function flyerForView_(raw) {
  const u = String(raw || "").trim();
  if (!/^https:\/\//.test(u)) return "";
  const m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || u.match(/drive\.google\.com\/.*[?&]id=([\w-]+)/);
  if (m) return "https://lh3.googleusercontent.com/d/" + m[1] + "=w1200";
  if (/docs\.google\.com\/forms/.test(u)) return ""; // フォームのURLは画像ではない
  return u;
}

/**
 * 公開中のイベントの一覧（開催日が近い順。開催日を過ぎたものは出さない。申込締切を過ぎたもの・定員に達したものは、state を closed / full にして、開催日まで残す）
 * 呼び出し: （WebアプリのURL）?list=1   戻り値: { ok: true, events: [{ id, org_id, org_name, title, date, time, place, remaining, state }] }
 *   remaining は、定員なしのとき null。state: "open"（受付中） / "full"（定員に達した）
 * 利用停止中の団体のイベントは、出さない。申込者の情報は含まない。
 */
function eventList_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tz = "Asia/Tokyo";
  const today = Utilities.formatDate(new Date(), tz, "yyyy-MM-dd");
  const names = orgNames_(ss); // 利用中の団体だけ {団体ID: 団体名}
  const used = {};
  const ap = ss.getSheetByName("申込者");
  if (ap.getLastRow() >= 2) {
    ap.getRange(2, 1, ap.getLastRow() - 1, 11).getValues().forEach(function (r) {
      if (String(r[10]).trim() === "申込済") { const id = String(r[1]).trim(); used[id] = (used[id] || 0) + (parseInt(r[7], 10) || 0); }
    });
  }
  const evSh = ss.getSheetByName("イベント");
  const out = [];
  if (evSh.getLastRow() >= 2) {
    evSh.getRange(2, 1, evSh.getLastRow() - 1, 12).getValues().forEach(function (r) {
      const id = String(r[0]).trim(), orgId = String(r[1]).trim();
      if (!id || String(r[10]).trim() !== "公開" || !names[orgId]) return;
      const date = r[3] instanceof Date ? Utilities.formatDate(r[3], tz, "yyyy-MM-dd") : "";
      if (!date || date < today) return;
      const afterDeadline = r[7] instanceof Date && Utilities.formatDate(r[7], tz, "yyyy-MM-dd") < today; // 申込締切を過ぎた（一覧には「受付終了」として、開催日まで残す）
      const cap = parseInt(r[6], 10) || 0;
      const remaining = cap > 0 ? Math.max(cap - (used[id] || 0), 0) : null;
      out.push({ id: id, org_id: orgId, org_name: names[orgId], title: String(r[2] || ""), date: date, time: String(r[4] || ""),
                 place: String(r[5] || ""), remaining: remaining, state: afterDeadline ? "closed" : remaining === 0 ? "full" : "open" });
    });
  }
  out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id < b.id ? -1 : 1); });
  return infoOut_({ ok: true, events: out.slice(0, 50) });
}

/** 動画のURL（S列）。YouTube・Vimeoは、画面に埋め込める形も返す。それ以外は、リンクだけ */
function videoForView_(raw) {
  const u = String(raw || "").trim();
  if (!/^https:\/\/\S+$/.test(u)) return null;
  let m = u.match(/^https:\/\/(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)([\w-]{6,20})/) ||
          u.match(/^https:\/\/youtu\.be\/([\w-]{6,20})/);
  if (m) return { url: u, embed: "https://www.youtube-nocookie.com/embed/" + m[1] };
  m = u.match(/^https:\/\/(?:www\.)?vimeo\.com\/(\d+)/);
  if (m) return { url: u, embed: "https://player.vimeo.com/video/" + m[1] };
  return { url: u, embed: "" };
}

function infoOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

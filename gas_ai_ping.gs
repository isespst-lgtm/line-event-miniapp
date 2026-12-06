/**
 * AI（Claude API）への通信が、いま、どれくらいの速さかを調べる（確認用。実行して、「実行ログ」を見る）
 * 使い方：Apps Script で、この関数 pingAi を選んで「実行」→ 下の「実行ログ」に、かかった秒数が出る
 * 画像は送らない・料金はほとんどかからない（数円未満）
 */
function pingAi() {
  const key = PropertiesService.getScriptProperties().getProperty("ANTHROPIC_API_KEY");
  if (!key) { console.log("ANTHROPIC_API_KEY が、ありません"); return; }
  const model = PropertiesService.getScriptProperties().getProperty("AI_MODEL") || FLYER_AI_DEFAULT_MODEL;
  const t0 = Date.now();
  try {
    const res = flyerApi_(key, { model: model, max_tokens: 50, messages: [{ role: "user", content: "「はい」とだけ答えてください。" }] }, "low", true);
    console.log("結果: HTTP " + res.getResponseCode() + " / " + ((Date.now() - t0) / 1000).toFixed(1) + " 秒 / " + res.getContentText().slice(0, 300));
  } catch (e) {
    console.log("失敗: " + e + " / " + ((Date.now() - t0) / 1000).toFixed(1) + " 秒");
  }
}

/**
 * チラシの読み取りと、同じ作りの呼び出し（考える処理・ツール付き）が、いま、どれくらいかかるかを調べる（確認用）
 * 小さな白い画像を送るので、結果は「チラシではない」になるのが、正常。かかった秒数を見る。回数には数えない。
 */
function pingAiRead() {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const t0 = Date.now();
  try {
    const r = flyerAiCall_([{ b64: png, mime: "image/png" }]);
    console.log("結果: " + ((Date.now() - t0) / 1000).toFixed(1) + " 秒 / " + JSON.stringify(r).slice(0, 300));
  } catch (e) {
    console.log("失敗: " + e + " / " + ((Date.now() - t0) / 1000).toFixed(1) + " 秒");
  }
}

/** いま、ほかの処理が、「ロック」（順番待ちの札）を持ったままになっていないかを調べる（確認用） */
function lockCheck() {
  const lock = LockService.getScriptLock();
  const t0 = Date.now();
  const ok = lock.tryLock(25000);
  console.log(ok ? "ロックは、空いています（取れました。" + ((Date.now() - t0) / 1000).toFixed(1) + " 秒）" : "ロックが、25秒待っても取れません。ほかの処理が、持ったままです");
  if (ok) lock.releaseLock();
}

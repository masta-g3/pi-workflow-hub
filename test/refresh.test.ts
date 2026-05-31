import assert from "node:assert/strict";
import { test } from "node:test";
import { formatSyncLabel, initialRefreshState, reduceRefreshState } from "../src/core/refresh.js";

test("initial refresh state formats as an unset sync label", () => {
  assert.equal(formatSyncLabel(initialRefreshState, 1_000), "—");
});

test("successful refresh formats synced age and increments generation", () => {
  const started = reduceRefreshState(initialRefreshState, { type: "refreshStarted", now: 1_000 });
  const synced = reduceRefreshState(started, { type: "refreshSucceeded", now: 1_000 });

  assert.equal(synced.status, "synced");
  assert.equal(synced.generation, 1);
  assert.equal(formatSyncLabel(synced, 1_000), "synced now");
  assert.equal(formatSyncLabel(synced, 13_100), "synced 12s ago");
});

test("source change marks state stale until the next success", () => {
  const synced = reduceRefreshState(initialRefreshState, { type: "refreshSucceeded", now: 1_000 });
  const stale = reduceRefreshState(synced, { type: "sourceChanged", now: 2_000 });

  assert.equal(stale.status, "stale");
  assert.equal(stale.generation, 1);
  assert.equal(formatSyncLabel(stale, 3_200), "stale 1s");

  const refreshed = reduceRefreshState(stale, { type: "refreshSucceeded", now: 3_500 });
  assert.equal(refreshed.status, "synced");
  assert.equal(refreshed.generation, 2);
});

test("refresh failure formats error and keeps last success timestamp", () => {
  const synced = reduceRefreshState(initialRefreshState, { type: "refreshSucceeded", now: 1_000 });
  const failed = reduceRefreshState(synced, { type: "refreshFailed", now: 2_000, error: "  invalid\nYAML in features file  " });

  assert.equal(failed.status, "error");
  assert.equal(failed.lastSuccessAt, 1_000);
  assert.equal(failed.lastAttemptAt, 2_000);
  assert.equal(formatSyncLabel(failed, 3_000), "error: invalid YAML in features file");

  const recovered = reduceRefreshState(failed, { type: "refreshSucceeded", now: 4_000 });
  assert.equal(recovered.status, "synced");
  assert.equal(recovered.error, undefined);
  assert.equal(recovered.generation, 2);
});

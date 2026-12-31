// api/tradie-board-state.js — live sync for the Tradie Swarm
// stages & tasks board (unlinked page at /fznnfg4iw8tmlxzg).
//
// Built over the iwillmedia roadmap board's sync (Will, 31 Dec 2026:
// "done over the iwillmedia one we started with"). Same Vercel
// serverless pattern and the same dedicated Supabase project
// (iwillmedia-roadmap, table roadmap_tasks) — Tradie rows are the
// ts- prefixed task IDs, kept separate from the roadmap's own IDs in
// code. The service-role key never reaches the browser. Env vars
// (Vercel project settings, server-side only, already set for the
// roadmap board):
//   ROADMAP_SUPABASE_URL
//   ROADMAP_SUPABASE_SERVICE_ROLE_KEY
//
// GET  -> { tasks: [tradie rows only], total: 24 }
// POST { task_id, done, updated_by } -> upsert one task
// POST { reset: true, updated_by }   -> clear ONLY the tradie rows

const TASK_IDS = new Set([
  "ts-s1-scaffold", "ts-s1-language", "ts-s1-strip", "ts-s1-keep",
  "ts-s2-overview", "ts-s2-jobs", "ts-s2-reports", "ts-s2-readonly",
  "ts-s3-accounts", "ts-s3-calltaker", "ts-s3-webhook", "ts-s3-agents",
  "ts-s3-dispatch", "ts-s3-failsafe", "ts-s3-deploy", "ts-s3-voice",
  "ts-s4-sample", "ts-s4-tests", "ts-s4-dashproof", "ts-s4-review", "ts-s4-onboarding",
  "ts-q-prices", "ts-q-subs", "ts-q-clients",
]);

const ACTORS = new Set(["Will", "Audrey", "Gemini"]);

function config() {
  const url = process.env.ROADMAP_SUPABASE_URL;
  const key = process.env.ROADMAP_SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return { base: url.replace(/\/$/, "") + "/rest/v1/roadmap_tasks", key };
}

function headers(key, extra) {
  return Object.assign(
    {
      apikey: key,
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
    },
    extra || {}
  );
}

export default async function handler(req, res) {
  const cfg = config();
  if (!cfg) {
    res.status(503).json({ error: "sync_not_configured" });
    return;
  }

  try {
    if (req.method === "GET") {
      const r = await fetch(
        cfg.base + "?select=task_id,done,updated_by,updated_at&order=task_id.asc",
        { headers: headers(cfg.key) }
      );
      if (!r.ok) throw new Error("supabase_get_" + r.status);
      const rows = await r.json();
      const mine = rows.filter((row) => TASK_IDS.has(row.task_id));
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ tasks: mine, total: TASK_IDS.size });
      return;
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const updatedBy = ACTORS.has(body.updated_by) ? body.updated_by : "Will";

      if (body.reset === true) {
        const inList = Array.from(TASK_IDS).map((id) => '"' + id + '"').join(",");
        const r = await fetch(cfg.base + "?task_id=in.(" + inList + ")", {
          method: "DELETE",
          headers: headers(cfg.key),
        });
        if (!r.ok) throw new Error("supabase_reset_" + r.status);
        res.status(200).json({ ok: true, reset: true });
        return;
      }

      if (!TASK_IDS.has(body.task_id) || typeof body.done !== "boolean") {
        res.status(400).json({ error: "bad_task" });
        return;
      }

      const r = await fetch(cfg.base, {
        method: "POST",
        headers: headers(cfg.key, { Prefer: "resolution=merge-duplicates" }),
        body: JSON.stringify({
          task_id: body.task_id,
          done: body.done,
          updated_by: updatedBy,
          updated_at: new Date().toISOString(),
        }),
      });
      if (!r.ok) throw new Error("supabase_post_" + r.status);
      res.status(200).json({ ok: true });
      return;
    }

    res.status(405).json({ error: "method_not_allowed" });
  } catch (err) {
    res.status(502).json({ error: "sync_upstream", detail: String(err && err.message || err) });
  }
}

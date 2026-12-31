// api/roadmap-state.js — live sync for the I WILL MEDIA 2027 Roadmap
// tracker (unlinked page at /dr2017qwxl0pc2g1).
//
// Thin Vercel serverless function in front of a dedicated Supabase
// project (table: roadmap_tasks) so the service-role key never reaches
// the browser. Env vars (Vercel project settings, server-side only):
//   ROADMAP_SUPABASE_URL
//   ROADMAP_SUPABASE_SERVICE_ROLE_KEY
//
// GET  -> { tasks: [{ task_id, done, updated_by, updated_at }] }
// POST { task_id, done, updated_by } -> upsert one task
// POST { reset: true, updated_by }   -> clear all rows (board reset)
//
// Backing store: Supabase project iwillmedia-roadmap (ref ngehmu... see repo notes).
// CFQ board state lives in api/cfq-board-state.js (CFQ-owned Supabase project).
// Task IDs are allow-listed to the 20 roadmap tasks so junk rows can
// never be written. This project is deliberately separate from CFQ
// Swarm's Supabase project — no shared tables or data.

const TASK_IDS = new Set([
  "sf-restart-hours", "sf-front-door", "sf-package-reply",
  "sf-fd-2a", "sf-fd-2b", "sf-fd-2c", "sf-fd-2d",
  "sf-fd-2e", "sf-fd-2f", "sf-fd-2g",
  "ai-voice-platform", "ai-solis-demo", "ai-duo-scope",
  "fl-agreement", "fl-pathway", "fl-lead-magnet",
  "ps-yielded", "ps-solis", "ps-duo", "ps-topend-raine",
  "ad-porkbun", "ad-gst", "ad-outlook", "ad-meta",
  "sl-scorecard", "sl-kill-gate", "sl-explainers",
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
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ tasks: rows, total: TASK_IDS.size });
      return;
    }

    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const updatedBy = ACTORS.has(body.updated_by) ? body.updated_by : "Will";

      if (body.reset === true) {
        const r = await fetch(cfg.base + "?task_id=neq.__none__", {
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

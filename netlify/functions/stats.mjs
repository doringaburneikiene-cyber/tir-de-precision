// Anonimiška naudojimo statistika: tik dienos skaičiai (be vardų, el. paštų, įrenginių ar naudotojų numerių).
// POST /api/stats {ev:[["open",{ed,pal,th,lang,plat,cloud}],["full"],…]}  ·  GET /api/stats?days=60 (tik administratoriui)
import { adminOk, json, cors, preflight } from "../lib/plans.mjs";

const EVENTS = new Set(["open", "full", "drill", "coach_on", "review", "coach_msg", "reg", "link", "comp", "note", "export",
  "onb.reg", "onb.look", "onb.shot", "onb.tour", "onb.share", "onb.me", "onb.free", "onb.done", "onb.finish"]);
const PROPS = { ed: 12, pal: 16, th: 8, lang: 4, plat: 14, cloud: 2, fz: 5 };
const clean = (v, n) => String(v == null ? "" : v).toLowerCase().replace(/[^a-z0-9._-]/g, "").slice(0, n);
const day = () => new Date().toISOString().slice(0, 10);
const hits = new Map();
async function store() { const { getStore } = await import("@netlify/blobs"); return getStore({ name: "tdp-stats", consistency: "strong" }); }

export default async (req, context) => {
  if (req.method === "OPTIONS") return preflight(req);
  try { return cors(req, await handle(req, context)); }
  catch (e) { console.error("stats", e); return json(500, { error: "crash" }); }
};

async function handle(req, context) {
  const st = await store();
  if (req.method === "GET") {
    if (!adminOk(req)) return json(401, { error: "auth" });
    const n = Math.min(400, Math.max(1, Number(new URL(req.url).searchParams.get("days")) || 60));
    const out = [];
    for (let i = 0; i < n; i++) {
      const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
      const c = await st.get("d/" + d, { type: "json" }).catch(() => null);
      if (c) out.push({ date: d, counts: c });
    }
    return json(200, { days: out });
  }
  if (req.method !== "POST") return json(405, { error: "method" });
  // apsauga nuo piktnaudžiavimo: ne daugiau 30 užklausų per valandą iš vieno IP (IP nesaugomas)
  const ip = (context && context.ip) || "x", now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 3600e3); arr.push(now); hits.set(ip, arr);
  if (arr.length > 30) return json(429, { error: "rate" });
  let body; try { body = JSON.parse(await req.text()); } catch { return json(400, { error: "bad_request" }); }
  const evs = Array.isArray(body && body.ev) ? body.ev.slice(0, 20) : [];
  const add = {};
  const inc = (k) => { add[k] = (add[k] || 0) + 1; };
  for (const e of evs) {
    const name = Array.isArray(e) ? String(e[0] || "") : "";
    if (!EVENTS.has(name)) continue;
    inc(name);
    if (name === "open" && e[1] && typeof e[1] === "object")
      for (const [k, n] of Object.entries(PROPS)) { const v = clean(e[1][k], n); if (v) inc(`open.${k}.${v}`); }
  }
  if (!Object.keys(add).length) return new Response(null, { status: 204 });
  const key = "d/" + day();
  const cur = (await st.get(key, { type: "json" }).catch(() => null)) || {};
  for (const [k, v] of Object.entries(add)) cur[k] = (cur[k] || 0) + v;
  await st.setJSON(key, cur);
  return new Response(null, { status: 204 });
}

export const config = { path: "/api/stats" };

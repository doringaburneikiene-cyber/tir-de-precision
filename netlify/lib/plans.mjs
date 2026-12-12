// Planai, nustatymai ir licencijos (Netlify Blobs). Naudoja coach.mjs ir lic.mjs.
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";

export const DEFAULT_SETTINGS = {
  paywall: false,          // true – Pro funkcijos tik su galiojančiu raktu
  freeCoach: 100,          // trenerio klausimų per mėnesį be rakto (kol paywall išjungtas)
  total: 0,                // bendras mėnesio limitas visiems (0 – nėra)
  devices: 2,              // kiek įrenginių gali naudoti viena paskyra
  howToBuy: "Pro planas – 10 € metams. Sumokėkite PayPal arba pavedimu ir parašykite mums – atsiųsime licencijos raktą.",
  plans: {
    pro: { name: "Pro", price: "10 € / metus", coach: 100, players: 4 },
  },
};

async function store(name) {
  const { getStore } = await import("@netlify/blobs");
  return getStore({ name, consistency: "strong" });
}

export async function getSettings() {
  try {
    const s = await (await store("tdp-admin")).get("settings", { type: "json" });
    const env = {};
    if (process.env.COACH_LIMIT != null && process.env.COACH_LIMIT !== "") env.freeCoach = Number(process.env.COACH_LIMIT) || 0;
    if (process.env.COACH_TOTAL) env.total = Number(process.env.COACH_TOTAL) || 0;
    return { ...DEFAULT_SETTINGS, ...env, ...(s || {}), plans: (s && s.plans) || DEFAULT_SETTINGS.plans };
  } catch (e) {
    console.error("settings", e);
    return { ...DEFAULT_SETTINGS };
  }
}
export async function saveSettings(s) { await (await store("tdp-admin")).setJSON("settings", s); }

export const normKey = (k) => String(k || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export function newKey() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const b = randomBytes(12); let s = "";
  for (let i = 0; i < 12; i++) s += A[b[i] % A.length];
  return "TDP-" + s.slice(0, 4) + "-" + s.slice(4, 8) + "-" + s.slice(8, 12);
}
export async function getLic(key) {
  const k = normKey(key); if (k.length < 8) return null;
  try { return await (await store("tdp-lic")).get("lic/" + k, { type: "json" }); } catch (e) { console.error("lic get", e); return null; }
}
export async function kvGet(k) { try { return await (await store("tdp-lic")).get(k, { type: "json" }); } catch (e) { console.error("kv get", e); return null; } }
export async function kvSet(k, v) { await (await store("tdp-lic")).setJSON(k, v); }
export const emailHash = (e) => createHash("sha256").update(String(e || "").trim().toLowerCase()).digest("hex").slice(0, 24);
export async function putLic(lic) { await (await store("tdp-lic")).setJSON("lic/" + normKey(lic.key), lic); }
export async function listLic() {
  const st = await store("tdp-lic"); const { blobs } = await st.list({ prefix: "lic/" });
  const out = [];
  for (const b of blobs) { const v = await st.get(b.key, { type: "json" }); if (v) out.push(v); }
  return out.sort((a, b) => (b.created || 0) - (a.created || 0));
}
const today = () => new Date().toISOString().slice(0, 10);
// Licencija galioja, jei neišjungta, planas egzistuoja ir data nepasibaigė (imtinai).
export function licStatus(lic, settings) {
  if (!lic) return { ok: false, why: "nf" };
  if (lic.disabled) return { ok: false, why: "off" };
  if (lic.until && lic.until < today()) return { ok: false, why: "exp", until: lic.until };
  const plan = settings.plans[lic.plan];
  if (!plan) return { ok: false, why: "plan" };
  const { stripePrice, ...pub } = plan;
  return { ok: true, plan: lic.plan, planInfo: pub, until: lic.until || null, name: lic.name || "" };
}

// Mėnesio skaitikliai
const month = () => new Date().toISOString().slice(0, 7);
export const usageKey = (who) => month() + "/" + createHash("sha256").update(String(who)).digest("hex").slice(0, 16);
export const totalKey = () => month() + "/__total";
export async function usage(key) {
  try { const st = await store("coach-usage"); const v = await st.get(key, { type: "json" }); return { st, n: (v && v.n) || 0 }; }
  catch (e) { console.error("usage", e); return { st: null, n: 0 }; }
}
export async function bump(u, key) { if (u && u.st) { try { await u.st.setJSON(key, { n: u.n + 1 }); } catch (e) { console.error("bump", e); } } }

export function adminOk(req) {
  const pw = process.env.ADMIN_PASSWORD || "";
  const given = req.headers.get("x-admin") || "";
  if (pw.length < 6 || !given) return false;
  const a = Buffer.from(createHash("sha256").update(pw).digest("hex")), b = Buffer.from(createHash("sha256").update(given).digest("hex"));
  return timingSafeEqual(a, b);
}
export const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

// Programėlė telefone (Capacitor) kreipiasi iš https://localhost – leidžiame tik jai
const CORS_OK = /^(https?:\/\/localhost(:\d+)?|capacitor:\/\/localhost)$/;
export function cors(req, res) {
  const o = req.headers.get("origin") || "";
  if (!CORS_OK.test(o)) return res;
  const h = new Headers(res.headers);
  h.set("access-control-allow-origin", o); h.set("vary", "origin");
  h.set("access-control-allow-headers", "content-type"); h.set("access-control-allow-methods", "GET, POST, OPTIONS");
  return new Response(res.body, { status: res.status, headers: h });
}
export const preflight = (req) => cors(req, new Response(null, { status: 204 }));

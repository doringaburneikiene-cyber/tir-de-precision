// Licencijos ir planai: viešas tikrinimas + administravimas (antraštė x-admin = ADMIN_PASSWORD).
import { getSettings, saveSettings, getLic, putLic, listLic, newKey, normKey, licStatus, usage, usageKey, totalKey, adminOk, json } from "../lib/plans.mjs";

const clean = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
const planId = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 20);

export default async (req) => {
  try {
    const path = new URL(req.url).pathname.replace(/^\/api\/lic\/?/, "");
    let body = {};
    if (req.method === "POST") { try { body = await req.json(); } catch { return json(400, { error: "bad_request" }); } }

    // Viešai: programėlės nustatymai ir rakto patikra
    if (path === "config") {
      const s = await getSettings();
      return json(200, { paywall: !!s.paywall, howToBuy: s.howToBuy || "", plans: s.plans });
    }
    if (path === "check" && req.method === "POST") {
      const s = await getSettings();
      const st = licStatus(await getLic(body.key), s);
      return json(st.ok ? 200 : 404, st.ok ? { ok: true, plan: st.plan, planInfo: st.planInfo, until: st.until, name: st.name } : { ok: false, why: st.why, until: st.until || null });
    }

    // Administravimas
    if (!path.startsWith("admin")) return json(404, { error: "nf" });
    if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 6) return json(503, { error: "no_admin_password" });
    if (!adminOk(req)) return json(401, { error: "auth" });

    if (path === "admin/state") {
      const s = await getSettings();
      const lics = await listLic();
      for (const l of lics) l.used = (await usage(usageKey("lic:" + normKey(l.key)))).n;
      const tot = (await usage(totalKey())).n;
      return json(200, { settings: s, licenses: lics, totalUsed: tot });
    }
    if (path === "admin/settings" && req.method === "POST") {
      const cur = await getSettings(); const inP = body.plans && typeof body.plans === "object" ? body.plans : cur.plans;
      const plans = {};
      for (const [k, v] of Object.entries(inP)) {
        const id = planId(k); if (!id || !v) continue;
        plans[id] = { name: clean(v.name, 40) || id, price: clean(v.price, 40), coach: Math.max(0, Math.floor(Number(v.coach) || 0)), players: Math.min(50, Math.max(1, Math.floor(Number(v.players) || 4))) };
      }
      if (!Object.keys(plans).length) return json(400, { error: "no_plans" });
      const s = { paywall: !!body.paywall, freeCoach: Math.max(0, Math.floor(Number(body.freeCoach) || 0)), total: Math.max(0, Math.floor(Number(body.total) || 0)), howToBuy: clean(body.howToBuy, 600), plans };
      await saveSettings(s);
      return json(200, { ok: true, settings: s });
    }
    if (path === "admin/lic" && req.method === "POST") {
      const s = await getSettings();
      if (body.key) { // keisti esamą
        const l = await getLic(body.key); if (!l) return json(404, { error: "nf" });
        if (body.plan != null) { if (!s.plans[body.plan]) return json(400, { error: "plan" }); l.plan = body.plan; }
        if (body.until != null) { if (body.until && !okDate(body.until)) return json(400, { error: "date" }); l.until = body.until || null; }
        if (body.disabled != null) l.disabled = !!body.disabled;
        if (body.name != null) l.name = clean(body.name, 80);
        if (body.note != null) l.note = clean(body.note, 300);
        l.updated = Date.now(); await putLic(l); return json(200, { ok: true, license: l });
      }
      if (!s.plans[body.plan]) return json(400, { error: "plan" });
      if (body.until && !okDate(body.until)) return json(400, { error: "date" });
      const l = { key: newKey(), plan: body.plan, until: body.until || null, name: clean(body.name, 80), note: clean(body.note, 300), disabled: false, created: Date.now() };
      await putLic(l); return json(200, { ok: true, license: l });
    }
    return json(404, { error: "nf" });
  } catch (e) {
    console.error("lic crash", e);
    return json(500, { error: "crash", detail: String((e && e.message) || e).slice(0, 200) });
  }
};

export const config = { path: "/api/lic/*" };

// Licencijos ir planai: viešas tikrinimas + administravimas (antraštė x-admin = ADMIN_PASSWORD).
import { cors, preflight, getSettings, saveSettings, getLic, putLic, listLic, newKey, normKey, licStatus, usage, usageKey, totalKey, adminOk, json, kvGet, kvSet, emailHash } from "../lib/plans.mjs";
import { stripe, stripeReady, verifyWebhook, periodEnd, mailReady, sendMail } from "../lib/stripe.mjs";
import { randomInt } from "node:crypto";

const clean = (v, n) => String(v == null ? "" : v).trim().slice(0, n);
const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ""));
const planId = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 20);

export default async (req) => {
  if (req.method === "OPTIONS") return preflight(req);
  return cors(req, await handleLic(req));
};
async function handleLic(req) {
  try {
    const path = new URL(req.url).pathname.replace(/^\/api\/lic\/?/, "");
    if (path === "webhook" && req.method === "POST") return await webhook(req); // turinys skaitomas kaip tekstas parašui tikrinti
    let body = {};
    if (req.method === "POST") { try { body = await req.json(); } catch { return json(400, { error: "bad_request" }); } }

    // Viešai: programėlės nustatymai ir rakto patikra
    if (path === "config") {
      const s = await getSettings();
      const plans = {}; for (const [k, v] of Object.entries(s.plans)) plans[k] = { name: v.name, price: v.price, coach: v.coach, players: v.players, buy: !!(v.stripePrice && stripeReady()) };
      return json(200, { paywall: !!s.paywall, howToBuy: s.howToBuy || "", plans, restore: mailReady() });
    }
    if (path === "check" && req.method === "POST") {
      const s = await getSettings();
      const st = licStatus(await getLic(body.key), s);
      return json(st.ok ? 200 : 404, st.ok ? { ok: true, plan: st.plan, planInfo: st.planInfo, until: st.until, name: st.name } : { ok: false, why: st.why, until: st.until || null });
    }

    // ---- Debesis: Pro teisė prisijungusiam naudotojui (entitlements lentelę pildo tik serveris) ----
    if (path === "cloud" && req.method === "POST") return await cloudGrant(body);

    // ---- Automatinis pirkimas (Stripe) ----
    if (path === "buy" && req.method === "POST") {
      const s = await getSettings(); const plan = s.plans[body.plan];
      if (!plan || !plan.stripePrice || !stripeReady()) return json(400, { error: "not_buyable" });
      const origin = new URL(req.url).origin;
      const params = {
        mode: "subscription",
        line_items: { 0: { price: plan.stripePrice, quantity: 1 } },
        success_url: origin + "/?paid={CHECKOUT_SESSION_ID}",
        cancel_url: origin + "/?paycancel=1",
        client_reference_id: String(body.dev || "").replace(/[^a-z0-9]/gi, "").slice(0, 60) || undefined,
        metadata: { plan: body.plan },
        subscription_data: { metadata: { plan: body.plan } },
        locale: { lt: "lt", en: "en", fr: "fr", it: "it", es: "es", de: "de" }[body.lang] || "auto",
      };
      if (process.env.STRIPE_MANAGED !== "0") params.managed_payments = { enabled: true };
      const ses = await stripe("POST", "checkout/sessions", params);
      return json(200, { url: ses.url });
    }
    if (path === "activate" && req.method === "POST") {
      const sid = String(body.session || "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 200);
      if (!sid.startsWith("cs_")) return json(400, { error: "bad_session" });
      const known = await kvGet("sess/" + sid);
      let lic = known ? await getLic(known.key) : null;
      if (!lic) {
        const ses = await stripe("GET", "checkout/sessions/" + sid, { expand: { 0: "subscription" } });
        if (ses.status !== "complete" || !["paid", "no_payment_required"].includes(ses.payment_status)) return json(402, { error: "not_paid" });
        lic = await licFromSession(ses);
      }
      const s = await getSettings(); const st = licStatus(lic, s);
      return json(st.ok ? 200 : 404, st.ok ? { ok: true, key: lic.key, plan: st.plan, planInfo: st.planInfo, until: st.until, name: st.name, stripe: true } : { ok: false, why: st.why });
    }
    if (path === "portal" && req.method === "POST") {
      const lic = await getLic(body.key);
      if (!lic || !lic.cust) return json(404, { error: "nf" });
      const p = await stripe("POST", "billing_portal/sessions", { customer: lic.cust, return_url: new URL(req.url).origin + "/" });
      return json(200, { url: p.url });
    }

    // ---- Pirkimo atkūrimas el. paštu ----
    if (path === "restore" && req.method === "POST") {
      const email = String(body.email || "").trim().toLowerCase().slice(0, 120);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(400, { error: "email" });
      if (!mailReady()) return json(503, { error: "no_mail" });
      const h = emailHash(email); const idx = await kvGet("email/" + h);
      if (idx && idx.keys && idx.keys.length) {
        const prev = await kvGet("otp/" + h);
        if (!prev || Date.now() - (prev.sent || 0) > 60e3) {
          const code = String(randomInt(0, 1e6)).padStart(6, "0");
          await kvSet("otp/" + h, { code, exp: Date.now() + 15 * 60e3, tries: 0, sent: Date.now() });
          const L = { lt: ["Tir de précision – atkūrimo kodas", `Jūsų kodas: ${code}\n\nĮveskite jį programėlėje. Kodas galioja 15 minučių.`], en: ["Tir de précision – recovery code", `Your code: ${code}\n\nEnter it in the app. The code is valid for 15 minutes.`], fr: ["Tir de précision – code de récupération", `Votre code : ${code}\n\nSaisissez-le dans l'application. Il est valable 15 minutes.`], it: ["Tir de précision – codice di recupero", `Il tuo codice: ${code}\n\nInseriscilo nell'app. Il codice è valido 15 minuti.`], es: ["Tir de précision – código de recuperación", `Tu código: ${code}\n\nIntrodúcelo en la app. El código es válido durante 15 minutos.`], de: ["Tir de précision – Wiederherstellungscode", `Dein Code: ${code}\n\nGib ihn in der App ein. Der Code ist 15 Minuten gültig.`] }[body.lang] || null;
          const [subj, txt] = L || ["Tir de précision – code", `Code: ${code}`];
          await sendMail(email, subj, txt);
        }
      }
      return json(200, { ok: true }); // visada tas pats atsakymas – neišduodame, ar el. paštas žinomas
    }
    if (path === "restore-verify" && req.method === "POST") {
      const email = String(body.email || "").trim().toLowerCase(); const h = emailHash(email);
      const o = await kvGet("otp/" + h);
      if (!o || Date.now() > o.exp || o.tries >= 5) return json(400, { error: "code_expired" });
      if (String(body.code || "").trim() !== o.code) { o.tries++; await kvSet("otp/" + h, o); return json(400, { error: "code" }); }
      await kvSet("otp/" + h, { ...o, exp: 0 });
      const idx = await kvGet("email/" + h); const s = await getSettings();
      let best = null;
      for (const k of (idx && idx.keys) || []) { const l = await getLic(k); const st = licStatus(l, s); if (st.ok && (!best || (st.until || "9999") > (best.st.until || "9999"))) best = { l, st }; }
      if (!best) return json(404, { error: "none_active" });
      return json(200, { ok: true, key: best.l.key, plan: best.st.plan, planInfo: best.st.planInfo, until: best.st.until, name: best.st.name, stripe: !!best.l.cust });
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
        plans[id] = { name: clean(v.name, 40) || id, price: clean(v.price, 40), stripePrice: clean(v.stripePrice, 80).replace(/[^A-Za-z0-9_]/g, ""), coach: Math.max(0, Math.floor(Number(v.coach) || 0)), players: Math.min(50, Math.max(1, Math.floor(Number(v.players) || 4))) };
      }
      if (!Object.keys(plans).length) return json(400, { error: "no_plans" });
      const s = { paywall: !!body.paywall, freeCoach: Math.max(0, Math.floor(Number(body.freeCoach) || 0)), total: Math.max(0, Math.floor(Number(body.total) || 0)), devices: Math.min(10, Math.max(1, Math.floor(Number(body.devices) || 2))), howToBuy: clean(body.howToBuy, 600), plans };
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

// Licencija iš apmokėtos Checkout sesijos (idempotentiška)
async function licFromSession(ses) {
  const known = await kvGet("sess/" + ses.id); if (known) { const l = await getLic(known.key); if (l) return l; }
  const sub = typeof ses.subscription === "object" ? ses.subscription : (ses.subscription ? await stripe("GET", "subscriptions/" + ses.subscription) : null);
  if (sub) { const bySub = await kvGet("sub/" + sub.id); if (bySub) { const l = await getLic(bySub.key); if (l) { await kvSet("sess/" + ses.id, { key: l.key }); return l; } } }
  const email = ((ses.customer_details && ses.customer_details.email) || ses.customer_email || "").toLowerCase();
  const plan = (ses.metadata && ses.metadata.plan) || (sub && sub.metadata && sub.metadata.plan) || "pro";
  const lic = { key: newKey(), plan, until: plusGrace(periodEnd(sub)), name: email, email, note: "Stripe", source: "stripe", sub: sub ? sub.id : null, cust: ses.customer || (sub && sub.customer) || null, disabled: false, created: Date.now() };
  await putLic(lic);
  await kvSet("sess/" + ses.id, { key: lic.key });
  if (lic.sub) await kvSet("sub/" + lic.sub, { key: lic.key });
  if (email) { const h = emailHash(email); const idx = (await kvGet("email/" + h)) || { keys: [] }; if (!idx.keys.includes(lic.key)) idx.keys.push(lic.key); await kvSet("email/" + h, idx); }
  return lic;
}
// Kelių dienų atsarga, kad pratęsimo mokėjimas spėtų praeiti
function plusGrace(d, days = 3) { if (!d) return null; const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + days); return x.toISOString().slice(0, 10); }

async function webhook(req) {
  const raw = await req.text();
  if (!verifyWebhook(raw, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET)) return json(400, { error: "signature" });
  let ev; try { ev = JSON.parse(raw); } catch { return json(400, { error: "bad_json" }); }
  const o = ev.data && ev.data.object;
  try {
    if (ev.type === "checkout.session.completed" && o && o.mode === "subscription" && ["paid", "no_payment_required"].includes(o.payment_status)) {
      await licFromSession(o);
    } else if ((ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.deleted" || ev.type === "customer.subscription.created") && o) {
      const m = await kvGet("sub/" + o.id); const lic = m && await getLic(m.key);
      if (lic) {
        const end = periodEnd(o);
        if (ev.type === "customer.subscription.deleted" || ["canceled", "unpaid", "incomplete_expired"].includes(o.status)) lic.until = end || new Date().toISOString().slice(0, 10);
        else if (end) lic.until = plusGrace(end);
        if (o.metadata && o.metadata.plan) lic.plan = o.metadata.plan;
        lic.subStatus = o.status; lic.updated = Date.now(); await putLic(lic);
      }
    }
  } catch (e) { console.error("webhook", e); return json(500, { error: "handler" }); }
  return json(200, { received: true });
}

export const config = { path: "/api/lic/*" };

// ---------- Debesis (Supabase) ----------
const SB_URL = process.env.SUPABASE_URL || "https://qlnblgiyjitjmvfcoqhi.supabase.co";
const plusDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
async function cloudGrant(body) {
  const sk = process.env.SUPABASE_SERVICE_KEY;
  if (!sk) return json(503, { error: "cloud_off" });
  const token = clean(body.token, 4000);
  if (!token) return json(401, { error: "auth" });
  // kas prisijungęs – klausiame paties Supabase (tikrina parašą ir galiojimą)
  const ur = await fetch(SB_URL + "/auth/v1/user", { headers: { apikey: sk, authorization: "Bearer " + token } });
  if (!ur.ok) return json(401, { error: "auth" });
  const user = await ur.json();
  if (!user || !user.id) return json(401, { error: "auth" });
  const s = await getSettings();
  let plan = null, until = null, key = null;
  if (body.key) {
    const st = licStatus(await getLic(body.key), s);
    if (st.ok) { plan = st.plan; until = st.until || null; key = normKey(body.key); }
  }
  if (!plan && !s.paywall) { plan = "beta"; until = plusDays(30); }   // kol testuojama – Pro visiems, atnaujinama kas kartą
  if (!plan) return json(402, { error: "pro" });
  const up = (row) => fetch(SB_URL + "/rest/v1/entitlements?on_conflict=user_id", {
    method: "POST",
    headers: { apikey: sk, "content-type": "application/json", prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify([row]),
  });
  const row = { user_id: user.id, plan, until, license_key: key, updated_at: new Date().toISOString() };
  let r = await up({ ...row, devices: Math.max(1, Number(s.devices) || 2) });
  if (!r.ok && r.status === 400) r = await up(row);   // duomenų bazė dar be stulpelio „devices“
  if (!r.ok) { console.error("entitlements", r.status, await r.text()); return json(502, { error: "db" }); }
  return json(200, { ok: true, plan, until });
}

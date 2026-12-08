// Stripe ir el. pašto (Resend) pagalbinės funkcijos be papildomų bibliotekų.
import { createHmac, timingSafeEqual } from "node:crypto";

const API_VERSION = "2026-04-22.dahlia"; // Managed Payments (Stripe kaip pardavėjas) – nuo šios versijos

function form(obj, prefix, out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out);
    else out.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(v)));
  }
  return out;
}

export function stripeReady() { return !!process.env.STRIPE_SECRET_KEY; }

export async function stripe(method, path, params) {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw Object.assign(new Error("stripe_not_configured"), { code: "stripe_not_configured" });
  let url = "https://api.stripe.com/v1/" + path; let body;
  const qs = params ? form(params).join("&") : "";
  if (method === "GET") { if (qs) url += "?" + qs; } else body = qs;
  const r = await fetch(url, { method, headers: { authorization: "Bearer " + key, "content-type": "application/x-www-form-urlencoded", "stripe-version": API_VERSION }, body });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error((d.error && d.error.message) || ("stripe " + r.status)), { code: "stripe", status: r.status });
  return d;
}

// Webhook parašo tikrinimas (Stripe-Signature: t=…,v1=…)
export function verifyWebhook(raw, header, secret, toleranceSec = 600) {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map(p => p.split("=")).map(([k, ...v]) => [k, v.join("=")]));
  const sigs = header.split(",").filter(p => p.startsWith("v1=")).map(p => p.slice(3));
  const t = Number(parts.t); if (!t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - t) > toleranceSec) return false;
  const exp = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"));
  return sigs.some(s => { const b = Buffer.from(s); return b.length === exp.length && timingSafeEqual(b, exp); });
}

// Prenumeratos laikotarpio pabaiga (naujose API versijose – ant prenumeratos elemento)
export function periodEnd(sub) {
  const it = sub && sub.items && sub.items.data && sub.items.data[0];
  const ts = (it && it.current_period_end) || (sub && sub.current_period_end) || null;
  return ts ? new Date(ts * 1000).toISOString().slice(0, 10) : null;
}

export function mailReady() { return !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM); }
export async function sendMail(to, subject, text) {
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: "Bearer " + process.env.RESEND_API_KEY, "content-type": "application/json" },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: [to], subject, text }),
  });
  if (!r.ok) throw new Error("mail " + r.status + " " + (await r.text()).slice(0, 200));
}

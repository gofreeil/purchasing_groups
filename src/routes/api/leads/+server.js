import { json } from '@sveltejs/kit';
import { env } from '$env/dynamic/private';
import { STRAPI_URL } from '$lib/auth.js';
import { getCampaignList } from '$lib/campaigns.js';
import {
    OFFER_SLUG,
    joinFormFor,
    normalizeMobile,
    validateJoin,
    fitJoinValues,
    joinFieldLabel,
} from '$lib/joinForms.js';

/**
 * קבלת ליד מטופס ההצטרפות (JoinForm.svelte) והעברתו ל-Strapi.
 *
 * עובר דרך שרת האתר ולא ישירות ל-Strapi: כאן מאמתים את הקלט מול הגדרת
 * הטופס (joinForms.js), התוויות שנשמרות נקבעות בשרת ולא בדפדפן, ובוטים
 * נעצרים לפני שהם מגיעים למאגר.
 *
 * אובדן מידע: כל כשל מול Strapi מחזיר שגיאה עם retry=true, והדפדפן שומר
 * את הטופס ב"תיבת יוצא" ושולח שוב לבד (ראה $lib/leadOutbox.js). client_key
 * מבטיח ששליחה חוזרת לא תיצור ליד כפול.
 */

const BOT_UA = /bot|crawl|spider|slurp|headless|python-requests|curl\/|wget|scrapy|httpclient/i;

// תקרה לכתובת IP. זיכרון-תהליך בלבד (כל מופע של הפונקציה סופר לעצמו) -
// רשת ביטחון ראשונה; התקרות המחייבות (לנייד ולשעה) נאכפות ב-Strapi.
const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 8;
/** @type {Map<string, number[]>} */
const hits = new Map();

/** @param {string} ip */
function limited(ip) {
    const now = Date.now();
    const list = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
    if (list.length >= MAX_PER_WINDOW) {
        hits.set(ip, list);
        return true;
    }
    list.push(now);
    hits.set(ip, list);
    if (hits.size > 5000) hits.clear();
    return false;
}

/** @param {number} status @param {string} message @param {boolean} [retry] */
const fail = (status, message, retry = false) => json({ ok: false, message, retry }, { status });

export async function POST({ request, url, locals, fetch, getClientAddress }) {
    // רק מהאתר עצמו: דפדפן שולח Origin בכל POST, ואתר זר לא יכול לזייף אותו
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return fail(403, 'מקור הבקשה לא מורשה');
    const ua = request.headers.get('user-agent') ?? '';
    if (!ua || BOT_UA.test(ua)) return fail(403, 'הבקשה נחסמה');

    /** @type {any} */
    let body;
    try {
        body = await request.json();
    } catch {
        return fail(400, 'בקשה לא תקינה');
    }

    // מלכודת בוטים: שדה נסתר שאדם לא ממלא, וטופס שמולא מהר מדי. עונים
    // "הצלחה" כדי שהבוט לא ילמד מה עצר אותו - שום דבר לא נשמר.
    if (String(body?.website ?? '') !== '' || Number(body?.elapsed) < 2500) {
        // נרשם (בלי תוכן אישי), כדי שליד של אדם אמיתי שנעצר כאן לא ייעלם בלי עקבות
        console.warn(
            '[leads] bot trap:',
            String(body?.website ?? '') !== '' ? 'honeypot-filled' : 'too-fast',
            'elapsed=' + Number(body?.elapsed),
            'slug=' + String(body?.slug ?? '').slice(0, 40),
        );
        return json({ ok: true, ref: '' });
    }

    let ip = 'unknown';
    try {
        ip = getClientAddress();
    } catch {
        /* אין כתובת (בדיקות מקומיות) */
    }
    if (limited(ip)) return fail(429, 'נשלחו יותר מדי טפסים, נסו שוב בעוד כמה דקות');

    const slug = String(body?.slug ?? '');
    const variant = String(body?.variant ?? '');
    const known = slug === OFFER_SLUG || getCampaignList().some((c) => c.slug === slug);
    if (!known) return fail(400, 'עסקה לא מוכרת');
    const clientKey = String(body?.client_key ?? '');
    if (!/^[A-Za-z0-9-]{16,64}$/.test(clientKey)) return fail(400, 'בקשה לא תקינה');
    if (body?.consent !== true) return fail(400, 'נדרש אישור תנאי הפרטיות');

    const form = joinFormFor(slug, variant);
    /** @type {Record<string, unknown>} */
    const rawValues = body?.values && typeof body.values === 'object' ? body.values : {};
    // שדה לא קריטי שלא נראה תקין (מייל שבור, מספר עם פסיקים, טקסט ארוך) לא מפיל
    // את הפנייה: מתאימים אותו או משמיטים אותו, והפנייה נשמרת עם כל השאר
    const { values, notes } = fitJoinValues(form, rawValues);
    const errors = validateJoin(form, values);

    // מה נשלח - בלי תוכן אישי: מפתחות ואורכים בלבד. כך אפשר לשחזר כשל בלי לנחש
    const summary = JSON.stringify({
        slug,
        variant,
        lens: Object.fromEntries(Object.entries(rawValues).map(([k, v]) => [k, String(v ?? '').length])),
        adjusted: notes.length,
    });
    if (notes.length) console.warn('[leads] fields adjusted:', notes.join(', '), summary);

    if (Object.keys(errors).length) {
        console.warn('[leads] rejected by validation:', Object.keys(errors).join(','), summary);
        const missing = Object.keys(errors).map((k) => joinFieldLabel(form, k));
        return json(
            { ok: false, message: `חסר למלא או לתקן: ${missing.join(', ')}`, errors },
            { status: 400 },
        );
    }

    /** @type {Record<string, unknown>} */
    const data = { client_key: clientKey, campaign_slug: slug, variant, consent: true };
    /** @type {{ key: string, label: string, value: string }[]} */
    const answers = [];
    for (const f of form.fields) {
        const raw = values[f.key];
        const value = f.type === 'check' ? (raw === true ? 'כן' : '') : String(raw ?? '').trim();
        if (!value) continue;
        if (f.core === 'phone') data.phone = normalizeMobile(value);
        else if (f.core) data[f.core] = value;
        else answers.push({ key: f.key, label: f.label, value });
    }
    data.answers = answers;

    /** @type {Record<string, string>} */
    const headers = { 'Content-Type': 'application/json' };
    if (env.PG_LEAD_INGEST_KEY) headers['x-ingest-key'] = env.PG_LEAD_INGEST_KEY;
    // משתמש מחובר: הליד נקשר לחשבון שלו (Strapi מאמת את ה-JWT בעצמו)
    if (locals.jwt) headers['Authorization'] = `Bearer ${locals.jwt}`;

    // שני ניסיונות: תקלה רגעית ברשת לא צריכה להגיע למשתמש. אחרי 5xx של המאגר
    // מחכים רגע לפני הניסיון השני, כדי שלא ייפול על אותה תקלה בדיוק.
    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
        try {
            const res = await fetch(`${STRAPI_URL}/api/pg-leads/submit`, {
                method: 'POST',
                headers,
                body: JSON.stringify({ data }),
                signal: AbortSignal.timeout(8000),
            });
            if (res.ok) {
                const out = await res.json();
                return json({ ok: true, ref: String(out?.ref ?? ''), notes });
            }
            const txt = await res.text().catch(() => '');
            let message = '';
            try {
                message = String(JSON.parse(txt)?.error?.message ?? '');
            } catch {
                /* גוף לא JSON */
            }
            // 400/429 = הקלט או התקרה; ניסיון חוזר לא יעזור. נרשם מה נשלח, כדי
            // שאפשר יהיה להבין אחר כך למה המאגר דחה.
            if (res.status === 400 || res.status === 429) {
                console.warn('[leads] strapi rejected:', res.status, message.slice(0, 160), summary);
                return fail(res.status, message || 'הטופס נדחה');
            }
            // JWT שפג לא אמור לחסום ליד - מנסים שוב בלי החשבון
            if (res.status === 401 && headers['Authorization']) delete headers['Authorization'];
            lastError = `${res.status} ${message}`;
            if (res.status >= 500) console.warn('[leads] strapi 5xx, attempt', attempt + 1, lastError.slice(0, 160));
        } catch (err) {
            lastError = err instanceof Error ? err.message : String(err);
        }
    }
    console.error('[leads] submit failed:', lastError, summary);
    return fail(502, 'השרת לא זמין כרגע', true);
}

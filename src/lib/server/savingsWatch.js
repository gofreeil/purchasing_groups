// ═══ שמירה על מונה החיסכון — SMS כשהמספר בגיליון יורד ═══
//
// למה: החיסכון הוא מצטבר, ולכן ירידה בו כמעט תמיד אומרת שמשהו נשבר בגיליון
// "סיכום רכישות קבוצתיות" (תא שרוקן, נוסחה שנמחקה). בדצמבר 2026 עמודת הסלולר
// רוקנה, המונה בדף הבית ירד בכ-25 אלף, ואף אחד לא ידע על זה ימים.
//
// איך: בכל קריאה טרייה של הגיליון משווים את החיסכון השנתי *הגולמי* של כל
// מבצע (בלי ברירות המחדל שבקוד, שמסתירות תא ריק) לערכים האחרונים שנשמרו.
// ירידה באחד מהם = SMS לנמענים שב-SAVINGS_ALERT_TO. אחרי הבדיקה הערכים
// החדשים נשמרים כבסיס, כך שכל ירידה מתריעה פעם אחת ולא בכל צפייה.
//
// איפה נשמר הבסיס: רשומה שמורה ב-pg-campaigns (slug savings-watch), באותה
// שיטה של siteContentStore — Vercel הוא serverless וזיכרון התהליך לא שורד.
//
// הגדרות (env, לא בגיט):
//   SAVINGS_ALERT_TO — רשימה מופרדת בפסיקים של טלפונים ו/או אימיילים של
//                      משתמשים (לאימייל נשלח לנייד שבפרופיל שלו).
//   STRAPI_TOKEN     — טוקן שרת; בלעדיו אין שמירת בסיס ואין SMS.
// כל כשל נבלע ונרשם בלוג: הבדיקה לעולם לא מפילה את דף הבית.

import { env } from '$env/dynamic/private';

const STRAPI_URL = (env.STRAPI_URL || 'https://api.gofreeil.com').replace(/\/$/, '');
const REQUEST_TIMEOUT_MS = 4000;
const SLUG = 'savings-watch';
// בדיקה אחת לכל מופע ב-5 דקות, כמו ה-TTL של הגיליון: בין לבין הנתונים זהים.
const CHECK_EVERY_MS = 300_000;

const NAMES = /** @type {Record<string, string>} */ ({
    cellular: 'סלולר',
    fuel: 'דלק (סכ"ה)',
    diesel: 'סולר',
    carInsurance: 'ביטוח רכב',
});

let lastCheckAt = 0;

/** @param {string} path @param {RequestInit} [init] */
function api(path, init = {}) {
    /** @type {Record<string, string>} */
    const headers = { 'Content-Type': 'application/json' };
    if (env.STRAPI_TOKEN) headers.Authorization = `Bearer ${env.STRAPI_TOKEN}`;
    return fetch(`${STRAPI_URL}${path}`, { ...init, headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

/** @returns {Promise<{ documentId: string | null, values: Record<string, number> | null }>} */
async function loadBaseline() {
    const res = await api(`/api/pg-campaigns?filters[slug][$eq]=${SLUG}`);
    if (!res.ok) throw new Error(`baseline read ${res.status}`);
    const row = (await res.json())?.data?.[0];
    const values = row?.benefits?.values;
    return { documentId: row?.documentId ?? null, values: values && typeof values === 'object' ? values : null };
}

/** @param {string | null} documentId @param {Record<string, number>} values */
async function saveBaseline(documentId, values) {
    const data = {
        slug: SLUG,
        title: 'בסיס מונה החיסכון (התראת ירידה)',
        status: 'inactive',
        edited_fields: [],
        benefits: { values, at: new Date().toISOString() },
    };
    const res = await api(documentId ? `/api/pg-campaigns/${documentId}` : '/api/pg-campaigns', {
        method: documentId ? 'PUT' : 'POST',
        body: JSON.stringify({ data }),
    });
    if (!res.ok) throw new Error(`baseline save ${res.status}: ${(await res.text().catch(() => '')).slice(0, 150)}`);
}

/** טלפונים מ-SAVINGS_ALERT_TO; אימייל → הנייד שבפרופיל המשתמש. */
async function resolvePhones() {
    const entries = (env.SAVINGS_ALERT_TO || '').split(',').map((s) => s.trim()).filter(Boolean);
    /** @type {string[]} */
    const phones = [];
    for (const e of entries) {
        if (!e.includes('@')) { phones.push(e); continue; }
        try {
            const res = await api(`/api/users?filters[email][$eqi]=${encodeURIComponent(e)}`);
            const users = res.ok ? await res.json() : [];
            const phone = Array.isArray(users) ? users[0]?.phone : null;
            if (phone) phones.push(phone);
            else console.warn(`savingsWatch: no phone in profile for recipient #${entries.indexOf(e) + 1}`);
        } catch (err) {
            console.warn('savingsWatch: recipient lookup failed', err instanceof Error ? err.message : err);
        }
    }
    return phones;
}

/** @param {string} message */
async function sendAlert(message) {
    const phones = await resolvePhones();
    if (!phones.length) {
        console.error('savingsWatch: drop detected but SAVINGS_ALERT_TO has no usable recipient —', message);
        return;
    }
    const res = await api('/api/admin/sms/send', {
        method: 'POST',
        body: JSON.stringify({ message, recipients: phones.map((phone) => ({ phone })) }),
    });
    const body = await res.json().catch(() => null);
    const failed = Array.isArray(body?.results) ? body.results.filter((/** @type {any} */ r) => !r.ok).length : null;
    if (!res.ok || failed) {
        console.error('savingsWatch: SMS send failed', res.status, `recipients=${phones.length}`, `failed=${failed ?? 'all'}`);
    } else {
        console.info(`savingsWatch: SMS sent to ${phones.length} recipient(s)`);
    }
}

/**
 * משווה את החיסכון השנתי הגולמי מהגיליון לבסיס השמור ושולח SMS על ירידה.
 * @param {Record<string, number>} raw חיסכון שנתי לפי מבצע, כפי שבגיליון (0 = תא ריק)
 */
export async function watchSavings(raw) {
    if (Date.now() - lastCheckAt < CHECK_EVERY_MS) return;
    lastCheckAt = Date.now();
    // בלי טוקן אין איפה לשמור בסיס - פיתוח מקומי
    if (!env.STRAPI_TOKEN) return;
    // שורות ריקות לגמרי = הגיליון לא נקרא, לא "הכל ירד לאפס"
    if (!Object.values(raw).some((v) => v > 0)) return;
    try {
        const { documentId, values: prev } = await loadBaseline();
        /** @type {string[]} */
        const drops = [];
        if (prev) {
            for (const [key, now] of Object.entries(raw)) {
                const before = Number(prev[key]) || 0;
                if (now < before) {
                    drops.push(`${NAMES[key] ?? key}: ${before.toLocaleString('he-IL')} → ${now.toLocaleString('he-IL')}`);
                }
            }
        }
        const changed = !prev || Object.entries(raw).some(([k, v]) => (Number(prev[k]) || 0) !== v);
        if (changed) await saveBaseline(documentId, raw);
        if (drops.length) {
            const sum = (/** @type {Record<string, number>} */ o) => Object.values(o).reduce((s, v) => s + (Number(v) || 0), 0);
            const delta = sum(prev ?? {}) - sum(raw);
            await sendAlert(
                `⚠️ רכישות קבוצתיות: החיסכון השנתי בגיליון ירד${delta > 0 ? ` ב-${delta.toLocaleString('he-IL')} ש"ח` : ''}.\n` +
                `${drops.join('\n')}\n` +
                `כנראה תא שרוקן בגיליון "סיכום רכישות קבוצתיות":\n` +
                `https://docs.google.com/spreadsheets/d/1YGcal1HFy-q4hLJfBF5uml1CMUO4KqZRYnnp6ZneIH0/edit`,
            );
        }
    } catch (err) {
        console.error('savingsWatch: check failed', err instanceof Error ? err.message : err);
    }
}

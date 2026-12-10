// ═══ שמירה על מונה החיסכון — SMS כשהמספר בגיליון יורד ═══
//
// למה: החיסכון הוא מצטבר, ולכן ירידה בו כמעט תמיד אומרת שמשהו נשבר בגיליון
// "סיכום רכישות קבוצתיות" (תא שרוקן, נוסחה שנמחקה). בדצמבר 2026 עמודת הסלולר
// רוקנה, המונה בדף הבית ירד בכ-25 אלף, ואף אחד לא ידע על זה ימים.
//
// איך: בכל קריאה טרייה של הגיליון משווים את החיסכון השנתי *הגולמי* של כל
// מבצע (בלי ברירות המחדל שבקוד, שמסתירות תא ריק) לערכים האחרונים שנשמרו.
// ירידה באחד מהם = הודעה + SMS לסופר-אדמין ולאדמין רכישות קבוצתיות. אחרי הבדיקה הערכים
// החדשים נשמרים כבסיס, כך שכל ירידה מתריעה פעם אחת ולא בכל צפייה.
//
// איפה נשמר הבסיס: רשומה שמורה ב-pg-campaigns (slug savings-watch), באותה
// שיטה של siteContentStore — Vercel הוא serverless וזיכרון התהליך לא שורד.
//
// הגדרות (env, לא בגיט):
//   STRAPI_TOKEN     — טוקן שרת; בלעדיו אין שמירת בסיס ואין התראה.
//   SAVINGS_ALERT_TO — אופציונלי: אימיילים (בפסיקים) במקום נמעני ברירת המחדל.
// ה-SMS יוצא לנייד שבפרופיל של כל נמען (אותם משתמשים ביוצאים לחירות).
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

/**
 * מזהי Strapi של הנמענים. ברירת מחדל: הסופר-אדמין ואדמין רכישות קבוצתיות
 * (המשתמשים משותפים לכל אתרי הרשת). SAVINGS_ALERT_TO (אימיילים) מחליף אותם.
 * @returns {Promise<number[]>}
 */
async function resolveReceivers() {
    const emails = (env.SAVINGS_ALERT_TO || '').split(',').map((s) => s.trim()).filter((s) => s.includes('@'));
    const query = emails.length
        ? emails.map((e, i) => `filters[email][$in][${i}]=${encodeURIComponent(e.toLowerCase())}`).join('&')
        : 'filters[app_role][$in][0]=super_admin&filters[app_role][$in][1]=purchasing_admin';
    const res = await api(`/api/users?${query}&pagination[limit]=50`);
    if (!res.ok) throw new Error(`receivers lookup ${res.status}`);
    const users = await res.json();
    return Array.isArray(users) ? users.map((u) => u?.id).filter(Boolean) : [];
}

/**
 * הודעה לתיבת הניהול של כל נמען. ה-lifecycle של messages בבאקאנד שולח
 * ממנה SMS לנייד שבפרופיל (adminSms.ts) - אותו מסלול של התראות הפרסום.
 * השורה הראשונה היא גוף ה-SMS, והקישור האחרון בטקסט הוא הקישור שבו.
 * @param {string} content
 */
async function sendAlert(content) {
    const receivers = await resolveReceivers();
    if (!receivers.length) {
        console.error('savingsWatch: drop detected but no receiver resolved —', content.split('\n')[0]);
        return;
    }
    const results = await Promise.all(receivers.map((receiver) =>
        api('/api/messages', { method: 'POST', body: JSON.stringify({ data: { receiver, content, read: false } }) }),
    ));
    const failed = results.filter((r) => !r.ok).map((r) => r.status);
    if (failed.length) console.error('savingsWatch: alert rejected', failed, `of ${receivers.length}`);
    else console.info(`savingsWatch: alert sent to ${receivers.length} admin(s)`);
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
                `⚠️ רכישות קבוצתיות: החיסכון השנתי בגיליון ירד${delta > 0 ? ` ב-${delta.toLocaleString('he-IL')} ש"ח` : ''} (${drops.join(', ')}) - כנראה תא שרוקן בגיליון\n` +
                `גיליון "סיכום רכישות קבוצתיות": https://docs.google.com/spreadsheets/d/1YGcal1HFy-q4hLJfBF5uml1CMUO4KqZRYnnp6ZneIH0/edit`,
            );
        }
    } catch (err) {
        console.error('savingsWatch: check failed', err instanceof Error ? err.message : err);
    }
}

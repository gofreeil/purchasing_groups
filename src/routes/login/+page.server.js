import { fail, redirect } from '@sveltejs/kit';
import { AUTH_COOKIE, STRAPI_URL, authCookieOptions } from '$lib/auth.js';
import { displayName } from '$lib/displayName.js';
import { fitEmail } from '$lib/fieldLimits.js';

// מספר הוואטסאפ של אדמין הרשת (כפתור "נתקלת בבעיה?"): מקור אחד באתר הקהילה, עם גיבוי קבוע
/** @type {{ at: number, wa: string } | null} */
let supportWaCache = null;
async function fetchSupportWa() {
	if (supportWaCache && Date.now() - supportWaCache.at < 5 * 60_000) return supportWaCache.wa;
	let wa = '972508750632';
	try {
		const r = await fetch('https://community.gofreeil.com/api/support-wa', { signal: AbortSignal.timeout(1500) });
		const j = await r.json();
		if (j?.wa && /^\d{11,13}$/.test(j.wa)) wa = j.wa;
	} catch { /* נשאר הגיבוי */ }
	supportWaCache = { at: Date.now(), wa };
	return wa;
}

/**
 * זיהוי מראש דרך העוגייה המשותפת gofreeil-auth (.gofreeil.com): hooks.server.js
 * כבר אימת אותה מול Strapi ומילא את locals.user, ולכן מי שכבר מחובר באתר אחר
 * של יוצאים לחירות רואה "המשך כ-<שם>" בלחיצה אחת. עוגייה מתה או חסרה → null,
 * וכפתור ה-SSO מוצג כאפשרות משנית בלבד (לא כהבטחה שתיכשל).
 */
export async function load({ locals }) {
    /** @type {string | null} */
    let ssoName = null;
    try {
        const u = locals.user;
        if (u?.email || u?.username) ssoName = displayName(u, 'חבר הקהילה');
    } catch {
        /* מציגים את הדף הרגיל */
    }
    return { ssoName, supportWa: await fetchSupportWa() };
}

/**
 * מבנה אחיד לכל כשלי ההתחברות - כך הדף יכול לקרוא identifier/badCredentials בלי ענפים.
 * @param {number} status @param {string} error @param {string} [identifier] @param {boolean} [badCredentials]
 */
const failLogin = (status, error, identifier = '', badCredentials = false) =>
    fail(status, { error, identifier, badCredentials });

/**
 * מה שהוקלד בשדה "אימייל או שם משתמש". מייל שהודבק עם שם/סוגריים/נקודה
 * ("דנה <dana@gmail.com>") נחלץ; שם משתמש נשאר כמו שהוא (בלי רווחים בקצוות).
 * @param {FormDataEntryValue | null} raw
 */
function cleanIdentifier(raw) {
    const text = String(raw ?? '')
        .replace(/[‎‏‪-‮⁦-⁩﻿]/g, '')
        .trim();
    return text.includes('@') ? fitEmail(text) || text : text;
}

/**
 * בקשת ההתחברות ל-Strapi. תקלה רגעית (5xx או ניתוק מהיר) מקבלת ניסיון נוסף
 * אחד — לא עושים זאת על תקרת זמן, שלא להכפיל את ההמתנה. הכל בתוך אותה
 * תקרה כללית, ושום דבר מהסיסמה לא נרשם ליומן.
 * @param {typeof fetch} f @param {string} identifier @param {string} password
 */
async function strapiLogin(f, identifier, password) {
    /** @param {number} attempt */
    const once = (attempt) =>
        f(`${STRAPI_URL}/api/auth/local`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier, password }),
            signal: AbortSignal.timeout(attempt === 0 ? 7000 : 5000),
        });
    try {
        const res = await once(0);
        if (res.status < 500) return res;
        console.warn('login: strapi', res.status, '- retrying once');
    } catch (e) {
        if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) throw e;
        console.warn('login: strapi unreachable - retrying once:', e instanceof Error ? e.message : e);
    }
    await new Promise((r) => setTimeout(r, 1200));
    return once(1);
}

export const actions = {
    local: async ({ request, url, cookies, fetch }) => {
        const form = await request.formData();
        const identifier = cleanIdentifier(form.get('identifier'));
        const password = String(form.get('password') || '');
        const returnTo = String(form.get('returnTo') || '/');
        if (!identifier && !password) return failLogin(400, 'חסר למלא: אימייל או שם משתמש, וסיסמה.');
        if (!identifier) return failLogin(400, 'חסר למלא: אימייל או שם משתמש.');
        if (!password) return failLogin(400, 'חסר למלא: סיסמה.', identifier);

        /** @type {Response} */
        let res;
        try {
            res = await strapiLogin(fetch, identifier, password);
        } catch (e) {
            // בלי הזהות ובלי הסיסמה ביומן — רק מה שנכשל
            console.warn('login failed: strapi did not answer:', e instanceof Error ? e.name : e);
            return failLogin(
                503,
                'שרת ההתחברות לא ענה (בעיית תקשורת זמנית). מה שהקלדתם נשמר — נסו שוב בעוד רגע, או היכנסו עם Google / Facebook למעלה.',
                identifier,
            );
        }
        if (!res.ok) {
            const json = await res.json().catch(() => ({}));
            const raw = String(json?.error?.message || '');
            // "Invalid identifier or password" גם כשהחשבון נוצר דרך Google/Facebook (אין לו
            // סיסמה) - לכן ההודעה מציעה את שתי הדרכים: כפתורי הספקים, או שחזור סיסמה.
            if (res.status < 500 && (!raw || /invalid identifier or password/i.test(raw))) {
                return failLogin(401, 'האימייל או הסיסמה לא תואמים.', identifier, true);
            }
            if (/not confirmed/i.test(raw)) {
                return failLogin(
                    401,
                    'כתובת האימייל עדיין לא אושרה. חפש במייל את הקישור לאישור, או בחר סיסמה חדשה כדי להמשיך.',
                    identifier,
                    true,
                );
            }
            if (/blocked/i.test(raw)) {
                return failLogin(403, 'החשבון הזה נחסם על ידי מנהל האתר.', identifier);
            }
            if (res.status === 429 || /too many/i.test(raw)) {
                return failLogin(429, 'יותר מדי ניסיונות התחברות. המתינו כמה דקות ונסו שוב.', identifier);
            }
            // מה שחזר מהשרת ולא הצלחנו לסווג — נרשם (בלי פרטי המשתמש); אל המשתמש
            // מגיעה הודעה בעברית ולא טקסט גולמי באנגלית
            console.warn('login failed:', res.status, raw.slice(0, 120));
            if (res.status >= 500) {
                return failLogin(
                    503,
                    'שרת ההתחברות לא זמין כרגע. מה שהקלדתם נשמר — נסו שוב בעוד רגע, או היכנסו עם Google / Facebook למעלה.',
                    identifier,
                );
            }
            return failLogin(
                res.status,
                /[֐-׿]/.test(raw)
                    ? raw
                    : `ההתחברות נכשלה (קוד ${res.status}). נסו שוב, או היכנסו עם Google / Facebook למעלה.`,
                identifier,
            );
        }
        const data = await res.json().catch(() => null);
        if (!data?.jwt) {
            console.warn('login failed: strapi answered 200 without jwt');
            return failLogin(502, 'ההתחברות לא הושלמה — השרת לא החזיר אישור כניסה. נסו שוב בעוד רגע.', identifier);
        }

        cookies.set(AUTH_COOKIE, data.jwt, authCookieOptions(url));
        // התחברות מפורשת בסיסמה מדף ההתחברות → מסך "ברוכים השבים"
        // (אותו דפוס כמו withWelcome בדף ההתחברות של שאר אתרי הרשת)
        const sep = returnTo.includes('?') ? '&' : '?';
        throw redirect(303, `${returnTo}${sep}welcome=back`);
    },
};

// פרטי הזדהות משותפים לכל הסאב-דומיינים של gofreeil.com.
// העוגיה מוגדרת על `.gofreeil.com` כך שכל אתר תחת הדומיין מקבל אותה אוטומטית.
// בפיתוח (localhost) לא ניתן להגדיר Domain חוצה — נשמטת ההגדרה, ועוגיה תוקפת רק ל-localhost.

import { env } from '$env/dynamic/private';
import { viewingAsUser, viewingAsAdmin } from '$lib/server/viewAs.js';

export const AUTH_COOKIE = 'gofreeil-auth';
export const STRAPI_URL = (env.STRAPI_URL || 'https://api.gofreeil.com').replace(/\/$/, '');

// תקרת זמן לקריאות האימות. הן רצות ב-hooks.server.js על כל בקשה, כך
// שתקיעה של Strapi בלעדיהן מפילה את כל האתר ולא רק את מסך ההתחברות.
const REQUEST_TIMEOUT_MS = 3000;

/** אפשרויות העוגיה כפי ש-SvelteKit מצפה להן ב-cookies.set/delete. */
/** @typedef {Parameters<import('@sveltejs/kit').Cookies['set']>[2]} CookieOptions */

/**
 * @param {URL | null | undefined} url
 * @returns {CookieOptions}
 */
export function authCookieOptions(url) {
    const isLocalhost = !!url && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
    /** @type {CookieOptions} */
    const opts = {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 365, // שנה, כמו תוקף ה-JWT
    };
    if (isLocalhost) {
        opts.secure = false;
    } else {
        opts.secure = true;
        opts.domain = '.gofreeil.com';
    }
    return opts;
}

/**
 * @param {string} provider
 * @param {string} accessToken
 * @param {{ fetch?: typeof fetch }} [opts]
 */
export async function exchangeOAuthToken(provider, accessToken, { fetch: f = fetch } = {}) {
    const res = await f(
        `${STRAPI_URL}/api/auth/${provider}/callback?access_token=${encodeURIComponent(accessToken)}`,
        { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) },
    );
    if (!res.ok) {
        const txt = await res.text().catch(() => '');
        throw new Error(`${provider} exchange failed: ${res.status} ${txt.slice(0, 200)}`);
    }
    return res.json();
}
// alias לתאימות
/**
 * @param {string} token
 * @param {{ fetch?: typeof fetch }} [opts]
 */
export const exchangeGoogleToken = (token, opts) => exchangeOAuthToken('google', token, opts);

/**
 * @param {string | null | undefined} jwt
 * @param {{ fetch?: typeof fetch }} [opts]
 */
export async function fetchCurrentUser(jwt, { fetch: f = fetch } = {}) {
    if (!jwt) return null;
    try {
        const res = await f(`${STRAPI_URL}/api/users/me?populate=role`, {
            headers: { Authorization: `Bearer ${jwt}` },
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!res.ok) return null;
        // חובה await ולא return ישיר: בלעדיו הדחייה של json() בורחת מה-catch,
        // כי ה-try כבר הסתיים. הפונקציה הייתה מחזירה promise דחוי, וה-await
        // ב-hooks.server.js היה זורק — 500 בכל דף, לכל משתמש מחובר.
        return await res.json();
    } catch {
        return null;
    }
}

/** @param {{ app_role?: string } | null | undefined} user */
export function isSuperAdmin(user) {
    if (viewingAsUser()) return false; // מנהל/ת במצב "תצוגת משתמש רגיל"
    return !!user && user.app_role === 'super_admin' && !viewingAsAdmin();
}

/**
 * אדמין: סופר-אדמין או אדמין שמונה. מסך אישור הפרסומות פתוח לשניהם -
 * גם אדמין שמונה צריך לאשר, להשהות ולנהל פרסומות שכבר באתר.
 * @param {{ app_role?: string } | null | undefined} user
 */
export function isAdmin(user) {
    if (viewingAsUser()) return false; // מנהל/ת במצב "תצוגת משתמש רגיל"
    return (
        !!user &&
        (user.app_role === 'super_admin' ||
            user.app_role === 'purchasing_admin' ||
            user.app_role === 'neighborhood_admin')
    );
}

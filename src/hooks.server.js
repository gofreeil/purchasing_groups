import { AUTH_COOKIE, STRAPI_URL, authCookieOptions, fetchCurrentUser } from '$lib/auth.js';
import { signedOutSince } from '$lib/server/signedOut.js';
import { OWN_COOKIE, MARK_COOKIE, rememberSession, forgetSession } from '$lib/server/ownSession.js';
import { json } from '@sveltejs/kit';
import {
    LEGACY_VIEW_COOKIES,
    VIEW_AS_COOKIE,
    VIEW_AS_NAMES,
    VIEW_AS_ON_COOKIE,
    parseViewAs,
    setViewAs,
} from '$lib/server/viewAs.js';
import { dropMemberToken, mayViewAs, memberToken } from '$lib/server/viewAsAuth.js';

/**
 * נתיב תמונות הפרסומות ציבורי לחלוטין ולא תלוי-משתמש, ולכן עוקף את שרשרת
 * הזיהוי: כל בקשה רגילה כאן הייתה נוגעת בעוגיית ההתחברות ומזהה את המשתמש
 * מול Strapi, ותשובה שנוגעת בעוגיות (Set-Cookie) לעולם לא נשמרת בקאש של
 * Vercel - ה-CDN היה מחזיר MISS על כל בקשת תמונה, והבייטים היו יוצאים
 * מהשרת מחדש בכל צפייה. בלי העקיפה הזו כמעט כל התועלת שבהגשת התמונות
 * מנתיב נפרד הולכת לאיבוד (נמדד באתר "קהילה בשכונה").
 */
const PUBLIC_IMAGE_PATH = /^\/api\/ad-image\/[^/]+\/[^/]+$/;

/**
 * נתיבי סריקה של בוטים (וורדפרס/PHP/קבצי סודות) + קבצים שדפדפנים ואנדרואיד מבקשים מעצמם
 * ואין לנו (favicon.ico, apple-touch-icon, assetlinks.json). בלי הקיצור כל בקשה כזו מרנדרת את
 * דף ה-404 המלא, כולל טעינת ה-layout — ונמדדו כאן כמה בקשות כאלה בכל שעה. עונים בשורה אחת,
 * ו-s-maxage נותן ל-CDN של Vercel לזכור את התשובה כך שחזרה על אותו נתיב לא מגיעה לפונקציה.
 * אם יוסף קובץ אמיתי ל-static/ הוא יוגש ישירות מה-CDN, לפני שהקוד הזה בכלל רץ.
 */
const JUNK_PATH =
    /\.(?:php\d*|aspx?|jsp|cgi)$|^\/(?:wp-[^/]*|wordpress|phpmyadmin|cgi-bin|\.env[^/]*|\.git|\.aws|\.ssh)(?:\/|$)/i;
const ABSENT_FILES = new Set([
    '/favicon.ico',
    '/apple-touch-icon.png',
    '/apple-touch-icon-precomposed.png',
    '/.well-known/assetlinks.json'
]);

export async function handle({ event, resolve }) {
    if (
        event.request.method === 'GET' &&
        (JUNK_PATH.test(event.url.pathname) || ABSENT_FILES.has(event.url.pathname))
    ) {
        return new Response('Not found', {
            status: 404,
            headers: {
                'content-type': 'text/plain; charset=utf-8',
                'cache-control': 'public, s-maxage=86400'
            }
        });
    }

    if (PUBLIC_IMAGE_PATH.test(event.url.pathname)) {
        event.locals.user = null;
        event.locals.jwt = null;
        return resolve(event);
    }

    const isPage =
        event.request.method === 'GET' &&
        (event.request.headers.get('accept') ?? '').includes('text/html');
    // בזמן "צפה כ…" לא נוגעים בעוגיות ההתחברות (גם לא ב-gofreeil-auth המשותפת): רק מזהים
    const viewing = !!event.cookies.get(VIEW_AS_COOKIE);
    // העוגייה המשותפת נמחקה בלי שמישהו לחץ "התנתקות" → משחזרים מהעוגייה של האתר
    const own = event.cookies.get(OWN_COOKIE);
    let restored = '';
    if (own && !event.cookies.get(AUTH_COOKIE)) {
        if (signedOutSince(event.cookies, event.cookies.get(MARK_COOKIE))) forgetSession(event.cookies);
        else if (viewing) restored = own;
        else if (isPage) event.cookies.set(AUTH_COOKIE, own, authCookieOptions(event.url));
    }

    const jwt = event.cookies.get(AUTH_COOKIE) || restored;
    if (jwt) {
        // רשת ביטחון אחרונה: הקוד הזה רץ לפני כל דף באתר, ולכן כל חריגה כאן
        // היא 500 גורף. כשל בזיהוי המשתמש צריך להוריד אותו למצב "לא מחובר",
        // לא להפיל את הדף.
        try {
            event.locals.user = await fetchCurrentUser(jwt, { fetch: event.fetch });
        } catch (err) {
            console.warn('hooks: fetchCurrentUser failed', err instanceof Error ? err.message : err);
            event.locals.user = null;
        }
        event.locals.jwt = jwt;
        if (isPage && event.locals.user && !viewing) rememberSession(event.cookies, jwt, event.url);
    } else {
        event.locals.user = null;
        event.locals.jwt = null;
    }
    return viewAsHandle(event, resolve);
}

/** בקשות שמותרות גם בזמן צפייה: החלפה/חזרה, התחברות והתנתקות (/auth/logout) */
const VIEW_AS_OPEN_PATH = /^\/(?:api\/view-as|auth|login)(?:\/|$)/;
/** נתיבי ההתחברות — כניסה אליהם מבטלת את מצב האורח */
const LOGIN_PATH = /^\/(?:auth|login)(?:\/|$)/;
const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * תשובה לבקשת שינוי בזמן צפייה: הסבר ברור, בפורמט שהמסך ששלח אותה יודע להציג
 * @param {Request} request @param {string} name
 */
function readOnlyResponse(request, name) {
    const message = `👁️ זו צפייה כ${name}, לקריאה בלבד: שום שינוי לא נשמר ושום דבר לא נשלח. כדי לפעול — "חזרה" בפס שבפינת המסך.`;
    // form action של SvelteKit (use:enhance) — failure, כדי שהטופס יציג את ההודעה
    if (request.headers.get('x-sveltekit-action') === 'true') {
        return json({ type: 'failure', status: 403, data: JSON.stringify([{ error: 1, message: 1 }, message]) });
    }
    const accept = request.headers.get('accept') ?? '';
    if (accept.includes('text/html') && !accept.includes('application/json')) {
        const safe = message.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
        return new Response(
            `<!doctype html><meta charset="utf-8"><body dir="rtl" style="font-family:sans-serif;padding:2em"><p>${safe}</p><p><a href="javascript:history.back()">← חזרה</a></p>`,
            { status: 403, headers: { 'content-type': 'text/html; charset=utf-8' } },
        );
    }
    return json({ success: false, ok: false, error: message, message }, { status: 403 });
}

/**
 * "צפה כ…" (lib/server/viewAs.js): מחליפים את הזהות עצמה, ולכן כל דף ו-API רואים גולש מחובר רגיל
 * (החשבון המשותף "גולש לדוגמה") או אורח — בלי קוד מיוחד בדפים. הצפייה לקריאה בלבד: בקשות שינוי
 * נעצרות כאן. העוגייה לבדה לא נותנת כלום: ההרשאה נבדקת בכל בקשה מול הזהות האמיתית, שאומתה הרגע
 * מול Strapi (viewAsAuth.js). בלי הרשאה — שתי העוגיות נמחקות ורואים את התצוגה האמיתית.
 * הסשן של "גולש מחובר" נבנה כמו בהתחברות רגילה: fetchCurrentUser עם ה-JWT של החשבון, ו-locals.jwt
 * הוא ה-JWT הזה — רק בבקשות קריאה (memberToken, בזיכרון השרת בלבד). ה-JWT של המנהל/ת לא משמש.
 * @param {import('@sveltejs/kit').RequestEvent} event
 * @param {(event: import('@sveltejs/kit').RequestEvent) => Response | Promise<Response>} resolve
 */
async function viewAsHandle(event, resolve) {
    const { cookies } = event;
    for (const old of LEGACY_VIEW_COOKIES) if (cookies.get(old) !== undefined) cookies.delete(old, { path: '/' });
    const raw = cookies.get(VIEW_AS_COOKIE);
    const mode = parseViewAs(raw);
    if (!mode) {
        // ערך לא מוכר (למשל 'u:<id>' הישן) או עוגייה יתומה — מוחקים את שתיהן
        if (raw !== undefined || cookies.get(VIEW_AS_ON_COOKIE) !== undefined) setViewAs(cookies, null);
        return resolve(event);
    }

    const real = event.locals.user;
    const path = event.url.pathname;
    // fetchCurrentUser לא מבחין בין "לא מחובר" לבין "Strapi לא ענה": יש עוגייה ואין זהות = תקלה רגעית
    const transient = !real && !!event.locals.jwt;
    if ((real ? !mayViewAs(real) : !transient) || (mode === 'guest' && LOGIN_PATH.test(path))) {
        setViewAs(cookies, null);
        return resolve(event);
    }
    event.locals.realUser = real;
    const name = VIEW_AS_NAMES[mode];
    event.locals.viewAs = { mode, name };
    event.locals.user = null;
    event.locals.jwt = null;
    if (!READ_METHODS.has(event.request.method) && !VIEW_AS_OPEN_PATH.test(path)) {
        console.info(`[view-as] read-only: blocked ${event.request.method} ${path}`);
        return readOnlyResponse(event.request, name);
    }
    // אורח — בלי זהות. גם כש-Strapi לא אימת עכשיו את המנהל/ת — בלי זהות בבקשה הזאת (לא מנחשים)
    if (mode === 'guest' || !real) return resolve(event);

    const found = await memberToken();
    if ('missing' in found) {
        // החשבון המשותף לא זמין: הצפייה מסתיימת, ובבקשה הזאת בלי זהות (לא חוזרים לחשבון של המנהל/ת)
        setViewAs(cookies, null);
        return resolve(event);
    }
    let member = null;
    try {
        member = await fetchCurrentUser(found.jwt, { fetch: event.fetch });
    } catch {
        member = null;
    }
    if (!member) {
        dropMemberToken(); // ייתכן שהטוקן נפסל — בבקשה הבאה מנפיקים חדש
        return resolve(event);
    }
    event.locals.user = member;
    // רק לקריאה: בקשות שינוי (גם בנתיבים הפתוחים) לא מקבלות את ה-JWT של החשבון
    if (READ_METHODS.has(event.request.method)) event.locals.jwt = found.jwt;
    return resolve(event);
}

/**
 * רשת ביטחון: בזמן צפייה שום בקשת שינוי לא יוצאת מהשרת ל-Strapi דרך event.fetch (טעינות הדפים),
 * גם אם קוד כלשהו ינסה.
 * @type {import('@sveltejs/kit').HandleFetch}
 */
export async function handleFetch({ event, request, fetch }) {
    if (event.locals.viewAs && !READ_METHODS.has(request.method) && request.url.startsWith(STRAPI_URL)) {
        console.info(`[view-as] read-only: skipped ${request.method} ${new URL(request.url).pathname}`);
        return new Response(JSON.stringify({ error: { status: 403, message: 'צפייה כגולש מחובר או כאורח — לקריאה בלבד' } }), {
            status: 403,
            headers: { 'content-type': 'application/json' },
        });
    }
    return fetch(request);
}

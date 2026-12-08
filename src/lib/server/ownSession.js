// עוגיית התחברות של האתר עצמו (host-only), לצד המשותפת gofreeil-auth. בלעדיה
// כל מחיקה של המשותפת ניתקה את המשתמש כאן.
export const OWN_COOKIE = 'pg-auth';
export const MARK_COOKIE = 'pg-auth-at';

/** @param {import('@sveltejs/kit').Cookies} cookies @param {string} jwt @param {URL} url */
export function rememberSession(cookies, jwt, url) {
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    /** @type {Parameters<import('@sveltejs/kit').Cookies['set']>[2]} */
    const opts = { path: '/', httpOnly: true, sameSite: 'lax', secure: !local, maxAge: 60 * 60 * 24 * 365 };
    cookies.set(OWN_COOKIE, jwt, opts);
    cookies.set(MARK_COOKIE, String(Date.now()), opts);
}

/** @param {import('@sveltejs/kit').Cookies} cookies */
export function forgetSession(cookies) {
    cookies.delete(OWN_COOKIE, { path: '/' });
    cookies.delete(MARK_COOKIE, { path: '/' });
}

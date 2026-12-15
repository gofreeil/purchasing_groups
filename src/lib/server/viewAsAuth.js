// ============================================================
// viewAsAuth.js — מי רשאי/ת "להתחבר כ…" ואת מי, והזהות שנבנית בשם האדם הנבחר (ראו viewAs.js).
//
// ההרשאה נבדקת בכל בקשה מול הזהות האמיתית, כפי ש-hooks.server.js אימת אותה עכשיו מול Strapi
// (/users/me עם ה-JWT של המנהל/ת). העוגייה לבדה לא נותנת כלום:
//   סופר-אדמין (או בעל האתר) — כל אדם חוץ מעצמו/ה;
//   מנהל/ת (purchasing_admin / neighborhood_admin) — כל אדם שאינו סופר-אדמין ואינו בעל האתר.
// האדם הנבחר נטען לפי מזהה בטוקן השרת (STRAPI_TOKEN) — בלי ה-JWT של המנהל/ת ובלי שלו/ה.
// ============================================================

import { env } from '$env/dynamic/private';
import { STRAPI_URL } from '$lib/auth.js';
import { displayName } from '$lib/displayName.js';

export const OWNER_EMAIL = 'yahavanter@gmail.com';
const ADMIN_ROLES = ['purchasing_admin', 'neighborhood_admin'];

/** @typedef {'super_admin' | 'admin'} ViewAsRole */

/** @param {string | null | undefined} email */
export const isOwner = (email) => String(email ?? '').trim().toLowerCase() === OWNER_EMAIL;

/** @param {string} path @returns {Promise<Response>} */
export function strapiServerGet(path) {
    const token = env.STRAPI_TOKEN || '';
    if (!token) throw new Error('STRAPI_TOKEN missing');
    return fetch(`${STRAPI_URL}${path}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(6000),
    });
}

/**
 * רשומת המשתמש לפי מזהה, באותה צורה ש-/users/me?populate=role מחזיר (הזהות הרגילה של האתר).
 * null = לא נמצא; זורק כש-Strapi לא ענה או כשאין טוקן שרת.
 * @param {string | number} id
 * @returns {Promise<Record<string, any> | null>}
 */
export async function getUserRaw(id) {
    const res = await strapiServerGet(`/api/users/${encodeURIComponent(String(id))}?populate=role`);
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) throw new Error(`strapi /api/users/:id → ${res.status}`);
    const u = await res.json().catch(() => null);
    return u?.id ? u : null;
}

/**
 * התפקיד האמיתי של מי שמחובר/ת, אם הוא מתיר "התחבר כ…"
 * @param {Record<string, any> | null | undefined} real
 * @returns {ViewAsRole | null}
 */
export function viewAsRoleOf(real) {
    if (!real?.id) return null;
    if (isOwner(real.email) || real.app_role === 'super_admin') return 'super_admin';
    return ADMIN_ROLES.includes(real.app_role) ? 'admin' : null;
}

/**
 * האם המחובר/ת (בתפקיד role) רשאי/ת לצפות בשם target
 * @param {ViewAsRole} role @param {Record<string, any>} real @param {Record<string, any>} target
 */
export function mayViewAs(role, real, target) {
    if (!target?.id || String(target.id) === String(real.id)) return false;
    if (role === 'super_admin') return true;
    return target.app_role !== 'super_admin' && !isOwner(target.email);
}

/**
 * האדם שבשמו צופים בבקשה הזאת, אחרי אימות.
 * 'denied' = אין הרשאה / לא נמצא (העוגייה נמחקת); 'unavailable' = Strapi לא ענה (העוגייה נשארת).
 * @param {Record<string, any> | null} real @param {string} id
 * @returns {Promise<{ target: Record<string, any> } | { denied: true } | { unavailable: true }>}
 */
export async function resolveViewAsTarget(real, id) {
    const role = viewAsRoleOf(real);
    if (!role || !real) return { denied: true };
    let target;
    try {
        target = await getUserRaw(id);
    } catch {
        return { unavailable: true };
    }
    return target && !target.blocked && mayViewAs(role, real, target) ? { target } : { denied: true };
}

/** שם להצגה בפס הצפייה ובהודעת "לקריאה בלבד" @param {Record<string, any>} u */
export const viewAsName = (u) => String(u.nickname ?? '').trim() || displayName(u, 'משתמש/ת');

// ============================================================
// viewAs — "צפה כ…" למנהלים: רואים את האתר *בדיוק* כמו גולש מחובר רגיל, או כמו אורח.
//
// אין כאן מסכות ואין קוד מיוחד בדפים. hooks.server.js מחליף את הזהות עצמה
// (event.locals.user ו-event.locals.jwt):
//   'member' — הזהות היא של החשבון המשותף "גולש לדוגמה" (viewas-member@gofreeil.com):
//              חשבון אמיתי בלי תפקידים ובלי תוכן. locals.jwt בבקשות קריאה הוא ה-JWT שלו
//              (viewAsAuth.js, בזיכרון השרת בלבד), כך שגם הפניות והלידים נטענים כמו אצל חבר/ה רגיל/ה.
//   'guest'  — אין זהות בכלל (כמו מבקר שלא התחבר)
// אין צפייה בשם אדם מסוים. הצפייה לקריאה בלבד: כל בקשת שינוי נחסמת ב-hook עם הסבר,
// וכל כתיבה ל-Strapi באותה בקשה נעצרת ב-$lib/strapi.js וב-handleFetch (רשת ביטחון).
// הבחירה: הפס הצף ViewAsUser.svelte → /api/view-as; האימות: viewAsAuth.js.
// החוזה המשותף לכל אתרי הרשת: ~/.claude/patterns/view-as.md
// ============================================================

import { getRequestEvent } from '$app/server';

export const VIEW_AS_COOKIE = 'view_as';
/** עוגייה קריאה בדפדפן (לא httpOnly): צפייה פעילה — 'member' או 'guest' */
export const VIEW_AS_ON_COOKIE = 'view_as_on';
/** עוגיות הגרסאות הקודמות — נמחקות כשנראות */
export const LEGACY_VIEW_COOKIES = ['view_as_user', 'view_as_mm', 'super_view_role', 'role_sim_active'];
export const VIEW_AS_MAX_AGE = 60 * 60 * 12;

/** @typedef {'member' | 'guest'} ViewAsMode */

/** שם המצב לפס הצפייה ולהודעות */
export const VIEW_AS_NAMES = /** @type {const} */ ({ member: 'גולש מחובר', guest: 'אורח' });

/**
 * ערך העוגייה → המצב (null = התצוגה האמיתית / ערך לא מוכר, למשל 'u:<id>' הישן)
 * @param {string | undefined | null} value
 * @returns {ViewAsMode | null}
 */
export function parseViewAs(value) {
    return value === 'member' || value === 'guest' ? value : null;
}

/**
 * קובע/מוחק את שתי העוגיות יחד (null = חזרה לתצוגה האמיתית)
 * @param {import('@sveltejs/kit').Cookies} cookies
 * @param {ViewAsMode | null} mode
 * @param {boolean} [secure]
 */
export function setViewAs(cookies, mode, secure = true) {
    if (!mode) {
        cookies.delete(VIEW_AS_COOKIE, { path: '/' });
        cookies.delete(VIEW_AS_ON_COOKIE, { path: '/' });
        return;
    }
    const base = { path: '/', sameSite: /** @type {const} */ ('lax'), secure, maxAge: VIEW_AS_MAX_AGE };
    cookies.set(VIEW_AS_COOKIE, mode, { ...base, httpOnly: true });
    cookies.set(VIEW_AS_ON_COOKIE, mode, { ...base, httpOnly: false });
}

/** האם הבקשה הנוכחית בצפייה (גולש מחובר או אורח) — לקריאה בלבד */
export function isViewingAs() {
    try {
        return !!getRequestEvent().locals.viewAs;
    } catch {
        return false; // מחוץ לבקשה (cron / build)
    }
}

export class ViewAsReadOnlyError extends Error {
    /** @param {string} method @param {string} path */
    constructor(method, path) {
        super(`[view-as] read-only: ${method} ${path} not sent`);
    }
}

/**
 * רשת הביטחון של לקוח Strapi: בזמן צפייה שום כתיבה לא יוצאת.
 * @param {string | undefined} method @param {string} path
 */
export function assertWritable(method, path) {
    const m = String(method || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD' || !isViewingAs()) return;
    const p = path.split('?')[0];
    console.info(`[view-as] read-only: skipped ${m} ${p}`);
    throw new ViewAsReadOnlyError(m, p);
}

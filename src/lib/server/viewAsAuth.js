// ============================================================
// viewAsAuth.js — מי רשאי/ת "לצפות כ…", והחשבון של "גולש מחובר" (ראו viewAs.js).
//
// ההרשאה נבדקת בכל בקשה מול הזהות האמיתית, כפי ש-hooks.server.js אימת אותה עכשיו מול Strapi
// (/users/me עם ה-JWT של המנהל/ת). העוגייה לבדה לא נותנת כלום: רק מנהלי האתר (isAdmin:
// סופר-אדמין, purchasing_admin, neighborhood_admin) ובעל האתר.
//
// "גולש מחובר" = חשבון אמיתי משותף לכל הרשת ב-Strapi: viewas-member@gofreeil.com ("גולש לדוגמה"),
// בלי תפקידים ובלי תוכן. מוצאים אותו לפי האימייל בטוקן השרת (לא לפי id קבוע). חלק מהמסכים
// (/support, /leads, בועת הלידים) נטענים מ-Strapi רק לפי ההתחברות של המשתמש עצמו, ולכן השרת מנפיק
// לחשבון הזה JWT אמיתי (/api/sso/issue-jwt, בטוקן השרת) ובונה ממנו את הסשן בדיוק כמו בהתחברות
// רגילה. ה-JWT נשאר בזיכרון השרת בלבד: לא בעוגייה, לא בדפדפן ולא ביומן, ומשמש רק לבקשות קריאה.
// ============================================================

import { env } from '$env/dynamic/private';
import { STRAPI_URL, isAdmin } from '$lib/auth.js';

export const OWNER_EMAIL = 'yahavanter@gmail.com';
export const MEMBER_EMAIL = 'viewas-member@gofreeil.com';
const MEMBER_TTL_MS = 10 * 60 * 1000;

/** @param {string | null | undefined} email */
export const isOwner = (email) => String(email ?? '').trim().toLowerCase() === OWNER_EMAIL;

/** האם הזהות האמיתית רשאית לצפות כגולש מחובר / כאורח @param {Record<string, any> | null | undefined} real */
export const mayViewAs = (real) => !!real?.id && (isOwner(real.email) || isAdmin(real));

/** @type {{ jwt: string, id: string, until: number } | null} */
let memberCache = null;

/**
 * ה-JWT של החשבון המשותף "גולש לדוגמה", לקריאה בלבד.
 * 'missing' = החשבון לא נמצא / חסום / ההנפקה נכשלה — מצב "גולש מחובר" לא זמין (message בעברית).
 * @returns {Promise<{ jwt: string } | { missing: true, message: string }>}
 */
export async function memberToken() {
    if (memberCache && memberCache.until > Date.now()) return { jwt: memberCache.jwt };
    memberCache = null;
    const token = env.STRAPI_TOKEN || '';
    if (!token) return { missing: true, message: MEMBER_NO_TOKEN };
    const headers = { Authorization: `Bearer ${token}` };
    try {
        const q = `filters[email][$eqi]=${encodeURIComponent(MEMBER_EMAIL)}&start=0&limit=2`;
        const res = await fetch(`${STRAPI_URL}/api/users?${q}`, { headers, signal: AbortSignal.timeout(6000) });
        if (!res.ok) throw new Error(`users ${res.status}`);
        const arr = await res.json().catch(() => null);
        const hits = Array.isArray(arr) ? arr.filter((u) => String(u?.email ?? '').toLowerCase() === MEMBER_EMAIL) : [];
        if (hits.length !== 1 || hits[0].blocked) {
            console.warn('[view-as] member account not found or blocked');
            return { missing: true, message: MEMBER_MISSING };
        }
        const id = String(hits[0].id);
        const out = await fetch(`${STRAPI_URL}/api/sso/issue-jwt`, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: MEMBER_EMAIL }),
            signal: AbortSignal.timeout(6000),
        });
        const body = out.ok ? await out.json().catch(() => null) : null;
        // רק אם Strapi הנפיק בדיוק לחשבון שנמצא לפי האימייל
        if (!body?.jwt || String(body.userId) !== id) {
            console.warn(`[view-as] member token not issued (status ${out.status})`);
            return { missing: true, message: MEMBER_FAILED };
        }
        memberCache = { jwt: String(body.jwt), id, until: Date.now() + MEMBER_TTL_MS };
        return { jwt: memberCache.jwt };
    } catch (e) {
        console.warn('[view-as] member token failed:', e instanceof Error ? e.message : 'error');
        return { missing: true, message: MEMBER_FAILED };
    }
}

/** מוחק את ה-JWT מהמטמון (למשל כש-Strapi דחה אותו) */
export function dropMemberToken() {
    memberCache = null;
}

const MEMBER_MISSING =
    'החשבון המשותף "גולש לדוגמה" (viewas-member@gofreeil.com) לא נמצא במאגר המשותף או שהוא חסום, ולכן אי אפשר לצפות כגולש מחובר. אפשר לצפות כאורח, ולבקש ממפתח/ת האתר לשחזר את החשבון.';
const MEMBER_FAILED = 'לא הצלחנו להיכנס לחשבון "גולש לדוגמה" — השרת המשותף לא ענה. נסו שוב בעוד רגע, או צפו בינתיים כאורח.';
const MEMBER_NO_TOKEN = 'הצפייה כגולש מחובר לא זמינה: חסר STRAPI_TOKEN בהגדרות השרת. אפשר בינתיים לצפות כאורח.';

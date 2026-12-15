// ============================================================
// viewAsPeople.js — את מי אפשר לבחור ב"התחבר כ…" (הפס הצף ViewAsUser.svelte → /api/view-as).
// שתי רשימות: מנהלי האתר, וחיפוש משתמש/ת (שם, אימייל או טלפון). בלי חיפוש — מפרסמים
// (מי ששלח פרסומת לאתר). הרשאת הצפייה עצמה נבדקת ב-viewAsAuth.js בכל בקשה.
// ============================================================

import { strapiGet } from '$lib/strapi.js';
import { displayName } from '$lib/displayName.js';
import { OWNER_EMAIL, strapiServerGet } from './viewAsAuth.js';

/** @typedef {{ id: string, name: string, sub: string }} ViewAsPerson */
/** @typedef {{ id: string, email: string, phone: string, name: string, username: string, app_role: string, blocked: boolean }} PickerUser */

const ROLE_LABEL = /** @type {Record<string, string>} */ ({
    super_admin: 'סופר אדמין',
    purchasing_admin: 'מנהל/ת קבוצות רכישה',
    neighborhood_admin: 'מנהל/ת שכונה',
});

const AUTO_ID = /^(google|facebook|apple|community|local)[_-]/i;
/** @param {ViewAsPerson} a @param {ViewAsPerson} b */
const byName = (a, b) => a.name.localeCompare(b.name, 'he');
/** @param {string} s */
const digits = (s) => String(s ?? '').replace(/\D/g, '').replace(/^972/, '0');
/** @param {PickerUser} u @param {string} [sub] @returns {ViewAsPerson} */
const person = (u, sub = '') => ({ id: u.id, name: u.name || 'משתמש/ת', sub: sub || u.email || '' });

/** כל המשתמשים בצורה רזה (בקשה אחת, רק השדות האלה) @returns {Promise<PickerUser[]>} */
async function listUsers() {
    // users-permissions מתעלם מ-pagination[...] ומחזיר הכול; start/limit הם הדפדוף שלו
    const qs =
        'fields[0]=email&fields[1]=phone&fields[2]=username&fields[3]=nickname&fields[4]=app_role&fields[5]=blocked' +
        '&start=0&limit=-1&sort=id:asc';
    const res = await strapiServerGet(`/api/users?${qs}`);
    if (!res.ok) throw new Error(`strapi /api/users → ${res.status}`);
    const arr = await res.json();
    return (Array.isArray(arr) ? arr : []).map((/** @type {any} */ u) => ({
        id: String(u.id),
        email: String(u.email ?? ''),
        phone: String(u.phone ?? ''),
        // בבורר: כינוי ← שם משתמש אנושי ← שם התצוגה של האתר (לא מזהה אוטומטי כמו google_1164…)
        name: String(u.nickname ?? '').trim() || (AUTO_ID.test(u.username ?? '') ? '' : String(u.username ?? '').trim()) || displayName(u, ''),
        username: String(u.username ?? ''),
        app_role: String(u.app_role ?? ''),
        blocked: !!u.blocked,
    }));
}

/**
 * מנהלי האתר (סופר-אדמין ומנהלים)
 * @param {(u: PickerUser) => boolean} allow רק מי שמותר לצפות בשמו
 * @returns {Promise<ViewAsPerson[]>}
 */
export async function listAdmins(allow) {
    const users = await listUsers();
    return users
        .filter((u) => !u.blocked && allow(u) && (u.app_role in ROLE_LABEL || u.email.trim().toLowerCase() === OWNER_EMAIL))
        .map((u) => person(u, ROLE_LABEL[u.app_role] ?? 'בעל/ת האתר'))
        .sort(byName);
}

/** מזהי המפרסמים (מי ששלח פרסומת), מהחדש לישן → כותרת הפרסומת האחרונה @returns {Promise<Map<string, string>>} */
async function advertisers() {
    const data = await strapiGet('pg-submitted-ads', {
        'fields[0]': 'submitted_by_id',
        'fields[1]': 'title',
        sort: 'submitted_at:desc',
        'pagination[pageSize]': 200,
    });
    /** @type {Map<string, string>} */
    const out = new Map();
    for (const row of data?.data ?? []) {
        const id = String(row?.submitted_by_id ?? '').trim();
        if (id && !out.has(id)) out.set(id, String(row?.title ?? '').trim());
    }
    return out;
}

/**
 * חיפוש לפי שם, אימייל או טלפון. בלי חיפוש (פחות מ-2 תווים) — המפרסמים באתר.
 * @param {string} q @param {(u: PickerUser) => boolean} allow רק מי שמותר לצפות בשמו @param {number} [limit]
 * @returns {Promise<ViewAsPerson[]>}
 */
export async function searchPeople(q, allow, limit = 20) {
    const [users, ads] = await Promise.all([listUsers(), advertisers().catch(() => new Map())]);
    /** @param {PickerUser} u */
    const withAd = (u) => (ads.has(u.id) ? person(u, `📢 ${ads.get(u.id) || 'מפרסם/ת'}`) : person(u));

    const term = q.trim().toLowerCase();
    if (term.length < 2) {
        return users.filter((u) => !u.blocked && allow(u) && ads.has(u.id)).slice(0, limit).map(withAd);
    }
    const d = digits(term);
    /** @param {PickerUser} u */
    const hit = (u) =>
        [u.name, u.username, u.email].some((s) => (s ?? '').toLowerCase().includes(term)) ||
        (d.length >= 4 && digits(u.phone).includes(d));
    return users.filter((u) => !u.blocked && allow(u) && hit(u)).slice(0, limit).map(withAd);
}

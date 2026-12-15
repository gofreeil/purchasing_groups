// ============================================================
// leadOutbox.js — "תיבת יוצא" לטפסי ההצטרפות, בדפדפן.
//
// טופס שמולא לא הולך לאיבוד גם כשהשרת או הרשת נופלים באמצע: אם השליחה
// נכשלת, הטופס נשמר ב-localStorage ונשלח שוב לבד - מיד כשהרשת חוזרת,
// ובכל כניסה הבאה לאתר (flushOutbox נקרא מה-layout). client_key קבוע
// לכל טופס, ולכן שליחה חוזרת לעולם לא יוצרת ליד כפול.
//
// צד-לקוח בלבד; כל הפונקציות בטוחות לקריאה ב-SSR.
// ============================================================

import { accountKey } from '$lib/accountStorage.js';

// לכל חשבון (accountStorage.js): בזמן "צפה כ…" טפסים של המנהל/ת לא נשלחים ולא נמחקים מהתור
const KEY = accountKey('pg-lead-outbox');
const MAX_AGE_MS = 30 * 86_400_000;

/** @typedef {{ slug: string, variant: string, client_key: string, consent: boolean, values: Record<string, unknown>, elapsed: number, website: string, savedAt?: number }} LeadPayload */

/** @returns {LeadPayload[]} */
function read() {
    try {
        const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

/** @param {LeadPayload[]} list */
function write(list) {
    try {
        if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
        else localStorage.removeItem(KEY);
    } catch {
        /* אחסון חסום - אין מה לעשות */
    }
}

export function newClientKey() {
    try {
        return crypto.randomUUID();
    } catch {
        return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
    }
}

/**
 * שליחת טופס אחד.
 * @param {LeadPayload} payload
 * @returns {Promise<{ ok: boolean, ref?: string, message?: string, notes?: string[], errors?: Record<string, string>, retry?: boolean }>}
 */
export async function sendLead(payload) {
    try {
        const res = await fetch('/api/leads', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const out = await res.json().catch(() => null);
        if (out && typeof out.ok === 'boolean') return out;
        // תשובה שאינה מהשרת שלנו (שער, תקלת תשתית): בלי גוף JSON. 5xx נשמר לשליחה
        // חוזרת; כל השאר מוצג למשתמש עם הקוד, שיהיה אפשר לדווח עליו.
        return {
            ok: false,
            retry: res.status >= 500,
            message: `השליחה נכשלה (קוד ${res.status}). נסו שוב בעוד רגע.`,
        };
    } catch {
        // אין רשת
        return { ok: false, retry: true, message: 'אין חיבור לרשת' };
    }
}

/** @param {LeadPayload} payload */
export function queueLead(payload) {
    if (typeof localStorage === 'undefined') return;
    const list = read().filter((p) => p.client_key !== payload.client_key);
    list.push({ ...payload, savedAt: Date.now() });
    write(list.slice(-20));
}

let flushing = false;

/** שולח את כל מה שממתין. נקרא בעליית האתר וכשהרשת חוזרת. */
export async function flushOutbox() {
    if (typeof localStorage === 'undefined' || flushing) return;
    const list = read();
    if (!list.length) return;
    flushing = true;
    try {
        /** @type {LeadPayload[]} */
        const keep = [];
        for (const p of list) {
            if (Date.now() - (p.savedAt ?? 0) > MAX_AGE_MS) continue;
            const out = await sendLead(p);
            // נשאר בתור רק מה שנכשל בגלל השרת/הרשת; דחייה סופית (קלט) יורדת
            if (!out.ok && out.retry) keep.push(p);
        }
        // טופס שנכנס לתור בזמן הריקון לא נדרס
        const added = read().filter((p) => !list.some((l) => l.client_key === p.client_key));
        write([...keep, ...added]);
    } finally {
        flushing = false;
    }
}

/** כמה טפסים ממתינים לשליחה. */
export function outboxSize() {
    return typeof localStorage === 'undefined' ? 0 : read().length;
}

// ============================================================
// strapiFailure.js — תשובת כשל אחידה מ-endpoint שמעביר בקשה ל-Strapi.
//
// קודם: `throw error(res.status, 'Strapi: {...גוף גולמי...}')` - המשתמש (ולפעמים
// alert()) קיבל JSON באנגלית, והיומן לא אמר מה נשלח. עכשיו: הודעה בעברית
// שאומרת מה קרה, והכשל נרשם ביומן עם סיכום של מה נשלח (אורכים/מזהים, בלי
// תוכן אישי), כדי שאפשר יהיה לשחזר בלי לנחש.
// ============================================================

import { json } from '@sveltejs/kit';

/** @param {number} status */
function messageFor(status) {
    if (status === 401) return 'החיבור פג - התחברו מחדש ונסו שוב';
    if (status === 403) return 'אין הרשאה לבצע את הפעולה הזו';
    if (status === 404) return 'הפריט לא נמצא (ייתכן שהוא נמחק)';
    if (status === 413) return 'הטקסט ארוך מדי';
    if (status >= 500) return 'השרת לא זמין כרגע, נסו שוב בעוד רגע';
    return 'הפעולה נדחתה, בדקו את הפרטים ונסו שוב';
}

/**
 * @param {Response} res תשובה לא תקינה מ-Strapi
 * @param {string} label שם הפעולה ליומן, למשל 'responses/reply'
 * @param {string} [summary] מה נשלח - בלי תוכן אישי
 */
export async function strapiFailure(res, label, summary = '') {
    const txt = await res.text().catch(() => '');
    let detail = txt.slice(0, 160);
    try {
        detail = String(JSON.parse(txt)?.error?.message ?? detail);
    } catch {
        /* גוף שאינו JSON - נשאר הטקסט הגולמי */
    }
    console.error(`[${label}] strapi ${res.status}:`, detail.slice(0, 160), summary);
    return json({ ok: false, success: false, message: messageFor(res.status) }, { status: res.status >= 500 ? 502 : res.status });
}

/**
 * Strapi לא ענה בכלל (ניתוק / תקרת זמן).
 * @param {unknown} err @param {string} label @param {string} [summary]
 */
export function strapiUnreachable(err, label, summary = '') {
    console.error(`[${label}] strapi unreachable:`, err instanceof Error ? err.message : String(err), summary);
    return json({ ok: false, success: false, message: 'השרת לא ענה. נסו שוב בעוד רגע.' }, { status: 502 });
}

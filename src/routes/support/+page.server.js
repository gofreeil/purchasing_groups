import { fail } from '@sveltejs/kit';
import { STRAPI_URL, isAdmin } from '$lib/auth.js';
import { clip } from '$lib/fieldLimits.js';

// תמיכה דרך האתר: פנייה אחת = שרשור צ'אט בין הפונה, ההנהלה וחברות השירות שהוקצו.
// ההרשאות (מי רואה איזו פנייה) נאכפות בבאקאנד; כאן רק מעבירים את ה-JWT.

// אורכים כמו בבאקאנד (pg-support-ticket controller) ובשדות הטופס. הבאקאנד חותך
// בשקט מעבר לזה; כאן קודם, כדי שמה שנשמר יהיה מה שהמשתמש ראה
const SUBJECT_MAX = 120;
const TEXT_MAX = 3000;
const CATEGORY_MAX = 60;
const COMPANY_MAX = 80;
const PHONE_MAX = 30;

/** שגיאת Strapi עם סטטוס והודעה ידידותית - הגוף הגולמי לא מגיע למשתמש */
class ApiError extends Error {
    /** @param {number} status @param {string} message */
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

/** @param {number} status @param {string} strapiMessage */
function friendly(status, strapiMessage) {
    // הבאקאנד כותב את הודעותיו בעברית ("נדרשת התחברות"); הודעה באנגלית (ולידציה/DB) לא מוצגת
    if (/[֐-׿]/.test(strapiMessage)) return strapiMessage;
    if (status === 401) return 'החיבור פג - התחברו מחדש ונסו שוב';
    if (status === 403) return 'אין הרשאה לפעולה הזו';
    if (status === 404) return 'הפנייה לא נמצאה';
    if (status >= 500) return 'השרת לא זמין כרגע. מה שכתבתם נשמר בטופס - נסו שוב בעוד רגע.';
    return 'הבקשה נדחתה, בדקו את הפרטים ונסו שוב';
}

/**
 * @param {typeof fetch} f @param {string} jwt @param {string} path @param {'GET'|'POST'} [method] @param {unknown} [data]
 * @param {string} [summary] מה נשלח (אורכים בלבד, בלי תוכן אישי) - נרשם ביומן בכשל
 */
async function api(f, jwt, path, method = 'GET', data = undefined, summary = '') {
    // כתיבה שנכשלה ב-5xx מקבלת ניסיון נוסף אחד (השרת נכשל במפורש - לא נשמר כלום);
    // קריאה ותקרת זמן לא חוזרות
    const attempts = method === 'POST' ? 2 : 1;
    /** @type {ApiError | undefined} */
    let last;
    for (let attempt = 0; attempt < attempts; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1200));
        let res;
        try {
            res = await f(`${STRAPI_URL}/api/pg-support-tickets/${path}`, {
                method,
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
                body: data === undefined ? undefined : JSON.stringify({ data }),
                signal: AbortSignal.timeout(8000),
            });
        } catch (err) {
            console.error('[support] strapi unreachable:', method, path, err instanceof Error ? err.message : err, summary);
            throw new ApiError(502, friendly(502, ''));
        }
        if (res.ok) return res.json();
        const txt = await res.text().catch(() => '');
        let msg = '';
        try {
            msg = String(JSON.parse(txt)?.error?.message ?? '');
        } catch {
            /* גוף לא JSON */
        }
        console.error('[support] strapi', res.status, method, path, msg.slice(0, 160), summary);
        last = new ApiError(res.status, friendly(res.status, msg));
        if (res.status < 500) break;
    }
    throw last ?? new ApiError(502, friendly(502, ''));
}

/** @param {unknown} err @param {string} fallback @param {{ scope?: string }} [extra] */
const failWith = (err, fallback, extra = {}) => {
    const status = err instanceof ApiError ? err.status : 0;
    return fail(status >= 400 && status < 500 ? status : 502, {
        error: err instanceof Error && err.message ? err.message : fallback,
        ...extra,
    });
};

export async function load({ locals, url, fetch }) {
    if (!locals.user || !locals.jwt) return { loggedIn: false, tickets: [], thread: null, admin: false };
    const admin = isAdmin(locals.user);
    let tickets = [];
    let thread = null;
    let loadError = '';
    try {
        tickets = (await api(fetch, locals.jwt, 'inbox')).data ?? [];
        const id = url.searchParams.get('t');
        if (id) thread = (await api(fetch, locals.jwt, `thread/${encodeURIComponent(id)}`)).data ?? null;
    } catch (err) {
        loadError = err instanceof Error ? err.message : 'שגיאה בטעינה';
    }
    return { loggedIn: true, tickets, thread, admin, loadError };
}

export const actions = {
    open: async ({ request, locals, fetch }) => {
        if (!locals.jwt) return fail(401, { error: 'נדרשת התחברות' });
        const f = await request.formData();
        const subject = clip(f.get('subject'), SUBJECT_MAX);
        const text = clip(f.get('text'), TEXT_MAX);
        const missing = [];
        if (!subject) missing.push('נושא');
        if (!text) missing.push('תוכן הפנייה');
        if (missing.length) return fail(400, { error: `חסר למלא: ${missing.join(', ')}` });
        const summary = JSON.stringify({
            lens: { subject: String(f.get('subject') ?? '').length, text: String(f.get('text') ?? '').length },
        });
        try {
            const r = await api(
                fetch,
                locals.jwt,
                'open',
                'POST',
                {
                    subject,
                    text,
                    category: clip(f.get('category'), CATEGORY_MAX),
                    company: clip(f.get('company'), COMPANY_MAX),
                    phone: clip(f.get('phone'), PHONE_MAX),
                },
                summary,
            );
            return { opened: r.data?.documentId ?? null };
        } catch (err) {
            return failWith(err, 'השליחה נכשלה, נסו שוב');
        }
    },

    message: async ({ request, locals, fetch }) => {
        if (!locals.jwt) return fail(401, { error: 'נדרשת התחברות' });
        const f = await request.formData();
        const id = String(f.get('id') ?? '');
        const text = clip(f.get('text'), TEXT_MAX);
        if (!text) return fail(400, { error: 'חסר למלא: ההודעה' });
        try {
            await api(fetch, locals.jwt, `${encodeURIComponent(id)}/message`, 'POST', { text }, JSON.stringify({ lens: { text: String(f.get('text') ?? '').length } }));
            return { sent: true };
        } catch (err) {
            return failWith(err, 'השליחה נכשלה, נסו שוב');
        }
    },

    manage: async ({ request, locals, fetch }) => {
        if (!locals.jwt || !isAdmin(locals.user)) return fail(403, { error: 'אין הרשאה', scope: 'manage' });
        const f = await request.formData();
        const id = String(f.get('id') ?? '');
        /** @type {Record<string, unknown>} */
        const data = {};
        const status = String(f.get('status') ?? '');
        if (status) data.status = status;
        if (f.has('providers')) {
            data.provider_emails = String(f.get('providers') ?? '')
                .split(/[\s,;]+/)
                .filter(Boolean);
        }
        try {
            await api(fetch, locals.jwt, `${encodeURIComponent(id)}/manage`, 'POST', data, JSON.stringify({ fields: Object.keys(data) }));
            return { managed: true };
        } catch (err) {
            return failWith(err, 'העדכון נכשל, נסו שוב', { scope: 'manage' });
        }
    },
};

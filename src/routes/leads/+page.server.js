import { fail } from '@sveltejs/kit';
import { STRAPI_URL } from '$lib/auth.js';
import { getCampaignList } from '$lib/campaigns.js';
import { OFFER_SLUG } from '$lib/joinForms.js';
import { clip, fitEmail } from '$lib/fieldLimits.js';

// מסך הלידים: פניות ההצטרפות שהגיעו מטופסי האתר.
// ההרשאות (אדמין רואה הכול; חברת שירות רואה רק את העסקאות ששויכו למייל
// שלה) נאכפות בבאקאנד; כאן רק מעבירים את ה-JWT של המשתמש.

// אורכים כמו בבאקאנד (pg-lead controller): הערה עד 1000; שם/חברה בעמודת string
const NOTE_MAX = 1000;
const NAME_MAX = 80;

/** הודעה למשתמש: הבאקאנד כותב בעברית ("יותר מדי הערות בליד הזה"); הודעה באנגלית/טכנית מוחלפת בהסבר */
/** @param {number} status @param {string} strapiMessage */
function friendly(status, strapiMessage) {
    if (/[\u0590-\u05FF]/.test(strapiMessage)) return strapiMessage;
    if (status === 401) return 'החיבור פג - התחברו מחדש ונסו שוב';
    if (status === 403) return 'אין לכם הרשאה לפעולה הזו';
    if (status === 404) return 'הליד לא נמצא (ייתכן שהוסר)';
    if (status >= 500) return 'השרת לא זמין כרגע, נסו שוב בעוד רגע';
    return 'הבקשה נדחתה, בדקו את הפרטים ונסו שוב';
}

/**
 * @param {typeof fetch} f @param {string} jwt @param {string} path @param {'GET'|'POST'} [method] @param {unknown} [data]
 */
async function api(f, jwt, path, method = 'GET', data = undefined) {
    let res;
    try {
        res = await f(`${STRAPI_URL}/api/pg-leads/${path}`, {
            method,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
            body: data === undefined ? undefined : JSON.stringify({ data }),
            signal: AbortSignal.timeout(10000),
        });
    } catch (cause) {
        console.error('[leads] strapi unreachable:', method, path, cause instanceof Error ? cause.message : cause);
        const err = new Error('השרת לא ענה. נסו שוב בעוד רגע.');
        /** @type {any} */ (err).status = 502;
        throw err;
    }
    if (!res.ok) {
        const txt = await res.text().catch(() => '');
        let msg = '';
        try {
            msg = JSON.parse(txt)?.error?.message ?? '';
        } catch {
            /* גוף לא JSON */
        }
        // נרשם מה נכשל (נתיב + סטטוס + הסיבה של Strapi) - בלי תוכן הערות/פרטי לקוח
        console.error('[leads] strapi', res.status, method, path, String(msg).slice(0, 160));
        const err = new Error(friendly(res.status, String(msg)));
        /** @type {any} */ (err).status = res.status;
        throw err;
    }
    return res.json();
}

/** @param {unknown} err @param {string} fallback */
const failWith = (err, fallback) => {
    const status = /** @type {any} */ (err)?.status;
    return fail(status >= 400 && status < 500 ? status : 502, {
        error: err instanceof Error && err.message ? err.message : fallback,
    });
};

export async function load({ locals, fetch }) {
    const campaigns = [
        ...getCampaignList().map((c) => ({ slug: c.slug, title: c.title, icon: c.icon ?? '', companies: c.rating_companies ?? [] })),
        { slug: OFFER_SLUG, title: 'הצעה לרכישה חדשה', icon: '💡', companies: [] },
    ];
    const base = { loggedIn: !!locals.user, allowed: false, role: '', leads: [], providers: [], campaigns, loadError: '' };
    if (!locals.user || !locals.jwt) return base;
    try {
        const inbox = await api(fetch, locals.jwt, 'inbox');
        const role = String(inbox.role ?? '');
        const providers = role === 'admin' ? ((await api(fetch, locals.jwt, 'providers').catch(() => null))?.data ?? []) : [];
        return { ...base, allowed: true, role, leads: inbox.data ?? [], providers };
    } catch (err) {
        // 403 = משתמש רשום שאין לו שיוך לאף עסקה; כל השאר = תקלה
        if (/** @type {any} */ (err)?.status === 403) return base;
        return { ...base, allowed: true, loadError: err instanceof Error ? err.message : 'שגיאה בטעינה' };
    }
}

export const actions = {
    // סטטוס / הערה / מועד חזרה על ליד אחד. מחזיר את הליד המעודכן, והמסך
    // מעדכן אותו במקום - בלי לטעון מחדש את כל הרשימה.
    manage: async ({ request, locals, fetch }) => {
        if (!locals.jwt) return fail(401, { error: 'נדרשת התחברות' });
        const f = await request.formData();
        const id = String(f.get('id') ?? '');
        /** @type {Record<string, unknown>} */
        const data = {};
        if (f.has('status')) data.status = String(f.get('status'));
        if (f.has('note')) {
            data.note = clip(f.get('note'), NOTE_MAX);
            if (!data.note) return fail(400, { error: 'חסר למלא: ההערה' });
        }
        if (f.has('follow_up_at')) data.follow_up_at = String(f.get('follow_up_at') ?? '');
        try {
            const r = await api(fetch, locals.jwt, `${encodeURIComponent(id)}/manage`, 'POST', data);
            return { lead: r.data };
        } catch (err) {
            return failWith(err, 'העדכון נכשל, נסו שוב');
        }
    },

    // שיוך / הסרה של חברת שירות - אדמין בלבד (נאכף בבאקאנד)
    provider: async ({ request, locals, fetch }) => {
        if (!locals.jwt) return fail(401, { error: 'נדרשת התחברות' });
        const f = await request.formData();
        /** @type {Record<string, unknown>} */
        let data;
        if (f.has('remove')) {
            data = { remove: Number(f.get('remove')) };
        } else {
            // מייל שהודבק עם שם ("דנה <dana@gmail.com>") - חולצת הכתובת במקום לחסום
            const typed = String(f.get('email') ?? '').trim();
            const email = fitEmail(typed);
            const campaign_slug = String(f.get('campaign_slug') ?? '');
            const missing = [];
            if (!email) missing.push(typed ? 'מייל הנציג (לא נראה תקין, למשל name@gmail.com)' : 'מייל הנציג');
            if (!campaign_slug) missing.push('עסקה');
            if (missing.length) return fail(400, { error: `חסר למלא: ${missing.join(', ')}` });
            data = {
                email,
                name: clip(f.get('name'), NAME_MAX),
                campaign_slug,
                company: clip(f.get('company'), NAME_MAX),
            };
        }
        try {
            const r = await api(fetch, locals.jwt, 'providers', 'POST', data);
            return { providers: r.data ?? [] };
        } catch (err) {
            return failWith(err, 'השמירה נכשלה, נסו שוב');
        }
    },
};

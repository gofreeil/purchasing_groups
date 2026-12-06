import { fail } from '@sveltejs/kit';
import { STRAPI_URL } from '$lib/auth.js';
import { getCampaignList } from '$lib/campaigns.js';
import { OFFER_SLUG } from '$lib/joinForms.js';

// מסך הלידים: פניות ההצטרפות שהגיעו מטופסי האתר.
// ההרשאות (אדמין רואה הכול; חברת שירות רואה רק את העסקאות ששויכו למייל
// שלה) נאכפות בבאקאנד; כאן רק מעבירים את ה-JWT של המשתמש.

/**
 * @param {typeof fetch} f @param {string} jwt @param {string} path @param {'GET'|'POST'} [method] @param {unknown} [data]
 */
async function api(f, jwt, path, method = 'GET', data = undefined) {
    const res = await f(`${STRAPI_URL}/api/pg-leads/${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${jwt}` },
        body: data === undefined ? undefined : JSON.stringify({ data }),
        signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
        const txt = await res.text().catch(() => '');
        let msg = '';
        try {
            msg = JSON.parse(txt)?.error?.message ?? '';
        } catch {
            /* גוף לא JSON */
        }
        const err = new Error(msg || `שגיאת שרת ${res.status}`);
        /** @type {any} */ (err).status = res.status;
        throw err;
    }
    return res.json();
}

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
        if (f.has('note')) data.note = String(f.get('note') ?? '').trim();
        if (f.has('follow_up_at')) data.follow_up_at = String(f.get('follow_up_at') ?? '');
        try {
            const r = await api(fetch, locals.jwt, `${encodeURIComponent(id)}/manage`, 'POST', data);
            return { lead: r.data };
        } catch (err) {
            return fail(500, { error: err instanceof Error ? err.message : 'העדכון נכשל' });
        }
    },

    // שיוך / הסרה של חברת שירות - אדמין בלבד (נאכף בבאקאנד)
    provider: async ({ request, locals, fetch }) => {
        if (!locals.jwt) return fail(401, { error: 'נדרשת התחברות' });
        const f = await request.formData();
        const data = f.has('remove')
            ? { remove: Number(f.get('remove')) }
            : {
                  email: String(f.get('email') ?? '').trim(),
                  name: String(f.get('name') ?? '').trim(),
                  campaign_slug: String(f.get('campaign_slug') ?? ''),
                  company: String(f.get('company') ?? '').trim(),
              };
        try {
            const r = await api(fetch, locals.jwt, 'providers', 'POST', data);
            return { providers: r.data ?? [] };
        } catch (err) {
            return fail(500, { error: err instanceof Error ? err.message : 'השמירה נכשלה' });
        }
    },
};

import { json } from '@sveltejs/kit';
import { strapiPost, StrapiError, failReason } from '$lib/strapi.js';
import { clip } from '$lib/fieldLimits.js';

// אורכים מרביים. שם/עיר/חברה/סלאג הם `string` ב-Strapi (255) - מעל זה המאגר
// נכשל ב-500 גנרי והדירוג כולו הולך לאיבוד; קוצצים כאן במקום להיכשל.
const NAME_MAX = 80;
const CITY_MAX = 80;
const COMPANY_MAX = 120;
const SLUG_MAX = 120;
const PHONE_MAX = 30;
const TEXT_MAX = 2000; // `text` - אין תקרה במאגר, אבל גוף ענק לא צריך להגיע אליו

/** @param {number} status @param {string} message */
const fail = (status, message) => json({ success: false, message }, { status });

export async function POST({ request, fetch, locals }) {
    // מניעת בוטים: רק משתמשים שנרשמו והתחברו (JWT תקף ב-locals.user) יכולים לדרג ולהגיב.
    // locals.user מאומת מול Strapi ב-hooks.server.js, כך שאי-אפשר לזייף אותו מהקליינט.
    if (!locals.user) {
        return fail(401, 'נדרשת הרשמה כדי לדרג ולהגיב');
    }
    let body;
    try {
        body = await request.json();
    } catch {
        return fail(400, 'בקשה לא תקינה');
    }
    const {
        campaign_slug,
        company = null,
        level,
        improvements = '',
        comments = '',
        phone = '',
        user_name = '',
        user_city = '',
    } = body || {};
    const lvl = parseInt(level, 10);
    if (!campaign_slug || !lvl || lvl < 1 || lvl > 5) {
        return fail(400, 'חסר דירוג בכוכבים (1 עד 5)');
    }

    const data = {
        campaign_slug: clip(campaign_slug, SLUG_MAX),
        company: company ? clip(company, COMPANY_MAX) : null,
        level: lvl,
        improvements: clip(improvements, TEXT_MAX),
        comments: clip(comments, TEXT_MAX),
        user_phone: clip(phone, PHONE_MAX),
        user_name: clip(user_name, NAME_MAX),
        user_city: clip(user_city, CITY_MAX),
        submitted_at: new Date().toISOString(),
    };
    // מה נשלח - אורכים בלבד, בלי תוכן אישי. כך כשל במאגר אפשר לשחזר בלי לנחש
    const summary = JSON.stringify({
        slug: data.campaign_slug,
        level: lvl,
        lens: {
            company: String(company ?? '').length,
            comments: String(comments ?? '').length,
            user_name: String(user_name ?? '').length,
            user_city: String(user_city ?? '').length,
        },
    });

    // ניסיון שני אחרי 5xx / ניתוק: תקלה רגעית במאגר לא צריכה להגיע למשתמש
    let lastError = '';
    for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
        try {
            await strapiPost('pg-satisfaction-responses', data, { fetch, timeoutMs: 8000 });
            return json({ success: true });
        } catch (err) {
            lastError = failReason(err);
            if (err instanceof StrapiError && err.status < 500) {
                // 4xx: ניסיון חוזר לא יעזור (קלט שנדחה / הרשאה)
                console.error('[satisfaction] rejected:', lastError, summary);
                return fail(400, 'הדירוג לא התקבל - בדקו את הפרטים ונסו שוב');
            }
            console.warn('[satisfaction] attempt', attempt + 1, 'failed:', lastError, summary);
        }
    }
    console.error('[satisfaction] POST failed:', lastError, summary);
    return fail(502, 'השרת לא זמין כרגע. מה שכתבתם נשמר בטופס - נסו שוב בעוד רגע.');
}

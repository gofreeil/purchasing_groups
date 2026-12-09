import { json } from '@sveltejs/kit';
import { STRAPI_URL } from '$lib/auth.js';
import { clip } from '$lib/fieldLimits.js';
import { strapiFailure, strapiUnreachable } from '$lib/server/strapiFailure.js';

// אורכים כמו ב-controller של Strapi (addReply) - מה שמעבר נחתך שם בשקט, וכאן
// קודם, כדי שההודעה שהמשתמש רואה תהיה זהה למה שנשמר
const TEXT_MAX = 2000;
const NAME_MAX = 80;

/** @param {number} status @param {string} message */
const fail = (status, message) => json({ ok: false, success: false, message }, { status });

// תגובה ציבורית לתגובה — כל משתמש מחובר. הזיהוי נעשה ב-Strapi לפי ה-JWT.
export async function POST({ params, request, locals, fetch }) {
    if (!locals.user) return fail(401, 'נדרשת הרשמה כדי להגיב');
    if (!locals.jwt) return fail(401, 'לא מחובר');

    let body;
    try {
        body = await request.json();
    } catch {
        return fail(400, 'בקשה לא תקינה');
    }
    const text = clip(body?.text, TEXT_MAX);
    if (!text) return fail(400, 'כתבו טקסט לתגובה');
    const data = {
        text,
        user_name: clip(body?.user_name, NAME_MAX),
        user_city: clip(body?.user_city, NAME_MAX),
    };
    const summary = JSON.stringify({
        response: params.documentId,
        lens: { text: String(body?.text ?? '').length, user_name: String(body?.user_name ?? '').length },
    });

    // ניסיון שני אחרי 5xx (השרת נכשל במפורש, לא נשמר כלום): תקלה רגעית לא תגיע למשתמש
    /** @type {Response | undefined} */
    let res;
    for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1200));
        try {
            res = await fetch(`${STRAPI_URL}/api/pg-satisfaction-responses/${params.documentId}/reply`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${locals.jwt}`,
                },
                body: JSON.stringify({ data }),
                signal: AbortSignal.timeout(8000),
            });
        } catch (err) {
            return strapiUnreachable(err, 'responses/reply', summary);
        }
        if (res.ok || res.status < 500) break;
        console.warn('[responses/reply] strapi 5xx, attempt', attempt + 1, res.status);
    }
    if (!res || !res.ok) return strapiFailure(/** @type {Response} */ (res), 'responses/reply', summary);
    return json(await res.json());
}

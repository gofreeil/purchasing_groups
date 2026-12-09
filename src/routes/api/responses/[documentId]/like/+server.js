import { json } from '@sveltejs/kit';
import { STRAPI_URL } from '$lib/auth.js';
import { strapiFailure, strapiUnreachable } from '$lib/server/strapiFailure.js';

// לייק ציבורי (toggle) על תגובה — כל משתמש מחובר. הזיהוי נעשה ב-Strapi לפי ה-JWT.
// בלי ניסיון חוזר: זו הפעלה הפיכה (toggle), וניסיון שני אחרי ניתוק עלול לבטל את הראשון.
export async function POST({ params, locals, fetch }) {
    if (!locals.user) return json({ ok: false, message: 'נדרשת הרשמה כדי לסמן לייק' }, { status: 401 });
    if (!locals.jwt) return json({ ok: false, message: 'לא מחובר' }, { status: 401 });

    let res;
    try {
        res = await fetch(`${STRAPI_URL}/api/pg-satisfaction-responses/${params.documentId}/like`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${locals.jwt}`,
            },
            body: JSON.stringify({ data: {} }),
            signal: AbortSignal.timeout(8000),
        });
    } catch (err) {
        return strapiUnreachable(err, 'responses/like', `response=${params.documentId}`);
    }
    if (!res.ok) return strapiFailure(res, 'responses/like', `response=${params.documentId}`);
    return json(await res.json());
}

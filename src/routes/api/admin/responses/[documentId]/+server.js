import { json } from '@sveltejs/kit';
import { STRAPI_URL, isSuperAdmin } from '$lib/auth.js';
import { strapiFailure, strapiUnreachable } from '$lib/server/strapiFailure.js';

/** @param {number} status @param {string} message */
const fail = (status, message) => json({ ok: false, success: false, message }, { status });

// פרוקסי לעדכון תגובה: SvelteKit קורא את ה-JWT מה-cookie ו-forward לStrapi עם Bearer.
// Strapi-side ה-controller דוחה כל מי שאינו super_admin (אכיפה כפולה).
export async function PATCH({ params, request, locals, fetch }) {
    if (!isSuperAdmin(locals.user)) return fail(403, 'רק סופר-אדמין רשאי לבצע את הפעולה');
    if (!locals.jwt) return fail(401, 'לא מחובר');

    /** @type {any} */
    let body;
    try {
        body = await request.json();
    } catch {
        return fail(400, 'בקשה לא תקינה');
    }
    /** @type {Record<string, unknown>} */
    const allowed = {};
    if ('is_featured' in body) allowed.is_featured = !!body.is_featured;
    if ('admin_liked' in body) allowed.admin_liked = !!body.admin_liked;
    if ('admin_reply' in body) allowed.admin_reply = body.admin_reply == null || body.admin_reply === '' ? null : String(body.admin_reply);

    const summary = `response=${params.documentId} fields=${Object.keys(allowed).join(',')}`;
    let res;
    try {
        res = await fetch(`${STRAPI_URL}/api/pg-satisfaction-responses/${params.documentId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${locals.jwt}`,
            },
            body: JSON.stringify({ data: allowed }),
            signal: AbortSignal.timeout(8000),
        });
    } catch (err) {
        return strapiUnreachable(err, 'admin/responses PATCH', summary);
    }
    if (!res.ok) return strapiFailure(res, 'admin/responses PATCH', summary);
    return json(await res.json());
}

// מחיקת תגובה - super_admin בלבד (אכיפה כפולה: כאן וב-Strapi controller).
export async function DELETE({ params, locals, fetch }) {
    if (!isSuperAdmin(locals.user)) return fail(403, 'רק סופר-אדמין רשאי למחוק תגובות');
    if (!locals.jwt) return fail(401, 'לא מחובר');

    const summary = `response=${params.documentId}`;
    let res;
    try {
        res = await fetch(`${STRAPI_URL}/api/pg-satisfaction-responses/${params.documentId}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${locals.jwt}` },
            signal: AbortSignal.timeout(8000),
        });
    } catch (err) {
        return strapiUnreachable(err, 'admin/responses DELETE', summary);
    }
    if (!res.ok) return strapiFailure(res, 'admin/responses DELETE', summary);
    return json({ success: true });
}

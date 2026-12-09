import { fail } from '@sveltejs/kit';
import { requestPasswordReset, RecoveryError } from '$lib/server/recovery.js';
import { fitEmail } from '$lib/fieldLimits.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** מילוי מראש כשמגיעים מדף ההתחברות עם האימייל שכבר הוקלד שם. */
export function load({ url }) {
    const email = (url.searchParams.get('email') || '').trim().slice(0, 254);
    return { email: EMAIL_RE.test(email) ? email : '' };
}

export const actions = {
    send: async ({ request, url, fetch }) => {
        const form = await request.formData();
        const typed = String(form.get('email') || '').trim();
        // מייל שהודבק עם שם/סוגריים/נקודה ("דנה <dana@gmail.com>") נחלץ ולא נחסם
        const email = fitEmail(typed, 254) || typed;
        if (!typed) return fail(400, { error: 'חסר למלא: האימייל שלך.', email });
        if (!EMAIL_RE.test(email)) {
            return fail(400, {
                error: 'כתובת האימייל לא נראית תקינה. כך נראית כתובת תקינה: name@gmail.com — בדקו שהקלדתם אותה נכון.',
                email,
            });
        }
        try {
            await requestPasswordReset(email, url.origin, fetch);
        } catch (err) {
            if (err instanceof RecoveryError && err.kind === 'rate') {
                return fail(429, { error: 'ביקשת יותר מדי פעמים. נסה שוב בעוד כמה דקות.', email });
            }
            console.warn('forgot-password failed:', err instanceof Error ? err.message : err);
            return fail(503, { error: 'תקלה זמנית בשליחת המייל. נסה שוב בעוד רגע.', email });
        }
        return { sent: true, email, at: Date.now() };
    },
};

import { isAdmin, isSuperAdmin } from '$lib/auth.js';
import { getPendingCounts, noPendingCounts } from '$lib/server/membershipsSource.js';
import { getExternalCounts, getLeadCounts } from '$lib/server/adminData.js';
import { getSiteStats, siteStatsStrip } from '$lib/server/siteStats.js';

/**
 * מעטפת מסכי הניהול. ההרשאה עצמה נאכפת בכל מסך בנפרד (כדי לשמור על מסך
 * "אין הרשאה" מסודר ב-/admin), וכאן רק נטענים הנתונים המשותפים לסרגל הניווט.
 *
 * depends + invalidate (ב-+layout.svelte) מריצים את ה-load הזה בכל מעבר
 * בתוך הפאנל: בלעדיהם הבועה נשארת תקועה על המספר שהיה כשנפתחה הלשונית,
 * גם אחרי שהפריטים טופלו.
 */
export async function load({ locals, fetch, depends }) {
    depends('app:pending');

    const user = locals.user;
    const admin = isAdmin(user);
    if (!admin) {
        return { isAdmin: false, superAdmin: false, pending: noPendingCounts() };
    }

    // כשל בכל אחד מהמקורות לא מפיל את הפאנל — הבועות פשוט מתאפסות,
    // והפס הקבוע של התנועה (כניסות / לחיצות) פשוט לא מוצג.
    const [pending, traffic, leads] = await Promise.all([
        getExternalCounts({ fetch })
            .then((extra) => getPendingCounts(extra))
            .catch(() => noPendingCounts()),
        locals.jwt
            ? getSiteStats({ fetch, jwt: locals.jwt })
                  .then(siteStatsStrip)
                  .catch(() => null)
            : Promise.resolve(null),
        getLeadCounts({ fetch, jwt: locals.jwt }),
    ]);

    return {
        isAdmin: true,
        superAdmin: isSuperAdmin(user),
        // לידים חדשים שעוד לא טופלו - בועה על "לידים" בסרגל הניווט
        pending: { ...pending, leads: leads.fresh, total: pending.total + leads.fresh },
        traffic,
    };
}

// עזרי נתונים למסכי הניהול: מה שמגיע ממקורות אמיתיים (פרסומות ודירוגים),
// עם מטמון קצר משלו. הנתונים על החברים והעסקאות מגיעים מ-membershipsSource.

import { fetchSatisfactionResponses } from '$lib/strapi.js';
import { getCampaignList } from '$lib/campaigns.js';
import { countPendingAds } from '$lib/server/adsStore.js';
import { STRAPI_URL } from '$lib/auth.js';

const RATINGS_TTL_MS = 60_000;
/** @type {{ at: number, value: any[] } | null} */
let ratingsCache = null;

/**
 * כל דירוגי שביעות הרצון מכל העסקאות, החדשים קודם. הקריאה נשמרת לדקה:
 * גם הבועה בסרגל הניווט וגם לשונית הדירוגים נשענות עליה, וכל מעבר בין
 * מסכי הפאנל היה מייצר סבב קריאות ל-Strapi מחדש.
 * @param {{ fetch?: typeof fetch }} [opts]
 */
export async function getAllRatings({ fetch: f = fetch } = {}) {
    if (ratingsCache && Date.now() - ratingsCache.at < RATINGS_TTL_MS) return ratingsCache.value;

    const campaigns = getCampaignList();
    const lists = await Promise.all(
        campaigns.map((c) => fetchSatisfactionResponses(c.slug, { fetch: f, pageSize: 200 }).catch(() => [])),
    );
    const value = campaigns
        .flatMap((c, i) => lists[i].map((r) => ({ ...r, campaignSlug: r.campaign_slug || c.slug })))
        .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));

    ratingsCache = { at: Date.now(), value };
    return value;
}

/**
 * כמה לידים חדשים ממתינים למשתמש הזה, והאם יש לו בכלל גישה למסך הלידים
 * (אדמין, או חברת שירות שהמייל שלה שויך לעסקה). כשל = אין בועה.
 * @param {{ fetch?: typeof fetch, jwt?: string | null }} opts
 * @returns {Promise<{ fresh: number, access: boolean }>}
 */
export async function getLeadCounts({ fetch: f = fetch, jwt }) {
    if (!jwt) return { fresh: 0, access: false };
    try {
        const res = await f(`${STRAPI_URL}/api/pg-leads/counts`, {
            headers: { Authorization: `Bearer ${jwt}` },
            signal: AbortSignal.timeout(3000),
        });
        if (!res.ok) return { fresh: 0, access: false };
        const d = (await res.json())?.data ?? {};
        return { fresh: Number(d.fresh) || 0, access: Boolean(d.access) };
    } catch {
        return { fresh: 0, access: false };
    }
}

/** דירוג שעדיין לא קיבל מענה מהצוות — זה מה שסופרת הבועה האדומה.
 * @param {any} r */
export const needsReply = (r) => !r?.admin_reply && !(r?.replies?.length > 0);

/**
 * מונה הפרסומות שממתינות לאישור, לבועה בסרגל הניווט.
 *
 * לדירוגים אין בועה בכוונה: דירוג אינו משימה שממתינה לטיפול, והמספר
 * שבכותרת הלשונית מספיק. needsReply עדיין מסמן כרטיס בודד שלא נענה.
 *
 * @param {{ fetch?: typeof fetch }} [opts]
 */
export async function getExternalCounts({ fetch: f = fetch } = {}) {
    const ads = await countPendingAds({ fetch: f }).catch(() => 0);
    return { ads };
}

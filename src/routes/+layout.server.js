import { listApproved, computeAdSlots, computeAdExtraSlots, adImageUrl, countPendingAds } from '$lib/server/adsStore.js';
import { isAdmin, isSuperAdmin } from '$lib/auth.js';
import { viewingAsUser } from '$lib/server/viewAs.js';
import { getSiteContent } from '$lib/server/siteContentStore.js';
import { isTotpVerified } from '$lib/server/superAdminTotp.js';

// חושף את המשתמש המחובר לכל הדפים דרך data.user,
// ואת הפרסומות המאושרות של מפרסמים - לסיידבר הפרסומות.
export async function load({ locals, cookies, fetch }) {
    const u = locals.user;
    // פרסומות שממתינות לאישור - בועה על התמונה בהדר, כדי שאדמין יראה
    // שמחכה לו משהו בכל עמוד באתר ולא רק כשהוא כבר בתוך הפאנל.
    // נשלף במקביל לשאר ה-load; כשל = אין בועה.
    const adsPendingP = isAdmin(u) ? countPendingAds({ fetch }).catch(() => 0) : Promise.resolve(0);

    // כשל בטעינת הפרסומות לא מפיל את האתר - פשוט לא מציגים אותן.
    /** @type {any[]} */
    let approvedAds = [];
    try {
        const live = await listApproved({ fetch });
        // מספר המקום (1..16) קובע גם את סדר הפרסומות וגם אילו משבצות פנויות
        // מוצגות סביבן בטור - נקבע במסך הניהול ומחושב כאן פעם אחת לרשימה.
        const slots = computeAdSlots(live);
        const extras = computeAdExtraSlots(live);
        // רק השדות שהרכיבים באמת קוראים (RightAdBanner, MobileAdsDrawer),
        // והתמונה ככתובת ולא כ-base64: ה-load הזה רץ בכל ניווט בכל עמוד
        // באתר, ולכן כל בייט שנשלח כאן יוצא מהשרת מחדש בכל צפייה - פעמיים
        // (ב-HTML של ה-SSR ובנתוני ההידרציה). כך נשרפה מכסת ה-Origin
        // Transfer של Vercel: 1,700KB מתוך דף של 1,777KB היו התמונות
        // המוטבעות. הצמצום נעשה כאן ולא ב-listApproved, כי אותה רשימה
        // משמשת גם את נתיב התמונה - שצריך דווקא את ה-base64 המלא.
        // ראה adImageUrl.
        approvedAds = live.map((/** @type {any} */ a) => ({
            id: a.id,
            title: a.title,
            subtitle: a.subtitle,
            cta: a.cta,
            hover: a.hoverText,
            gradient: a.gradient,
            mainImage: adImageUrl(a, 'main'),
            mainImageFit: a.mainImageFit,
            // התמונה הייעודית לפופ-אפ בנייד - ככתובת, כמו שאר התמונות
            mobileImage: adImageUrl(a, 'mobile'),
            mobileImageFit: a.mobileImageFit,
            // לוגו המפרסם והעיצוב מהבילדר (פרסומת שהופצה מקהילה בשכונה נושאת
            // אותו ב-_adStyle) - בלעדיהם הכרטיס היה תמונה חשופה, בלי כותרת
            logo: adImageUrl(a, 'logo'),
            adStyle: a.landing?._adStyle ?? null,
            // מספר המקום בטור (1..16) - נקבע במסך הניהול
            slot: slots.get(a.id) ?? 0,
            // שכפל פרסומת - מקומות נוספים שבהם אותה פרסומת מוצגת
            extraSlots: extras.get(a.id) ?? [],
            // כרטיס מוצר מחנות החירות (מסונכרן מקהילה בשכונה) - מוצג בלי רצועת המחיר
            shop: Boolean(a.landing?._shopProduct),
        }));
    } catch (err) {
        console.warn('layout: loading approved ads failed', err);
    }

    return {
        user: u
            ? {
                id: u.id,
                email: u.email,
                username: u.username,
                // שם תצוגה אמיתי אם קיים בסכמה (אחרת ניגזר באתר מהאימייל)
                name: u.name ?? u.fullName ?? u.firstname ?? null,
                // תמונת פרופיל (Strapi המשותף / Google) - לתצוגה בהדר
                avatar_url: u.avatar_url ?? u.picture ?? u.avatar ?? null,
                // במצב "תצוגת משתמש רגיל" (viewAs.js) התפקיד לא נחשף לדפדפן
                app_role: viewingAsUser() ? null : (u.app_role ?? null),
            }
            : null,
        // דגלי ההרשאה נגזרים כאן ולא בדפדפן: $lib/auth.js מייבא משתני
        // סביבה פרטיים ואי אפשר לייבא אותו לתוך קומפוננטה. ההדר צריך רק
        // לדעת אם להציג את הקישור לפאנל.
        isAdmin: isAdmin(u),
        superAdmin: isSuperAdmin(u),
        adminAlerts: { ads: await adsPendingP },
        // קוד Google Authenticator אומת - גלגל השיניים נכנס ישר למצב עריכה
        editVerified: await isTotpVerified({ locals, cookies }),
        approvedAds,
        // כיתובים שנערכו בפאנל - נכנסים ל-$t דרך textOverrides (ראו siteTexts.js)
        siteTexts: (await getSiteContent({ fetch })).texts,
        // טקסטים שנערכו בגלגל ⚙️ בלי מפתח בקוד - מוחלים בדפדפן (ראו textReplace.js)
        siteReplace: (await getSiteContent({ fetch })).replace,
    };
}

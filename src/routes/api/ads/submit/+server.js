import { json, error } from '@sveltejs/kit';
import { submitAd } from '$lib/server/adsStore.js';
import { isOwnerCode, notifyOwnerCodeUse, notifyAdminsNewAd } from '$lib/server/adsCode.js';
import { normalizePlanDays } from '$lib/adPlans.js';
import { isSuperAdmin } from '$lib/auth.js';
import { parseAdStyle } from '$lib/adStyle.js';
import { StrapiError, failReason } from '$lib/strapi.js';
import { clip, fitUrl, fitEmail } from '$lib/fieldLimits.js';

// שדות string ב-Strapi (כותרת, כפתור, גרדיאנט) מוגבלים ל-255 תווים. הבילדר חותך
// בעצמו (maxlength), אבל השרת לא סומך על הדפדפן: ערך ארוך הוא 500 גנרי והמודעה
// כולה אובדת. כאן חותכים במקום להיכשל.
const TITLE_MAX = 120;
const CTA_MAX = 120;
const GRADIENT_MAX = 255;
const LINK_MAX = 500; // בתוך ה-landing (json) - אין הגבלת עמודה, אבל קישור של אלפי תווים הוא זבל

const REQUIRED_LABELS = { title: 'כותרת', subtitle: 'סלוגן', mainImage: 'תמונה ראשית', gradient: 'צבע הכרטיס' };

// קליטת פרסומת חדשה מה-builder - נשמרת ב-Strapi במצב "ממתינה לאישור".
// האישור עצמו ידני. חובה להיות מחובר: מודעה בלי submitted_by היא מודעה בלי
// בעלים — המפרסם לא יוכל לעולם לראות את הביצועים שלה, לערוך אותה או לחדש.
export async function POST({ request, fetch, locals }) {
    const user = locals.user;
    if (!user) {
        throw error(401, 'צריך להתחבר לפני השליחה — כך הפרסומת נשמרת על החשבון שלכם ותוכלו לעקוב אחריה ולערוך אותה');
    }

    let payload;
    try {
        payload = await request.json();
    } catch {
        throw error(400, 'גוף הבקשה חייב להיות JSON תקין');
    }

    // פרסומת מוכנה (תמונה גמורה מהמפרסם): הטקסט בתוך התמונה, אין סלוגן לדרוש
    const readyMade = payload?.landing?._adStyle?.readyMade === true;
    for (const [k, label] of Object.entries(REQUIRED_LABELS)) {
        if (readyMade && k === 'subtitle') continue;
        if (!payload?.[k] || typeof payload[k] !== 'string' || !payload[k].trim()) {
            throw error(400, `חסר למלא: ${label}`);
        }
    }
    if (!payload.landing || typeof payload.landing !== 'object') {
        throw error(400, 'חסר תוכן דף הנחיתה - חזרו לעריכה ומלאו אותו');
    }

    // הקוד מאומת כאן, בשרת — לא סומכים על דגל payment מהדפדפן
    const usedOwnerCode = isOwnerCode(payload.ownerCode);
    const requestedDurationDays = normalizePlanDays(payload.requestedDurationDays);
    // העיצוב מהבילדר (צורת ומיקום הלוגו, גובה הרצועה, צבע הכותרת) - מנורמל
    // כאן כי חלק ממנו נכנס ל-style inline בטור הפרסומות
    const adStyle = parseAdStyle(payload.landing._adStyle);
    // קישור בלי https:// נפתח בדף המודעה כנתיב יחסי (כפתור שבור) - מתאימים אותו;
    // מה שלא ניתן להתאים מושמט, והמודעה נשמרת עם כל השאר
    const website = payload.landing.website ? fitUrl(payload.landing.website, LINK_MAX) : '';
    const landingEmail = payload.landing.email ? fitEmail(payload.landing.email) : '';

    const submission = {
        submittedBy: {
            id: String(user.id ?? ''),
            email: user.email ?? '',
            name: user.username ?? user.name ?? '',
        },
        title: clip(payload.title, TITLE_MAX),
        subtitle: typeof payload.subtitle === 'string' ? payload.subtitle : '',
        // עריכה של פרסומת קיימת: המזהה נבדק ב-submitAd מול זהות
        // המפרסם, ומזהה שאינו שלו נכנס כפרסומת חדשה במקום להחליף.
        // סופר-אדמין רשאי לערוך גם פרסומת של מפרסם אחר.
        editOfAdId: typeof payload.editOfAdId === 'string' ? payload.editOfAdId : '',
        anyOwner: isSuperAdmin(user),
        payment: usedOwnerCode ? 'code' : 'pending',
        requestedDurationDays,
        hoverText: payload.hoverText ?? '',
        cta: clip(payload.cta ?? '', CTA_MAX),
        gradient: clip(payload.gradient, GRADIENT_MAX),
        logo: payload.logo ?? '',
        mainImage: payload.mainImage,
        mainImageFit: payload.mainImageFit,
        // התמונה הייעודית לנייד (אופציונלית) - רק data URI של תמונה,
        // כי היא מוגשת אחר כך מכתובת באתר
        mobileImage:
            typeof payload.mobileImage === 'string' && payload.mobileImage.startsWith('data:image/')
                ? payload.mobileImage
                : '',
        mobileImageFit: payload.mobileImageFit,
        landing: {
            headline: payload.landing.headline ?? '',
            pitch: payload.landing.pitch ?? '',
            extended: payload.landing.extended ?? '',
            image: payload.landing.image ?? '',
            advantages: [
                payload.landing.advantages?.[0] ?? '',
                payload.landing.advantages?.[1] ?? '',
                payload.landing.advantages?.[2] ?? '',
            ],
            uniqueness: payload.landing.uniqueness ?? '',
            phone: payload.landing.phone ?? '',
            whatsapp: payload.landing.whatsapp ?? '',
            website,
            email: landingEmail,
            address: payload.landing.address ?? '',
            hours: payload.landing.hours ?? '',
            products: Array.isArray(payload.landing.products) ? payload.landing.products : [],
            ...(adStyle ? { _adStyle: adStyle } : {}),
        },
    };

    // מה נשלח - אורכים ומשקלים בלבד, בלי תוכן אישי. כשכתיבה נכשלת אפשר לשחזר
    // מה הגיע למאגר בלי לנחש (כך נפל אינדקס על קישור של 480 תווים בלי שאיש ראה)
    const len = (/** @type {unknown} */ v) => String(v ?? '').length;
    const summary = JSON.stringify({
        user: submission.submittedBy.id,
        edit: Boolean(submission.editOfAdId),
        lens: {
            title: len(payload.title),
            subtitle: len(payload.subtitle),
            hover: len(payload.hoverText),
            cta: len(payload.cta),
            gradient: len(payload.gradient),
            logo: len(payload.logo),
            mainImage: len(payload.mainImage),
            mobileImage: len(payload.mobileImage),
            landingJson: len(JSON.stringify(payload.landing)),
        },
        dropped: [payload.landing.website && !website ? 'website' : '', payload.landing.email && !landingEmail ? 'email' : ''].filter(Boolean),
    });

    // ניסיון שני אחרי 5xx של המאגר (השרת נכשל במפורש) - לא אחרי תקרת זמן, שבה
    // ייתכן שהמודעה כן נשמרה והניסיון החוזר היה יוצר כפילות
    /** @type {Awaited<ReturnType<typeof submitAd>> | undefined} */
    let ad;
    /** @type {unknown} */
    let lastErr;
    for (let attempt = 0; attempt < 2 && !ad; attempt++) {
        if (attempt > 0) await new Promise((r) => setTimeout(r, 1500));
        try {
            ad = await submitAd(submission, { fetch });
        } catch (err) {
            lastErr = err;
            if (!(err instanceof StrapiError && err.status >= 500)) break;
            console.warn('ads/submit strapi 5xx, attempt', attempt + 1, failReason(err));
        }
    }
    if (!ad) {
        console.error('ads/submit failed:', lastErr, summary);
        // תקרת koa-body של Strapi (~1MB) — שגיאה שהמפרסם יכול לתקן בעצמו
        if (lastErr instanceof Error && lastErr.message.includes('failed: 413')) {
            throw error(413, 'התמונות כבדות מדי - הקטינו תמונה ונסו שוב');
        }
        throw error(502, 'השליחה נכשלה - הטיוטה נשמרה אצלכם, נסו שוב בעוד רגע');
    }

    // התראות לא חוסמות ולא מפילות: המודעה כבר נשמרה, ושליחה "שנכשלה" למפרסם
    // שהמודעה שלו במאגר הייתה גורמת לו לשלוח שוב ולהכפיל אותה
    try {
        // התראה על *כל* בקשת פרסום — קודם היא נשלחה רק על שימוש בקוד בעלים,
        // כך שמפרסם רגיל הגיש פרסומת ואיש לא ידע עליה.
        await notifyAdminsNewAd({
            adTitle: submission.title,
            durationDays: requestedDurationDays,
            usedOwnerCode,
            replacesTitle: ad.replacesTitle,
            submitter: { name: user.username ?? user.name ?? '', email: user.email ?? '' },
        });
        // התראה נפרדת על שימוש בקוד — נשמרת כדי לא לאבד את ההתראה הייעודית
        if (usedOwnerCode) {
            await notifyOwnerCodeUse({
                adTitle: submission.title,
                durationDays: requestedDurationDays,
                submitter: { name: user.username ?? user.name ?? '', email: user.email ?? '' },
            });
        }
    } catch (err) {
        console.error('ads/submit: ad saved but admin notification failed:', err, 'ad=' + ad.id);
    }
    // isUpdate מנסח את מסך התודה: "העדכון נשלח" ולא "הפרסומת נשלחה",
    // כי מה שרץ על האתר נשאר באוויר עד שהאדמין יאשר את החדשה.
    return json({ ok: true, id: ad.id, status: ad.status, isUpdate: Boolean(ad.replacesAdId) });
}

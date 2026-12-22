// ============================================================
// joinForms.js — הגדרת טפסי ההצטרפות של האתר (במקום טפסי גוגל).
//
// מקור אמת יחיד: הרכיב שמציג את הטופס (JoinForm.svelte) והשרת שמאמת
// אותו (/api/leads) קוראים את אותה הגדרה, כך שהתוויות שנשמרות בליד
// נקבעות כאן ולא מגיעות מהדפדפן.
//
// שדה עם core נשמר בעמודה משלו בליד (שם, נייד, מייל, עיר, כתובת, חברה) -
// לפיהם מסננים ומחפשים במסך הלידים. שאר השדות נשמרים כ"תשובות".
//
// בכוונה אין כאן תעודת זהות: נתון רגיש שלא נאסף באתר. כשחברת הדלק צריכה
// אותו לבדיקת אשראי, הנציג מבקש אותו בשיחה.
//
// הקובץ נטען גם בדפדפן — אסור לייבא לכאן מודולי $lib/server.
// ============================================================

import { clip, fitEmail, fitNumber } from '$lib/fieldLimits.js';

/**
 * @typedef {Object} JoinField
 * @property {string} key
 * @property {string} label
 * @property {string} [short] שם קצר להודעה "חסר למלא: ..." כשהתווית ארוכה
 * @property {'text'|'tel'|'email'|'number'|'select'|'radio'|'textarea'|'date'|'check'} type
 * @property {boolean} [required]
 * @property {string[]} [options]
 * @property {'full_name'|'phone'|'email'|'city'|'address'|'company'} [core]
 * @property {string} [placeholder]
 * @property {string} [autocomplete]
 * @property {boolean} [half] חצי רוחב במסך רחב - שני שדות בשורה
 */

/**
 * @typedef {Object} JoinForm
 * @property {string} title
 * @property {string} [intro]
 * @property {JoinField[]} fields
 */

/** @type {JoinField} */
const NAME = { key: 'full_name', label: 'שם פרטי ומשפחה', type: 'text', required: true, core: 'full_name', autocomplete: 'name', half: true };
/** @type {JoinField} */
const PHONE = { key: 'phone', label: 'מספר נייד', type: 'tel', required: true, core: 'phone', autocomplete: 'tel', placeholder: '05X-XXXXXXX', half: true };
/** @type {JoinField} */
const EMAIL = { key: 'email', label: 'אימייל', type: 'email', core: 'email', autocomplete: 'email', half: true };
/** @type {JoinField} */
const CITY = { key: 'city', label: 'עיר', type: 'text', required: true, core: 'city', autocomplete: 'address-level2', half: true };

const range = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => String(i + 1));

/** @param {string} fuelName */
const fuelFields = (fuelName) => [
    NAME,
    PHONE,
    EMAIL,
    CITY,
    /** @type {JoinField} */ ({ key: 'neighborhood', label: 'שכונה', type: 'text', half: true }),
    /** @type {JoinField} */ ({ key: 'address', label: 'רחוב ומספר בית (לחשבונית)', type: 'text', required: true, core: 'address', autocomplete: 'street-address', half: true }),
    /** @type {JoinField} */ ({ key: 'vehicles', label: 'מספר דלקנים (רכבים)', type: 'select', required: true, options: range(5), half: true }),
    /** @type {JoinField} */ ({ key: 'liters', label: `ליטר ${fuelName} בממוצע בחודש`, type: 'number', required: true, half: true }),
];

/** @type {Record<string, JoinForm>} */
const FORMS = {
    cellular: {
        title: 'הצטרפות לקבוצת הסלולר',
        intro: 'מומלץ לבחור חברה לפי הקליטה הטובה ביותר באזור שלכם.',
        fields: [
            { key: 'company', label: 'חברת הסלולר', type: 'radio', required: true, core: 'company', options: ['רמי לוי', 'וויקום', 'אקס פון'] },
            NAME,
            PHONE,
            EMAIL,
            { key: 'lines', label: 'מספר קווים', type: 'select', required: true, options: range(10), half: true },
            { key: 'city', label: 'עיר ושכונה (למשלוח הסים)', type: 'text', required: true, core: 'city', autocomplete: 'address-level2', half: true },
            { key: 'address', label: 'רחוב, מספר בניין ודירה', type: 'text', required: true, core: 'address', autocomplete: 'street-address', half: true },
            { key: 'saving', label: 'כמה ייחסך לכם בחודש לכל קו? (₪)', type: 'number', half: true },
            { key: 'renewal_ok', label: 'אני מאשר/ת להמשיך אחרי 11 חודשים במחיר זה, או במחיר זול יותר שהקבוצה תשיג', short: 'אישור המשך אחרי 11 חודשים', type: 'check', required: true },
        ],
    },
    fuel: {
        title: 'הצטרפות להנחה בדלק',
        intro: 'הנחה קבועה לליטר בנזין במאות תחנות. דמי התקנה: 0 ₪.',
        fields: fuelFields('בנזין'),
    },
    'fuel:diesel': {
        title: 'הצטרפות להנחה בסולר',
        intro: 'ההנחה מתעדכנת בכל חודש ומתפרסמת בקבוצת הוואטסאפ.',
        fields: fuelFields('סולר'),
    },
    carInsurance: {
        title: 'בקשה להצעת ביטוח רכב קבוצתי',
        intro: 'נציג יחזור אליכם עם הצעה אישית. המעבר נעשה במועד חידוש הפוליסה.',
        fields: [
            NAME,
            PHONE,
            EMAIL,
            CITY,
            { key: 'insurance_type', label: 'סוג הביטוח', type: 'select', options: ['מקיף', "צד ג'", 'חובה בלבד'], half: true },
            { key: 'renewal_date', label: 'מועד חידוש הפוליסה', type: 'date', half: true },
            { key: 'notes', label: 'פרטי הרכב / הערות', type: 'textarea' },
        ],
    },
    mortgage: {
        title: 'בדיקת מיחזור משכנתא',
        intro: 'פתיחת תיק ובדיקה: 0 ₪. נציג יחזור אליכם בימים הקרובים.',
        fields: [
            NAME,
            PHONE,
            EMAIL,
            CITY,
            { key: 'neighborhood', label: 'שכונה', type: 'text', half: true },
            { key: 'owns_property', label: 'יש נכס בבעלותי', type: 'select', required: true, options: ['כן', 'לא'], half: true },
            { key: 'mortgage_amount', label: 'גובה המשכנתא הקיימת (₪)', type: 'number', required: true, half: true },
            { key: 'monthly_payment', label: 'החזר חודשי (₪)', type: 'number', required: true, half: true },
            { key: 'other_loans', label: 'יש הלוואות נוספות', type: 'select', required: true, options: ['כן', 'לא'], half: true },
            { key: 'other_loans_payment', label: 'החזר חודשי להלוואות הנוספות (₪)', type: 'number', half: true },
        ],
    },
    // "הצע רכישה קבוצתית" שבתחתית האתר
    offer: {
        title: 'הצעה לרכישה קבוצתית חדשה',
        intro: 'ספק או חבר עם רעיון? ספרו לנו ונחזור אליכם.',
        fields: [
            NAME,
            PHONE,
            EMAIL,
            { key: 'business', label: 'שם העסק / החברה', type: 'text', half: true },
            { key: 'offer', label: 'מה ההצעה?', type: 'textarea', required: true },
        ],
    },
};

/** טופס כללי - לכל עסקה שעדיין אין לה טופס ייעודי. */
/** @type {JoinForm} */
const GENERIC = {
    title: 'השארת פרטים להצטרפות',
    fields: [NAME, PHONE, EMAIL, CITY, { key: 'notes', label: 'הערות', type: 'textarea' }],
};

export const OFFER_SLUG = 'offer';

/**
 * זמני (22.12.2026, בקשת המנהל): כפתורי ההצטרפות פותחים את טפסי גוגל, שהתשובות
 * שלהם נרשמות בשיטס, ולא את JoinForm. false = חזרה לטופס של האתר.
 * הקישורים של העסקאות: join_link / join_link_diesel ב-campaigns.js.
 */
export const USE_GOOGLE_FORMS = true;
export const OFFER_GOOGLE_FORM =
    'https://docs.google.com/forms/d/e/1FAIpQLSeK7H6wdZnAddeD7TuQwutsEYAT3AKkMh6L82gX797DVw8sRQ/viewform?usp=dialog';

/**
 * @param {string} slug
 * @param {string} [variant]
 * @returns {JoinForm}
 */
export function joinFormFor(slug, variant = '') {
    return (variant && FORMS[`${slug}:${variant}`]) || FORMS[slug] || GENERIC;
}

/** נייד ישראלי מנורמל ל-05XXXXXXXX, או null. @param {unknown} v */
export function normalizeMobile(v) {
    let d = String(v ?? '').replace(/\D/g, '');
    if (d.startsWith('972')) d = '0' + d.slice(3);
    return /^05\d{8}$/.test(d) ? d : null;
}

/** האורך המרבי של שדה טקסט / תיבת טקסט בטופס (תואם maxlength ב-JoinForm וליד ב-Strapi) */
export const JOIN_TEXT_MAX = 160;
export const JOIN_TEXTAREA_MAX = 500;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NUMBER_RE = /^\d{1,9}(\.\d{1,2})?$/;

/**
 * מתאים את הערכים לצורה שהשרת והמאגר מקבלים - במקום לחסום. אותו קוד בדפדפן
 * ובשרת. שדה שהמשתמש לא חייב למלא ולא נראה תקין (מייל שבור, מספר חסר
 * משמעות) לא מפיל את הפנייה: הוא מושמט, והפנייה נשמרת עם כל השאר.
 *
 *   • טקסט: נחתך לאורך המותר.
 *   • מייל: הכתובת נחלצת מטקסט מודבק ("דנה <dana@gmail.com>").
 *   • נייד: מנורמל ל-05XXXXXXXX ("+972-50-123-4567").
 *   • מספר: "800,000" / "₪ 1,500" / "12 ש"ח" ← "800000" / "1500" / "12".
 * שדה חובה שלא ניתן להתאים נשאר כמו שהוא — validateJoin יסביר מה לתקן.
 *
 * @param {JoinForm} form
 * @param {Record<string, unknown>} values
 * @returns {{ values: Record<string, any>, notes: string[] }} notes: שדות שהותאמו או הושמטו, למשתמש וליומן
 */
export function fitJoinValues(form, values) {
    /** @type {Record<string, any>} */
    const out = { ...(values ?? {}) };
    /** @type {string[]} */
    const notes = [];
    for (const f of form.fields) {
        const raw = values?.[f.key];
        if (f.type === 'check') {
            out[f.key] = raw === true;
            continue;
        }
        const max = f.type === 'textarea' ? JOIN_TEXTAREA_MAX : JOIN_TEXT_MAX;
        const whole = String(raw ?? '').trim();
        let v = clip(raw, max);
        if (whole.length > max) notes.push(`${f.label} (נחתך)`);
        /** שדה אופציונלי שלא ניתן לשמור — מושמט ומודיעים */
        const drop = () => {
            if (f.required) return;
            notes.push(`${f.label} (לא נשמר - לא נראה תקין)`);
            v = '';
        };
        if (v) {
            if (f.type === 'email') {
                const e = fitEmail(v);
                if (e) v = e;
                else drop();
            } else if (f.type === 'tel') {
                const m = normalizeMobile(v);
                if (m) v = m;
                else drop();
            } else if (f.type === 'number') {
                const n = fitNumber(v);
                if (NUMBER_RE.test(n)) v = n;
                else drop();
            } else if (f.type === 'date') {
                if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) drop();
            } else if (f.options && !f.options.includes(v)) {
                drop();
            }
        }
        out[f.key] = v;
    }
    return { values: out, notes };
}

/** שם קצר לשדה לפי המפתח - להודעות "חסר למלא: ...". @param {JoinForm} form @param {string} key */
export function joinFieldLabel(form, key) {
    const f = form.fields.find((x) => x.key === key);
    return f?.short ?? f?.label ?? key;
}

/**
 * אימות ערכי הטופס מול ההגדרה - אותו קוד בדפדפן ובשרת. מריצים אותו אחרי
 * fitJoinValues: מה שנשאר כאן הוא רק מה שחייב תיקון של המשתמש (שדה חובה
 * חסר או לא תקין).
 * @param {JoinForm} form
 * @param {Record<string, unknown>} values
 * @returns {Record<string, string>} שגיאה לכל שדה שנכשל (ריק = תקין)
 */
export function validateJoin(form, values) {
    /** @type {Record<string, string>} */
    const errors = {};
    for (const f of form.fields) {
        const raw = values?.[f.key];
        if (f.type === 'check') {
            if (f.required && raw !== true) errors[f.key] = 'נדרש אישור';
            continue;
        }
        const v = String(raw ?? '').trim();
        if (!v) {
            if (f.required) errors[f.key] = 'שדה חובה';
            continue;
        }
        if (v.length > (f.type === 'textarea' ? JOIN_TEXTAREA_MAX : JOIN_TEXT_MAX)) errors[f.key] = 'הטקסט ארוך מדי';
        else if (f.core === 'full_name' && v.length < 2) errors[f.key] = 'נא למלא שם מלא';
        else if (f.type === 'tel' && !normalizeMobile(v)) errors[f.key] = 'מספר נייד לא תקין - כך נראה מספר תקין: 050-1234567';
        else if (f.type === 'email' && !EMAIL_RE.test(v)) errors[f.key] = 'כתובת מייל לא תקינה - כך נראית כתובת תקינה: name@gmail.com';
        else if (f.type === 'number' && !NUMBER_RE.test(v)) errors[f.key] = 'נא להזין מספר (למשל 1500)';
        else if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors[f.key] = 'תאריך לא תקין';
        else if (f.options && !f.options.includes(v)) errors[f.key] = 'נא לבחור מהרשימה';
    }
    return errors;
}

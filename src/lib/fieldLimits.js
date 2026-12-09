// ============================================================
// fieldLimits.js — התאמת קלט לאורך ולצורה שהמאגר מקבל, במקום לחסום.
//
// עמודת string ב-Strapi מוגבלת ל-255 תווים (text — בלי הגבלה). ערך ארוך
// יותר לא נדחה בצורה מסודרת: מסד הנתונים נכשל ו-Strapi מחזיר 500 גנרי,
// והשמירה כולה נופלת בגלל שדה אחד (כך נפלה הגשת עסק באינדקס עם קישור
// וואטסאפ של 480 תווים). לכן שדה לא קריטי לעולם לא מפיל שמירה: מתאימים
// אותו (חותכים / מחלצים קישור או מייל מטקסט מודבק / מנקים מספר) ושומרים.
//
// הקובץ נטען גם בדפדפן וגם בשרת — אסור לייבא לכאן מודולי $lib/server.
// ============================================================

export const STRING_MAX = 255;

/** תווי בקרה (חוץ מירידת שורה וטאב) — מקלדות וקלטים מודבקים מביאים אותם */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
/** סימוני כיווניות שמוסתרים לעין ומשבשים התאמה (נוספים בהעתקה מוואטסאפ) */
const BIDI_MARKS = /[‎‏‪-‮⁦-⁩﻿]/g;

/**
 * טקסט נקי וחתוך לאורך מותר.
 * @param {unknown} value
 * @param {number} [max]
 */
export function clip(value, max = STRING_MAX) {
	return String(value ?? '')
		.replace(CONTROL_CHARS, '')
		.trim()
		.slice(0, max);
}

/** דומיין חשוף ("my-site.co.il/page") — בלי סכמה. אות אחרונה אחרי נקודה: 2 תווים ומעלה */
const BARE_DOMAIN =
	/^(?:www\.)?[a-z0-9֐-׿-]+(?:\.[a-z0-9֐-׿-]+)*\.[a-z֐-׿]{2,}(?::\d+)?(?:[/?#]\S*)?$/i;

/**
 * קישור מתוך מה שהמשתמש הקליד או הדביק. מי שהדביק הודעה שלמה ("הנה האתר
 * שלי https://x.co/y תודה") מקבל את הקישור עצמו; כתובת בלי https:// מקבלת
 * אותו. אם היא עדיין ארוכה מדי — בלי פרמטרי השאילתה; ואם גם זה ארוך —
 * מחזיר '' (הקישור לא נשמר, השאר כן).
 * @param {unknown} raw
 * @param {number} [max]
 * @returns {string} קישור תקין (https?://...) או ''
 */
export function fitUrl(raw, max = STRING_MAX) {
	const text = String(raw ?? '')
		.replace(CONTROL_CHARS, '')
		.replace(BIDI_MARKS, '')
		.trim();
	if (!text) return '';
	let url = text.match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? '';
	if (!url) {
		const bare = text.split(/\s+/).find((t) => BARE_DOMAIN.test(t));
		if (bare) url = `https://${bare}`;
	}
	// פיסוק שנצמד לקישור בסוף משפט ("...x.co/y.") אינו חלק ממנו
	url = url.replace(/[.,;:!?)\]}'"]+$/, '');
	if (!/^https?:\/\/[^/?#\s]+/i.test(url)) return '';
	if (url.length > max) url = url.split(/[?#]/)[0];
	return url.length > max ? '' : url;
}

/**
 * כתובת מייל מתוך טקסט שהוקלד או הודבק ("שם <a@b.com>", רווחים, נקודה
 * בסוף משפט). '' אם אין בו כתובת.
 * @param {unknown} raw
 * @param {number} [max]
 */
export function fitEmail(raw, max = 120) {
	const text = String(raw ?? '')
		.replace(CONTROL_CHARS, '')
		.replace(BIDI_MARKS, '');
	const hit = text.match(/[^\s<>()[\]"',;:]+@[^\s<>()[\]"',;:]+\.[^\s<>()[\]"',;:.]{2,}/)?.[0] ?? '';
	return hit.length > 0 && hit.length <= max && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(hit) ? hit : '';
}

/**
 * מספר מתוך מה שהוקלד: "800,000", "₪ 1,500", "12 ש"ח", "2,5" ← "800000",
 * "1500", "12", "2.5". '' אם אין בו ספרות.
 * @param {unknown} raw
 */
export function fitNumber(raw) {
	const text = String(raw ?? '')
		.replace(BIDI_MARKS, '')
		.replace(/[\s ]/g, '');
	let n = text.match(/\d[\d,.]*/)?.[0] ?? '';
	if (!n) return '';
	n = n.replace(/[.,]+$/, '');
	if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(n)) n = n.replace(/,/g, ''); // 1,234,567 / 1,234.50
	else if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(n)) n = n.replace(/\./g, '').replace(',', '.'); // 1.234.567
	else if (/^\d+,\d{1,2}$/.test(n)) n = n.replace(',', '.'); // 2,5
	else n = n.replace(/,/g, '');
	return n;
}

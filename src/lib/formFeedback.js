// ============================================================
// formFeedback.js — משוב בטופס שגם דפדפן-פנים של וואטסאפ/טלגרם מציג.
//
// הבעיה: בועת האימות של הדפדפן (required / type=email) לא מוצגת בדפדפני
// הפנים של וואטסאפ וטלגרם, ושם נפתחים רוב הקישורים שלנו. הלחיצה על
// "שליחה" נראית כאילו לא עשתה כלום. לכן הטפסים עם `novalidate`, ובדיקה
// שלנו: מונים מה חסר, מציגים את זה ליד הכפתור, וגוללים אליו.
//
// הקובץ נטען רק בדפדפן (נוגע ב-DOM בקריאה, לא בייבוא).
// ============================================================

/**
 * שדות שהדפדפן מסמן כלא תקינים (required / type / minlength ...). בכוונה
 * לא `:invalid` לבד — הוא תופס גם את ה-form וה-fieldset עצמם.
 * @param {HTMLFormElement | null | undefined} form
 * @returns {(HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement)[]}
 */
export function invalidControls(form) {
	return /** @type {any[]} */ ([
		...(form?.querySelectorAll('input:invalid, select:invalid, textarea:invalid') ?? [])
	]);
}

/**
 * שם קצר ומובן לשדה, להודעה "חסר למלא: ...". מתוך data-label, ואם אין —
 * aria-label / placeholder / name.
 * @param {HTMLElement} el
 */
export function controlLabel(el) {
	const e = /** @type {HTMLInputElement} */ (el);
	return (
		el.dataset.label ||
		el.getAttribute('aria-label') ||
		e.placeholder ||
		e.name ||
		'שדה חובה שלא מולא'
	);
}

/**
 * מה לכתוב על שדה לא תקין: חסר — השם בלבד; מולא לא תקין — השם ו"(לא נראה תקין)".
 * @param {HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement} el
 */
export function describeInvalid(el) {
	const label = controlLabel(el);
	const v = el.validity;
	if (v.valueMissing) return label;
	if (v.typeMismatch || v.patternMismatch) return `${label} (לא נראה תקין)`;
	if (v.tooShort) return `${label} (קצר מדי)`;
	return label;
}

/**
 * גולל אל אלמנט המשוב ומציג אותו במרכז המסך — כך מי שלחץ על הכפתור רואה
 * מה קרה, גם כשהמשוב ממוקם בראש הדף או הטופס ארוך.
 * @param {string} id
 */
export function revealById(id) {
	const el = document.getElementById(id);
	el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
	return el;
}

/**
 * גולל אל אלמנט ומהבהב אותו (כתום) כמה פעמים — לתיבת אישור שלא סומנה.
 * הקלאס `fx-blink` מוגדר בסגנון של הרכיב שקורא לפונקציה.
 * @param {Element | null | undefined} el
 */
export function blinkAttention(el) {
	if (!el) return;
	el.scrollIntoView({ block: 'center', behavior: 'smooth' });
	el.classList.remove('fx-blink');
	void /** @type {HTMLElement} */ (el).offsetWidth; // מאפס את האנימציה אם כבר רצה
	el.classList.add('fx-blink');
	setTimeout(() => el.classList.remove('fx-blink'), 3400);
}

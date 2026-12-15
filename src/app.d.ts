// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			// המשתמש המאומת מ-Strapi (נקבע ב-hooks.server.js) - null כשלא מחובר
			user: Record<string, any> | null;
			// ה-JWT של המשתמש מול Strapi - להעברה כ-Bearer בבקשות מאומתות
			jwt: string | null;
			/** "צפה כ…" (lib/server/viewAs.js): הזהות האמיתית של המנהל/ת בזמן צפייה */
			realUser?: Record<string, any> | null;
			/** "צפה כ…": איך צופים בבקשה הזאת — גולש מחובר או אורח. לקריאה בלבד (jwt = של "גולש לדוגמה", רק ב-GET) */
			viewAs?: { mode: 'member' | 'guest'; name: string };
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};

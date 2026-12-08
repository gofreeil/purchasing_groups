import { redirect } from '@sveltejs/kit';
import { AUTH_COOKIE, authCookieOptions } from '$lib/auth.js';
import { markSignedOut } from '$lib/server/signedOut.js';
import { forgetSession } from '$lib/server/ownSession.js';

export function POST({ url, cookies }) {
    cookies.delete(AUTH_COOKIE, authCookieOptions(url));
    markSignedOut(cookies, url);
    forgetSession(cookies);
    throw redirect(303, url.searchParams.get('returnTo') || '/');
}

export function GET({ url, cookies }) {
    cookies.delete(AUTH_COOKIE, authCookieOptions(url));
    markSignedOut(cookies, url);
    forgetSession(cookies);
    throw redirect(303, url.searchParams.get('returnTo') || '/');
}

<script>
	// MobileAdPopup — פרסומת משלמת בנייד, מצוירת מאותו כרטיס משותף
	// (MobileAdCard) שהמפרסם עורך בשלב 7 בבילדר. קריאה בלבד כאן.
	// טריגר עדין בכוונה: פעם אחת בלבד לכל ביקור (sessionStorage), בנייד בלבד,
	// ורק אחרי הניווט הראשון של הגולש בתוך האתר - לא בטעינה ראשונה ולא בכל דף.
	// נסגר בלחיצה על הכפתור העגול, או אוטומטית אחרי COUNTDOWN שניות.
	import { onDestroy } from "svelte";
	import { afterNavigate } from "$app/navigation";
	import MobileAdCard from "$lib/components/MobileAdCard.svelte";
	import { parseAdStyle, legacyAdStyle } from "$lib/adStyle.js";
	import { parseAdImageFit } from "$lib/adImageFit.js";

	/** @type {{ approvedAds?: any[] }} */
	let { approvedAds = [] } = $props();

	const COUNTDOWN = 5;
	const SEEN_KEY = "mobile_ad_popup_seen_v1";

	/** @type {any | null} */
	let ad = $state(null);
	let countdown = $state(COUNTDOWN);
	/** @type {ReturnType<typeof setInterval> | undefined} */
	let timer;

	function close() {
		ad = null;
		clearInterval(timer);
	}

	function alreadySeen() {
		try {
			return sessionStorage.getItem(SEEN_KEY) === "1";
		} catch {
			return true;
		}
	}

	afterNavigate((nav) => {
		// רק ניווט של הגולש בתוך האתר (לא טעינה ראשונה), פעם אחת לביקור
		if (nav.type === "enter" || ad || alreadySeen()) return;
		if (typeof window === "undefined" || !window.matchMedia("(max-width: 768px)").matches) return;
		const path = nav.to?.url.pathname ?? "";
		if (path.startsWith("/admin") || path.startsWith("/ads/") || path.startsWith("/advertise")) return;
		const pool = (approvedAds ?? []).filter((/** @type {any} */ a) => a.mainImage && !a.shop);
		if (!pool.length) return;
		try {
			sessionStorage.setItem(SEEN_KEY, "1");
		} catch {
			return;
		}
		ad = pool[Math.floor(Math.random() * pool.length)];
		countdown = COUNTDOWN;
		timer = setInterval(() => {
			countdown -= 1;
			if (countdown <= 0) close();
		}, 1000);
	});

	onDestroy(() => clearInterval(timer));
</script>

{#if ad}
	<div class="mp-backdrop" role="dialog" aria-modal="true">
		<button type="button" class="mp-scrim" aria-label="✕" onclick={close}></button>
		<div class="mp-card">
			{#if parseAdStyle(ad.adStyle)?.readyMade}
			<!-- פרסומת מוכנה: התמונה שהמפרסם עיצב (ריבוע 1:1, READY_MADE_MOBILE)
			     כמו שהיא, וכולה קישור. בלי קובץ לנייד מוצג קובץ המחשב, מוקטן. -->
			<div class="mp-ready">
				<button type="button" class="mp-close" onclick={close} aria-label="סגור">{countdown}</button>
				<a href={`/ads/${ad.id}`} onclick={close} aria-label={ad.title} class="mp-ready-link">
					<img src={ad.mobileImage || ad.mainImage} alt={ad.title} />
				</a>
			</div>
			{:else}
			<MobileAdCard
				title={ad.title}
				subtitle={ad.subtitle ?? ""}
				cta={ad.cta ?? ""}
				image={ad.mobileImage || ad.mainImage}
				imageFit={parseAdImageFit(ad.mobileImage && ad.mobileImageFit ? ad.mobileImageFit : ad.mainImageFit)}
				logo={ad.logo ?? ""}
				gradient={ad.gradient}
				st={parseAdStyle(ad.adStyle) ?? legacyAdStyle(ad.title)}
				showCta={!!ad.cta}
				{countdown}
				onclose={close}
				href={`/ads/${ad.id}`}
				onctaclick={close}
			/>
			{/if}
		</div>
	</div>
{/if}

<style>
	.mp-backdrop {
		position: fixed; inset: 0; z-index: 1400; display: flex;
		align-items: center; justify-content: center; padding: 1rem;
	}
	.mp-scrim { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.7); border: 0; padding: 0; }
	.mp-card { position: relative; width: 100%; max-width: 384px; }
	.mp-ready { position: relative; border-radius: 1rem; overflow: hidden; box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.6); }
	.mp-ready-link { display: block; aspect-ratio: 1 / 1; width: 100%; background: #0f172a; }
	.mp-ready-link img { display: block; width: 100%; height: 100%; object-fit: contain; }
	.mp-close {
		position: absolute; top: 0.5rem; left: 0.5rem; z-index: 2;
		width: 2rem; height: 2rem; border-radius: 50%;
		display: flex; align-items: center; justify-content: center;
		background: rgba(0, 0, 0, 0.55); border: 1px solid rgba(255, 255, 255, 0.25);
		color: #fff; font-size: 0.8rem; font-weight: 700; cursor: pointer;
	}
	.mp-close:hover { background: rgba(0, 0, 0, 0.8); }
	@media (min-width: 769px) {
		.mp-backdrop { display: none; }
	}
</style>

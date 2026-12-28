<script>
    import { page } from '$app/stores';
    import { enhance } from '$app/forms';
    import { revealFlash } from '$lib/flashScroll.js';
    import { adminTiles } from '$lib/adminNav.js';
    import {
        STATUS_HE,
        fmtDate,
        fmtMoney,
        savedSoFar,
        daysLeft,
        humanDays,
        expiryState,
        activeMonths,
    } from '$lib/memberships.js';
    import AdScheduleTable from '$lib/components/AdScheduleTable.svelte';
    import AdDurationModal from '$lib/components/AdDurationModal.svelte';
    import AdPreviewLayer from '$lib/components/AdPreviewLayer.svelte';

    let { data, form } = $props();

    // הודעת "נשמר"/"נכשל" מוצגת בראש הדף - גוללים אליה כדי שמי שלחץ יראה מה קרה
    $effect(() => {
        if (form?.error || form?.message) revealFlash();
    });

    // שם תצוגה ידידותי — אותה לוגיקה כמו בהדר: לעולם לא מזהה אוטומטי
    // מסוג "google_1164663...".
    const AUTO_ID = /^(google|facebook|apple|community|local)[_-]/i;
    /** @param {string | null | undefined} s */
    const human = (s) => (!s || AUTO_ID.test(s) ? '' : s);
    let displayName = $derived.by(() => {
        const u = data?.user;
        if (!u) return '';
        const emailLocal = u.email && !AUTO_ID.test(u.email) ? u.email.split('@')[0] : '';
        return human(u.name) || emailLocal || human(u.username) || 'משתמש';
    });
    let initial = $derived((displayName || 'U').charAt(0).toUpperCase());

    let memberships = $derived(data.memberships ?? []);
    let summary = $derived(data.summary ?? { totalSaved: 0, monthlySaving: 0, activeCount: 0, totalCount: 0, expiringSoon: 0 });
    let campaigns = $derived(data.campaigns ?? []);
    let myAds = $derived(data.myAds ?? []);

    /** תווית המצב של פרסומת. "מאושרת" לבדה מטעה: פרסומת מאושרת יכולה
     *  להיות מושהית או פגת-תוקף, כלומר לא על האתר. @param {any} ad */
    function adState(ad) {
        if (ad.status === 'pending') return { label: 'ממתינה לאישור', tone: 'warn' };
        if (ad.status === 'rejected') return { label: 'נדחתה', tone: 'danger' };
        if (ad.paused) return { label: 'מושהית', tone: 'muted' };
        if (!ad.live) return { label: 'פג התוקף', tone: 'muted' };
        return { label: 'באוויר', tone: 'ok' };
    }
    // לאדמין: הפרסומות שאושרו מוצגות בשורות של טבלת התזמון (כמו בגמ"ח הארצי),
    // עם כל הניהול מהשורה; ממתינות/נדחות נשארות בשורות הרגילות שלמטה.
    let schedule = $derived(data.schedule ?? null);
    let scheduledIds = $derived(new Set((schedule?.rows ?? []).map((/** @type {any} */ s) => s.id)));
    let otherAds = $derived(myAds.filter((/** @type {any} */ a) => !scheduledIds.has(a.id)));
    let scheduleAdById = $derived(new Map((schedule?.ads ?? []).map((/** @type {any} */ a) => [a.id, a])));
    /** חלון הקציבה של הטבלה. @type {any} */
    let durationAd = $state(null);
    /** התצוגה המקדימה בריחוף/הקשה על הכותרת - כמו ב-/admin/ads. @type {any} */
    let preview = $state(null);
    /** תוצאת פעולה מהטבלה. הפעולות הן של /admin/ads, ו-SvelteKit לא מעדכן
     *  את form של דף אחר - לכן ההודעה נשמרת כאן. @type {{ ok: boolean, text: string } | null} */
    let adsFlash = $state(null);
    /** @param {any} result */
    function onAdsResult(result) {
        if (result.type === 'success') adsFlash = { ok: true, text: result.data?.message ?? 'בוצע ✅' };
        else if (result.type === 'failure') adsFlash = { ok: false, text: result.data?.error ?? 'הפעולה נכשלה' };
    }
    let tiles = $derived(adminTiles(Boolean(data.isAdmin), Boolean(data.superAdmin)));

    // "חבר מאז" — ההצטרפות הראשונה שלו לאיזושהי עסקה
    let memberSince = $derived(
        memberships.length
            ? memberships.reduce(
                  (/** @type {string} */ min, /** @type {any} */ m) =>
                      Date.parse(m.joinedAt) < Date.parse(min) ? m.joinedAt : min,
                  memberships[0].joinedAt,
              )
            : '',
    );

    // עסקאות שהוא עוד לא בפנים — ההזדמנות לחסוך יותר
    let notJoined = $derived(campaigns.filter((/** @type {any} */ c) => !c.joined));

    /**
     * כמה מהתקופה כבר עברה — הפס הצבעוני על הכרטיס.
     * @param {any} m
     */
    function progress(m) {
        if (!m.expiresAt) return 0;
        const start = Date.parse(m.joinedAt);
        const end = Date.parse(m.expiresAt);
        if (!(end > start)) return 0;
        return Math.min(100, Math.max(0, ((Date.now() - start) / (end - start)) * 100));
    }
</script>

<svelte:head>
    <title>האזור האישי | רכישות קבוצתיות</title>
    <meta name="robots" content="noindex" />
</svelte:head>

<div class="profile" dir="rtl">
    {#if !data.authorized}
        <div class="gate">
            <div class="gate-emoji">👤</div>
            <h1>האזור האישי</h1>
            <p>כאן רואים את כל העסקאות שהצטרפתם אליהן וכמה חסכתם. צריך להתחבר קודם.</p>
            <a class="gate-btn" href={`/login?returnTo=${encodeURIComponent($page.url.pathname)}`}>התחברות</a>
        </div>
    {:else}
        <!-- ═══ כותרת: מי אני ═══ -->
        <header class="hero">
            {#if data.user?.avatar_url}
                <img class="hero-avatar" src={data.user.avatar_url} alt="" referrerpolicy="no-referrer" />
            {:else}
                <span class="hero-avatar fallback" aria-hidden="true">{initial}</span>
            {/if}
            <div class="hero-id">
                <h1>{displayName}</h1>
                <p class="hero-meta">
                    <span>{data.user?.email}</span>
                    {#if memberSince}<span class="sep">·</span><span>חבר מאז {fmtDate(memberSince)}</span>{/if}
                </p>
            </div>
            {#if data.isAdmin}
                {@const pending = data.adminAlerts?.ads ?? 0}
                <!-- הבועה שעל התמונה בהדר = פרסומות שממתינות לאישור; כאן רואים מה היא -->
                <a class="admin-cta" href={pending > 0 ? '/admin/ads' : '/admin'}>
                    🛠️ פאנל ניהול
                    {#if pending > 0}
                        <span class="cta-alert">{pending} {pending === 1 ? 'פרסומת ממתינה' : 'פרסומות ממתינות'} לאישור</span>
                    {/if}
                </a>
            {/if}
        </header>
        <!-- התראות לטלפון במכשיר הזה (push-client.js) -->
        <gf-push style="margin:12px 0"></gf-push>

        <!-- ═══ כמה חסכתי ═══ -->
        <section class="savings">
            <div class="savings-main">
                <span class="savings-label">חסכת עד היום</span>
                <strong class="savings-big">{fmtMoney(summary.totalSaved)} <span>₪</span></strong>
                <span class="savings-note">
                    {#if summary.monthlySaving > 0}
                        ובקצב הנוכחי — עוד {fmtMoney(summary.monthlySaving * 12)} ₪ בשנה הקרובה
                    {:else}
                        הצטרפו לעסקה כדי להתחיל לחסוך
                    {/if}
                </span>
            </div>
            <div class="savings-side">
                <div class="mini">
                    <strong>{fmtMoney(summary.monthlySaving)} ₪</strong>
                    <span>חיסכון חודשי</span>
                </div>
                <div class="mini">
                    <strong>{summary.activeCount}</strong>
                    <span>עסקאות פעילות</span>
                </div>
                <div class="mini" class:alert={summary.expiringSoon > 0}>
                    <strong>{summary.expiringSoon}</strong>
                    <span>לקראת חידוש</span>
                </div>
            </div>
        </section>

        <!-- ═══ העסקאות שלי ═══ -->
        <section>
            <h2 class="sec-title">🤝 העסקאות שלי</h2>
            {#if !memberships.length}
                <p class="empty">עדיין לא הצטרפתם לאף עסקה. למטה מחכות לכם ההזדמנויות 👇</p>
            {:else}
                <div class="deals">
                    {#each memberships as m (m.id)}
                        {@const state = expiryState(m)}
                        {@const left = daysLeft(m)}
                        <article class="deal" class:expired={m.status === 'expired'} class:cancelled={m.status === 'cancelled'}>
                            <div class="deal-top">
                                <span class="deal-icon" aria-hidden="true">
                                    {campaigns.find((/** @type {any} */ c) => c.slug === m.campaignSlug)?.icon ?? '🤝'}
                                </span>
                                <div class="deal-id">
                                    <h3>
                                        {campaigns.find((/** @type {any} */ c) => c.slug === m.campaignSlug)?.title ?? m.campaignSlug}
                                    </h3>
                                    {#if m.provider || m.plan}
                                        <p class="deal-plan">{m.provider}{m.plan ? ` · ${m.plan}` : ''}</p>
                                    {/if}
                                </div>
                                <span class="pill {STATUS_HE[m.status]?.tone ?? 'muted'}">
                                    {STATUS_HE[m.status]?.label ?? m.status}
                                </span>
                            </div>

                            <!-- שני התאריכים שהם העיקר: ממתי ועד מתי -->
                            <div class="dates">
                                <div class="date">
                                    <span class="date-label">הצטרפת ב</span>
                                    <strong>{fmtDate(m.joinedAt)}</strong>
                                </div>
                                <div class="date" class:warn={state === 'soon'} class:danger={state === 'expired'}>
                                    <span class="date-label">בתוקף עד</span>
                                    <strong>{m.expiresAt ? fmtDate(m.expiresAt) : 'ללא התחייבות'}</strong>
                                    {#if m.expiresAt}<span class="date-rel">{humanDays(left)}</span>{/if}
                                </div>
                                <div class="date saved">
                                    <span class="date-label">חסכת בעסקה הזו</span>
                                    <strong>{fmtMoney(savedSoFar(m))} ₪</strong>
                                    <span class="date-rel">
                                        {fmtMoney(m.monthlySaving)} ₪ לחודש · {Math.round(activeMonths(m))} חודשים
                                    </span>
                                </div>
                            </div>

                            {#if m.expiresAt && m.status === 'active'}
                                <div class="bar" role="presentation">
                                    <div class="bar-fill" class:warn={state === 'soon'} style="width:{progress(m)}%"></div>
                                </div>
                            {/if}

                            {#if state === 'soon' && m.status === 'active'}
                                <p class="renew-note">⏰ התקופה נגמרת בקרוב — נחזור אליכם לפני החידוש.</p>
                            {:else if m.status === 'pending'}
                                <p class="renew-note pending">⏳ ההרשמה התקבלה וממתינה לאישור הצוות.</p>
                            {/if}

                            <a class="deal-link" href="/details/{m.campaignSlug}">לפרטי העסקה ←</a>
                        </article>
                    {/each}
                </div>
            {/if}
        </section>

        <!-- ═══ הפרסומות שלי ═══ -->
        <!-- מוצג רק למי שיש לו פרסומות (לסופר-אדמין - גם כל הטור). "ערוך" פותח
             את הפרסומת בעורך עם התוכן שרץ עליה עכשיו, והשליחה מחליפה בדיוק אותה. -->
        {#if myAds.length || schedule?.rows.length}
            <section>
                <h2 class="sec-title">
                    📢 הפרסומות שלי
                    {#if data.isAdmin}
                        <a class="ads-admin-link" href="/admin/ads">🛠 לניהול הפרסומות</a>
                    {/if}
                </h2>
                {#if adsFlash}
                    <p class="ads-flash {adsFlash.ok ? 'ok' : 'danger'}">{adsFlash.text}</p>
                {:else if form?.message}
                    <p class="ads-flash ok" data-flash>{form.message}</p>
                {:else if form?.error}
                    <p class="ads-flash danger" data-flash role="alert">{form.error}</p>
                {/if}
                {#if schedule?.rows.length}
                    <!-- אותן שורות כמו בטבלת התזמון של הגמ"ח (ושל /admin/ads):
                         מקום + העבר, תקופה, וקצוב/השהה/הורד/מחק/שכפל - ועוד צפה/ערוך -->
                    <AdScheduleTable
                        schedules={schedule.rows}
                        approved={schedule.approved}
                        superAdmin={data.superAdmin}
                        action="/admin/ads"
                        sortBySlot
                        onresult={onAdsResult}
                        onduration={(id) => (durationAd = scheduleAdById.get(id) ?? null)}
                        onhover={(e, id) => preview?.show(e, scheduleAdById.get(id))}
                        onleave={() => preview?.hide()}
                        onopen={(id) => preview?.open(scheduleAdById.get(id))}
                    >
                        {#snippet extra(s)}
                            {#if s.state === 'active' || s.state === 'ending'}
                                <a class="row-icon" href="/ads/{s.id}" target="_blank" title="צפה בדף הנחיתה" aria-label="צפה בדף הנחיתה">👁</a>
                            {/if}
                            {#if scheduleAdById.get(s.id)?.editable}
                                <a class="row-icon edit" href="/advertise/builder?edit={s.id}" title="ערוך את הפרסומת" aria-label="ערוך את הפרסומת">✏️</a>
                            {/if}
                        {/snippet}
                    </AdScheduleTable>
                    <AdPreviewLayer bind:this={preview} />
                {/if}
                <div class="ads">
                    {#each otherAds as ad (ad.id)}
                        {@const st = adState(ad)}
                        <div class="ad-row">
                            <span class="pill {st.tone}">{st.label}</span>
                            <span class="ad-body">
                                <strong>{ad.title || 'ללא כותרת'}</strong>
                                <span class="ad-meta">
                                    {#if ad.slot}<span>מקום {ad.slot} בטור</span>{/if}
                                    {#if ad.slot && ad.expiresAt}<span class="sep">·</span>{/if}
                                    {#if ad.expiresAt}<span>עד {fmtDate(ad.expiresAt)}</span>{/if}
                                    {#if ad.status === 'pending' && ad.replacesTitle}
                                        <span class="sep">·</span>
                                        <span>עדכון ל"{ad.replacesTitle}"</span>
                                    {/if}
                                </span>
                                {#if ad.status === 'rejected' && ad.rejectionReason}
                                    <span class="ad-reason">סיבת הדחייה: {ad.rejectionReason}</span>
                                {/if}
                            </span>
                            <span class="ad-actions">
                                <!-- קיצורי הניהול לאדמין - הפעולות השכיחות ישר מכאן,
                                     בלי לעבור למסך הניהול. המסלול = מה שנבחר בשליחה;
                                     שינוי מסלול, מקום בטור וקציבה - במסך הניהול. -->
                                {#if data.isAdmin}
                                    {#if ad.status === 'pending'}
                                        <form method="POST" action="?/approve" use:enhance>
                                            <input type="hidden" name="id" value={ad.id} />
                                            <input type="hidden" name="durationDays" value={ad.requestedDurationDays ?? ''} />
                                            <button type="submit" class="ad-btn ok" title="אישור ופרסום">✅ אשר</button>
                                        </form>
                                    {:else if ad.status === 'approved' && !ad.live && !ad.paused}
                                        <!-- פג התוקף: אישור מחדש = תקופה חדשה מהיום, באותו מקום -->
                                        <form method="POST" action="?/approve" use:enhance>
                                            <input type="hidden" name="id" value={ad.id} />
                                            <input type="hidden" name="durationDays" value={ad.requestedDurationDays ?? ''} />
                                            <button type="submit" class="ad-btn ok" title="תקופה חדשה מהיום, באותו מקום בטור">🔄 חדש</button>
                                        </form>
                                    {/if}
                                    {#if ad.status === 'approved'}
                                        {#if ad.paused}
                                            <form method="POST" action="?/resume" use:enhance>
                                                <input type="hidden" name="id" value={ad.id} />
                                                <button type="submit" class="ad-btn ok" title="הימים השמורים נספרים מהיום">▶ המשך</button>
                                            </form>
                                        {:else if ad.live}
                                            <form method="POST" action="?/pause" use:enhance>
                                                <input type="hidden" name="id" value={ad.id} />
                                                <button
                                                    type="submit"
                                                    class="ad-btn ghost"
                                                    title="יורדת מהאתר, הימים שנותרו נשמרים לה"
                                                    onclick={(e) => {
                                                        if (!confirm('להשהות את הפרסומת? היא תרד מהאתר והימים שנותרו יישמרו לה.')) e.preventDefault();
                                                    }}
                                                >⏸ השהה</button>
                                            </form>
                                        {/if}
                                        <form method="POST" action="?/unapprove" use:enhance>
                                            <input type="hidden" name="id" value={ad.id} />
                                            <button
                                                type="submit"
                                                class="ad-btn ghost"
                                                title="חוזרת לממתינות בלי מחיקה"
                                                onclick={(e) => {
                                                    if (!confirm('להוריד את הפרסומת מהאתר ולהחזיר אותה לממתינות?')) e.preventDefault();
                                                }}
                                            >⬇ הורד</button>
                                        </form>
                                    {/if}
                                    {#if ad.status !== 'rejected'}
                                        <form method="POST" action="?/reject" use:enhance>
                                            <input type="hidden" name="id" value={ad.id} />
                                            <input type="hidden" name="reason" value="" />
                                            <button
                                                type="submit"
                                                class="ad-btn danger"
                                                title="דחייה עם סיבה (לא חובה)"
                                                onclick={(e) => {
                                                    const reason = prompt('סיבת הדחייה (אפשר להשאיר ריק):', '');
                                                    if (reason === null) {
                                                        e.preventDefault();
                                                        return;
                                                    }
                                                    const input = e.currentTarget.form?.elements.namedItem('reason');
                                                    if (input instanceof HTMLInputElement) input.value = reason;
                                                }}
                                            >❌ דחה</button>
                                        </form>
                                    {/if}
                                {/if}
                                {#if ad.live}
                                    <a class="ad-btn ghost" href="/ads/{ad.id}" target="_blank" title="דף הנחיתה באתר">👁 צפה</a>
                                {/if}
                                <a
                                    class="ad-edit"
                                    href="/advertise/builder?edit={ad.id}"
                                    title="פתיחת הפרסומת בעורך"
                                >
                                    ✏️ ערוך
                                </a>
                            </span>
                        </div>
                    {/each}
                </div>
                {#if durationAd}
                    <AdDurationModal
                        ad={durationAd}
                        action="/admin/ads"
                        onclose={() => (durationAd = null)}
                        onresult={onAdsResult}
                    />
                {/if}
                <p class="ads-note">
                    מה שרץ על האתר נשאר באוויר עד שהעדכון יאושר, ואז מתחלף בו —
                    באותו מקום בטור ועם אותו תאריך סיום.
                </p>
            </section>
        {/if}

        <!-- ═══ מה עוד אפשר ═══ -->
        {#if notJoined.length}
            <section>
                <h2 class="sec-title">✨ עסקאות שעוד לא הצטרפתם אליהן</h2>
                <div class="offers">
                    {#each notJoined as c (c.slug)}
                        <a class="offer" class:soon={!c.canJoin} href="/details/{c.slug}">
                            <span class="offer-icon" aria-hidden="true">{c.icon}</span>
                            <span class="offer-body">
                                <strong>{c.title}</strong>
                                <span>{c.description}</span>
                            </span>
                            <span class="pill {c.canJoin ? 'ok' : 'muted'}">{c.canJoin ? 'הצטרפו' : 'בקרוב'}</span>
                        </a>
                    {/each}
                </div>
            </section>
        {/if}

        <!-- ═══ נציג חברת שירות: קישור למסך הלידים של העסקאות ששויכו לו ═══ -->
        {#if data.leads?.access}
            <section>
                <div class="tiles">
                    <a class="tile" href="/leads">
                        {#if data.leads.fresh > 0}
                            <span class="tile-alert">{data.leads.fresh} חדשים</span>
                        {/if}
                        <span class="tile-icon" aria-hidden="true">📥</span>
                        <strong>הלידים שלי</strong>
                        <span>מי השאיר פרטים בעסקה שלכם, ומה מצב הטיפול בו</span>
                    </a>
                </div>
            </section>
        {/if}

        <!-- ═══ אריחי הניהול — לאדמינים בלבד ═══ -->
        {#if tiles.length}
            <section id="admin">
                <h2 class="sec-title">🛠️ ניהול האתר</h2>
                <div class="tiles">
                    {#each tiles as t (t.href)}
                        {@const alert = t.alert === 'ads' ? (data.adminAlerts?.ads ?? 0) : 0}
                        <a class="tile" href={t.href}>
                            {#if alert > 0}
                                <span class="tile-alert">{alert} ממתינות</span>
                            {/if}
                            <span class="tile-icon" aria-hidden="true">{t.icon}</span>
                            <strong>{t.title}</strong>
                            <span>{t.desc}</span>
                        </a>
                    {/each}
                </div>
            </section>
        {/if}
    {/if}
</div>

<style>
    .profile {
        max-width: 60rem;
        margin: 0 auto;
        width: 100%;
    }

    /* ── מסך התחברות ── */
    .gate {
        max-width: 28rem;
        margin: 3rem auto;
        padding: 2.5rem;
        text-align: center;
        border-radius: 1.5rem;
        border: 1px solid var(--border-color);
        background: rgba(255, 255, 255, 0.03);
    }
    .gate-emoji {
        font-size: 3rem;
        margin-bottom: 1rem;
    }
    .gate h1 {
        margin: 0 0 0.75rem;
        font-size: 1.5rem;
        color: #fff;
    }
    .gate p {
        color: var(--text-gray);
        margin: 0 0 1.5rem;
        line-height: 1.6;
    }
    .gate-btn {
        display: inline-block;
        border-radius: 999px;
        background: var(--primary-blue);
        color: #fff;
        font-weight: 800;
        padding: 0.7rem 1.6rem;
    }

    /* ── כותרת ── */
    .hero {
        display: flex;
        align-items: center;
        gap: 1rem;
        flex-wrap: wrap;
        margin-bottom: 1.25rem;
    }
    .hero-avatar {
        width: 4rem;
        height: 4rem;
        border-radius: 50%;
        object-fit: cover;
        border: 2px solid rgba(250, 204, 21, 0.5);
        flex-shrink: 0;
        display: block;
    }
    .hero-avatar.fallback {
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, #facc15, #fb923c);
        color: #1a1a1a;
        font-weight: 900;
        font-size: 1.8rem;
    }
    .hero-id {
        flex: 1;
        min-width: 12rem;
    }
    .hero-id h1 {
        margin: 0;
        font-size: 1.6rem;
        font-weight: 900;
        color: #fff;
    }
    .hero-meta {
        margin: 0.25rem 0 0;
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
        font-size: 0.82rem;
        color: var(--text-gray);
        overflow-wrap: anywhere;
    }
    .hero-meta .sep {
        opacity: 0.5;
    }
    .admin-cta {
        border-radius: 999px;
        border: 1px solid rgba(245, 158, 11, 0.4);
        background: rgba(120, 53, 15, 0.3);
        color: #fcd34d;
        font-weight: 800;
        font-size: 0.85rem;
        padding: 0.5rem 1.1rem;
    }
    .admin-cta:hover {
        background: rgba(120, 53, 15, 0.5);
    }
    .cta-alert {
        margin-inline-start: 0.4rem;
        border-radius: 999px;
        background: #dc2626;
        color: #fff;
        padding: 0.1rem 0.5rem;
        font-size: 0.72rem;
        font-weight: 900;
    }

    /* ── כרטיס החיסכון ── */
    .savings {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 1.25rem;
        border-radius: 1.25rem;
        border: 1px solid rgba(250, 204, 21, 0.25);
        background: linear-gradient(135deg, rgba(250, 204, 21, 0.1), rgba(59, 130, 246, 0.08));
        padding: 1.5rem;
        margin-bottom: 2rem;
    }
    .savings-main {
        flex: 1;
        min-width: 14rem;
    }
    .savings-label {
        display: block;
        font-size: 0.85rem;
        color: var(--text-gray);
        font-weight: 700;
    }
    .savings-big {
        display: block;
        font-size: 2.75rem;
        font-weight: 900;
        line-height: 1.1;
        color: var(--accent-yellow);
        margin: 0.15rem 0;
    }
    .savings-big span {
        font-size: 1.5rem;
    }
    .savings-note {
        font-size: 0.82rem;
        color: #cbd5e1;
    }
    .savings-side {
        display: flex;
        gap: 0.6rem;
    }
    .mini {
        border-radius: 0.85rem;
        background: rgba(0, 0, 0, 0.3);
        padding: 0.7rem 0.9rem;
        text-align: center;
        min-width: 5.5rem;
    }
    .mini strong {
        display: block;
        font-size: 1.1rem;
        font-weight: 900;
        color: #fff;
    }
    .mini span {
        font-size: 0.7rem;
        color: var(--text-gray);
    }
    .mini.alert strong {
        color: #fcd34d;
    }
    @media (max-width: 640px) {
        .savings-big {
            font-size: 2.1rem;
        }
        .savings-side {
            width: 100%;
        }
        .mini {
            flex: 1;
            min-width: 0;
        }
    }

    /* ── כותרות מקטע ── */
    .sec-title {
        font-size: 1.05rem;
        font-weight: 800;
        color: #fff;
        margin: 0 0 0.85rem;
    }
    .empty {
        text-align: center;
        color: #6b7280;
        padding: 2rem 0;
    }
    section {
        margin-bottom: 2.25rem;
    }

    /* ── כרטיס עסקה ── */
    .deals {
        display: flex;
        flex-direction: column;
        gap: 0.85rem;
    }
    .deal {
        border-radius: 1rem;
        border: 1px solid var(--border-color);
        background: rgba(255, 255, 255, 0.03);
        padding: 1.1rem;
    }
    .deal.expired,
    .deal.cancelled {
        opacity: 0.6;
    }
    .deal-top {
        display: flex;
        align-items: center;
        gap: 0.7rem;
        margin-bottom: 0.9rem;
    }
    .deal-icon {
        font-size: 1.8rem;
        line-height: 1;
    }
    .deal-id {
        flex: 1;
        min-width: 8rem;
    }
    .deal-id h3 {
        margin: 0;
        font-size: 1rem;
        font-weight: 800;
        color: #fff;
    }
    .deal-plan {
        margin: 0.15rem 0 0;
        font-size: 0.78rem;
        color: var(--text-gray);
    }

    .dates {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 0.5rem;
    }
    @media (max-width: 640px) {
        .dates {
            grid-template-columns: 1fr;
        }
    }
    .date {
        border-radius: 0.75rem;
        background: rgba(0, 0, 0, 0.25);
        padding: 0.6rem 0.75rem;
    }
    .date-label {
        display: block;
        font-size: 0.7rem;
        color: var(--text-gray);
        margin-bottom: 0.15rem;
    }
    .date strong {
        font-size: 0.95rem;
        font-weight: 800;
        color: #fff;
    }
    .date-rel {
        display: block;
        font-size: 0.7rem;
        color: var(--text-gray);
        margin-top: 0.1rem;
    }
    .date.warn strong {
        color: #fcd34d;
    }
    .date.danger strong {
        color: #fca5a5;
    }
    .date.saved strong {
        color: var(--accent-yellow);
    }

    .bar {
        height: 0.35rem;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.08);
        overflow: hidden;
        margin-top: 0.75rem;
    }
    .bar-fill {
        height: 100%;
        border-radius: 999px;
        background: linear-gradient(to left, #22c55e, #3b82f6);
    }
    .bar-fill.warn {
        background: linear-gradient(to left, #f59e0b, #ef4444);
    }

    .renew-note {
        margin: 0.75rem 0 0;
        font-size: 0.8rem;
        font-weight: 700;
        color: #fcd34d;
    }
    .renew-note.pending {
        color: #93c5fd;
    }
    .deal-link {
        display: inline-block;
        margin-top: 0.75rem;
        font-size: 0.8rem;
        font-weight: 700;
        color: #93c5fd;
    }
    .deal-link:hover {
        color: #dbeafe;
    }

    /* ── תגיות ── */
    .pill {
        border-radius: 999px;
        padding: 0.15rem 0.6rem;
        font-size: 0.72rem;
        font-weight: 800;
        white-space: nowrap;
        border: 1px solid transparent;
    }
    .pill.ok {
        background: rgba(34, 197, 94, 0.15);
        border-color: rgba(34, 197, 94, 0.35);
        color: #86efac;
    }
    .pill.warn {
        background: rgba(245, 158, 11, 0.15);
        border-color: rgba(245, 158, 11, 0.35);
        color: #fcd34d;
    }
    .pill.danger {
        background: rgba(239, 68, 68, 0.15);
        border-color: rgba(239, 68, 68, 0.35);
        color: #fca5a5;
    }
    .pill.muted {
        background: rgba(255, 255, 255, 0.06);
        border-color: rgba(255, 255, 255, 0.15);
        color: #cbd5e1;
    }

    /* ── הפרסומות שלי ── */
    .ads {
        display: flex;
        flex-direction: column;
        gap: 0.5rem;
    }
    .ad-row {
        display: flex;
        align-items: center;
        gap: 0.7rem;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 0.9rem;
        padding: 0.7rem 0.9rem;
    }
    .ad-body {
        display: flex;
        flex-direction: column;
        gap: 0.15rem;
        flex: 1;
        min-width: 0;
    }
    .ad-body strong {
        color: #f1f5f9;
        font-size: 0.95rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .ad-meta {
        color: #94a3b8;
        font-size: 0.78rem;
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
    }
    .ad-meta .sep {
        opacity: 0.45;
    }
    .ad-meta .sep {
        opacity: 0.45;
    }
    .ad-reason {
        color: #fca5a5;
        font-size: 0.78rem;
    }
    .ad-edit {
        flex-shrink: 0;
        background: #facc15;
        color: #1a1a1a;
        font-weight: 800;
        font-size: 0.82rem;
        text-decoration: none;
        border-radius: 0.6rem;
        padding: 0.4rem 0.8rem;
        transition: background 0.2s;
    }
    .ad-edit:hover {
        background: #fde047;
    }
    /* צפה/ערוך בתוך שורת טבלת התזמון - אייקונים בגובה כפתורי הטבלה,
       כדי שלא יפתחו שורה נוספת בתא */
    .row-icon {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 1.75rem;
        height: 1.5rem;
        border-radius: 0.5rem;
        border: 1px solid rgba(255, 255, 255, 0.2);
        background: rgba(255, 255, 255, 0.08);
        font-size: 12px;
        text-decoration: none;
        transition: background 0.15s;
    }
    .row-icon:hover {
        background: rgba(255, 255, 255, 0.18);
    }
    .row-icon.edit {
        border-color: rgba(250, 204, 21, 0.5);
        background: rgba(250, 204, 21, 0.15);
    }
    .row-icon.edit:hover {
        background: rgba(250, 204, 21, 0.28);
    }
    /* קיצורי הניהול - כפתורים קטנים זה לצד זה, נשברים לשורה בנייד */
    .ad-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: 0.35rem;
        flex-shrink: 0;
    }
    .ad-actions form {
        display: contents;
    }
    .ad-btn {
        font: inherit;
        font-weight: 800;
        font-size: 0.78rem;
        border-radius: 0.6rem;
        padding: 0.35rem 0.6rem;
        cursor: pointer;
        text-decoration: none;
        white-space: nowrap;
        border: 1px solid transparent;
        transition: background 0.2s;
    }
    .ad-btn.ok {
        background: rgba(34, 197, 94, 0.18);
        border-color: rgba(34, 197, 94, 0.45);
        color: #86efac;
    }
    .ad-btn.ok:hover {
        background: rgba(34, 197, 94, 0.32);
    }
    .ad-btn.ghost {
        background: rgba(255, 255, 255, 0.06);
        border-color: rgba(255, 255, 255, 0.15);
        color: #e2e8f0;
    }
    .ad-btn.ghost:hover {
        background: rgba(255, 255, 255, 0.14);
    }
    .ad-btn.danger {
        background: rgba(239, 68, 68, 0.12);
        border-color: rgba(239, 68, 68, 0.4);
        color: #fca5a5;
    }
    .ad-btn.danger:hover {
        background: rgba(239, 68, 68, 0.26);
    }
    @media (max-width: 640px) {
        .ad-row {
            flex-wrap: wrap;
        }
        .ad-actions {
            width: 100%;
            justify-content: flex-start;
        }
    }
    .ads-admin-link {
        margin-inline-start: 0.6rem;
        font-size: 0.78rem;
        font-weight: 700;
        color: #93c5fd;
        text-decoration: none;
    }
    .ads-admin-link:hover {
        color: #bfdbfe;
        text-decoration: underline;
    }
    .ads-flash {
        border-radius: 0.7rem;
        padding: 0.45rem 0.8rem;
        font-size: 0.82rem;
        font-weight: 700;
        margin: 0 0 0.6rem;
    }
    .ads-flash.ok {
        background: rgba(34, 197, 94, 0.12);
        border: 1px solid rgba(34, 197, 94, 0.35);
        color: #86efac;
    }
    .ads-flash.danger {
        background: rgba(239, 68, 68, 0.12);
        border: 1px solid rgba(239, 68, 68, 0.35);
        color: #fca5a5;
    }
    .ads-note {
        color: #94a3b8;
        font-size: 0.78rem;
        margin: 0.6rem 0 0;
        line-height: 1.6;
    }

    /* ── עסקאות שעוד לא הצטרף אליהן ── */
    .offers {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
        gap: 0.6rem;
    }
    .offer {
        display: flex;
        align-items: center;
        gap: 0.7rem;
        border-radius: 0.9rem;
        border: 1px solid var(--border-color);
        background: rgba(255, 255, 255, 0.03);
        padding: 0.85rem;
        transition: background 0.15s, border-color 0.15s;
    }
    .offer:hover {
        background: rgba(255, 255, 255, 0.07);
        border-color: rgba(250, 204, 21, 0.3);
    }
    .offer.soon {
        opacity: 0.6;
    }
    .offer-icon {
        font-size: 1.5rem;
    }
    .offer-body {
        flex: 1;
        min-width: 0;
    }
    .offer-body strong {
        display: block;
        font-size: 0.85rem;
        font-weight: 800;
        color: #fff;
    }
    .offer-body span {
        display: block;
        font-size: 0.72rem;
        color: var(--text-gray);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    /* ── אריחי הניהול ── */
    .tiles {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr));
        gap: 0.6rem;
    }
    .tile {
        position: relative;
        border-radius: 0.9rem;
        border: 1px solid var(--border-color);
        background: rgba(255, 255, 255, 0.03);
        padding: 0.9rem;
        transition: background 0.15s, border-color 0.15s;
    }
    .tile:hover {
        background: rgba(255, 255, 255, 0.07);
        border-color: rgba(59, 130, 246, 0.35);
    }
    .tile-icon {
        font-size: 1.4rem;
        display: block;
        margin-bottom: 0.35rem;
    }
    .tile strong {
        display: block;
        font-size: 0.88rem;
        font-weight: 800;
        color: #fff;
    }
    .tile span {
        font-size: 0.74rem;
        color: var(--text-gray);
        line-height: 1.5;
    }
    /* בועת "ממתין לטיפול" - אותו אדום כמו בסרגל הפאנל */
    .tile .tile-alert {
        position: absolute;
        top: 0.6rem;
        left: 0.6rem;
        border-radius: 999px;
        background: #dc2626;
        color: #fff;
        padding: 0.1rem 0.5rem;
        font-size: 0.7rem;
        font-weight: 900;
    }
</style>

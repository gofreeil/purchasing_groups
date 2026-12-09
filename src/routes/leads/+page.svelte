<script>
    import { enhance } from '$app/forms';

    let { data } = $props();

    /** @type {Record<string, { label: string, cls: string }>} */
    const STATUS = {
        new: { label: 'חדש', cls: 'new' },
        contacted: { label: 'נוצר קשר', cls: 'contacted' },
        in_progress: { label: 'בטיפול', cls: 'progress' },
        joined: { label: 'הצטרף', cls: 'joined' },
        not_relevant: { label: 'לא רלוונטי', cls: 'off' },
    };
    const STATUS_KEYS = Object.keys(STATUS);

    // עותק מקומי: עדכון של ליד אחד מחליף אותו כאן, בלי לטעון מחדש את הרשימה
    /** @type {any[]} */
    let leads = $state([]);
    /** @type {any[]} */
    let providers = $state([]);
    $effect(() => {
        leads = data.leads ?? [];
        providers = data.providers ?? [];
    });

    let fStatus = $state('');
    let fDeal = $state('');
    let fCompany = $state('');
    let q = $state('');
    let openId = $state('');
    let error = $state('');
    let showAccess = $state(false);

    const admin = $derived(data.role === 'admin');
    const today = new Date().toISOString().slice(0, 10);

    /** @param {string} slug */
    const dealOf = (slug) => data.campaigns.find((/** @type {any} */ c) => c.slug === slug);
    /** @param {any} l */
    const dealLabel = (l) => {
        const c = dealOf(l.campaign_slug);
        return `${c?.icon ?? ''} ${c?.title ?? l.campaign_slug}${l.variant === 'diesel' ? ' (סולר)' : ''}`.trim();
    };

    const deals = $derived([...new Set(leads.map((l) => l.campaign_slug))]);
    const companies = $derived([...new Set(leads.map((l) => l.company).filter(Boolean))]);

    // הסינון לפי עסקה/חברה/חיפוש קובע גם את המונים שעל כפתורי הסטטוס
    const scoped = $derived.by(() => {
        const needle = q.trim().toLowerCase();
        const digits = needle.replace(/\D/g, '');
        return leads.filter((l) => {
            if (fDeal && l.campaign_slug !== fDeal) return false;
            if (fCompany && l.company !== fCompany) return false;
            if (!needle) return true;
            return (
                `${l.full_name} ${l.city} ${l.email} ${l.ref} ${l.address}`.toLowerCase().includes(needle) ||
                (digits.length >= 3 && String(l.phone).includes(digits))
            );
        });
    });
    const counts = $derived.by(() => {
        /** @type {Record<string, number>} */
        const out = {};
        for (const l of scoped) out[l.status] = (out[l.status] ?? 0) + 1;
        return out;
    });
    const shown = $derived(fStatus ? scoped.filter((l) => l.status === fStatus) : scoped);

    /** @param {string} iso */
    const when = (iso) =>
        new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    /** @param {string} phone */
    const waLink = (phone) => `https://wa.me/972${String(phone).replace(/\D/g, '').replace(/^0/, '')}`;

    /** עדכון ליד בלי רענון הדף: התשובה מחליפה את הליד ברשימה המקומית. */
    /** @param {{ reset?: boolean }} [opts] */
    const onManage = (opts = {}) =>
        /** @type {import('@sveltejs/kit').SubmitFunction} */ (
            ({ formElement }) => {
                error = '';
                return async ({ result }) => {
                    if (result.type === 'success' && result.data?.lead) {
                        const lead = /** @type {any} */ (result.data.lead);
                        leads = leads.map((l) => (l.documentId === lead.documentId ? lead : l));
                        if (opts.reset) formElement.reset();
                    } else {
                        error =
                            result.type === 'failure'
                                ? String(result.data?.error ?? 'העדכון נכשל, נסו שוב')
                                : 'העדכון נכשל - אין חיבור לשרת. נסו שוב.';
                        // בורר הסטטוס כבר מציג את הבחירה החדשה - מחזירים אותו למה שנשמר באמת
                        const sel = /** @type {HTMLSelectElement | null} */ (formElement.querySelector('select[name="status"]'));
                        const id = /** @type {HTMLInputElement | null} */ (formElement.querySelector('input[name="id"]'))?.value;
                        const saved = leads.find((l) => l.documentId === id);
                        if (sel && saved) sel.value = saved.status;
                    }
                };
            }
        );

    /** @type {import('@sveltejs/kit').SubmitFunction} */
    const onProvider = ({ formElement }) => {
        error = '';
        return async ({ result }) => {
            if (result.type === 'success' && result.data?.providers) {
                providers = /** @type {any[]} */ (result.data.providers);
                formElement.reset();
            } else if (result.type === 'failure') {
                error = String(result.data?.error ?? 'השמירה נכשלה, נסו שוב');
            } else {
                error = 'השמירה נכשלה - אין חיבור לשרת. נסו שוב.';
            }
        };
    };

    // ייצוא לאקסל (CSV) של מה שמוצג כרגע. תא שמתחיל ב-= + - @ מקבל גרש,
    // כדי שטקסט שמילא גולש לא ירוץ כנוסחה אצל מי שפותח את הקובץ.
    function exportCsv() {
        /** @param {unknown} v */
        const cell = (v) => {
            let s = String(v ?? '');
            if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
            return `"${s.replace(/"/g, '""')}"`;
        };
        const head = ['מספר פנייה', 'תאריך', 'עסקה', 'חברה', 'שם', 'נייד', 'מייל', 'עיר', 'כתובת', 'סטטוס', 'לחזור ב', 'פרטים', 'הערות'];
        const rows = shown.map((l) => [
            l.ref,
            when(l.createdAt),
            dealLabel(l),
            l.company,
            l.full_name,
            l.phone,
            l.email,
            l.city,
            l.address,
            STATUS[l.status]?.label ?? l.status,
            l.follow_up_at ?? '',
            l.answers.map((/** @type {any} */ a) => `${a.label}: ${a.value}`).join(' | '),
            l.notes.map((/** @type {any} */ n) => `${n.by}: ${n.text}`).join(' | '),
        ]);
        const csv = '﻿' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        a.download = `leads-${today}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    }
</script>

<svelte:head>
    <title>לידים | רכישות קבוצתיות</title>
    <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<div class="wrap" dir="rtl">
    {#if !data.loggedIn}
        <div class="card center">
            <p>מסך הלידים פתוח לצוות ולחברות השירות בלבד.</p>
            <a class="btn" href={`/login?returnTo=${encodeURIComponent('/leads')}`}>התחברות</a>
        </div>
    {:else if !data.allowed}
        <div class="card center">
            <p>לחשבון הזה אין הרשאה למסך הלידים. אם אתם נציגי חברת שירות, בקשו מההנהלה לשייך את המייל שלכם.</p>
        </div>
    {:else}
        <div class="top">
            <h1>📥 לידים <small>{shown.length} מתוך {leads.length}</small></h1>
            <div class="top-actions">
                {#if admin}
                    <button type="button" class="btn ghost" onclick={() => (showAccess = !showAccess)}>🔑 הרשאות</button>
                {/if}
                <button type="button" class="btn ghost" onclick={exportCsv} disabled={!shown.length}>⬇ אקסל</button>
            </div>
        </div>

        {#if data.loadError}<div class="err">{data.loadError}</div>{/if}
        {#if error}<div class="err sticky" role="alert">{error}</div>{/if}

        {#if admin && showAccess}
            <div class="card access">
                <strong>מי רואה אילו לידים</strong>
                <p class="hint">נציג חברת שירות נרשם לאתר במייל שלו, ורואה רק את הלידים של העסקה (והחברה) שתשייכו לו כאן.</p>
                {#each providers as p (p.id)}
                    <form method="POST" action="?/provider" use:enhance={onProvider} class="access-row">
                        <span><b dir="ltr">{p.email}</b>{#if p.name} · {p.name}{/if} · {dealOf(p.campaign_slug)?.title ?? p.campaign_slug}{#if p.company} · {p.company}{/if}</span>
                        <input type="hidden" name="remove" value={p.id} />
                        <button class="link-x" title="הסרה">✕</button>
                    </form>
                {/each}
                <form method="POST" action="?/provider" use:enhance={onProvider} class="access-add" novalidate>
                    <input name="email" type="email" required maxlength="120" placeholder="מייל הנציג" dir="ltr" autocapitalize="none" />
                    <input name="name" maxlength="80" placeholder="שם (לא חובה)" />
                    <select name="campaign_slug" required>
                        <option value="">עסקה</option>
                        {#each data.campaigns as c}<option value={c.slug}>{c.title}</option>{/each}
                    </select>
                    <input name="company" maxlength="80" placeholder="חברה (ריק = כל החברות)" list="lead-companies" />
                    <datalist id="lead-companies">
                        {#each [...new Set(data.campaigns.flatMap((/** @type {any} */ c) => c.companies))] as co}<option value={co}></option>{/each}
                    </datalist>
                    <button class="btn">הוספה</button>
                </form>
            </div>
        {/if}

        <div class="chips">
            <button type="button" class="chip" class:on={fStatus === ''} onclick={() => (fStatus = '')}>הכול {scoped.length}</button>
            {#each STATUS_KEYS as s}
                <button type="button" class="chip st-{STATUS[s].cls}" class:on={fStatus === s} onclick={() => (fStatus = fStatus === s ? '' : s)}>
                    {STATUS[s].label} {counts[s] ?? 0}
                </button>
            {/each}
        </div>

        <div class="filters">
            <input type="search" placeholder="חיפוש: שם, נייד, עיר, מספר פנייה" bind:value={q} />
            {#if deals.length > 1}
                <select bind:value={fDeal}>
                    <option value="">כל העסקאות</option>
                    {#each deals as d}<option value={d}>{dealOf(d)?.title ?? d}</option>{/each}
                </select>
            {/if}
            {#if companies.length > 1}
                <select bind:value={fCompany}>
                    <option value="">כל החברות</option>
                    {#each companies as c}<option value={c}>{c}</option>{/each}
                </select>
            {/if}
        </div>

        {#if !shown.length}
            <div class="card center muted">{leads.length ? 'אין לידים שמתאימים לסינון.' : 'עדיין לא התקבלו לידים.'}</div>
        {/if}

        <div class="list">
            {#each shown as l (l.documentId)}
                {@const open = openId === l.documentId}
                {@const due = l.follow_up_at && l.follow_up_at <= today && l.status !== 'joined' && l.status !== 'not_relevant'}
                <div class="lead st-{STATUS[l.status]?.cls}" class:open>
                    <div class="row">
                        <button type="button" class="main" onclick={() => (openId = open ? '' : l.documentId)} aria-expanded={open}>
                            <strong>{l.full_name}</strong>
                            <span class="meta">
                                {dealLabel(l)}{#if l.company} · {l.company}{/if}{#if l.city} · {l.city}{/if} · {when(l.createdAt)}
                                {#if l.notes.length} · 💬 {l.notes.length}{/if}
                                {#if l.follow_up_at} · <span class:due>⏰ {l.follow_up_at.split('-').reverse().join('/')}</span>{/if}
                            </span>
                        </button>
                        <div class="quick">
                            <a class="icon" href={`tel:${l.phone}`} title="חיוג" dir="ltr">📞 {l.phone}</a>
                            <a class="icon wa" href={waLink(l.phone)} target="_blank" rel="noopener" title="וואטסאפ">💬</a>
                            <form method="POST" action="?/manage" use:enhance={onManage()}>
                                <input type="hidden" name="id" value={l.documentId} />
                                <select name="status" class="status" value={l.status} onchange={(e) => e.currentTarget.form?.requestSubmit()} aria-label="סטטוס">
                                    {#each STATUS_KEYS as s}<option value={s}>{STATUS[s].label}</option>{/each}
                                </select>
                            </form>
                        </div>
                    </div>

                    {#if open}
                        <div class="more">
                            <dl>
                                <div><dt>מספר פנייה</dt><dd dir="ltr">{l.ref}</dd></div>
                                {#if l.email}<div><dt>מייל</dt><dd><a href={`mailto:${l.email}`} dir="ltr">{l.email}</a></dd></div>{/if}
                                {#if l.address}<div><dt>כתובת</dt><dd>{l.address}</dd></div>{/if}
                                {#each l.answers as a}<div><dt>{a.label}</dt><dd>{a.value}</dd></div>{/each}
                            </dl>

                            {#each l.notes as n}
                                <div class="note"><b>{n.by}</b> <small>{when(n.at)}</small><br />{n.text}</div>
                            {/each}
                            {#if l.history.length}
                                <div class="hist">
                                    {#each l.history as h}
                                        <span>{when(h.at)} · {h.by}: {STATUS[h.from]?.label ?? h.from} ← {STATUS[h.to]?.label ?? h.to}</span>
                                    {/each}
                                </div>
                            {/if}

                            <div class="edit">
                                <form method="POST" action="?/manage" use:enhance={onManage({ reset: true })} class="note-form" novalidate>
                                    <input type="hidden" name="id" value={l.documentId} />
                                    <input name="note" required maxlength="1000" placeholder="הערה (מה סוכם בשיחה)" />
                                    <button class="btn">שמירה</button>
                                </form>
                                <form method="POST" action="?/manage" use:enhance={onManage()} class="fu-form">
                                    <input type="hidden" name="id" value={l.documentId} />
                                    <label>לחזור ב-
                                        <input type="date" name="follow_up_at" value={l.follow_up_at ?? ''} onchange={(e) => e.currentTarget.form?.requestSubmit()} />
                                    </label>
                                </form>
                            </div>
                        </div>
                    {/if}
                </div>
            {/each}
        </div>
    {/if}
</div>

<style>
    .wrap { max-width: 900px; margin: 0 auto; padding: 10px 12px 24px; color: var(--text-white); }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
    h1 { font-size: 1.2rem; margin: 0; }
    h1 small { font-size: 0.78rem; font-weight: 400; color: var(--text-gray); }
    .top-actions { display: flex; gap: 6px; }
    .card { background: var(--card-bg); border: 1px solid var(--border-color); border-radius: 12px; padding: 10px 12px; margin-bottom: 8px; }
    .center { text-align: center; }
    .muted { color: var(--text-gray); }
    .btn { background: var(--primary-blue); color: #fff; border: 0; border-radius: 8px; padding: 6px 12px; font: inherit; font-size: 0.85rem; cursor: pointer; text-decoration: none; display: inline-block; white-space: nowrap; }
    .btn.ghost { background: transparent; border: 1px solid var(--border-color); }
    .btn:disabled { opacity: 0.5; cursor: default; }
    .err { color: #fca5a5; font-size: 0.85rem; margin-bottom: 6px; }
    /* הודעת כשל נשארת בראש המסך גם כשגללו עמוק ברשימה - שם נלחץ הכפתור שנכשל */
    .err.sticky { position: sticky; top: 8px; z-index: 20; padding: 8px 10px; background: #3b1219; border: 1px solid rgba(248, 113, 113, 0.6); border-radius: 8px; }
    input, select { background: rgba(0, 0, 0, 0.25); color: #fff; border: 1px solid var(--border-color); border-radius: 8px; padding: 6px 8px; font: inherit; font-size: 0.88rem; box-sizing: border-box; min-width: 0; }
    select option { color: #000; }

    .chips { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 6px; }
    .chip { flex: none; background: transparent; color: #e2e8f0; border: 1px solid var(--border-color); border-radius: 99px; padding: 4px 11px; font: inherit; font-size: 0.8rem; cursor: pointer; }
    .chip.on { background: #facc15; color: #0f1630; border-color: #facc15; font-weight: 700; }
    .filters { display: flex; gap: 6px; margin-bottom: 8px; }
    .filters input { flex: 1; }
    .filters select { max-width: 34%; }

    .list { display: flex; flex-direction: column; gap: 6px; }
    .lead { background: var(--card-bg); border: 1px solid var(--border-color); border-inline-start: 4px solid #64748b; border-radius: 10px; }
    .lead.st-new { border-inline-start-color: #f59e0b; }
    .lead.st-contacted { border-inline-start-color: #3b82f6; }
    .lead.st-progress { border-inline-start-color: #a855f7; }
    .lead.st-joined { border-inline-start-color: #22c55e; }
    .lead.st-off { opacity: 0.6; }
    .row { display: flex; align-items: center; gap: 8px; padding: 7px 10px; }
    .main { flex: 1; min-width: 0; background: none; border: 0; color: inherit; font: inherit; text-align: right; cursor: pointer; padding: 0; display: flex; flex-direction: column; }
    .main strong { font-size: 0.95rem; }
    .meta { font-size: 0.76rem; color: var(--text-gray); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .due { color: #fca5a5; font-weight: 700; }
    .quick { display: flex; align-items: center; gap: 6px; flex: none; }
    .icon { color: #fff; text-decoration: none; font-size: 0.85rem; border: 1px solid var(--border-color); border-radius: 8px; padding: 4px 8px; white-space: nowrap; }
    .icon.wa { background: #15803d; border-color: #15803d; }
    .status { padding: 4px 6px; font-size: 0.8rem; }

    .more { border-top: 1px solid var(--border-color); padding: 8px 10px; font-size: 0.85rem; }
    dl { margin: 0 0 6px; display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 2px 14px; }
    dl div { display: flex; gap: 6px; }
    dt { color: var(--text-gray); flex: none; }
    dd { margin: 0; overflow-wrap: anywhere; }
    dd a { color: var(--accent-yellow); }
    .note { background: rgba(0, 0, 0, 0.25); border-radius: 8px; padding: 5px 8px; margin-bottom: 4px; overflow-wrap: anywhere; }
    .note small, .hist { color: var(--text-gray); font-size: 0.72rem; }
    .hist { display: flex; flex-direction: column; margin-bottom: 6px; }
    .edit { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .note-form { display: flex; gap: 6px; flex: 1; min-width: 220px; }
    .note-form input { flex: 1; }
    .fu-form label { font-size: 0.8rem; color: var(--text-gray); display: flex; align-items: center; gap: 4px; }

    .access .hint { margin: 2px 0 6px; font-size: 0.78rem; color: var(--text-gray); }
    .access-row { display: flex; justify-content: space-between; gap: 8px; font-size: 0.82rem; padding: 3px 0; border-bottom: 1px dashed var(--border-color); }
    .link-x { background: none; border: 0; color: #fca5a5; cursor: pointer; font: inherit; }
    .access-add { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
    .access-add input, .access-add select { flex: 1 1 140px; }

    @media (max-width: 640px) {
        .row { flex-direction: column; align-items: stretch; gap: 5px; }
        .quick { justify-content: space-between; }
        .filters { flex-wrap: wrap; }
        .filters input { flex: 1 1 100%; }
        .filters select { max-width: none; flex: 1; }
    }
</style>

<script>
    // טופס ההצטרפות של האתר (במקום טפסי גוגל) - חלון צף מעל דף העסקה.
    // ההגדרה ב-$lib/joinForms.js; השליחה והגיבוי המקומי ב-$lib/leadOutbox.js.
    import { onMount } from 'svelte';
    import { joinFormFor, validateJoin } from '$lib/joinForms.js';
    import { newClientKey, queueLead, sendLead } from '$lib/leadOutbox.js';

    /** @type {{ slug: string, variant?: string, user?: any, onclose: () => void, ondone?: () => void }} */
    let { slug, variant = '', user = null, onclose, ondone } = $props();

    const form = $derived(joinFormFor(slug, variant));
    const draftKey = $derived(`pg-join-draft-${slug}${variant ? `-${variant}` : ''}`);

    /** @type {Record<string, any>} */
    let values = $state({});
    /** @type {Record<string, string>} */
    let errors = $state({});
    let consent = $state(false);
    let consentError = $state(false);
    let website = $state(''); // מלכודת בוטים - אדם לא רואה ולא ממלא
    let busy = $state(false);
    let message = $state('');
    /** @type {null | { ref: string, queued: boolean }} */
    let done = $state(null);
    let clientKey = '';
    let openedAt = 0;

    onMount(() => {
        openedAt = Date.now();
        clientKey = newClientKey();
        // טיוטה: רענון או סגירה בטעות לא מוחקים את מה שכבר הוקלד
        try {
            const saved = JSON.parse(localStorage.getItem(draftKey) ?? 'null');
            if (saved && typeof saved === 'object') values = saved;
        } catch {
            /* אין טיוטה */
        }
        // משתמש מחובר - ממלאים מראש את מה שכבר ידוע
        if (user) {
            if (!values.full_name && user.name) values.full_name = user.name;
            if (!values.email && user.email) values.email = user.email;
            if (!values.phone && user.phone) values.phone = user.phone;
            if (!values.city && user.city) values.city = user.city;
        }
        /** @param {KeyboardEvent} e */
        const onKey = (e) => e.key === 'Escape' && onclose();
        window.addEventListener('keydown', onKey);
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => {
            window.removeEventListener('keydown', onKey);
            document.body.style.overflow = prevOverflow;
        };
    });

    /** @param {import('$lib/joinForms.js').JoinField} f @returns {import('svelte/elements').FullAutoFill} */
    const autoFill = (f) => /** @type {any} */ (f.autocomplete ?? 'off');

    function saveDraft() {
        try {
            localStorage.setItem(draftKey, JSON.stringify(values));
        } catch {
            /* אחסון חסום */
        }
    }

    /** @param {SubmitEvent} e */
    async function submit(e) {
        e.preventDefault();
        if (busy) return;
        message = '';
        errors = validateJoin(form, values);
        consentError = !consent;
        if (Object.keys(errors).length || consentError) {
            message = 'יש שדות שדורשים תיקון';
            return;
        }
        busy = true;
        const payload = {
            slug,
            variant,
            client_key: clientKey,
            consent: true,
            values: $state.snapshot(values),
            elapsed: Date.now() - openedAt,
            website,
        };
        const out = await sendLead(payload);
        busy = false;
        if (out.ok) {
            finish(out.ref ?? '', false);
        } else if (out.retry) {
            // השרת/הרשת נפלו: הטופס נשמר במכשיר ויישלח לבד - לא הולך לאיבוד
            queueLead(payload);
            finish('', true);
        } else {
            if (out.errors) errors = out.errors;
            message = out.message || 'השליחה נכשלה';
        }
    }

    /** @param {string} ref @param {boolean} queued */
    function finish(ref, queued) {
        try {
            localStorage.removeItem(draftKey);
        } catch {
            /* ignore */
        }
        done = { ref, queued };
        ondone?.();
    }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="jf-backdrop" onclick={onclose}>
    <div class="jf" role="dialog" aria-modal="true" tabindex="-1" aria-label={form.title} dir="rtl" onclick={(e) => e.stopPropagation()}>
        <button type="button" class="jf-x" aria-label="סגירה" onclick={onclose}>✕</button>

        {#if done}
            <div class="jf-done" role="status">
                <div class="jf-done-icon">{done.queued ? '📨' : '✅'}</div>
                {#if done.queued}
                    <h3>הפרטים נשמרו</h3>
                    <p>החיבור לשרת נקטע. הטופס שמור במכשיר ויישלח אוטומטית ברגע שהחיבור יחזור, אין צורך למלא שוב.</p>
                {:else}
                    <h3>הפרטים התקבלו, תודה!</h3>
                    <p>נציג יחזור אליכם בהקדם.{#if done.ref} מספר פנייה: <b dir="ltr">{done.ref}</b>{/if}</p>
                {/if}
                <button type="button" class="jf-submit" onclick={onclose}>סגירה</button>
            </div>
        {:else}
            <h3 class="jf-title">{form.title}</h3>
            {#if form.intro}<p class="jf-intro">{form.intro}</p>{/if}

            <form class="jf-form" novalidate onsubmit={submit} oninput={saveDraft}>
                {#each form.fields as f (f.key)}
                    {#if f.type === 'check'}
                        <label class="jf-check jf-full" class:bad={errors[f.key]}>
                            <input type="checkbox" bind:checked={values[f.key]} />
                            <span>{f.label}{#if f.required} <i>*</i>{/if}</span>
                        </label>
                    {:else if f.type === 'radio'}
                        <fieldset class="jf-full jf-radio" class:bad={errors[f.key]}>
                            <legend>{f.label}{#if f.required} <i>*</i>{/if}</legend>
                            <div class="jf-pills">
                                {#each f.options ?? [] as opt}
                                    <label class="jf-pill" class:on={values[f.key] === opt}>
                                        <input type="radio" name={f.key} value={opt} bind:group={values[f.key]} />
                                        {opt}
                                    </label>
                                {/each}
                            </div>
                        </fieldset>
                    {:else}
                        <label class="jf-field" class:jf-full={!f.half} class:bad={errors[f.key]}>
                            <span>{f.label}{#if f.required} <i>*</i>{/if}</span>
                            {#if f.type === 'select'}
                                <select bind:value={values[f.key]}>
                                    <option value="">בחירה</option>
                                    {#each f.options ?? [] as opt}<option value={opt}>{opt}</option>{/each}
                                </select>
                            {:else if f.type === 'textarea'}
                                <textarea rows="2" maxlength="500" bind:value={values[f.key]}></textarea>
                            {:else if f.type === 'number'}
                                <input type="text" inputmode="decimal" dir="ltr" maxlength="12" bind:value={values[f.key]} />
                            {:else if f.type === 'tel'}
                                <input type="tel" inputmode="tel" dir="ltr" maxlength="16" placeholder={f.placeholder} autocomplete="tel" bind:value={values[f.key]} />
                            {:else if f.type === 'email'}
                                <input type="email" dir="ltr" maxlength="120" autocomplete="email" bind:value={values[f.key]} />
                            {:else if f.type === 'date'}
                                <input type="date" bind:value={values[f.key]} />
                            {:else}
                                <input type="text" maxlength="160" autocomplete={autoFill(f)} bind:value={values[f.key]} />
                            {/if}
                            {#if errors[f.key]}<small>{errors[f.key]}</small>{/if}
                        </label>
                    {/if}
                {/each}

                <!-- מלכודת בוטים: מוסתר מאנשים ומקוראי מסך -->
                <div class="jf-hp" aria-hidden="true">
                    <label>אתר <input type="text" name="website" tabindex="-1" autocomplete="off" bind:value={website} /></label>
                </div>

                <label class="jf-check jf-full" class:bad={consentError}>
                    <input type="checkbox" bind:checked={consent} />
                    <span>
                        קראתי ואני מאשר/ת את <a href="/privacy" target="_blank" rel="noopener">מדיניות הפרטיות</a>,
                        ושיצרו איתי קשר לצורך השירות <i>*</i>
                    </span>
                </label>

                {#if message}<div class="jf-msg jf-full" role="alert">{message}</div>{/if}

                <button type="submit" class="jf-submit jf-full" disabled={busy}>
                    {busy ? 'שולח…' : 'שליחה'}
                </button>
                <p class="jf-safe jf-full">🔒 הפרטים נשמרים במאגר מאובטח של האתר ומועברים רק לנציג שמטפל בעסקה.</p>
            </form>
        {/if}
    </div>
</div>

<style>
    .jf-backdrop {
        position: fixed;
        inset: 0;
        z-index: 1100;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 10px;
        background: rgba(0, 0, 0, 0.72);
    }
    .jf {
        position: relative;
        width: 100%;
        max-width: 560px;
        max-height: calc(100dvh - 20px);
        overflow-y: auto;
        overflow-x: hidden;
        padding: 1rem 1.1rem 1.1rem;
        background: #0f1630;
        border: 2px solid rgba(250, 204, 21, 0.6);
        border-radius: 16px;
        color: #fff;
        text-align: right;
    }
    .jf-x {
        position: absolute;
        top: 8px;
        left: 10px;
        background: none;
        border: 0;
        color: #cbd5e1;
        font-size: 1.1rem;
        cursor: pointer;
        padding: 4px 8px;
    }
    .jf-title { margin: 0 1.6rem 0.2rem 0; font-size: 1.15rem; color: #facc15; }
    .jf-intro { margin: 0 0 0.6rem; font-size: 0.85rem; color: #cbd5e1; }
    .jf-form { display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem 0.7rem; }
    .jf-full { grid-column: 1 / -1; }
    .jf-field { display: flex; flex-direction: column; gap: 2px; font-size: 0.82rem; min-width: 0; }
    .jf-field > span, .jf-radio legend { color: #e2e8f0; }
    i { color: #f87171; font-style: normal; }
    input[type='text'], input[type='tel'], input[type='email'], input[type='date'], select, textarea {
        width: 100%;
        box-sizing: border-box;
        padding: 8px 9px;
        font: inherit;
        font-size: 16px; /* מתחת ל-16px ה-iOS מגדיל את הדף בפוקוס */
        color: #fff;
        background: rgba(0, 0, 0, 0.3);
        border: 1px solid rgba(255, 255, 255, 0.25);
        border-radius: 8px;
    }
    select option { color: #000; }
    input:focus, select:focus, textarea:focus { outline: 2px solid #facc15; outline-offset: 1px; }
    .bad input, .bad select, .bad textarea { border-color: #f87171; }
    small { color: #fca5a5; font-size: 0.74rem; }
    .jf-radio { border: 0; padding: 0; margin: 0; font-size: 0.82rem; }
    .jf-radio.bad .jf-pill { border-color: #f87171; }
    .jf-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 3px; }
    .jf-pill {
        padding: 6px 14px;
        border: 1px solid rgba(255, 255, 255, 0.3);
        border-radius: 99px;
        cursor: pointer;
        font-size: 0.9rem;
    }
    .jf-pill input { position: absolute; opacity: 0; pointer-events: none; }
    .jf-pill.on { background: #facc15; color: #0f1630; border-color: #facc15; font-weight: 700; }
    .jf-check { display: flex; gap: 8px; align-items: flex-start; font-size: 0.8rem; color: #e2e8f0; cursor: pointer; }
    .jf-check input { margin-top: 3px; flex: none; width: 16px; height: 16px; }
    .jf-check.bad span { color: #fca5a5; }
    .jf-check a { color: #facc15; }
    /* בלי הזחה אל מחוץ למסך: בתוך חלון נגלל היא יוצרת פס גלילה אופקי */
    .jf-hp { position: absolute; width: 0; height: 0; overflow: hidden; opacity: 0; pointer-events: none; }
    .jf-msg { color: #fca5a5; font-size: 0.85rem; }
    .jf-submit {
        padding: 10px 16px;
        font: inherit;
        font-weight: 700;
        font-size: 1rem;
        color: #0f1630;
        background: #facc15;
        border: 0;
        border-radius: 10px;
        cursor: pointer;
    }
    .jf-submit:disabled { opacity: 0.6; cursor: wait; }
    .jf-safe { margin: 0; font-size: 0.72rem; color: #94a3b8; text-align: center; }
    .jf-done { text-align: center; padding: 0.6rem 0.4rem; display: flex; flex-direction: column; gap: 0.5rem; align-items: center; }
    .jf-done-icon { font-size: 2.2rem; }
    .jf-done h3 { margin: 0; color: #facc15; }
    .jf-done p { margin: 0; color: #e2e8f0; font-size: 0.92rem; }
    @media (max-width: 520px) {
        .jf-form { grid-template-columns: 1fr; }
    }
</style>

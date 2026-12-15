<script>
    import { enhance } from "$app/forms";
    import { revealFlash } from "$lib/flashScroll.js";
    import { adPlans } from "$lib/adPlans.js";
    import { adImgFit, parseAdImageFit } from "$lib/adImageFit.js";
    import { AD_SLOT_COUNT, adSlotColor } from "$lib/adSlots.js";
    import AdPreviewLayer from "$lib/components/AdPreviewLayer.svelte";
    import AdScheduleTable from "$lib/components/AdScheduleTable.svelte";
    import AdDurationModal from "$lib/components/AdDurationModal.svelte";
    import AdRemoveDialog from "$lib/components/AdRemoveDialog.svelte";

    // מסך אישור פרסומות לאדמין - ממתינות / מאושרות / נדחות / אשפה.
    let { data, form } = $props();

    // הודעת "נשמר"/"נכשל" מוצגת בראש הדף - גוללים אליה כדי שמי שלחץ יראה מה קרה
    $effect(() => {
        if (form?.error || form?.message) revealFlash();
    });

    // "מחק" פותח חלון עם כרטיס הפרסומת שנמחקת - לראות בדיוק מה מוחקים
    /** @type {{ form: HTMLFormElement, ad: any } | null} */
    let removeAsk = $state(null);
    /** @param {MouseEvent} e @param {any} ad @param {string} [question] */
    function askRemove(e, ad, question = '') {
        const form = /** @type {HTMLButtonElement} */ (e.currentTarget).form;
        if (form && ad) { e.preventDefault(); removeAsk = { form, ad }; return; }
        if (question && !confirm(question)) e.preventDefault();
    }
    function finishRemove() {
        const form = removeAsk?.form;
        removeAsk = null;
        form?.requestSubmit();
    }

    /** @type {'pending' | 'approved' | 'rejected' | 'trash'} */
    let tab = $state("pending");

    // 12 המקומות הממוספרים בטור הפרסומות - בורר "מקום" בכרטיסי המאושרות
    const SLOT_NUMBERS = Array.from({ length: AD_SLOT_COUNT }, (_, i) => i + 1);

    let pending = $derived(data.ads.filter((/** @type {any} */ a) => a.status === "pending"));
    // המאושרות לפי מספר המקום בטור (מהשרת) - כדי שהחצים יזיזו בדיוק את
    // מה שהגולש רואה. המספר קבוע לפרסומת, גם דרך השהיה ופקיעה.
    let approved = $derived(
        data.ads
            .filter((/** @type {any} */ a) => a.status === "approved")
            .sort((/** @type {any} */ a, /** @type {any} */ b) => {
                const ao = a.slot ?? Number.MAX_SAFE_INTEGER;
                const bo = b.slot ?? Number.MAX_SAFE_INTEGER;
                if (ao !== bo) return ao - bo;
                return Date.parse(b.submittedAt || 0) - Date.parse(a.submittedAt || 0);
            }),
    );
    let rejected = $derived(data.ads.filter((/** @type {any} */ a) => a.status === "rejected"));
    let shown = $derived(tab === "pending" ? pending : tab === "approved" ? approved : tab === "rejected" ? rejected : []);
    // האשפה: נמחקו (שחזור) ופג תוקפן (חידוש) - מהשרת, החדשות בראש
    let trash = $derived(data.trash ?? []);
    let trashOpen = $state(false);

    /** @param {string} iso */
    function fmtDate(iso) {
        if (!iso) return "";
        const d = new Date(iso);
        if (isNaN(d.getTime())) return "";
        return d.toLocaleDateString("he-IL", { day: "2-digit", month: "2-digit", year: "numeric" });
    }

    // חלון הקציבה (AdDurationModal): כל פרטי התקופה והתשלום של הפרסומת +
    // קציבה במסלולים או תאריך תפוגה שרירותי. נפתח מכפתור "קצוב" (סופר-אדמין בלבד).
    /** @type {any} */
    let durationModal = $state(null);

    // מי תופסת כל מקום בטור - גם מושהית שומרת את המקום שלה.
    // extra = שכפל פרסומת: המקום תפוס בעותק נוסף של פרסומת שמקומה הראשי אחר
    let slotOccupants = $derived.by(() => {
        /** @type {Map<number, {id: string, title: string, extra?: boolean}>} */
        const m = new Map();
        for (const a of approved) {
            if (typeof a.slot === "number") m.set(a.slot, { id: a.id, title: a.title });
        }
        for (const a of approved) {
            for (const n of a.extraSlots ?? []) {
                if (!m.has(n)) m.set(n, { id: a.id, title: a.title, extra: true });
            }
        }
        return m;
    });
    /** שכפל פרסומת - המקומות הפנויים: קודם אלה שבאותה רביעייה (אותה משבצת
     *  בטור - שם הפרסומת נשארת קבועה בסבב), אחריהם כל השאר
     * @param {{slot?: number}} ad */
    function dupOptions(ad) {
        const free = SLOT_NUMBERS.filter((n) => !slotOccupants.has(n));
        const pos = typeof ad.slot === "number" ? (ad.slot - 1) % 4 : -1;
        const same = free.filter((n) => (n - 1) % 4 === pos);
        return { same, rest: free.filter((n) => !same.includes(n)) };
    }
    /** @param {string} t */
    function shortTitle(t) {
        return t.length > 22 ? t.slice(0, 21) + "…" : t;
    }
    // רביעייה = המקומות שמתחלפים באותה משבצת בטור: א׳ = 1,5,9,13 (העליונה),
    // ב׳ = 2,6,10,14, ג׳ = 3,7,11,15, ד׳ = 4,8,12,16 (התחתונה) - הבורר מקובץ
    // לפי הרביעיות האלו; הצבעים נשארים מ-adSlotColor כמו בטור (גוון לכל רביעייה)
    const GROUP_LETTERS = ["א", "ב", "ג", "ד", "ה", "ו", "ז", "ח"];
    const POS_NAMES = ["עליונה", "שנייה", "שלישית", "תחתונה"];
    /** @param {number} n */
    function slotGroup(n) {
        return ((n - 1) % 4) + 1;
    }
    /** @param {number} n */
    function slotPosName(n) {
        return POS_NAMES[(n - 1) % 4];
    }
    /** צבע לכל רביעייה במקרא של טבלת התזמון (כמו בגמ"ח הארצי) - רקע בהיר
     *  בלבד, כהה נשבר בהדגשת המערכת. @param {number} n */
    function slotOptionBg(n) {
        const g = slotGroup(n) % 4;
        if (g === 1) return "#dbeafe";
        if (g === 2) return "#dcfce7";
        if (g === 3) return "#fef9c3";
        return "#f3e8ff";
    }

    // הפרסומת המלאה של כל שורה בטבלת התזמון - לתצוגה המקדימה ולחלון הקציבה
    let adById = $derived(new Map(data.ads.map((/** @type {any} */ a) => [a.id, a])));
    /** אפשרויות הבורר מקובצות לרביעיות - כל קבוצה מקבלת כותרת optgroup משלה
     * @param {number[]} options */
    function groupSlotOptions(options) {
        /** @type {Map<number, number[]>} */
        const byGroup = new Map();
        for (const n of options) {
            const g = slotGroup(n);
            byGroup.set(g, [...(byGroup.get(g) ?? []), n]);
        }
        return [...byGroup.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([g, nums]) => ({ letter: GROUP_LETTERS[g - 1] ?? String(g), nums }));
    }
    /** תווית אפשרות בבורר המקום: מספר + מיקום ברביעייה; מקום תפוס מסומן עם שם הפרסומת שיושבת בו
     * @param {number} n @param {string} selfId */
    function slotOptionLabel(n, selfId) {
        const base = `${n} · ${slotPosName(n)}`;
        const occ = slotOccupants.get(n);
        if (!occ) return `${base} — פנוי`;
        if (occ.id === selfId) return occ.extra ? `${base} — שכפול שלה` : `${base} — המקום הנוכחי`;
        return `${base} ⚠ ${occ.extra ? 'שכפול: ' : ''}${shortTitle(occ.title)}`;
    }
    // אזהרה חיה ליד הבורר ברגע שנבחר מקום תפוס (לפי מזהה הפרסומת)
    /** @type {Record<string, string>} */
    let slotWarning = $state({});
    /** @param {Event} e @param {any} self */
    function onSlotPick(e, self) {
        const n = Number(/** @type {HTMLSelectElement} */ (e.currentTarget).value);
        const occ = slotOccupants.get(n);
        slotWarning = {
            ...slotWarning,
            [self.id]:
                !occ || occ.id === self.id
                    ? ""
                    : occ.extra
                      ? `מקום ${n} הוא שכפול של "${shortTitle(occ.title)}" — לחיצה על "העבר" תבטל את השכפול הזה`
                      : `מקום ${n} תפוס ע"י "${shortTitle(occ.title)}" — לחיצה על "העבר" תחליף ביניהן`,
        };
    }
    /** אישור אחרון לפני העברה למקום תפוס - אישור = החלפה, ביטול = כלום לא זז
     * @param {MouseEvent} e @param {any} self */
    function confirmSlotMove(e, self) {
        const formEl = /** @type {HTMLButtonElement} */ (e.currentTarget).form;
        const sel = formEl?.elements.namedItem("slot");
        const n = Number(/** @type {HTMLSelectElement | null} */ (sel)?.value);
        const occ = slotOccupants.get(n);
        if (!occ || occ.id === self.id) return;
        if (occ.extra) {
            const okDup = confirm(
                `⚠ מקום ${n} הוא שכפול של "${occ.title}".\n\n` +
                    `אישור — "${self.title}" תעבור למקום ${n}, והשכפול של "${occ.title}" שם יבוטל (המקום הראשי שלה לא זז).\n` +
                    `ביטול — ההעברה מתבטלת.`,
            );
            if (!okDup) e.preventDefault();
            return;
        }
        const ok = confirm(
            `⚠ מקום ${n} כבר תפוס על ידי "${occ.title}".\n\n` +
                `אישור — החלפה: "${self.title}" תעבור למקום ${n}, ו"${occ.title}" תעבור למקום ${self.slot ?? "-"}.\n` +
                `ביטול — ההעברה מתבטלת ושתי הפרסומות נשארות במקומן.`,
        );
        if (!ok) e.preventDefault();
    }

    // תצוגה מקדימה של הכרטיס כפי שהוא באמת מוצג בטור הפרסומות באתר
    /** @type {any} */
    let preview = $state(null);
</script>

<svelte:head>
    <title>אישור פרסומות | ניהול</title>
</svelte:head>

<div class="ads-admin" dir="rtl">
    <h1>📢 אישור פרסומות</h1>

    {#if data.backendUnavailable}
        <div class="admin-alert error">שרת התוכן אינו זמין כרגע - נסו לרענן בעוד רגע.</div>
    {/if}
    {#if form?.message}
        <div class="admin-alert ok" data-flash>{form.message}</div>
    {/if}
    {#if form?.error}
        <div class="admin-alert error" data-flash role="alert">{form.error}</div>
    {/if}

    <div class="tabs">
        <button type="button" class="tab-btn" class:active={tab === "pending"} onclick={() => (tab = "pending")}>
            ⏳ ממתינות ({pending.length})
        </button>
        <button type="button" class="tab-btn" class:active={tab === "approved"} onclick={() => (tab = "approved")}>
            ✅ מאושרות ({approved.length})
        </button>
        <button type="button" class="tab-btn" class:active={tab === "rejected"} onclick={() => (tab = "rejected")}>
            ❌ נדחו ({rejected.length})
        </button>
        <button type="button" class="tab-btn" class:active={tab === "trash"} onclick={() => (tab = "trash")}
                title="פרסומות שנמחקו או שפג תוקפן - לשחזור או לחידוש">
            🗑 אשפה ({trash.length})
        </button>
    </div>

    {#if tab === "trash"}
        <!-- אשפה: נמחקה = שחזור למצב הקודם (מקום ותוקף נשמרו); פגה = חידוש לתקופה חדשה -->
        {#if trash.length === 0}
            <p class="empty">האשפה ריקה.</p>
        {/if}
        {@render trashRows()}
    {:else if shown.length === 0}
        <p class="empty">אין פרסומות בקטגוריה הזו.</p>
    {/if}

    <div class="promo-list">
        {#each shown as ad, adIndex (ad.id)}
            <div class="promo-card">
                <div class="ad-card-img">
                    {#if ad.mainImage && ad.adStyle?.readyMade === true}
                        <!-- פרסומת מוכנה: כל התמונה נראית (contain), כמו באתר -->
                        <img src={ad.mainImage} alt={ad.title} class="rm-img" />
                        <span class="rm-badge" title="המפרסם העלה פרסומת גמורה משלו, והיא מוצגת כמו שהיא, בלי כותרת וסלוגן מעליה">פרסומת מוכנה</span>
                    {:else if ad.mainImage}
                        <!-- אותו מיקום/זום שהמפרסם קבע - המנהל מאשר את מה שבאמת יוצג -->
                        <img src={ad.mainImage} alt={ad.title} use:adImgFit={parseAdImageFit(ad.mainImageFit)} />
                    {:else}
                        <div class="no-img">אין תמונה</div>
                    {/if}
                </div>
                <div class="ad-card-body">
                    <div class="ad-card-head">
                        {#if ad.status === "approved"}
                            <!-- ריחוף = הכרטיס האמיתי צף ליד הכותרת (דסקטופ);
                                 הקשה = מודאל עם הכרטיס (נייד ודסקטופ) -->
                            <button
                                type="button"
                                class="ad-title-btn"
                                onmouseenter={(e) => preview?.show(e, ad)}
                                onmouseleave={() => preview?.hide()}
                                onclick={() => preview?.open(ad)}
                                title="תצוגה מקדימה של הפרסומת כפי שהיא מוצגת באתר"
                            >{ad.title}</button>
                        {:else}
                            <h2>{ad.title}</h2>
                        {/if}
                        <span class="status-pill {ad.status}">
                            {ad.status === "pending" ? "ממתינה" : ad.status === "approved" ? "מאושרת" : "נדחתה"}
                        </span>
                        {#if ad.replacesTitle}
                            <!-- עדכון שמפרסם שלח על פרסומת שכבר רצה. בלי החיווי
                                 הזה זה נראה כמו בקשה לפרסומת שנייה, והאישור היה
                                 מפתיע: הישנה יורדת ברגע שהעדכון מאושר. -->
                            <span class="status-pill approved">✏️ עדכון ל"{ad.replacesTitle}"</span>
                        {/if}
                        {#if ad.status === "approved" && ad.paused}
                            <span class="status-pill pending">⏸ מושהית — {ad.pausedDaysLeft ?? 0} ימים שמורים</span>
                        {/if}
                        {#if ad.payment === "code"}
                            <span class="status-pill approved">💳 קוד תנועה — כמו שולם</span>
                        {:else if ad.codeRequested}
                            <!-- הקוד הוא בקשה בלבד. חייב לומר במפורש שלא שולם,
                                 אחרת מאשרים פרסומת בהנחה שנכנס כסף. -->
                            <span class="status-pill pending">🎟️ ביקש חינם עם קוד — לא שולם</span>
                        {:else}
                            <span class="status-pill pending">⌛ תשלום לתיאום</span>
                        {/if}
                    </div>
                    <p class="ad-sub">{ad.subtitle}</p>
                    {#if ad.hoverText}<p class="ad-hover">ריחוף: {ad.hoverText}</p>{/if}
                    <p class="ad-meta">
                        {#if ad.submittedBy?.email}👤 {ad.submittedBy.email} · {/if}
                        📅 נשלחה: {fmtDate(ad.submittedAt)}
                        {#if ad.status === "approved" && ad.expiresAt} · ⏳ תוקף עד: {fmtDate(ad.expiresAt)}{/if}
                    </p>
                    {#if ad.landing?.phone || ad.landing?.website}
                        <p class="ad-meta">
                            {#if ad.landing.phone}📞 {ad.landing.phone}{/if}
                            {#if ad.landing.website}
                                · 🌐 <a href={ad.landing.website} target="_blank" rel="noopener noreferrer">{ad.landing.website}</a>
                            {/if}
                        </p>
                    {/if}
                    {#if ad.editable && ad.status !== "rejected"}
                        <!-- קיצור דרך למי שהפרסומת שלו (ולסופר-אדמין - לכל פרסומת):
                             אותו מסלול בדיוק כמו "ערוך" ב"הפרסומות שלי" באזור האישי. -->
                        <p class="ad-meta">
                            <a class="ad-edit-link" href="/advertise/builder?edit={ad.id}">
                                ✏️ ערוך את תוכן הפרסומת
                            </a>
                        </p>
                    {/if}
                    {#if ad.replacesTitle && ad.status === "pending"}
                        <p class="ad-meta">
                            אישור העדכון יוריד את "{ad.replacesTitle}" ויכניס את זו
                            במקומה — באותו מקום בטור ועם אותו תאריך סיום.
                        </p>
                    {/if}
                    {#if ad.rejectionReason}
                        <p class="ad-reject-reason">סיבת דחייה: {ad.rejectionReason}</p>
                    {/if}

                    {#if ad.status === "approved" && tab === "approved"}
                        <!-- מקום מעל 12 (גלישה) מתווסף לבורר כדי שלא ייעלם -->
                        {@const slotOptions = ad.slot && !SLOT_NUMBERS.includes(ad.slot)
                            ? [...SLOT_NUMBERS, ad.slot].sort((/** @type {number} */ a, /** @type {number} */ b) => a - b)
                            : SLOT_NUMBERS}
                        <!-- מספר המקום הקבוע של הפרסומת בטור + החלפת מקום.
                             המספר נשאר לה גם דרך השהיה ופקיעה. -->
                        <div class="slot-row">
                            <!-- הצבע זהה לזה שהמקום מקבל בטור הפרסומות
                                 (adSlots.js), כדי לזהות את המשפחה בלי לספור -->
                            <span
                                class="slot-badge"
                                style="background: {adSlotColor(ad.slot).bg}; border-color: {adSlotColor(ad.slot).border}; color: {adSlotColor(ad.slot).text}"
                            >{ad.slot ?? "-"}</span>
                            <span class="slot-label">מקום {ad.slot ?? "-"} מתוך {AD_SLOT_COUNT} בטור הפרסומות</span>
                            <form method="POST" action="?/move" use:enhance>
                                <input type="hidden" name="id" value={ad.id} />
                                <input type="hidden" name="dir" value="up" />
                                <button type="submit" class="a-btn ghost" disabled={adIndex === 0} title="העלה מקום אחד">▲ למעלה</button>
                            </form>
                            <form method="POST" action="?/move" use:enhance>
                                <input type="hidden" name="id" value={ad.id} />
                                <input type="hidden" name="dir" value="down" />
                                <button type="submit" class="a-btn ghost" disabled={adIndex === approved.length - 1} title="הורד מקום אחד">▼ למטה</button>
                            </form>
                            <!-- העברה ישירה למקום מספרי; מקום תפוס - השתיים מתחלפות -->
                            <form method="POST" action="?/setSlot" use:enhance class="slot-form">
                                <input type="hidden" name="id" value={ad.id} />
                                <select name="slot" class="duration-select" onchange={(e) => onSlotPick(e, ad)}>
                                    <!-- כל רביעייה (1/5/9/13 וכו׳ - אותה משבצת בטור) תחת כותרת משלה.
                                         הרקע לבן (ברירת המחדל של הבורר במערכת), והמספר
                                         בצבע המשפחה של אותו מקום - 1/5/9/13 באותו גוון.
                                         מקום שתפוס ע"י פרסומת אחרת - אדום, עם שמה -->
                                    {#each groupSlotOptions(slotOptions) as grp (grp.letter)}
                                        <optgroup label="— רביעייה {grp.letter}׳ · המשבצת ה{slotPosName(grp.nums[0])} בטור —">
                                            {#each grp.nums as n (n)}
                                                {@const occ = slotOccupants.get(n)}
                                                {@const takenByOther = !!occ && occ.id !== ad.id}
                                                <option
                                                    value={n}
                                                    selected={n === ad.slot}
                                                    style="background:{takenByOther ? '#fee2e2' : '#fff'};color:{takenByOther ? '#991b1b' : adSlotColor(n).btn};font-weight:800"
                                                >{slotOptionLabel(n, ad.id)}</option>
                                            {/each}
                                        </optgroup>
                                    {/each}
                                </select>
                                <button type="submit" class="a-btn ghost" onclick={(e) => confirmSlotMove(e, ad)} title="העבר למקום שנבחר; מקום תפוס - תתבקש לאשר החלפה בין השתיים">⇄ העבר</button>
                                {#if slotWarning[ad.id]}
                                    <span class="slot-warning">⚠ {slotWarning[ad.id]}</span>
                                {/if}
                            </form>
                        </div>
                    {/if}

                    <div class="ad-actions">
                        {#if ad.status === "approved"}
                            <a href="/ads/{ad.id}" target="_blank" class="a-btn ghost">פתח את דף הנחיתה ↗</a>
                            <!-- חלון הקציבה: פרטי תשלום ותאריכים + שינוי תקופה/תפוגה.
                                 שמור לסופר-אדמין - אדמין רגיל לא רואה את הכפתור -->
                            {#if data.superAdmin}
                                <button type="button" class="a-btn ghost" onclick={() => durationModal = ad}
                                        title="פרטי התקופה והתשלום + שינוי תקופה או תאריך תפוגה">⏱ קצוב</button>
                            {/if}
                            {#if ad.paused}
                                <form method="POST" action="?/resume" use:enhance>
                                    <input type="hidden" name="id" value={ad.id} />
                                    <button type="submit" class="a-btn approve" title="הימים השמורים נספרים מהיום">▶ המשך</button>
                                </form>
                            {:else}
                                <!-- השהיה: יורדת מהאתר, הימים שנותרו נשמרים לה -->
                                <form method="POST" action="?/pause" use:enhance>
                                    <input type="hidden" name="id" value={ad.id} />
                                    <button
                                        type="submit"
                                        class="a-btn ghost"
                                        onclick={(e) => {
                                            if (!confirm("להשהות את הפרסומת? היא תרד מהאתר והימים שנותרו יישמרו לה.")) e.preventDefault();
                                        }}
                                    >
                                        ⏸ השהה
                                    </button>
                                </form>
                            {/if}
                            <!-- הורדה מהאתר בלי מחיקה: הפרסומת חוזרת לממתינות -->
                            <form method="POST" action="?/unapprove" use:enhance>
                                <input type="hidden" name="id" value={ad.id} />
                                <button
                                    type="submit"
                                    class="a-btn ghost"
                                    onclick={(e) => {
                                        if (!confirm("להוריד את הפרסומת מהאתר ולהחזיר אותה לממתינות?")) e.preventDefault();
                                    }}
                                >
                                    ⏸ הורד מהאתר
                                </button>
                            </form>
                        {/if}
                        {#if ad.status !== "approved"}
                            <form method="POST" action="?/approve" use:enhance class="approve-form">
                                <input type="hidden" name="id" value={ad.id} />
                                <label class="duration-label">
                                    שולם עבור:
                                    <!-- ברירת המחדל = התקופה שהמפרסם בחר בשליחה -->
                                    <select name="durationDays" class="duration-select">
                                        {#each adPlans as plan (plan.days)}
                                            <option value={plan.days} selected={ad.requestedDurationDays === plan.days}>
                                                {plan.label} — {plan.price} ₪
                                            </option>
                                        {/each}
                                    </select>
                                </label>
                                <button type="submit" class="a-btn approve">✅ אשר ופרסם</button>
                            </form>
                        {/if}
                        {#if ad.status !== "rejected"}
                            <form method="POST" action="?/reject" use:enhance class="reject-form">
                                <input type="hidden" name="id" value={ad.id} />
                                <input type="text" name="reason" placeholder="סיבת דחייה (לא חובה)" class="reject-input" />
                                <button type="submit" class="a-btn reject">❌ דחה</button>
                            </form>
                        {/if}
                        <!-- שכפל פרסומת (סופר-אדמין): אותה פרסומת גם במקומות נוספים - למשל
                             2 ו-6 (אותה רביעייה), כך שהיא נשארת באותה משבצת ולא מתחלפת בסבב.
                             תג ⧉ = שכפול קיים; לחיצה עליו מבטלת אותו -->
                        {#if data.superAdmin && typeof ad.slot === "number"}
                            {@const dup = dupOptions(ad)}
                            {#if (ad.extraSlots ?? []).length + dup.same.length + dup.rest.length > 0}
                                <div style="display: contents">
                                    {#each ad.extraSlots ?? [] as n (n)}
                                        <form method="POST" action="?/removeExtraSlot" use:enhance>
                                            <input type="hidden" name="id" value={ad.id} />
                                            <input type="hidden" name="slot" value={n} />
                                            <button
                                                type="submit"
                                                class="slot-badge"
                                                style="background: {adSlotColor(n).bg}; border-color: {adSlotColor(n).border}; color: {adSlotColor(n).text}; cursor: pointer"
                                                title="שכפול במקום {n} (המשבצת ה{slotPosName(n)} בטור) - לחיצה מבטלת את השכפול"
                                            >⧉ {n} ✕</button>
                                        </form>
                                    {/each}
                                    {#if dup.same.length + dup.rest.length > 0}
                                        <form method="POST" action="?/addExtraSlot" use:enhance>
                                            <input type="hidden" name="id" value={ad.id} />
                                            <select
                                                name="slot"
                                                class="duration-select"
                                                aria-label="שכפל פרסומת"
                                                onchange={(e) => e.currentTarget.form?.requestSubmit()}
                                            >
                                                <option value="" selected disabled>⧉ שכפל פרסומת</option>
                                                {#if dup.same.length > 1}
                                                    <option value="same" style="background:#fff;color:#111;font-weight:800">
                                                        ★ קבועה בכל הרביעייה ({dup.same.join(", ")})
                                                    </option>
                                                {/if}
                                                {#if dup.same.length > 0}
                                                    <optgroup label="★ אותה רביעייה (אותה משבצת)">
                                                        {#each dup.same as n (n)}
                                                            <option value={n} style="background:#fff;color:{adSlotColor(n).btn};font-weight:800">
                                                                {n} · {slotPosName(n)}
                                                            </option>
                                                        {/each}
                                                    </optgroup>
                                                {/if}
                                                {#each groupSlotOptions(dup.rest) as grp (grp.letter)}
                                                    <optgroup label="— רביעייה {grp.letter}׳ —">
                                                        {#each grp.nums as n (n)}
                                                            <option value={n} style="background:#fff;color:{adSlotColor(n).btn};font-weight:800">
                                                                {n} · {slotPosName(n)}
                                                            </option>
                                                        {/each}
                                                    </optgroup>
                                                {/each}
                                            </select>
                                        </form>
                                    {/if}
                                </div>
                            {/if}
                        {/if}
                    </div>
                </div>
            </div>
        {/each}
    </div>

    <!-- ============================================================ -->
    <!-- תזמון פרסומות פעילות + תאריכי פקיעה - אותה טבלה כמו בגמ"ח    -->
    <!-- הארצי ובקהילה בשכונה: מקום + העבר, תקופה, וכל הניהול מהשורה  -->
    <!-- ============================================================ -->
    <section class="sched">
        <div class="sched-head">
            <div class="sched-title">
                <span class="sched-icon" aria-hidden="true">📅</span>
                <h2>תזמון פרסומות</h2>
                <span class="sched-count">{data.schedules?.length ?? 0}</span>
            </div>
            <div class="sched-legend">
                <span class="tone-emerald"><span class="dot"></span>פעילה</span>
                <span class="tone-amber"><span class="dot"></span>≤ 7 ימים</span>
                <span class="tone-red"><span class="dot"></span>פגה</span>
                <span class="tone-blue"><span class="dot"></span>מושהית</span>
            </div>
        </div>

        <!-- מקרא הרביעיות: רביעייה = המקומות שמתחלפים באותה משבצת בטור (1,5,9,13 וכו׳),
             וכל רביעייה צבועה בצבע שלה. בכל רגע הטור מציג מקום אחד מכל רביעייה -->
        <div class="sched-quads">
            <span>כל רביעייה מתחלפת באותה משבצת בטור:</span>
            {#each groupSlotOptions(SLOT_NUMBERS) as grp (grp.letter)}
                <span class="quad-chip" style="background:{slotOptionBg(grp.nums[0])}">{grp.letter}׳ · {grp.nums.join(", ")}</span>
            {/each}
            <span class="dim">א׳ למעלה, ד׳ למטה; בכל רגע מוצג מקום אחד מכל רביעייה</span>
        </div>

        {#if !data.schedules?.length}
            <div class="sched-empty">אין כרגע פרסומות פעילות באתר</div>
        {:else}
            <AdScheduleTable
                schedules={data.schedules}
                approved={approved}
                superAdmin={data.superAdmin}
                onduration={(id) => (durationModal = adById.get(id) ?? null)}
                onhover={(e, id) => preview?.show(e, adById.get(id))}
                onleave={() => preview?.hide()}
                onopen={(id) => preview?.open(adById.get(id))}
            />
        {/if}
    </section>

    {#snippet trashRows()}
        <div class="trash-list">
            {#each trash as t (t.id)}
                <div class="trash-row">
                    <span class="trash-body">
                        <button
                            type="button"
                            class="ad-title-btn trash-title"
                            onmouseenter={(e) => preview?.show(e, adById.get(t.id) ?? t)}
                            onmouseleave={() => preview?.hide()}
                            onclick={() => preview?.open(adById.get(t.id) ?? t)}
                            title="תצוגה מקדימה של הפרסומת"
                        >{t.title}</button>
                        <span class="trash-meta">
                            <span class="status-pill {t.kind === 'deleted' ? 'rejected' : 'pending'}">{t.kind === "deleted" ? "נמחקה" : "פג התוקף"}</span>
                            {fmtDate(t.at)} · {t.advertiserName}
                        </span>
                    </span>
                    <span class="trash-actions">
                        {#if t.kind === "deleted"}
                            {#if data.superAdmin}
                                <form method="POST" action="?/restore" use:enhance>
                                    <input type="hidden" name="id" value={t.id} />
                                    <button type="submit" class="a-btn approve" title="חזרה למצב שלפני המחיקה">♻ שחזר</button>
                                </form>
                                <form method="POST" action="?/purge" use:enhance>
                                    <input type="hidden" name="id" value={t.id} />
                                    <button type="submit" class="a-btn reject"
                                            onclick={(e) => { if (!confirm(`למחוק לצמיתות את "${t.title}"? אין דרך חזרה.`)) e.preventDefault(); }}>
                                        ✕ מחק לצמיתות
                                    </button>
                                </form>
                            {/if}
                        {:else}
                            <form method="POST" action="?/approve" use:enhance>
                                <input type="hidden" name="id" value={t.id} />
                                <input type="hidden" name="durationDays" value={t.requestedDurationDays ?? ""} />
                                <button type="submit" class="a-btn approve" title="פרסום מחדש לתקופה חדשה מהיום, באותו מקום בטור">♻ חדש</button>
                            </form>
                            {#if data.superAdmin}
                                <form method="POST" action="?/remove" use:enhance>
                                    <input type="hidden" name="id" value={t.id} />
                                    <button type="submit" class="a-btn ghost" title="העברה לאשפה - אפשר לשחזר"
                                            onclick={(e) => askRemove(e, data.ads.find((/** @type {any} */ a) => a.id === t.id))}>🗑 מחק</button>
                                </form>
                            {/if}
                        {/if}
                    </span>
                </div>
            {/each}
        </div>
    {/snippet}

    <!-- אשפה - קומה מתקפלת: כל המחוקים והפגים + שחזור -->
    <section class="trash-floor">
        <button type="button" class="trash-floor-head" onclick={() => (trashOpen = !trashOpen)} aria-expanded={trashOpen}>
            <span aria-hidden="true">🗑</span>
            <h2>אשפה</h2>
            <span class="sched-count">{trash.length}</span>
            <span class="trash-floor-arrow">{trashOpen ? "▲" : "▼"}</span>
        </button>
        {#if trashOpen}
            {#if trash.length === 0}
                <p class="empty">האשפה ריקה.</p>
            {:else}
                {@render trashRows()}
            {/if}
        {/if}
    </section>

    <!-- תצוגה מקדימה: ריחוף על כותרת פרסומת מאושרת (דסקטופ) / הקשה (נייד ודסקטופ) -->
    <AdPreviewLayer bind:this={preview} />
</div>

<!-- חלון הקציבה (משותף עם "הפרסומות שלי") -->
{#if durationModal}
    <AdDurationModal ad={durationModal} onclose={() => (durationModal = null)} />
{/if}

<!-- "מחק": חלון אישור עם כרטיס הפרסומת שנמחקת -->
{#if removeAsk}
    <AdRemoveDialog ad={removeAsk.ad} onremove={finishRemove} onclose={() => (removeAsk = null)} />
{/if}

<svelte:window onkeydown={(e) => { if (e.key === "Escape") { durationModal = null; } }} />

<style>
    .ads-admin {
        max-width: 56rem;
        margin: 0 auto;
        padding: 1rem 1rem 3rem;
    }
    .ads-admin h1 {
        font-size: 1.75rem;
        font-weight: 900;
        color: #fff;
        margin: 0 0 1.25rem;
        text-align: center;
    }

    .admin-alert {
        border-radius: 0.75rem;
        padding: 0.75rem 1rem;
        font-size: 0.9rem;
        font-weight: 700;
        margin-bottom: 1rem;
        text-align: center;
    }
    .admin-alert.ok {
        background: rgba(34, 197, 94, 0.12);
        border: 1px solid rgba(34, 197, 94, 0.35);
        color: #86efac;
    }
    .admin-alert.error {
        background: rgba(239, 68, 68, 0.12);
        border: 1px solid rgba(239, 68, 68, 0.35);
        color: #fca5a5;
    }

    .tabs {
        display: flex;
        gap: 0.5rem;
        margin-bottom: 1.25rem;
        flex-wrap: wrap;
        justify-content: center;
    }
    .ad-edit-link {
        color: #fcd34d;
        font-weight: 800;
        text-decoration: none;
    }
    .ad-edit-link:hover { text-decoration: underline; }
    .tab-btn {
        padding: 0.5rem 1.1rem;
        border-radius: 999px;
        border: 1px solid rgba(255, 255, 255, 0.15);
        background: rgba(255, 255, 255, 0.05);
        color: #d1d5db;
        font-weight: 700;
        font-size: 0.9rem;
        cursor: pointer;
        font-family: inherit;
        transition: all 0.15s;
    }
    .tab-btn:hover { color: #fff; }
    .tab-btn.active {
        background: #f59e0b;
        border-color: #f59e0b;
        color: #000;
    }

    .empty {
        text-align: center;
        color: #6b7280;
        padding: 2rem 0;
    }

    .promo-list {
        display: flex;
        flex-direction: column;
        gap: 1rem;
    }
    .promo-card {
        display: flex;
        gap: 1rem;
        background: rgba(255, 255, 255, 0.03);
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 1rem;
        padding: 1rem;
    }
    @media (max-width: 640px) {
        .promo-card { flex-direction: column; }
    }
    .ad-card-img {
        width: 120px;
        flex-shrink: 0;
        border-radius: 0.6rem;
        overflow: hidden;
        background: rgba(0, 0, 0, 0.3);
        /* עוגן לתמונה הממוקמת אבסולוטית ע"י adImgFit + גובה שלא יקרוס */
        position: relative;
        min-height: 160px;
    }
    @media (max-width: 640px) {
        .ad-card-img { width: 100%; height: 180px; max-height: 180px; }
    }
    .ad-card-img img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
    }
    /* פרסומת מוכנה: התמונה כולה בתוך המשבצת, עם תווית קטנה */
    .ad-card-img img.rm-img {
        position: absolute;
        inset: 0;
        object-fit: contain;
        background: #111827;
    }
    .rm-badge {
        position: absolute;
        right: 0.25rem;
        bottom: 0.25rem;
        padding: 0.1rem 0.4rem;
        border-radius: 0.25rem;
        background: rgba(0, 0, 0, 0.7);
        color: #fcd34d;
        font-size: 10px;
        font-weight: 700;
    }
    .no-img {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 100%;
        min-height: 100px;
        color: #6b7280;
        font-size: 0.75rem;
    }
    .ad-card-body {
        flex: 1;
        min-width: 0;
    }
    .ad-card-head {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin-bottom: 0.25rem;
        flex-wrap: wrap;
    }
    .ad-card-head h2 {
        font-size: 1.1rem;
        font-weight: 900;
        color: #fff;
        margin: 0;
    }
    /* כותרת פרסומת מאושרת - כפתור שנראה כמו הכותרת, עם רמז קו-תחתון
       מנוקד שיש כאן תצוגה מקדימה */
    .ad-title-btn {
        font-size: 1.1rem;
        font-weight: 900;
        color: #fff;
        margin: 0;
        padding: 0;
        background: none;
        border: none;
        font-family: inherit;
        cursor: pointer;
        text-align: right;
        text-decoration: underline dotted rgba(255, 255, 255, 0.35);
        text-underline-offset: 4px;
    }
    .ad-title-btn:hover { color: #fcd34d; }

    /* האשפה - שורה קומפקטית לכל פרסומת */
    .trash-list {
        display: flex;
        flex-direction: column;
        gap: 0.4rem;
        margin-bottom: 1.5rem;
    }
    .trash-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        flex-wrap: wrap;
        padding: 0.5rem 0.75rem;
        border-radius: 0.75rem;
        background: rgba(255, 255, 255, 0.04);
        border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .trash-body {
        display: flex;
        flex-direction: column;
        gap: 0.2rem;
        min-width: 0;
    }
    .trash-title { font-size: 0.95rem; text-align: right; }
    .trash-meta {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        font-size: 0.75rem;
        color: #9ca3af;
    }
    .trash-actions {
        display: flex;
        align-items: center;
        gap: 0.4rem;
        flex-wrap: wrap;
    }
    .status-pill {
        font-size: 0.7rem;
        font-weight: 900;
        padding: 0.15rem 0.6rem;
        border-radius: 999px;
    }
    .status-pill.pending {
        background: rgba(245, 158, 11, 0.15);
        border: 1px solid rgba(245, 158, 11, 0.4);
        color: #fcd34d;
    }
    .status-pill.approved {
        background: rgba(34, 197, 94, 0.15);
        border: 1px solid rgba(34, 197, 94, 0.4);
        color: #86efac;
    }
    .status-pill.rejected {
        background: rgba(239, 68, 68, 0.15);
        border: 1px solid rgba(239, 68, 68, 0.4);
        color: #fca5a5;
    }
    .ad-sub {
        color: #d1d5db;
        font-size: 0.9rem;
        margin: 0 0 0.35rem;
    }
    .ad-hover {
        color: #9ca3af;
        font-size: 0.8rem;
        margin: 0 0 0.35rem;
    }
    .ad-meta {
        color: #6b7280;
        font-size: 0.75rem;
        margin: 0 0 0.25rem;
    }
    .ad-meta a { color: #93c5fd; }
    .ad-reject-reason {
        color: #fca5a5;
        font-size: 0.8rem;
        font-weight: 700;
        margin: 0.25rem 0;
    }

    .ad-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
        margin-top: 0.75rem;
    }
    /* שורת המקום בטור + חצי החלפת מקום */
    .slot-row {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
        margin-top: 0.75rem;
        padding-top: 0.6rem;
        border-top: 1px solid rgba(255, 255, 255, 0.12);
    }
    .slot-badge {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 1.6rem;
        height: 1.6rem;
        border-radius: 0.5rem;
        /* הצבעים עצמם מוזרקים inline לפי מספר המקום (adSlotColor);
           כאן רק נשארת נפילה-לברירת-מחדל למקרה שאין מספר */
        background: rgba(148, 163, 184, 0.15);
        border: 1px solid rgba(148, 163, 184, 0.4);
        color: #cbd5e1;
        font-weight: 900;
        font-size: 0.8rem;
    }
    .slot-label {
        font-size: 0.75rem;
        font-weight: 700;
        opacity: 0.75;
        margin-inline-end: auto;
    }
    .a-btn:disabled {
        opacity: 0.35;
        cursor: not-allowed;
    }
    .a-btn {
        padding: 0.45rem 1rem;
        border-radius: 0.6rem;
        border: none;
        font-weight: 800;
        font-size: 0.8rem;
        cursor: pointer;
        font-family: inherit;
        text-decoration: none;
        transition: all 0.15s;
        display: inline-flex;
        align-items: center;
    }
    .a-btn.approve { background: #16a34a; color: #fff; }
    .a-btn.approve:hover { background: #22c55e; }
    .a-btn.reject { background: rgba(239, 68, 68, 0.85); color: #fff; }
    .a-btn.reject:hover { background: #ef4444; }
    .a-btn.ghost {
        background: rgba(255, 255, 255, 0.08);
        color: #d1d5db;
        border: 1px solid rgba(255, 255, 255, 0.15);
    }
    .a-btn.ghost:hover { color: #fff; }
    .approve-form,
    .reject-form,
    .slot-form {
        display: flex;
        gap: 0.4rem;
        align-items: center;
        flex-wrap: wrap;
    }
    .duration-label {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        font-size: 0.75rem;
        color: #9ca3af;
        font-weight: 700;
    }
    .duration-select {
        padding: 0.4rem 0.5rem;
        border-radius: 0.5rem;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.15);
        color: #fff;
        font-size: 0.75rem;
        font-weight: 700;
        font-family: inherit;
        cursor: pointer;
    }
    .reject-input {
        padding: 0.4rem 0.7rem;
        border-radius: 0.5rem;
        background: rgba(255, 255, 255, 0.05);
        border: 1px solid rgba(255, 255, 255, 0.12);
        color: #fff;
        font-size: 0.75rem;
        outline: none;
        font-family: inherit;
        width: 170px;
    }
    .reject-input:focus { border-color: rgba(239, 68, 68, 0.5); }

    /* אזהרת מקום תפוס ליד בורר המקום */
    .slot-warning {
        font-size: 0.7rem;
        font-weight: 700;
        color: #fcd34d;
        line-height: 1.3;
        max-width: 180px;
    }

    /* --- טבלת תזמון הפרסומות (כמו בגמ"ח הארצי) --- */
    .trash-floor { margin-top: 2rem; }
    .trash-floor-head {
        display: flex; align-items: center; gap: 0.5rem; width: 100%;
        padding: 0.5rem 0.75rem; border-radius: 0.75rem; cursor: pointer;
        background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.08);
        color: #fff; text-align: right;
    }
    .trash-floor-head:hover { background: rgba(255, 255, 255, 0.08); }
    .trash-floor-head h2 { margin: 0; font-size: 1.05rem; font-weight: 900; color: #fff; }
    .trash-floor-arrow { margin-right: auto; color: #9ca3af; font-size: 0.75rem; }

    .sched { margin-top: 2.5rem; }
    .sched-head {
        display: flex; align-items: center; justify-content: space-between;
        flex-wrap: wrap; gap: 0.5rem; margin-bottom: 0.75rem;
    }
    .sched-title { display: flex; align-items: center; gap: 0.5rem; }
    .sched-title h2 { margin: 0; font-size: 1.125rem; font-weight: 900; color: #fff; }
    .sched-icon { font-size: 1.5rem; }
    .sched-count {
        font-size: 0.75rem; font-weight: 700; color: #d1d5db;
        background: rgba(255, 255, 255, 0.1); border: 1px solid rgba(255, 255, 255, 0.2);
        padding: 0.125rem 0.5rem; border-radius: 999px;
    }
    .sched-legend { display: flex; align-items: center; gap: 0.5rem; font-size: 0.75rem; }
    .sched-legend > span { display: inline-flex; align-items: center; gap: 0.25rem; }
    .sched-legend .dot { width: 0.5rem; height: 0.5rem; border-radius: 999px; background: currentColor; }
    .sched-quads {
        display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;
        margin-bottom: 0.75rem; font-size: 0.75rem; font-weight: 700; color: #d1d5db;
    }
    .sched-quads .dim { color: #6b7280; }
    .quad-chip {
        padding: 0.125rem 0.5rem; border-radius: 999px;
        border: 1px solid rgba(0, 0, 0, 0.2); color: #111;
    }
    .sched-empty {
        text-align: center; padding: 2rem 0; color: #6b7280; font-size: 0.875rem; font-style: italic;
        border: 1px dashed rgba(255, 255, 255, 0.1); border-radius: 1rem;
    }
    .tone-emerald { color: #6ee7b7; }
    .tone-amber { color: #fcd34d; }
    .tone-red { color: #fca5a5; }
    .tone-blue { color: #93c5fd; }
</style>

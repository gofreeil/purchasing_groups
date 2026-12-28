<script>
    // נגן סרטון ההדרכה (tv.gofreeil.com). הנגן הצף בגלילה מגיע מ-embed-float.js שב-app.html.
    import { VIDEO } from "$lib/video.js";

    /** fill: ממלא את רוחב ההורה במקום 66% (דף אודותינו) */
    let { fill = false } = $props();
</script>

<div class="video-container-large" class:video-fill={fill}>
    <iframe
        src={VIDEO.embedUrl}
        title="סרטון הדרכה על קבוצות רכישות חוסכוניות"
        aria-describedby="video-desc"
        frameborder="0"
        loading="lazy"
        allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
        allowfullscreen
    ></iframe>
</div>

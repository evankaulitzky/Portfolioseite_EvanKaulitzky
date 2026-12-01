const music = document.querySelector('#menu-music');
const control = document.querySelector('#menu-sound');
music.volume = 0.42;

function refreshControl() {
    control.textContent = music.paused ? 'Musik abspielen' : 'Musik pausieren';
    control.setAttribute('aria-pressed', String(!music.paused));
}

control.addEventListener('click', async () => {
    if (!music.paused) {
        music.pause();
        return;
    }
    try { await music.play(); }
    catch { control.textContent = 'Musik gerade nicht verfügbar'; }
});
music.addEventListener('play', refreshControl);
music.addEventListener('pause', refreshControl);

if (music.hasAttribute('data-autoplay')) {
    let muted = false;
    try { muted = localStorage.getItem('super-high.muted') === 'true'; } catch {}
    if (!muted) music.play().catch(refreshControl);
}

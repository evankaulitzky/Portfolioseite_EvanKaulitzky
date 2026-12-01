// Super High · MI 2 (2019). Die beiden Tiled-Welten teilen sich Physik und Spielregeln.
const levels = [
    {
        name: 'Skyline', map: 'skyline', music: 'level1', speed: 175, jump: 285,
        spawn: { x: 48, surface: 656 },
        checkpoints: [{ x: 700, surface: 432 }, { x: 1544, surface: 496 }],
        goal: { x: 2248, surface: 304 },
        objective: 'Erreiche das Portal auf dem letzten Hügel.'
    },
    {
        name: 'Wald', map: 'forrest', music: 'level2', speed: 155, jump: 335,
        spawn: { x: 500, surface: 784 },
        checkpoints: [{ x: 1300, surface: 608 }, { x: 1480, surface: 656 }, { x: 1944, surface: 528 }],
        jumpSigns: [{ x: 624, surface: 784 }, { x: 1560, surface: 656 }, { x: 2312, surface: 576 }],
        goal: { x: 2572, surface: 512 },
        objective: 'Folge den Pfeilen und spring mit Anlauf über die Lichtungen.'
    }
];

const effects = [
    { label: 'Tempo sinkt, Sprungkraft steigt', speed: 0.72, jump: 1.14 },
    { label: 'Tempo und Sprungkraft steigen', speed: 1.72, jump: 1.14 },
    { label: 'Sicht und Beweglichkeit verändern sich', speed: 0.72, jump: 0.90, tint: 0.38 }
];
const buttons = {
    pause: document.querySelector('#pause-button'),
    resume: document.querySelector('#resume-button'),
    sound: document.querySelector('#sound-button'),
    gameOverSound: document.querySelector('#game-over-sound')
};
const stage = document.querySelector('#game');
const dialog = document.querySelector('#game-dialog');
const dialogTitle = document.querySelector('#dialog-title');
const dialogMessage = document.querySelector('#dialog-message');
const objective = document.querySelector('#objective');
const notice = document.querySelector('#notice');
const itemCount = document.querySelector('#item-count');
const progress = document.querySelector('#route-progress');
const effectStatus = document.querySelector('#effect-status');
const effectCountdown = document.querySelector('#effect-countdown');
const heldKeys = new Set();
const keyboardActions = {
    ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'jump', Space: 'jump', KeyW: 'jump'
};
const run = { items: 0, level: null, muted: readMute() };
const jumpBufferMs = 110;
const ledgeGraceMs = 85;
let jumpRequested = false;

function readMute() {
    try { return localStorage.getItem('super-high.muted') === 'true'; }
    catch { return false; }
}

function refreshSound() {
    for (const button of [buttons.sound, buttons.gameOverSound]) {
        button.textContent = run.muted ? 'Ton aus' : 'Ton an';
        button.setAttribute('aria-pressed', String(!run.muted));
    }
    if (run.level) run.level.sound.mute = run.muted;
}

function clearInput() {
    heldKeys.clear();
    jumpRequested = false;
    if (run.level) run.level.jumpBufferedUntil = -Infinity;
}

function openDialog(title, message, canResume = false) {
    clearInput();
    dialogTitle.textContent = title;
    dialogMessage.textContent = message;
    buttons.resume.hidden = !canResume;
    if (!dialog.open) dialog.showModal();
}

function togglePause() {
    const level = run.level;
    if (!level || level.finished) return;
    if (level.sys.isPaused()) {
        dialog.close();
        level.scene.resume();
        if (level.music?.isPaused) level.music.resume();
        else level.playMusic();
        stage.focus({ preventScroll: true });
    } else {
        level.scene.pause();
        if (level.music?.isPlaying) level.music.pause();
        openDialog('Pausiert', 'Dein Lauf ist an dieser Stelle angehalten.', true);
    }
}

buttons.pause.addEventListener('click', togglePause);
buttons.resume.addEventListener('click', togglePause);
function toggleSound() {
    run.muted = !run.muted;
    try { localStorage.setItem('super-high.muted', String(run.muted)); } catch {}
    refreshSound();
}
buttons.sound.addEventListener('click', toggleSound);
buttons.gameOverSound.addEventListener('click', toggleSound);
dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (!buttons.resume.hidden) togglePause();
});
window.addEventListener('blur', clearInput);
window.addEventListener('keydown', event => {
    if (event.code === 'KeyP' && !event.repeat) togglePause();
    const action = keyboardActions[event.code];
    if (!action || dialog.open || event.target.closest?.('a, button, input')) return;
    event.preventDefault();
    const sound = run.level?.sound;
    if (!event.repeat && sound?.locked && sound.context) {
        // This Phaser version unlocks on click and touch, even when play starts by keyboard.
        sound.context.resume().then(() => { sound.unlocked = true; }).catch(() => {});
    }
    heldKeys.add(event.code);
    if (action === 'jump' && !event.repeat) jumpRequested = true;
});
window.addEventListener('keyup', event => heldKeys.delete(event.code));
stage.addEventListener('pointerdown', () => stage.focus({ preventScroll: true }));
for (const control of document.querySelectorAll('[data-action]')) {
    const action = control.dataset.action;
    control.addEventListener('pointerdown', event => {
        event.preventDefault();
        control.setPointerCapture(event.pointerId);
        heldKeys.add(action);
        if (action === 'jump') jumpRequested = true;
    });
    control.addEventListener('lostpointercapture', () => heldKeys.delete(action));
    control.addEventListener('click', event => {
        if (event.detail === 0 && action === 'jump') jumpRequested = true;
    });
}
refreshSound();

class Trail extends Phaser.Scene {
    constructor(index) {
        super(levels[index].map);
        this.index = index;
        this.level = levels[index];
    }

    preload() {
        const loading = this.add.text(320, 160, `${this.level.name} wird geladen …`, {
            fontFamily: 'monospace', fontSize: '17px', color: '#d8ffaf'
        }).setOrigin(0.5);
        const updateLoading = value => loading.setText(`${this.level.name} wird geladen · ${Math.round(value * 100)} %`);
        this.load.on('progress', updateLoading);
        this.load.once('complete', () => {
            this.load.off('progress', updateLoading);
            loading.destroy();
        });
        this.load.tilemapTiledJSON(this.level.map, `assets/${this.level.map}.json`);
        this.load.audio(this.level.music, `assets/music/${this.level.music}.mp3`);
        if (this.index === 0) {
            this.load.image('tiles', 'assets/supermario_tileset.png');
            this.load.image('trip', 'assets/trip.jpg');
            this.load.spritesheet('player', 'assets/player.png', { frameWidth: 27.8, frameHeight: 78 });
            this.load.spritesheet('items', 'assets/items.png', { frameWidth: 25, frameHeight: 25 });
            this.load.audio('jump', 'assets/music/jump.mp3');
            this.load.audio('game-over', 'assets/music/menu.mp3');
        } else {
            this.load.image('forest', 'assets/forrest_panorama.jpg');
        }
    }

    create() {
        const map = this.make.tilemap({ key: this.level.map });
        if (!map.width || !this.textures.exists('player') || !this.textures.exists('tiles')) {
            objective.textContent = 'Die Karte konnte nicht geladen werden.';
            openDialog('Ladefehler', 'Starte die Projektgalerie über „Projektgalerie starten.cmd“ und öffne Super High erneut.');
            return;
        }
        run.level = this;
        this.finished = false;
        this.effect = null;
        this.effectTimer = null;
        this.jumpBufferedUntil = -Infinity;
        this.jumpGraceUntil = -Infinity;
        this.returnPoint = this.level.spawn;
        this.mapHeight = map.heightInPixels;
        this.physics.world.setBounds(0, 0, map.widthInPixels, map.heightInPixels, true, true, false, false);
        this.cameras.main.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
        this.cameras.main.setBackgroundColor(this.index === 0 ? '#172738' : '#152a27');

        const groundTiles = map.addTilesetImage('Supermario_TileSet', 'tiles');
        if (this.index === 0) {
            map.createStaticLayer('Background', groundTiles, 0, 0);
        } else {
            this.add.image(0, 0, 'forest').setOrigin(0).setDisplaySize(map.widthInPixels, map.heightInPixels);
        }
        const ground = map.createStaticLayer('Ground', groundTiles, 0, 0);
        ground.setCollisionByExclusion([-1]).setDepth(1);

        this.player = this.physics.add.sprite(this.returnPoint.x, this.returnPoint.surface - 39, 'player', 2);
        this.player.setSize(20, 60).setOffset(4, 18).setCollideWorldBounds(true).setDepth(5);
        this.physics.add.collider(this.player, ground);
        this.cameras.main.startFollow(this.player, true, 0.18, 0.18);
        this.createAnimations();
        this.createItems(map, ground);

        this.trip = this.add.image(320, 160, 'trip').setDisplaySize(640, 320)
            .setScrollFactor(0).setDepth(2).setAlpha(0);
        this.markers = this.level.checkpoints.map(point => ({ point, marker: this.createMarker(point) }));
        for (const point of this.level.jumpSigns ?? []) this.createJumpSign(point);
        this.createMarker(this.level.goal, true);
        this.startAudio();

        document.querySelector('#level-label').textContent = `Level ${this.index + 1} / ${levels.length} · ${this.level.name}`;
        objective.textContent = this.level.objective;
        notice.textContent = '';
        progress.value = 0;
        progress.max = this.level.goal.x - this.level.spawn.x;
        buttons.pause.disabled = false;
        this.updateStatus();
        clearInput();
        stage.focus({ preventScroll: true });
        this.events.once('shutdown', () => {
            this.sound.off('unlocked', this.playMusic, this);
            this.music?.destroy();
            this.jumpSound?.destroy();
        });
    }

    createAnimations() {
        if (this.anims.exists('run-left')) return;
        this.anims.create({
            key: 'run-left', frames: this.anims.generateFrameNumbers('player', { start: 0, end: 1 }),
            frameRate: 10, repeat: -1
        });
        this.anims.create({
            key: 'run-right', frames: this.anims.generateFrameNumbers('player', { start: 3, end: 4 }),
            frameRate: 10, repeat: -1
        });
    }

    createItems(map, ground) {
        if (!this.textures.exists('items')) return;
        const objects = map.getObjectLayer(this.index === 0 ? 'Items' : 'Item_Hanf').objects;
        for (const object of objects) {
            const frame = this.index === 0 ? object.gid - 229 : object.gid - 9637;
            if (!effects[frame] && object.name !== 'Hanf_2') continue;
            const kind = object.name === 'Hanf_2' ? 0 : frame;
            const x = object.name === 'koks' ? 24 : object.x + object.width / 2;
            const y = object.name === 'koks' ? 640 : object.y - object.height / 2;
            const item = this.physics.add.sprite(x, y, 'items', kind).setDepth(3);
            item.setCollideWorldBounds(true);
            this.physics.add.collider(item, ground);
            this.physics.add.overlap(this.player, item, () => this.collect(item, kind));
        }
    }

    createMarker(point, isGoal = false) {
        const { x, surface } = point;
        const color = isGoal ? 0xbafa6c : 0x73efe0;
        const g = this.add.graphics().setDepth(4);
        if (isGoal) {
            g.fillStyle(0x18262a, 0.94).fillRoundedRect(x - 22, surface - 77, 44, 77, 6);
            g.lineStyle(3, color, 1).strokeRoundedRect(x - 22, surface - 77, 44, 77, 6);
            g.lineStyle(2, color, 0.5).strokeRoundedRect(x - 17, surface - 71, 34, 71, 3);
            g.fillStyle(color, 1).fillTriangle(x - 7, surface - 49, x + 9, surface - 40, x - 7, surface - 31);
        } else {
            g.lineStyle(2, color, 1).lineBetween(x - 8, surface, x - 8, surface - 58);
            g.fillStyle(color, 1).fillTriangle(x - 8, surface - 58, x + 12, surface - 51, x - 8, surface - 44);
        }
        this.add.text(x, surface - (isGoal ? 92 : 69), isGoal ? (this.index === 0 ? 'PORTAL' : 'ZIEL') : 'CHECKPOINT', {
            fontFamily: 'monospace', fontStyle: 'bold', fontSize: '10px', color: '#f6fff0',
            backgroundColor: '#142124', padding: { x: 5, y: 3 }
        }).setOrigin(0.5).setDepth(4);
        return g;
    }

    createJumpSign({ x, surface }) {
        const g = this.add.graphics().setDepth(4);
        g.lineStyle(3, 0x513b2a, 1).lineBetween(x, surface, x, surface - 38);
        g.fillStyle(0x202a25, 0.95).fillRoundedRect(x - 15, surface - 48, 30, 17, 3);
        g.lineStyle(1, 0xffdd94, 1).strokeRoundedRect(x - 15, surface - 48, 30, 17, 3);
        g.lineStyle(2, 0xffdd94, 1).lineBetween(x - 8, surface - 39, x + 7, surface - 39);
        g.fillStyle(0xffdd94, 1).fillTriangle(x + 3, surface - 44, x + 10, surface - 39, x + 3, surface - 34);
    }

    startAudio() {
        refreshSound();
        this.music = this.cache.audio.exists(this.level.music)
            ? this.sound.add(this.level.music, { loop: true, volume: 0.42 }) : null;
        this.jumpSound = this.cache.audio.exists('jump') ? this.sound.add('jump', { volume: 0.28 }) : null;
        if (this.sound.locked) this.sound.once('unlocked', this.playMusic, this);
        else this.playMusic();
    }

    playMusic() {
        if (this.music && !this.sound.locked && this.scene.isActive() && !this.music.isPlaying) this.music.play();
    }

    collect(item, kind) {
        if (this.finished) return;
        item.destroy();
        run.items++;
        if (run.items >= 4) {
            this.showGameOver();
            return;
        }
        this.applyEffect(effects[kind], 18000, () => {
            this.applyEffect({ label: 'Erholung', speed: 0.84, jump: 0.96 }, 9000, () => {
                this.clearEffect();
            });
        });
        this.updateStatus();
    }

    showGameOver() {
        this.finished = true;
        this.physics.pause();
        this.clearEffect();
        this.sound.stopAll();
        this.music?.destroy();
        this.music = this.cache.audio.exists('game-over')
            ? this.sound.add('game-over', { loop: true, volume: 0.42 }) : null;
        this.playMusic();
        buttons.pause.disabled = true;
        buttons.gameOverSound.hidden = false;
        dialog.classList.add('gameover');
        openDialog('Vorsicht Mischkonsum', 'Du hast vier Items gesammelt. Im nächsten Lauf kannst du die Items überspringen oder umlaufen.');
    }

    applyEffect(effect, duration, onComplete) {
        this.effectTimer?.remove(false);
        this.effect = effect;
        this.effectTimer = this.time.delayedCall(duration, onComplete);
    }

    clearEffect() {
        this.effectTimer?.remove(false);
        this.effectTimer = null;
        this.effect = null;
        this.updateStatus();
    }

    updateStatus() {
        const status = this.effect?.label ?? 'Keine aktive Wirkung';
        if (effectStatus.textContent !== status) effectStatus.textContent = status;
        effectCountdown.hidden = !this.effect;
        if (this.effect) {
            const remainingMs = this.effectTimer.delay - this.effectTimer.getElapsed();
            const time = `${Math.max(0, Math.ceil(remainingMs / 1000))} s`;
            if (effectCountdown.textContent !== time) effectCountdown.textContent = time;
        }
        const count = `${run.items} / 4 Items`;
        if (itemCount.textContent !== count) itemCount.textContent = count;
        this.trip.setAlpha(this.effect?.tint ?? 0);
    }

    update() {
        if (!this.player || this.finished) return;
        const now = this.time.now;
        if (jumpRequested) this.jumpBufferedUntil = now + jumpBufferMs;
        jumpRequested = false;
        let direction = 0;
        let wantsJump = now <= this.jumpBufferedUntil;
        for (const key of heldKeys) {
            const action = keyboardActions[key] ?? key;
            if (action === 'left') direction -= 1;
            if (action === 'right') direction += 1;
            if (action === 'jump') wantsJump = true;
        }
        direction = Math.sign(direction);
        this.player.setVelocityX(direction * this.level.speed * (this.effect?.speed ?? 1));
        const grounded = this.player.body.onFloor() && this.player.body.velocity.y >= 0;
        if (grounded) this.jumpGraceUntil = now + ledgeGraceMs;
        if (wantsJump && now <= this.jumpGraceUntil) {
            this.player.setVelocityY(-this.level.jump * (this.effect?.jump ?? 1));
            this.jumpBufferedUntil = -Infinity;
            this.jumpGraceUntil = -Infinity;
            if (!this.sound.locked) this.jumpSound?.play();
        }

        if (grounded && direction) this.player.anims.play(direction < 0 ? 'run-left' : 'run-right', true);
        else { this.player.anims.stop(); this.player.setFrame(2); }

        const reached = (point, distance) => grounded && Math.abs(this.player.x - point.x) < distance
            && Math.abs(this.player.body.bottom - point.surface) < 20;
        for (const { point, marker } of this.markers) {
            if (point.x > this.returnPoint.x && reached(point, 34)) {
                this.returnPoint = point;
                marker.setAlpha(0.55);
                notice.textContent = 'Checkpoint erreicht';
            }
        }
        if (this.player.y > this.mapHeight + 30) {
            this.player.body.reset(this.returnPoint.x, this.returnPoint.surface - 40);
            this.jumpBufferedUntil = -Infinity;
            this.jumpGraceUntil = -Infinity;
            notice.textContent = this.returnPoint === this.level.spawn ? 'Zurück am Startpunkt' : 'Zurück am Checkpoint';
        }
        progress.value = Math.max(0, this.player.x - this.level.spawn.x);
        this.updateStatus();
        if (reached(this.level.goal, 25)) this.finish();
    }

    finish() {
        this.finished = true;
        this.clearEffect();
        buttons.pause.disabled = true;
        this.music?.stop();
        if (this.index + 1 < levels.length) {
            this.scene.start(levels[this.index + 1].map);
        } else {
            this.physics.pause();
            objective.textContent = 'Ziel erreicht';
            progress.value = progress.max;
            openDialog('Ziel erreicht!', 'Du hast Skyline und Wald geschafft.');
        }
    }
}

if (location.protocol === 'file:') {
    objective.textContent = 'Super High benötigt den lokalen Galerieserver.';
    openDialog('Galerieserver starten', 'Öffne „Projektgalerie starten.cmd“ und wähle anschließend Super High.');
} else {
    new Phaser.Game({
        type: Phaser.AUTO,
        width: 640,
        height: 320,
        parent: stage,
        pixelArt: true,
        backgroundColor: '#102322',
        scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
        scene: levels.map((_, index) => new Trail(index)),
        physics: { default: 'arcade', arcade: { gravity: { y: 300 } } }
    });
}

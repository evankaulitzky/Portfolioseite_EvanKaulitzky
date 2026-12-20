(() => {
  'use strict';

  const THREE = window.THREE;
  const ui = window.galleryUi;

  const EXHIBITS = (window.EXHIBITS || []);
  const GALLERY = window.GALLERY || { owner: 'evankaulitzky' };

  /* ---------- Renderer & Szene ---------- */
  const canvas = document.getElementById('scene');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  } catch {
    ui.sceneUnavailable();
  }
  if (renderer) buildGallery();

  function buildGallery() {
    const heroScene = document.getElementById('heroScene');
    const heroCamera = new THREE.PerspectiveCamera(49, 1, 0.05, 200);
    let heroDirty = true;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x020407);
    scene.fog = new THREE.Fog(0x020407, 34, 85);

    const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 200);
    const EYE = 1.65;

    /* ---------- Raumgröße ---------- */
    const SPACING = 9;
    const perSide = Math.max(2, Math.ceil(EXHIBITS.length / 2));
    const W = 16;                         // Breite (x)
    const L = perSide * SPACING + 10;     // Länge (z)
    const H = 6;
    const zStart = L / 2 - 6;             // erster Stand

    /* ---------- Texturen ---------- */
    function canvasTex(w, h, draw) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    }
    /* ---------- Raum ---------- */
    const darkMaterial = new THREE.MeshBasicMaterial({ color: 0x03060b });
    const bitTargets = [];
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, L), darkMaterial);
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);
    bitTargets.push(floor);

    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, L), darkMaterial);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = H;
    scene.add(ceil);
    bitTargets.push(ceil);

    function wall(w, x, z, ry) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, H), darkMaterial);
      mesh.position.set(x, H / 2, z);
      mesh.rotation.y = ry;
      scene.add(mesh);
      bitTargets.push(mesh);
    }
    wall(L, -W / 2, 0, Math.PI / 2);
    wall(L, W / 2, 0, -Math.PI / 2);
    wall(W, 0, L / 2, Math.PI);
    wall(W, 0, -L / 2, 0);

    // Lichtbänder an der Decke
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x61dfff, toneMapped: false });
    for (const x of [-4.2, 4.2]) {
      const light = new THREE.Mesh(new THREE.BoxGeometry(.065, .025, L - 3.5), stripMat);
      light.position.set(x, H - .18, 0); scene.add(light);
    }
    // Lichtkanten verlaufen entlang der Wände und rahmen die Ausstellung ein.
    const railGeometry = new THREE.BoxGeometry(.035, .035, L - .25);
    for (const side of [-1, 1]) {
      for (const height of [.21, H - .35]) {
        const rail = new THREE.Mesh(railGeometry, stripMat);
        rail.position.set(side * (W / 2 - .025), height, 0);
        scene.add(rail);
      }
    }
    const endRailGeometry = new THREE.BoxGeometry(W - .4, .035, .035);
    for (const end of [-1, 1]) {
      const rail = new THREE.Mesh(endRailGeometry, stripMat);
      rail.position.set(0, H - .35, end * (L / 2 - .025));
      scene.add(rail);
    }
    const amberMat = new THREE.MeshBasicMaterial({ color: 0xffaa61 });
    for (const side of [-1, 1]) {
      const wallEdge = new THREE.Mesh(new THREE.BoxGeometry(.045, H - .65, .025), amberMat);
      wallEdge.position.set(side * (W / 2 - .19), H / 2, L / 2 - .035);
      scene.add(wallEdge);
    }

    /* ---------- Titelwand (Ende des Ganges) ---------- */
    const titleTex = canvasTex(2048, 768, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0f1626'); gr.addColorStop(1, '#1a1030');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = '#6ee7ff'; g.font = '600 64px Segoe UI, sans-serif'; g.textAlign = 'center';
      g.fillText('github.com/' + GALLERY.owner, w / 2, 250);
      g.fillStyle = '#ffffff'; g.font = '800 170px Segoe UI, sans-serif';
      g.fillText('Projektgalerie', w / 2, 450);
      g.fillStyle = '#9aa4b8'; g.font = '400 54px Segoe UI, sans-serif';
      g.fillText(EXHIBITS.length + ' Projekte · zum Ausprobieren an die Bildschirme treten', w / 2, 580);
    });
    const titleSign = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.75), new THREE.MeshBasicMaterial({ map: titleTex }));
    titleSign.position.set(0, 3, -L / 2 + 0.02); scene.add(titleSign);

    /* ---------- Exponate ---------- */
    const KIND_LABEL = {
      'web-app': 'Web-App · im Browser nutzbar',
      'android-port': 'Android-App · Web-Version',
      'game': 'Spiel · im Browser spielbar',
      'info': 'Projekt-Info',
    };
    function wrap(g, text, x, y, maxW, lh, maxLines) {
      const words = String(text || '').split(/\s+/); let line = '', n = 0;
      for (const wd of words) {
        const test = line ? line + ' ' + wd : wd;
        if (g.measureText(test).width > maxW && line) {
          if (++n === maxLines) { g.fillText(line + ' …', x, y); return y + lh; }
          g.fillText(line, x, y); line = wd; y += lh;
        } else line = test;
      }
      if (line) g.fillText(line, x, y); return y + lh;
    }
    function posterTexture(ex, img) {
      return canvasTex(1600, 1000, (g, w, h) => {
        const acc = ex.accent || '#6ee7ff';
        g.fillStyle = '#0c111c'; g.fillRect(0, 0, w, h);
        const gr = g.createRadialGradient(w * 0.85, h * 0.1, 50, w * 0.85, h * 0.1, w);
        gr.addColorStop(0, acc + '66'); gr.addColorStop(1, 'transparent'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
        let tx = 90;
        if (img) {
          const iw = 560, ih = 820, s = Math.min(iw / img.width, ih / img.height);
          const dw = img.width * s, dh = img.height * s;
          g.drawImage(img, w - 90 - iw + (iw - dw) / 2, (h - dh) / 2, dw, dh);
        }
        const maxW = img ? w - 90 - 560 - 160 : w - 180;
        g.fillStyle = acc; g.fillRect(tx, 110, 120, 10);
        g.font = '600 40px Segoe UI, sans-serif'; g.fillStyle = acc;
        g.fillText((KIND_LABEL[ex.kind] || 'Projekt').toUpperCase(), tx, 190);
        g.fillStyle = '#fff'; g.font = '800 110px Segoe UI, sans-serif';
        let y = wrap(g, ex.title, tx, 310, maxW, 115, 2);
        g.fillStyle = '#c9d1e0'; g.font = '500 48px Segoe UI, sans-serif';
        y = wrap(g, ex.subtitle, tx, y + 10, maxW, 60, 2);
        g.fillStyle = '#9aa4b8'; g.font = '400 40px Segoe UI, sans-serif';
        y = wrap(g, ex.description, tx, y + 30, maxW, 54, 5);
        // Technik-Chips
        g.font = '600 32px Segoe UI, sans-serif'; let cx = tx; const cy = h - 200;
        for (const t of (ex.tech || []).slice(0, 6)) {
          const tw = g.measureText(t).width + 40;
          if (cx + tw > tx + maxW) break;
          g.fillStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.roundRect(cx, cy, tw, 56, 28); g.fill();
          g.fillStyle = '#dfe6f3'; g.fillText(t, cx + 20, cy + 39); cx += tw + 14;
        }
        g.fillStyle = acc; g.font = '700 40px Segoe UI, sans-serif';
        g.fillText(ex.url ? '▶  E drücken zum Starten' : 'ⓘ  E drücken für Details', tx, h - 70);
      });
    }

    const exhibits = [];  // Projekte und Dokumente im selben Raum
    const colliders = []; // { x, z, r }

    EXHIBITS.forEach((ex, i) => {
      const side = i % 2 === 0 ? -1 : 1;         // -1 links, +1 rechts
      const z = zStart - Math.floor(i / 2) * SPACING;
      const x = side * (W / 2 - 0.06);
      const ry = side < 0 ? Math.PI / 2 : -Math.PI / 2;
      const acc = new THREE.Color(ex.accent || '#6ee7ff');
      const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = ry; scene.add(group);

      // Rahmen + Bildschirm
      const frame = new THREE.Mesh(new THREE.BoxGeometry(5.4, 3.5, 0.12), darkMaterial);
      frame.position.set(0, 2.45, 0.06); group.add(frame);
      frame.add(new THREE.LineSegments(new THREE.EdgesGeometry(frame.geometry),
        new THREE.LineBasicMaterial({ color: acc, transparent: true, opacity: .7, toneMapped: false })));
      const screenMat = new THREE.MeshBasicMaterial({ map: posterTexture(ex, null), toneMapped: false });
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.25), screenMat);
      screen.position.set(0, 2.45, 0.125); group.add(screen);
      if (ex.thumb) {
        const im = new Image();
        im.onload = () => { screenMat.map.dispose(); screenMat.map = posterTexture(ex, im); heroDirty = true; };
        im.src = ex.thumb;
      }
      // Leuchtleiste unter dem Bildschirm
      const glow = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.05, 0.05), new THREE.MeshBasicMaterial({ color: acc }));
      glow.position.set(0, 0.62, 0.1); group.add(glow);

      // Bodenmarkierung
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.2, 64), new THREE.MeshBasicMaterial({ color: acc, transparent: true, opacity: 0.55 }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.01, 4.4); group.add(ring);

      // Infosäule mit Nummer
      const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 1.1, 32), darkMaterial);
      ped.position.set(3.4, 0.55, 1.2); group.add(ped);
      frame.userData.bitPillar = ped;
      ped.userData.bitPillar = ped;
      bitTargets.push(frame, ped);
      const numTex = canvasTex(256, 256, (g, w, h) => {
        g.fillStyle = ex.accent || '#6ee7ff'; g.beginPath(); g.arc(w / 2, h / 2, 120, 0, 7); g.fill();
        g.fillStyle = '#05121a'; g.font = '800 150px Segoe UI, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(i + 1), w / 2, h / 2 + 8);
      });
      const num = new THREE.Mesh(new THREE.CircleGeometry(0.26, 48), new THREE.MeshBasicMaterial({ map: numTex }));
      num.rotation.x = -Math.PI / 2; num.position.set(3.4, 1.111, 1.2); group.add(num);

      group.updateMatrixWorld(true);
      const pedWorld = new THREE.Vector3(3.4, 0, 1.2).applyMatrix4(group.matrixWorld);
      colliders.push({ x: pedWorld.x, z: pedWorld.z, r: 0.55 });
      const front = new THREE.Vector3(0, EYE, 4.4).applyMatrix4(group.matrixWorld);
      const screenCenter = new THREE.Vector3(0, 2.45, 0).applyMatrix4(group.matrixWorld);
      exhibits.push({ data: ex, front, screenCenter, ring, index: i });
    });

    /* ---------- Dokumentenwand ---------- */
    const documentSurfaces = [];
    const documentWallZ = L / 2;
    const documentY = 2.58;
    const documentWidth = 1.48;
    const documentHeight = 2.09;
    const documentTrim = new THREE.MeshBasicMaterial({ color: 0x9c602d, toneMapped: false });
    const matBoard = new THREE.MeshBasicMaterial({ color: 0xdcd5c3, toneMapped: false });
    const coverGeometry = new THREE.PlaneGeometry(documentWidth, documentHeight);
    const coverMaterial = new THREE.MeshBasicMaterial({
      map: canvasTex(640, 904, (g, w, h) => {
        const cx = w / 2;
        const background = g.createLinearGradient(0, 0, w, h);
        background.addColorStop(0, '#284440');
        background.addColorStop(1, '#101e22');
        g.fillStyle = background;
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#e9c68880';
        g.lineWidth = 3;
        g.strokeRect(26, 26, w - 52, h - 52);

        // Geschlossener Bügel und Schloss mit Schlüsselloch
        g.strokeStyle = g.fillStyle = '#e9c688';
        g.lineWidth = 24;
        g.beginPath();
        g.moveTo(cx - 56, 370);
        g.arc(cx, 324, 56, Math.PI, 2 * Math.PI);
        g.lineTo(cx + 56, 370);
        g.stroke();
        g.beginPath();
        g.roundRect(cx - 98, 362, 196, 146, 24);
        g.fill();
        g.fillStyle = '#1a2927';
        g.beginPath();
        g.arc(cx, 422, 18, 0, 2 * Math.PI);
        g.fill();
        g.fillRect(cx - 8, 427, 16, 37);

        g.fillStyle = '#eee3ca';
        g.textAlign = 'center';
        g.font = '600 50px system-ui, sans-serif';
        g.fillText('Freigabe anfragen', cx, 620, w - 100);
      }),
      toneMapped: false,
    });

    const wallTitle = new THREE.Mesh(new THREE.PlaneGeometry(10.8, 1.35), new THREE.MeshBasicMaterial({
      map: canvasTex(1536, 192, (g, w, h) => {
        g.fillStyle = '#eee3ca';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = '600 82px system-ui, sans-serif';
        g.fillText('Nachweise auf Anfrage', w / 2, h / 2);
      }),
      transparent: true,
      toneMapped: false,
    }));
    wallTitle.position.set(0, 4.58, documentWallZ - .13);
    wallTitle.rotation.y = Math.PI;
    scene.add(wallTitle);

    const titleRule = new THREE.Mesh(new THREE.BoxGeometry(11.8, .024, .04), documentTrim);
    titleRule.position.set(0, 3.99, documentWallZ - .13);
    scene.add(titleRule);

    const slatGeometry = new THREE.BoxGeometry(.082, H, .12);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 8; i++) {
        const slat = new THREE.Mesh(slatGeometry, darkMaterial);
        slat.position.set(side * (6.25 + i * .21), H / 2, documentWallZ - .16);
        scene.add(slat);
      }
    }

    ui.documents.forEach((data, i) => {
      const x = (ui.documents.length - 1 - 2 * i) * 1.19;
      const index = exhibits.length;
      const group = new THREE.Group();
      group.position.set(x, 0, documentWallZ - .08);
      group.rotation.y = Math.PI;
      scene.add(group);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(1.84, 2.45, .13), documentTrim);
      frame.position.y = documentY;
      group.add(frame);
      const mount = new THREE.Mesh(new THREE.PlaneGeometry(1.75, 2.36), matBoard);
      mount.position.set(0, documentY, .069);
      group.add(mount);

      const cover = new THREE.Mesh(coverGeometry, coverMaterial);
      cover.position.set(0, documentY, .071);
      group.add(cover);

      const caption = new THREE.Mesh(new THREE.PlaneGeometry(2.18, .46), new THREE.MeshBasicMaterial({
        map: canvasTex(960, 204, (g, w, h) => {
          g.fillStyle = '#1a2927'; g.fillRect(0, 0, w, h);
          g.fillStyle = '#e9d9b5'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.font = '600 52px Segoe UI, sans-serif';
          g.fillText(data.title, w / 2, 74, w - 65);
          g.fillStyle = '#dedbd2'; g.font = '400 32px Segoe UI, sans-serif';
          g.fillText(data.subtitle, w / 2, 142, w - 65);
        }),
        toneMapped: false,
      }));
      caption.position.set(0, 1.02, .070);
      group.add(caption);
      frame.userData.document = data;
      caption.userData.document = data;
      documentSurfaces.push(frame, caption);

      const ring = new THREE.Mesh(new THREE.RingGeometry(.44, .48, 48), new THREE.MeshBasicMaterial({
        color: 0xe9c688, transparent: true, opacity: .38, toneMapped: false,
      }));
      const front = new THREE.Vector3(x, EYE, documentWallZ - 2.85);
      ring.position.set(front.x, .012, front.z);
      ring.rotation.x = -Math.PI / 2;
      scene.add(ring);
      const screenCenter = new THREE.Vector3(x, documentY - .22, documentWallZ - .15);
      exhibits.push({ data, front, screenCenter, ring, index, reach: 2.3 });
    });

    /* ---------- Matrix Bits ---------- */
    const bitRay = new THREE.Raycaster();
    const bitCenter = new THREE.Vector2();
    const bitTexture = canvasTex(128, 128, (g, w, h) => {
      g.shadowColor = '#24ff65';
      g.shadowBlur = 12;
      g.fillStyle = '#baffca';
      g.textAlign = 'center';
      g.font = 'bold 43px monospace';
      g.fillText('101', w / 2, h / 2 - 2);
      g.fillText('011', w / 2, h / 2 + 38);
    });
    const gridTexture = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
      const digitsPerAxis = 12; // Drei Zeichenreihen und -spalten pro Rasterfeld.
      g.font = 'bold 17px monospace';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (let row = 0; row < digitsPerAxis; row++) {
        for (let col = 0; col < digitsPerAxis; col++) {
          const value = (col * 5 + row * 7 + col * row * 3) % 17;
          g.fillStyle = value < 5 ? '#aaa' : '#fff';
          g.fillText(value % 2, (col + .5) * w / digitsPerAxis, (row + .5) * h / digitsPerAxis);
        }
      }
    });
    gridTexture.wrapS = gridTexture.wrapT = THREE.RepeatWrapping;
    const hitSpriteMaterial = new THREE.SpriteMaterial({ map: bitTexture, toneMapped: false, depthWrite: false });
    const bitEffects = Array.from({ length: 8 }, () => {
      const sprite = new THREE.Sprite(hitSpriteMaterial);
      sprite.scale.setScalar(.52);
      const material = new THREE.ShaderMaterial({
        uniforms: {
          hitPoint: { value: new THREE.Vector3() },
          opacity: { value: 0 },
          radius: { value: 0 },
          pillar: { value: false },
          code: { value: gridTexture },
        },
        transparent: true,
        depthWrite: false,
        vertexShader: `
          varying vec3 localPosition;
          varying vec2 surfaceUv;
          void main() {
            localPosition = position;
            surfaceUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 hitPoint;
          uniform float opacity;
          uniform float radius;
          uniform bool pillar;
          uniform sampler2D code;
          varying vec3 localPosition;
          varying vec2 surfaceUv;
          void main() {
            float distanceToHit = length(localPosition - hitPoint);
            float mask = pillar ? 1.0 : 1.0 - smoothstep(radius * .58, radius, distanceToHit);
            if (mask <= .0) discard;
            vec2 coords = pillar ? surfaceUv * vec2(4.0, 2.0) : localPosition.xy;
            vec2 cell = abs(fract(coords * 2.0 - .5) - .5);
            float grid = 1.0 - smoothstep(.02, .09, min(cell.x, cell.y));
            float digits = texture2D(code, coords * .5).r;
            vec3 green = mix(vec3(.015, .27, .075), vec3(.38, 1.0, .48), max(grid, digits * .85));
            gl_FragColor = vec4(green, opacity * mask);
          }
        `,
      });
      const patch = new THREE.Mesh(floor.geometry, material);
      patch.matrixAutoUpdate = false;
      sprite.visible = patch.visible = false;
      scene.add(sprite, patch);
      return { sprite, patch, origin: new THREE.Vector3(), point: new THREE.Vector3(), started: -Infinity, flight: 0 };
    });
    let nextBit = 0;
    const revealSeconds = 2.6;

    function sendBit() {
      if (!ui.isRoom() || ui.isOverview()) return;
      camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
      camera.updateMatrixWorld();
      bitRay.setFromCamera(bitCenter, camera);
      const hit = bitRay.intersectObjects(bitTargets, false)[0];
      if (!hit) return;

      const effect = bitEffects[nextBit];
      nextBit = (nextBit + 1) % bitEffects.length;
      const pillar = hit.object.userData.bitPillar;
      const target = pillar || hit.object;
      effect.point.copy(hit.point);
      effect.origin.set(.12, -.11, -.45).applyMatrix4(camera.matrixWorld);
      effect.started = clock.elapsedTime;
      effect.flight = reduceMotion.matches ? 0 : THREE.MathUtils.clamp(hit.distance / 38, .06, .55);

      const patch = effect.patch;
      patch.geometry = target.geometry;
      patch.matrix.copy(target.matrixWorld);
      if (pillar) patch.matrix.scale(new THREE.Vector3(1.015, 1.015, 1.015));
      else patch.matrix.multiply(new THREE.Matrix4().makeTranslation(0, 0, .012));
      patch.matrixWorldNeedsUpdate = true;

      const uniforms = patch.material.uniforms;
      uniforms.hitPoint.value.copy(hit.point);
      target.worldToLocal(uniforms.hitPoint.value);
      uniforms.pillar.value = Boolean(pillar);
      patch.visible = false;
      effect.sprite.position.copy(effect.origin);
      effect.sprite.visible = effect.flight > 0;
    }

    function updateBits(time, inRoom) {
      for (const effect of bitEffects) {
        const elapsed = time - effect.started;
        const reveal = elapsed - effect.flight;
        effect.sprite.visible = inRoom && elapsed < effect.flight;
        effect.patch.visible = inRoom && reveal >= 0 && reveal < revealSeconds;
        if (effect.sprite.visible) effect.sprite.position.lerpVectors(effect.origin, effect.point, elapsed / effect.flight);
        if (effect.patch.visible) {
          const uniforms = effect.patch.material.uniforms;
          uniforms.radius.value = reduceMotion.matches ? 3.2 : .8 + 2.4 * Math.min(reveal / .3, 1);
          uniforms.opacity.value = Math.min(1, (revealSeconds - reveal) / .75);
        }
      }
    }

    /* ---------- Spieler ---------- */
    const player = { x: 0, z: L / 2 - 2.5, yaw: 0, pitch: 0, r: 0.35 };
    const documentRay = new THREE.Raycaster();
    const pointer = new THREE.Vector2();

    const keys = new Set();
    let locked = false;
    let mouseLook;
    let drag;

    function focusCanvas() {
      canvas.focus({ preventScroll: true });
    }

    function lockPointer() {
      try {
        const request = canvas.requestPointerLock?.();
        request?.catch(() => {});
      } catch {
        // Der Mausblick auf der Zeichenfläche bleibt verfügbar.
      }
    }

    function releasePointer() {
      keys.clear();
      mouseLook = undefined;
      drag = undefined;
      resetMovePad();
      if (document.pointerLockElement === canvas) document.exitPointerLock();
    }

    function aim(dx, dy) {
      player.yaw -= dx * .0028;
      player.pitch = Math.max(-1.25, Math.min(1.25, player.pitch - dy * .0028));
    }

    function documentAt(event) {
      const bounds = canvas.getBoundingClientRect();
      pointer.set(2 * (event.clientX - bounds.left) / bounds.width - 1,
        1 - 2 * (event.clientY - bounds.top) / bounds.height);
      documentRay.setFromCamera(pointer, camera);
      return documentRay.intersectObjects(documentSurfaces, false)[0]?.object.userData.document;
    }

    canvas.addEventListener('pointerdown', event => {
      if (!ui.isRoom() || event.pointerType === 'mouse' || drag || event.button !== 0) return;
      if (event.pointerType === 'touch') document.body.classList.add('touch-on');
      ui.closeOverview();
      focusCanvas();
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', event => {
      if (event.pointerType === 'mouse') {
        if (!mouseLook || locked || !ui.isRoom() || ui.isOverview()) return;
        if (mouseLook.x !== undefined) aim(event.clientX - mouseLook.x, event.clientY - mouseLook.y);
        mouseLook.x = event.clientX;
        mouseLook.y = event.clientY;
        return;
      }
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if ((!dx && !dy) || (!drag.moved && Math.hypot(dx, dy) < 6)) return;
      aim(dx, dy);
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.moved = true;
    });
    canvas.addEventListener('pointerup', event => {
      if (!ui.isRoom() || event.button !== 0) return;
      if (event.pointerType === 'mouse') {
        ui.closeOverview();
        focusCanvas();
        if (!mouseLook) {
          mouseLook = { x: event.clientX, y: event.clientY };
          lockPointer();
        }
        sendBit();
        return;
      }
      if (drag?.id !== event.pointerId) return;
      const { moved } = drag;
      drag = undefined;
      if (moved) return;
      const exhibit = documentAt(event);
      if (exhibit) ui.openExhibit(exhibit);
    });
    canvas.addEventListener('pointerleave', event => {
      if (event.pointerType === 'mouse' && mouseLook) mouseLook.x = undefined;
    });
    function endDrag(event) {
      if (drag?.id === event.pointerId) drag = undefined;
    }
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('lostpointercapture', endDrag);
    document.addEventListener('mousemove', event => {
      if (locked && mouseLook && ui.isRoom()) aim(event.movementX, event.movementY);
    });
    document.addEventListener('pointerlockchange', () => {
      const wasLocked = locked;
      locked = document.pointerLockElement === canvas;
      if (locked && !mouseLook) document.exitPointerLock();
      if (wasLocked && !locked && mouseLook) {
        mouseLook = undefined;
        if (ui.isRoom() && !ui.isOverview()) ui.leaveRoom();
      }
    });

    const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
    window.addEventListener('keydown', event => {
      if (event.defaultPrevented || !ui.isRoom()) return;
      const { code } = event;
      if (code === 'Escape') {
        if (ui.isOverview()) {
          ui.closeOverview();
          focusCanvas();
        } else if (!locked) {
          ui.leaveRoom();
        }
        return;
      }
      if (code === 'KeyM' || (code === 'Tab' && (locked || document.activeElement === canvas) && !ui.isOverview())) {
        event.preventDefault();
        if (!event.repeat) ui.toggleOverview();
        return;
      }
      if (/^Digit[1-8]$/.test(code)) {
        teleport(Number(code.slice(5)) - 1);
        return;
      }
      if (ui.isOverview()) return;
      if (code === 'Space' && document.activeElement === canvas) {
        event.preventDefault();
        if (!event.repeat) sendBit();
      }
      if (MOVE_KEYS.has(code)) {
        keys.add(code);
        event.preventDefault();
      }
      if ((code === 'KeyE' || (code === 'Enter' && document.activeElement === canvas)) && current) {
        event.preventDefault();
        ui.openExhibit(current.data);
      }
    });
    window.addEventListener('keyup', event => keys.delete(event.code));
    window.addEventListener('blur', () => {
      keys.clear();
      if (!locked) mouseLook = undefined;
      drag = undefined;
      resetMovePad();
    });

    function teleport(index) {
      const ex = exhibits[index];
      if (!ex) return;
      player.x = ex.front.x;
      player.z = ex.front.z;
      const d = new THREE.Vector3().subVectors(ex.screenCenter, ex.front);
      player.yaw = Math.atan2(-d.x, -d.z);
      player.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      ui.closeOverview();
    }

    function showDocuments() {
      const visibleWidth = 11.8;
      const aspect = innerWidth / innerHeight;
      const distance = Math.max(6.8, visibleWidth / (2 * aspect * Math.tan(Math.PI * camera.fov / 360)));
      player.x = 0;
      player.z = Math.max(-L / 2 + 1, documentWallZ - distance);
      player.yaw = Math.PI;
      player.pitch = Math.atan2(1.15, documentWallZ - player.z);
      focusCanvas();
    }

    /* ---------- Touch ---------- */
    if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch-on');
    const touchMove = { x: 0, y: 0 };
    const movePad = document.getElementById('padMove');
    const moveKnob = movePad.querySelector('i');
    let movePointer = null;

    function updateMovePad(event) {
      const bounds = movePad.getBoundingClientRect();
      const radius = bounds.width / 2;
      const x = (event.clientX - bounds.left - radius) / radius;
      const y = (event.clientY - bounds.top - radius) / radius;
      const scale = Math.max(1, Math.hypot(x, y));
      touchMove.x = x / scale;
      touchMove.y = y / scale;
      moveKnob.style.transform = `translate(${touchMove.x * radius * .55}px, ${touchMove.y * radius * .55}px)`;
    }

    function resetMovePad() {
      movePointer = null;
      touchMove.x = touchMove.y = 0;
      moveKnob.style.transform = '';
    }

    movePad.addEventListener('pointerdown', event => {
      if (movePointer !== null || event.button !== 0 || !ui.isRoom() || ui.isOverview()) return;
      movePointer = event.pointerId;
      movePad.setPointerCapture(movePointer);
      updateMovePad(event);
    });
    movePad.addEventListener('pointermove', event => {
      if (event.pointerId === movePointer) updateMovePad(event);
    });
    function endMove(event) {
      if (event.pointerId === movePointer) resetMovePad();
    }
    movePad.addEventListener('pointerup', endMove);
    movePad.addEventListener('pointercancel', endMove);
    movePad.addEventListener('lostpointercapture', endMove);
    const bitFire = document.getElementById('bitFire');
    // Auch ein zweiter Finger erzeugt pointerdown, selbst wenn kein Klick folgt.
    bitFire.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      sendBit();
    });
    bitFire.addEventListener('click', event => {
      if (event.detail === 0) sendBit(); // Tastatur und assistive Technik.
    });
    const tact = document.getElementById('tact');
    tact.onclick = () => { if (current) ui.openExhibit(current.data); };

    /* ---------- Bewegung & Kollision ---------- */
    function collide(nx, nz) {
      const m = 0.6;
      nx = Math.max(-W / 2 + m, Math.min(W / 2 - m, nx));
      nz = Math.max(-L / 2 + m, Math.min(L / 2 - m, nz));
      for (const c of colliders) {
        const dx = nx - c.x, dz = nz - c.z, d = Math.hypot(dx, dz), min = c.r + player.r;
        if (d < min && d > 1e-4) { nx = c.x + dx / d * min; nz = c.z + dz / d * min; }
      }
      return [nx, nz];
    }

    const prompt = document.getElementById('prompt');
    let current = null;
    const tmp = new THREE.Vector3();
    const direction = new THREE.Vector3();
    const clock = new THREE.Clock();
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const promptTitle = document.getElementById('promptTitle');
    const promptSub = document.getElementById('promptSub');
    let bob = 0;
    let roomDirty = true;
    let previousMode;

    function renderHero() {
      const width = heroScene.clientWidth;
      const height = heroScene.clientHeight;
      if (!width || !height) return;
      const compact = matchMedia('(max-width: 760px)').matches;
      heroCamera.aspect = width / height;
      heroCamera.fov = compact ? 51 : 46;
      heroCamera.updateProjectionMatrix();
      heroCamera.position.set(compact ? .25 : 4.8, 2.5, documentWallZ - (compact ? 11 : 10));
      heroCamera.lookAt(compact ? 0 : 3.75, 2.76, documentWallZ);
      renderer.setSize(width, height, false);
      renderer.render(scene, heroCamera);
      heroScene.dataset.rendered = 'true';
      heroDirty = false;
    }

    function tick() {
      requestAnimationFrame(tick);
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      const mode = document.body.dataset.mode;
      updateBits(t, mode === 'room');

      if (mode !== 'room') {
        if (mode === 'portal' && (previousMode !== mode || heroDirty)) renderHero();
        previousMode = mode;
        return;
      }
      if (previousMode !== mode || roomDirty) {
        camera.aspect = innerWidth / innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(innerWidth, innerHeight, false);
        roomDirty = false;
      }
      previousMode = mode;

      if (!ui.isOverview()) {
        const k = code => keys.has(code);
        const turn = (k('ArrowLeft') ? 1 : 0) - (k('ArrowRight') ? 1 : 0);
        player.yaw += turn * 2.2 * dt;

        let forward = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0) - touchMove.y;
        let sideways = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0) + touchMove.x;
        const length = Math.hypot(forward, sideways);
        if (length > 1) { forward /= length; sideways /= length; }
        const speed = k('ShiftLeft') || k('ShiftRight') ? 6.5 : 3.6;
        const sin = Math.sin(player.yaw);
        const cos = Math.cos(player.yaw);
        const vx = (-sin * forward + cos * sideways) * speed * dt;
        const vz = (-cos * forward - sin * sideways) * speed * dt;
        [player.x, player.z] = collide(player.x + vx, player.z + vz);
        if (length > 0.05 && !reduceMotion.matches) bob += dt * speed * 2.2;
      }

      camera.position.set(player.x, EYE + (reduceMotion.matches ? 0 : Math.sin(bob) * .035), player.z);
      camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');

      current = null;
      let best = Infinity;
      camera.getWorldDirection(direction);
      for (const ex of exhibits) {
        const distance = Math.hypot(player.x - ex.front.x, player.z - ex.front.z);
        const facing = tmp.subVectors(ex.screenCenter, camera.position).normalize().dot(direction);
        if (distance < (ex.reach ?? 3.6) && facing > .55 && distance < best) {
          best = distance;
          current = ex;
        }
      }
      for (const ex of exhibits) {
        const pulse = reduceMotion.matches ? 0 : Math.sin(t * 2.5 + ex.index) * .12;
        ex.ring.material.opacity = (current === ex ? .73 : .4) + pulse;
      }
      const available = Boolean(current) && !ui.isOverview();
      prompt.hidden = !available;
      tact.hidden = !available;
      if (available) {
        promptTitle.textContent = current.data.title;
        const label = current.data.kind === 'document' ? 'Zugriff anfragen' : current.data.url ? 'Projekt öffnen' : 'Details ansehen';
        promptSub.textContent = label;
        tact.textContent = label;
      }
      renderer.render(scene, camera);
    }

    window.addEventListener('resize', () => {
      roomDirty = true;
      heroDirty = true;
    });
    new ResizeObserver(() => { heroDirty = true; }).observe(heroScene);
    ui.registerScene({
      enter(destination) {
        if (destination === 'projects') {
          Object.assign(player, { x: 0, z: L / 2 - 2.5, yaw: 0, pitch: 0 });
          focusCanvas();
        } else {
          showDocuments();
        }
      },
      focus: focusCanvas,
      releasePointer,
      teleport,
      showDocuments,
    });
    tick();
  }
})();

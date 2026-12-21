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
    scene.fog = new THREE.Fog(0x020407, 30, 110);

    const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 200);
    const EYE = 1.65;


    /* ---------- Grundriss des Dorfes ----------
       Torhaus mit Dokumentenwand → Tor → Dorf hinter einer Mauer. Mauern, Bäume,
       Hecken und Büsche stehen zufällig verteilt, jedes Projekt ist eine eigene Villa,
       in der Mitte liegt der Dorfplatz mit Brunnen. */
    const H = 6;                                             // Raumhöhe im Torhaus
    const FOYER_X = 8;                                       // halbe Breite des Torhauses
    const documentWallZ = 23;                                // Dokumentenwand im Torhaus
    const Z_FRONT = documentWallZ - 13;                      // Tor und Dorfmauer
    const VX = 42;                                           // Dorfmauer links und rechts
    const VZ = -72;                                          // Dorfmauer hinten
    const PLAZA = { x: 0, z: -31, r: 10 };                   // Dorfplatz
    const VW = 12;                                           // Villa: Breite der Front
    const VD = 9;                                            // Villa: Tiefe
    const EAVE = 7;                                          // Villa: Traufhöhe
    const SX = 1;                                            // Bildschirm an der Fassade
    const DOOR_X = -4.3;                                     // Haustür links daneben
    /* ---------- Texturen ---------- */
    function canvasTex(w, h, draw) {
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      draw(c.getContext('2d'), w, h);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    }
    function random(seed) {
      return () => {
        seed = seed + 0x6D2B79F5 | 0;
        let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
        t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
        return ((t ^ t >>> 14) >>> 0) / 4294967296;
      };
    }

    /* ---------- Shooting Matrix: Material ----------
       Jede dunkle Fläche kennt die letzten Treffer. Um jeden Treffer herum wird
       alles im Umkreis als grünes Raster sichtbar – Wände, Boden, Bäume, Hecken.
       Getroffene Hindernisse (Säule, Baum, Hecke, Busch) leuchten ganz auf. */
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
    const BIT_COUNT = 8;
    const bitShared = {
      bitHits: { value: Array.from({ length: BIT_COUNT }, () => new THREE.Vector4(0, -999, 0, 0)) },
      bitAlpha: { value: new Array(BIT_COUNT).fill(0) },
      bitCode: { value: gridTexture },
    };
    function injectBits(shader) {
      Object.assign(shader.uniforms, bitShared, { bitWhole: this.userData.whole, bitGlow: this.userData.glow });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          varying vec3 bitWorld;
          varying vec3 bitNormal;`)
        .replace('#include <fog_vertex>', `#include <fog_vertex>
          bitWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          bitNormal = mat3(modelMatrix) * normal;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 bitWorld;
          varying vec3 bitNormal;
          uniform vec4 bitHits[${BIT_COUNT}];
          uniform float bitAlpha[${BIT_COUNT}];
          uniform float bitWhole;
          uniform float bitGlow;
          uniform sampler2D bitCode;`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
          float bitMask = bitWhole;
          for (int i = 0; i < ${BIT_COUNT}; i++) {
            float bitDistance = length(bitWorld - bitHits[i].xyz);
            bitMask = max(bitMask, bitAlpha[i] * (1.0 - smoothstep(bitHits[i].w * .58, bitHits[i].w, bitDistance)));
          }
          if (bitMask > .002) {
            vec3 bitAxis = abs(bitNormal);
            vec2 bitCoords = bitAxis.y > max(bitAxis.x, bitAxis.z) ? bitWorld.xz : (bitAxis.x > bitAxis.z ? bitWorld.zy : bitWorld.xy);
            vec2 bitCell = abs(fract(bitCoords * 2.0 - .5) - .5);
            float bitGrid = 1.0 - smoothstep(.02, .09, min(bitCell.x, bitCell.y));
            float bitDigits = texture2D(bitCode, bitCoords * .5).r;
            vec3 bitBase = mix(vec3(.015, .27, .075), vec3(.16, .72, .3), bitGlow);
            vec3 bitGreen = mix(bitBase, vec3(.38, 1.0, .48), max(bitGrid, bitDigits * .85));
            gl_FragColor.rgb = mix(gl_FragColor.rgb, bitGreen, bitMask);
          }`);
    }
    function revealMaterial(options, glow = 0) {
      const material = new THREE.MeshBasicMaterial(options);
      material.userData.whole = { value: 0 };
      material.userData.glow = { value: glow };
      material.onBeforeCompile = injectBits;
      return material;
    }

    /* ---------- Geometrie-Helfer ---------- */
    const bitTargets = [];
    const colliders = []; // Strecken { ax, az, bx, bz, r }; bei Säulen und Stämmen ist a = b
    function block(ax, az, bx = ax, bz = az, r = .2) {
      colliders.push({ ax, az, bx, bz, r });
    }
    const unitBox = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
    const unitPlane = new THREE.PlaneGeometry(1, 1).toNonIndexed();
    const unitSphere = new THREE.SphereGeometry(1, 10, 8).toNonIndexed();
    const thinRing = new THREE.TorusGeometry(1, .03, 6, 48).rotateX(Math.PI / 2).toNonIndexed();
    const shaftGeometry = new THREE.CylinderGeometry(.92, 1, 1, 18, 1, true).translate(0, .5, 0).toNonIndexed();
    const X_AXIS = new THREE.Vector3(1, 0, 0);
    const UP = new THREE.Vector3(0, 1, 0);

    function place(x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, rx = 0) {
      return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0)), new THREE.Vector3(sx, sy, sz));
    }
    function box(parts, w, h, d, x, y, z, ry = 0) {
      parts.push({ geometry: unitBox, matrix: place(x, y, z, w, h, d, ry) });
    }
    function plane(parts, w, h, x, y, z, ry = 0, rx = 0) {
      parts.push({ geometry: unitPlane, matrix: place(x, y, z, w, h, 1, ry, rx) });
    }
    function rod(parts, a, b, thickness, depth = thickness, parent) {
      const direction = new THREE.Vector3().subVectors(b, a);
      const length = direction.length();
      const matrix = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(.5),
        new THREE.Quaternion().setFromUnitVectors(X_AXIS, direction.normalize()),
        new THREE.Vector3(length, thickness, depth));
      parts.push({ geometry: unitBox, matrix: parent ? parent.clone().multiply(matrix) : matrix });
    }
    const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
    function quad(parts, a, b, c, d) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...d], 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2));
      geometry.computeVertexNormals();
      parts.push({ geometry });
    }
    // Viele Einzelteile werden zu einem Mesh verschmolzen: wenige Draw Calls, auch auf dem Smartphone.
    function mergeParts(parts) {
      let count = 0;
      for (const part of parts) count += part.geometry.attributes.position.count;
      const position = new Float32Array(count * 3);
      const normal = new Float32Array(count * 3);
      const uv = new Float32Array(count * 2);
      const vector = new THREE.Vector3();
      const normalMatrix = new THREE.Matrix3();
      let o = 0;
      for (const { geometry, matrix } of parts) {
        const p = geometry.attributes.position;
        const n = geometry.attributes.normal;
        const t = geometry.attributes.uv;
        if (matrix) normalMatrix.getNormalMatrix(matrix);
        for (let i = 0; i < p.count; i++, o++) {
          vector.fromBufferAttribute(p, i);
          if (matrix) vector.applyMatrix4(matrix);
          position[o * 3] = vector.x; position[o * 3 + 1] = vector.y; position[o * 3 + 2] = vector.z;
          vector.fromBufferAttribute(n, i);
          if (matrix) vector.applyMatrix3(normalMatrix).normalize();
          normal[o * 3] = vector.x; normal[o * 3 + 1] = vector.y; normal[o * 3 + 2] = vector.z;
          if (t) { uv[o * 2] = t.getX(i); uv[o * 2 + 1] = t.getY(i); }
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geometry.computeBoundingSphere();
      return geometry;
    }
    function addMesh(parts, material, { target = true, worldUv } = {}) {
      const geometry = mergeParts(parts);
      if (worldUv) {
        const p = geometry.attributes.position;
        const t = geometry.attributes.uv;
        for (let i = 0; i < p.count; i++) t.setXY(i, p.getX(i) / worldUv, p.getZ(i) / worldUv);
      }
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      if (target) bitTargets.push(mesh);
      return mesh;
    }

    /* ---------- Materialien ---------- */
    const darkMaterial = revealMaterial({ color: 0x03060b });
    const shellMaterial = revealMaterial({ color: 0x03060b, side: THREE.DoubleSide });
    const stripMat = new THREE.MeshBasicMaterial({ color: 0x61dfff, toneMapped: false });
    const amberMat = new THREE.MeshBasicMaterial({ color: 0xffaa61 });
    const brassMat = new THREE.MeshBasicMaterial({ color: 0xa8773f, toneMapped: false });
    const shell = [];   // Mauern, Villen, Dächer
    const brass = [];   // Messingleisten
    const strips = [];  // Lichtbänder
    const flat = -Math.PI / 2;
    function tri(parts, a, b, c) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, .5, 1], 2));
      geometry.computeVertexNormals();
      parts.push({ geometry });
    }
    // Teile in einem eigenen Koordinatensystem bauen und dann an ihren Platz setzen.
    function moveParts(from, to, matrix) {
      for (const part of from) to.push({ geometry: part.geometry, matrix: part.matrix ? matrix.clone().multiply(part.matrix) : matrix });
    }
    function segmentDistance(x, z, c) {
      const ex = c.bx - c.ax, ez = c.bz - c.az, length2 = ex * ex + ez * ez;
      const t = length2 ? Math.max(0, Math.min(1, ((x - c.ax) * ex + (z - c.az) * ez) / length2)) : 0;
      return Math.hypot(x - c.ax - ex * t, z - c.az - ez * t);
    }
    function segmentsCross(a, b) {
      const side = (q, x, z) => Math.sign((q.bx - q.ax) * (z - q.az) - (q.bz - q.az) * (x - q.ax));
      return side(b, a.ax, a.az) !== side(b, a.bx, a.bz) && side(a, b.ax, b.az) !== side(a, b.bx, b.bz);
    }
    function segmentGap(a, b) {
      if (segmentsCross(a, b)) return 0;
      return Math.min(segmentDistance(a.ax, a.az, b), segmentDistance(a.bx, a.bz, b),
        segmentDistance(b.ax, b.az, a), segmentDistance(b.bx, b.bz, a));
    }

    /* ---------- Minikarte: Hindernisse, die die Shooting Matrix entdecken kann ---------- */
    const mapItems = [];
    function chartWall(ax, az, bx, bz, r, h, kind = 'wall') {
      const pieces = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
      for (let k = 0; k < pieces; k++) {
        mapItems.push({ kind, r, h, found: false,
          ax: ax + (bx - ax) * k / pieces, az: az + (bz - az) * k / pieces,
          bx: ax + (bx - ax) * (k + 1) / pieces, bz: az + (bz - az) * (k + 1) / pieces });
      }
    }

    /* ---------- Torhaus ---------- */
    const marbleTex = canvasTex(512, 512, (g, w, h) => {
      const n = 4;
      const s = w / n;
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          g.fillStyle = (i + j) % 2 ? '#0c1018' : '#07090e';
          g.fillRect(i * s, j * s, s, s);
        }
      }
      const vein = random(7);
      g.strokeStyle = 'rgba(140,150,170,.07)';
      g.lineWidth = 2;
      for (let k = 0; k < 26; k++) {
        let x = vein() * w;
        let y = vein() * h;
        g.beginPath(); g.moveTo(x, y);
        for (let m = 0; m < 5; m++) { x += (vein() - .5) * 90; y += (vein() - .2) * 60; g.lineTo(x, y); }
        g.stroke();
      }
      g.strokeStyle = '#21190f';
      g.lineWidth = 3;
      for (let i = 0; i <= n; i++) {
        g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke();
      }
    });
    marbleTex.wrapS = marbleTex.wrapT = THREE.RepeatWrapping;
    const floorParts = [];
    plane(floorParts, FOYER_X * 2, documentWallZ - Z_FRONT, 0, 0, (documentWallZ + Z_FRONT) / 2, 0, flat);
    addMesh(floorParts, revealMaterial({ map: marbleTex }), { worldUv: 6 });

    // Teppich im Torhaus
    // Teppich im Foyer
    const rugTex = canvasTex(256, 384, (g, w, h) => {
      g.fillStyle = '#1d0b10'; g.fillRect(0, 0, w, h);
      g.strokeStyle = '#2d141b'; g.lineWidth = 3;
      for (let d = -h; d < w + h; d += 28) {
        g.beginPath(); g.moveTo(d, 0); g.lineTo(d + h, h); g.moveTo(d, h); g.lineTo(d + h, 0); g.stroke();
      }
      g.strokeStyle = '#6a4b22'; g.lineWidth = 5; g.strokeRect(14, 14, w - 28, h - 28);
      g.lineWidth = 2; g.strokeRect(26, 26, w - 52, h - 52);
      g.beginPath(); g.ellipse(w / 2, h / 2, 46, 70, 0, 0, Math.PI * 2); g.stroke();
    });
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 7), revealMaterial({ map: rugTex }));
    rug.rotation.x = flat;
    rug.position.set(0, .006, Z_FRONT + 5.4);
    scene.add(rug);
    bitTargets.push(rug);

    /* ---------- Dorfboden und Pflaster am Platz ---------- */
    function tileable(g, w, h, x, y, draw) {
      for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) draw(x + dx, y + dy);
    }
    const groundTex = canvasTex(512, 512, (g, w, h) => {
      const grain = random(11);
      g.fillStyle = '#0c0e10'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) {
        const [x, y, r] = [grain() * w, grain() * h, 20 + grain() * 50];
        tileable(g, w, h, x, y, (px, py) => {
          const mud = g.createRadialGradient(px, py, 0, px, py, r);
          mud.addColorStop(0, 'rgba(0,0,0,.42)'); mud.addColorStop(1, 'rgba(0,0,0,0)');
          g.fillStyle = mud; g.fillRect(px - r, py - r, 2 * r, 2 * r);
        });
      }
      for (let i = 0; i < 8000; i++) {
        g.fillStyle = grain() < .5 ? 'rgba(170,170,160,.06)' : 'rgba(0,0,0,.3)';
        g.fillRect(grain() * w, grain() * h, 2, 2);
      }
      // Herabgefallenes Laub
      for (let i = 0; i < 260; i++) {
        g.fillStyle = grain() < .5 ? '#1c1007' : '#140b05';
        g.fillRect(grain() * w, grain() * h, 3 + grain() * 3, 2 + grain() * 2);
      }
    });
    groundTex.wrapS = groundTex.wrapT = THREE.RepeatWrapping;
    const groundParts = [];
    plane(groundParts, 2 * VX, Z_FRONT - VZ, 0, 0, (Z_FRONT + VZ) / 2, 0, flat);
    addMesh(groundParts, revealMaterial({ map: groundTex }), { worldUv: 8 });

    const cobbleTex = canvasTex(512, 512, (g, w, h) => {
      const stone = random(13);
      const n = 12;
      const s = w / n;
      g.fillStyle = '#050608'; g.fillRect(0, 0, w, h);
      for (let j = 0; j < n; j++) {
        for (let i = -1; i < n; i++) {
          const shade = 13 + Math.floor(stone() * 9);
          g.fillStyle = `rgb(${shade},${shade + 2},${shade + 5})`;
          g.beginPath(); g.roundRect(i * s + (j % 2) * s / 2 + 3, j * s + 3, s - 6, s - 6, 7); g.fill();
        }
      }
    });
    cobbleTex.wrapS = cobbleTex.wrapT = THREE.RepeatWrapping;
    addMesh([{ geometry: new THREE.CircleGeometry(PLAZA.r, 64).toNonIndexed(), matrix: place(PLAZA.x, .012, PLAZA.z, 1, 1, 1, 0, flat) }],
      revealMaterial({ map: cobbleTex }), { worldUv: 4.5 });

    /* ---------- Wände, Decken, Bögen ---------- */
    // Wand mit Rundbogen-Öffnungen, als Körper extrudiert (von beiden Seiten sichtbar).
    function openingWall(x0, x1, openings, depth = .4, height = H) {
      const shape = new THREE.Shape();
      shape.moveTo(x0, 0);
      for (const o of openings) {
        const spring = o.h - o.w / 2;
        shape.lineTo(o.cx - o.w / 2, 0);
        shape.lineTo(o.cx - o.w / 2, spring);
        shape.absarc(o.cx, spring, o.w / 2, Math.PI, 0, true);
        shape.lineTo(o.cx + o.w / 2, 0);
      }
      shape.lineTo(x1, 0);
      shape.lineTo(x1, height);
      shape.lineTo(x0, height);
      const geometry = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 20 });
      geometry.translate(0, 0, -depth / 2);
      return geometry.index ? geometry.toNonIndexed() : geometry;
    }
    function archTrim(o, matrix, depth = .4) {
      const r = o.w / 2;
      const spring = o.h - r;
      const points = [v3(o.cx - r, 0, 0), v3(o.cx - r, spring, 0)];
      for (let k = 1; k <= 18; k++) {
        const a = Math.PI - k / 18 * Math.PI;
        points.push(v3(o.cx + Math.cos(a) * r, spring + Math.sin(a) * r, 0));
      }
      points.push(v3(o.cx + r, 0, 0));
      for (const face of [-1, 1]) {
        const offset = v3(0, 0, face * (depth / 2 + .012));
        for (let k = 0; k < points.length - 1; k++) {
          rod(brass, points[k].clone().add(offset), points[k + 1].clone().add(offset), .07, .02, matrix);
        }
      }
    }
    function wallWithArches(x0, x1, z, openings) {
      const matrix = place(0, 0, z);
      shell.push({ geometry: openingWall(x0, x1, openings), matrix });
      for (const o of openings) archTrim(o, matrix);
      let from = x0;
      for (const o of openings) {
        block(from, z, o.cx - o.w / 2, z);
        from = o.cx + o.w / 2;
      }
      block(from, z, x1, z);
    }
    // Tor mit zwei Seitentüren ins Dorf
    wallWithArches(-FOYER_X, FOYER_X, Z_FRONT, [
      { cx: -5.4, w: 1.6, h: 3.4 },
      { cx: 0, w: 4.4, h: 5.6 },
      { cx: 5.4, w: 1.6, h: 3.4 },
    ]);
    plane(shell, documentWallZ - Z_FRONT, H, -FOYER_X, H / 2, (documentWallZ + Z_FRONT) / 2, Math.PI / 2);
    plane(shell, documentWallZ - Z_FRONT, H, FOYER_X, H / 2, (documentWallZ + Z_FRONT) / 2, -Math.PI / 2);
    plane(shell, 2 * FOYER_X, H, 0, H / 2, documentWallZ, Math.PI);
    plane(shell, 2 * FOYER_X, documentWallZ - Z_FRONT, 0, H, (documentWallZ + Z_FRONT) / 2, 0, Math.PI / 2);
    block(-FOYER_X, Z_FRONT, -FOYER_X, documentWallZ);
    block(FOYER_X, Z_FRONT, FOYER_X, documentWallZ);
    block(-FOYER_X, documentWallZ, FOYER_X, documentWallZ);
    // Satteldach: Vom Dorf aus steht der Giebel des Torhauses über dem Tor.
    const gableTop = H + 3.6;
    const eaveX = FOYER_X + .7;
    quad(shell, [-eaveX, H - .25, Z_FRONT - .5], [-eaveX, H - .25, documentWallZ + .5], [0, gableTop, documentWallZ + .5], [0, gableTop, Z_FRONT - .5]);
    quad(shell, [eaveX, H - .25, documentWallZ + .5], [eaveX, H - .25, Z_FRONT - .5], [0, gableTop, Z_FRONT - .5], [0, gableTop, documentWallZ + .5]);
    tri(shell, [-FOYER_X, H, Z_FRONT - .2], [FOYER_X, H, Z_FRONT - .2], [0, gableTop - .35, Z_FRONT - .2]);
    for (const side of [-1, 1]) rod(brass, v3(side * eaveX, H - .25, Z_FRONT - .53), v3(0, gableTop, Z_FRONT - .53), .08, .05);

    function windowTexture(lit) {
      return canvasTex(128, 192, (g, w, h) => {
        const glass = g.createLinearGradient(0, 0, w * .3, h);
        if (lit) { glass.addColorStop(0, '#9a6533'); glass.addColorStop(1, '#4a2c14'); }
        else { glass.addColorStop(0, '#1a2533'); glass.addColorStop(1, '#090d14'); }
        g.fillStyle = glass; g.fillRect(0, 0, w, h);
        if (lit) {
          g.fillStyle = 'rgba(35,16,6,.6)';
          g.fillRect(10, 10, 26, h - 20); g.fillRect(w - 36, 10, 26, h - 20);
        } else {
          g.fillStyle = 'rgba(120,150,190,.08)';
          g.beginPath(); g.moveTo(10, 60); g.lineTo(60, 10); g.lineTo(80, 10); g.lineTo(10, 80); g.fill();
        }
        g.fillStyle = '#05070a';
        g.fillRect(0, 0, w, 9); g.fillRect(0, h - 9, w, 9); g.fillRect(0, 0, 9, h); g.fillRect(w - 9, 0, 9, h);
        g.fillRect(w / 2 - 3, 0, 6, h); g.fillRect(0, h * .3, w, 6);
      });
    }
    /* ---------- Hohe Rundbogenfenster mit Mondlicht ---------- */
    const tallWindowTex = canvasTex(256, 640, (g, w, h) => {
      const r = w / 2;
      const outline = () => { g.beginPath(); g.moveTo(0, h); g.lineTo(0, r); g.arc(r, r, r, Math.PI, 0); g.lineTo(w, h); g.closePath(); };
      g.save(); outline(); g.clip();
      const glass = g.createLinearGradient(0, 0, w * .5, h);
      glass.addColorStop(0, '#22324a'); glass.addColorStop(.5, '#101a2a'); glass.addColorStop(1, '#070b12');
      g.fillStyle = glass; g.fillRect(0, 0, w, h);
      const twig = random(41);
      g.strokeStyle = 'rgba(2,4,8,.85)';
      for (let i = 0; i < 9; i++) {
        let x = twig() * w;
        let y = h;
        g.lineWidth = 4;
        g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 7; k++) { x += (twig() - .5) * 70; y -= 40 + twig() * 50; g.lineTo(x, y); g.lineWidth = Math.max(1, g.lineWidth - .5); }
        g.stroke();
      }
      g.strokeStyle = '#5d4626'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h);
      for (const y of [r, r + 140, r + 280, r + 420]) { g.moveTo(0, y); g.lineTo(w, y); }
      g.stroke();
      g.restore();
      g.strokeStyle = '#a8773f'; g.lineWidth = 10; outline(); g.stroke();
    });
    const tallWindows = [];
    plane(tallWindows, 1.5, 3.75, -FOYER_X + .03, 2.75, Z_FRONT + 5.4, Math.PI / 2);
    plane(tallWindows, 1.5, 3.75, FOYER_X - .03, 2.75, Z_FRONT + 5.4, -Math.PI / 2);
    addMesh(tallWindows, new THREE.MeshBasicMaterial({ map: tallWindowTex, alphaTest: .5, toneMapped: false }), { target: false });

    /* ---------- Lichtbänder und Leisten im Torhaus ---------- */
    for (const x of [-4.2, 4.2]) box(strips, .065, .025, documentWallZ - 1.75 - (Z_FRONT + .5), x, H - .18, (documentWallZ - 1.75 + Z_FRONT + .5) / 2);
    for (const side of [-1, 1]) {
      for (const height of [.21, H - .35]) {
        box(strips, .035, .035, documentWallZ - Z_FRONT - .25, side * (FOYER_X - .025), height, (documentWallZ + Z_FRONT) / 2);
      }
    }
    box(strips, 2 * FOYER_X - .4, .035, .035, 0, H - .35, documentWallZ - .025);
    for (const side of [-1, 1]) {
      const wallEdge = new THREE.Mesh(new THREE.BoxGeometry(.045, H - .65, .025), amberMat);
      wallEdge.position.set(side * (FOYER_X - .19), H / 2, documentWallZ - .035);
      scene.add(wallEdge);
    }

    /* ---------- Kronleuchter ---------- */
    const bulbs = [];
    const haloMaterial = new THREE.SpriteMaterial({
      map: canvasTex(128, 128, (g, w, h) => {
        const glow = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
        glow.addColorStop(0, 'rgba(255,214,150,.75)'); glow.addColorStop(.25, 'rgba(255,190,120,.22)'); glow.addColorStop(1, 'rgba(255,190,120,0)');
        g.fillStyle = glow; g.fillRect(0, 0, w, h);
      }),
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    function chandelier(x, z) {
      const y = 4.4;
      box(brass, .025, H - y - .3, .025, x, (H + y + .3) / 2, z);
      brass.push({ geometry: thinRing, matrix: place(x, y, z, .78, .78, .78) });
      brass.push({ geometry: thinRing, matrix: place(x, y + .3, z, .42, .42, .42) });
      for (let k = 0; k < 8; k++) {
        const a = k / 8 * Math.PI * 2;
        rod(brass, v3(x, y + .3, z), v3(x + Math.cos(a) * .78, y, z + Math.sin(a) * .78), .02);
        bulbs.push({ geometry: unitSphere, matrix: place(x + Math.cos(a) * .78, y + .08, z + Math.sin(a) * .78, .05, .07, .05) });
      }
      for (let k = 0; k < 5; k++) {
        const a = k / 5 * Math.PI * 2 + .3;
        bulbs.push({ geometry: unitSphere, matrix: place(x + Math.cos(a) * .42, y + .37, z + Math.sin(a) * .42, .04, .06, .04) });
      }
      brass.push({ geometry: unitSphere, matrix: place(x, y - .12, z, .07, .1, .07) });
      const halo = new THREE.Sprite(haloMaterial);
      halo.position.set(x, y + .1, z);
      halo.scale.setScalar(3.2);
      scene.add(halo);
    }
    chandelier(0, Z_FRONT + 3.2);

    /* ---------- Nachthimmel als Kuppel ---------- */
    const skyTex = canvasTex(2048, 1024, (g, w, h) => {
      const base = g.createLinearGradient(0, 0, 0, h / 2);
      base.addColorStop(0, '#1b2636'); base.addColorStop(.55, '#111a26'); base.addColorStop(.88, '#070b11'); base.addColorStop(1, '#020407');
      g.fillStyle = base; g.fillRect(0, 0, w, h / 2);
      g.fillStyle = '#020407'; g.fillRect(0, h / 2, w, h / 2);
      const cloud = random(31);
      for (let i = 0; i < 240; i++) {
        const x = cloud() * w;
        const y = h * (.04 + cloud() * .38);
        const r = 30 + cloud() * 100;
        const stretch = 1 / Math.max(.3, Math.sin(Math.PI * y / h)); // zum Zenit hin breiter gezogen
        const flatten = .3 + cloud() * .35;
        const alpha = .03 + cloud() * .04;
        for (const dx of [-w, 0, w]) {
          g.save();
          g.translate(x + dx, y); g.scale(stretch, flatten);
          const puff = g.createRadialGradient(0, 0, 0, 0, 0, r);
          puff.addColorStop(0, `rgba(150,170,200,${alpha})`); puff.addColorStop(1, 'rgba(150,170,200,0)');
          g.fillStyle = puff; g.fillRect(-r, -r, 2 * r, 2 * r);
          g.restore();
        }
      }
      // Mond hinter dünnen Wolken, in Blickrichtung beim Betreten des Dorfes
      const [mx, my] = [w * .75, h * .37];
      g.save(); g.translate(mx, my); g.scale(1.12, 1);
      const moon = g.createRadialGradient(0, 0, 0, 0, 0, 150);
      moon.addColorStop(0, 'rgba(232,238,255,.92)'); moon.addColorStop(.06, 'rgba(220,230,252,.6)');
      moon.addColorStop(.22, 'rgba(190,205,240,.14)'); moon.addColorStop(1, 'rgba(190,205,240,0)');
      g.fillStyle = moon; g.fillRect(-150, -150, 300, 300);
      g.restore();
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(150, 48, 24),
      new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false }));
    sky.renderOrder = -1;
    scene.add(sky);

    /* ---------- Dorfmauer ---------- */
    const WALL_CAP = .14;
    function wallPiece(parts, ax, az, bx, bz, height, thick) {
      const length = Math.hypot(bx - ax, bz - az);
      const ry = Math.atan2(-(bz - az), bx - ax);
      box(parts, length + thick, height, thick, (ax + bx) / 2, height / 2, (az + bz) / 2, ry);
      box(parts, length + thick + .1, WALL_CAP, thick + .14, (ax + bx) / 2, height + WALL_CAP / 2, (az + bz) / 2, ry);
    }
    const PERIMETER_H = 3.4;
    for (const [ax, az, bx, bz] of [
      [-FOYER_X, Z_FRONT, -VX, Z_FRONT], [-VX, Z_FRONT, -VX, VZ], [-VX, VZ, VX, VZ], [VX, VZ, VX, Z_FRONT], [VX, Z_FRONT, FOYER_X, Z_FRONT],
    ]) {
      wallPiece(shell, ax, az, bx, bz, PERIMETER_H, .6);
      block(ax, az, bx, bz, .3);
      chartWall(ax, az, bx, bz, .3, PERIMETER_H);
    }

    /* ---------- Villen: jedes Projekt ein eigenes Haus ----------
       Zufällig im Dorf verteilt und jeweils grob zum Dorfplatz gedreht. */
    function makeSite(x, z, theta) {
      const cos = Math.cos(theta);
      const sin = Math.sin(theta);
      return {
        x, z, theta,
        at: (lx, lz) => [x + lx * cos + lz * sin, z - lx * sin + lz * cos],
        toLocal: (wx, wz) => [(wx - x) * cos - (wz - z) * sin, (wx - x) * sin + (wz - z) * cos],
        matrix: place(x, 0, z, 1, 1, 1, theta),
      };
    }
    // Grundstück mit Vorplatz, in Villenkoordinaten (vorne ist +z)
    const LOT = { x0: -VW / 2 - 1, x1: VW / 2 + 1, z0: -VD / 2 - 1, z1: VD / 2 + 6 };
    const lotCorners = site => [[LOT.x0, LOT.z0], [LOT.x1, LOT.z0], [LOT.x1, LOT.z1], [LOT.x0, LOT.z1]].map(([lx, lz]) => site.at(lx, lz));
    function onLot(site, x, z, pad = 0) {
      const [lx, lz] = site.toLocal(x, z);
      return lx > LOT.x0 - pad && lx < LOT.x1 + pad && lz > LOT.z0 - pad && lz < LOT.z1 + pad;
    }
    function rectanglesOverlap(a, b, pad) { // Trennachsen-Test für zwei gedrehte Rechtecke
      for (const corners of [a, b]) {
        for (const [p, q] of [[corners[0], corners[1]], [corners[1], corners[2]]]) {
          const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
          const axis = [(q[0] - p[0]) / length, (q[1] - p[1]) / length];
          const pa = a.map(([x, z]) => x * axis[0] + z * axis[1]);
          const pb = b.map(([x, z]) => x * axis[0] + z * axis[1]);
          if (Math.max(...pa) + pad < Math.min(...pb) || Math.max(...pb) + pad < Math.min(...pa)) return false;
        }
      }
      return true;
    }
    const plazaFixtures = [[-7.6, 5.2], [7.6, 5.2], [-7.6, -5.2], [7.6, -5.2], [-4.2, -7], [0, -7], [4.2, -7]]
      .map(([dx, dz]) => [PLAZA.x + dx, PLAZA.z + dz]);
    const gateWay = [[-9, PLAZA.z], [9, PLAZA.z], [9, Z_FRONT], [-9, Z_FRONT]]; // Blick vom Tor auf den Platz
    function siteFits(site, others) {
      const corners = lotCorners(site);
      if (corners.some(([wx, wz]) => wx < -VX + 2.5 || wx > VX - 2.5 || wz < VZ + 2.5 || wz > Z_FRONT - 3)) return false;
      if (Math.hypot(site.x - PLAZA.x, site.z - PLAZA.z) < PLAZA.r + 8) return false;
      if (plazaFixtures.some(([wx, wz]) => onLot(site, wx, wz, .8))) return false;
      if (rectanglesOverlap(corners, gateWay, 0)) return false;
      return !others.some(other => rectanglesOverlap(corners, lotCorners(other), 1));
    }
    // Zufällig verteilt und grob zum Dorfplatz gedreht. Passen nicht alle Villen,
    // beginnt die Verteilung mit dem nächsten Startwert von vorn – das Ergebnis bleibt bei jedem Besuch gleich.
    let sites = [];
    for (let seed = 1907; seed < 4000 && sites.length < EXHIBITS.length; seed++) {
      const siteRandom = random(seed);
      sites = [];
      for (let n = 0; n < EXHIBITS.length; n++) {
        let best = null;
        let bestScore = -Infinity;
        for (let k = 0; k < 40; k++) {
          const x = (siteRandom() * 2 - 1) * (VX - 7);
          const z = VZ + 7 + siteRandom() * (Z_FRONT - VZ - 14);
          const site = makeSite(x, z, Math.atan2(PLAZA.x - x, PLAZA.z - z) + (siteRandom() - .5) * .9);
          if (!siteFits(site, sites)) continue;
          const score = Math.min(40, ...sites.map(s => Math.hypot(s.x - x, s.z - z))) + siteRandom() * 6;
          if (score > bestScore) {
            bestScore = score;
            best = site;
          }
        }
        if (!best) break;
        sites.push(best);
      }
    }
    // Nummern im Uhrzeigersinn um den Platz, beginnend am Tor
    const aroundPlaza = s => (Math.atan2(-(s.x - PLAZA.x), s.z - PLAZA.z) + 2 * Math.PI) % (2 * Math.PI);
    sites.sort((a, b) => aroundPlaza(a) - aroundPlaza(b));

    const litWindows = [];
    const darkWindows = [];
    const doors = [];
    const windowRandom = random(23);
    function buildVilla(site, index, accent) {
      const hw = VW / 2;
      const hd = VD / 2;
      const body = [];
      const lines = [];
      const lit = [];
      const dark = [];
      const fittings = [];
      const entrance = [];
      const lights = [];
      const addWindow = (x, y, z, ry) => plane(windowRandom() < .32 ? lit : dark, 1.15, 1.6, x, y, z, ry);
      const contour = (a, b) => rod(lines, v3(...a), v3(...b), .075);

      box(body, VW, EAVE, VD, 0, EAVE / 2, 0);
      box(body, VW + .24, .55, VD + .24, 0, .275, 0);       // Sockel
      box(body, VW + .14, .16, VD + .14, 0, 4.1, 0);        // Gesims zwischen den Geschossen
      for (const x of [-4.3, -1.5, 1.3, 4.1]) addWindow(x, 5.45, hd + .03, 0);
      for (const x of [-4.2, -1.4, 1.4, 4.2]) for (const y of [2.2, 5.45]) addWindow(x, y, -hd - .03, Math.PI);
      for (const side of [-1, 1]) for (const z of [-2.2, 2.2]) for (const y of [2.2, 5.45]) addWindow(side * (hw + .03), y, z, side * Math.PI / 2);

      // Haustür mit Vordach, Stufe und Laterne
      plane(entrance, 1.5, 2.75, DOOR_X, 1.375, hd + .131);
      box(body, 2.3, .16, 1, DOOR_X, .08, hd + .5);
      box(body, 2.7, .16, 2, DOOR_X, 3.05, hd + 1);
      for (const side of [-1, 1]) box(body, .16, 2.97, .16, DOOR_X + side * 1.15, 1.485, hd + 1.85);
      rod(fittings, v3(DOOR_X, 2.97, hd + 1), v3(DOOR_X, 2.72, hd + 1), .03);
      box(fittings, .3, .06, .3, DOOR_X, 2.7, hd + 1);
      lights.push({ geometry: unitSphere, matrix: place(DOOR_X, 2.58, hd + 1, .1, .13, .1) });

      // Ecken und Dachkanten in der Projektfarbe: So findet man die Villa auch im Dunkeln.
      for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) contour([x * (hw + .04), .55, z * (hd + .04)], [x * (hw + .04), EAVE, z * (hd + .04)]);
      const style = index % 3;
      const ex = hw + .45;
      const ez = hd + .5;
      const rectangle = (x, y, z) => {
        const c = [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]];
        for (let k = 0; k < 4; k++) contour(c[k], c[(k + 1) % 4]);
      };
      if (style === 0) { // Satteldach, First parallel zur Front
        const top = EAVE + 3.3;
        quad(body, [-ex, EAVE, ez], [ex, EAVE, ez], [ex, top, 0], [-ex, top, 0]);
        quad(body, [ex, EAVE, -ez], [-ex, EAVE, -ez], [-ex, top, 0], [ex, top, 0]);
        for (const side of [-1, 1]) tri(body, [side * hw, EAVE, hd], [side * hw, EAVE, -hd], [side * hw, top - .3, 0]);
        box(body, .8, 2.6, .8, 3.2, top - .3, -1.8);
        rectangle(ex, EAVE, ez);
        contour([-ex, top, 0], [ex, top, 0]);
        for (const side of [-1, 1]) for (const z of [-ez, ez]) contour([side * ex, EAVE, z], [side * ex, top, 0]);
      } else if (style === 1) { // Walmdach
        const top = EAVE + 2.9;
        const rx = ex - ez;
        quad(body, [-ex, EAVE, ez], [ex, EAVE, ez], [rx, top, 0], [-rx, top, 0]);
        quad(body, [ex, EAVE, -ez], [-ex, EAVE, -ez], [-rx, top, 0], [rx, top, 0]);
        tri(body, [ex, EAVE, ez], [ex, EAVE, -ez], [rx, top, 0]);
        tri(body, [-ex, EAVE, -ez], [-ex, EAVE, ez], [-rx, top, 0]);
        box(body, .8, 2.4, .8, -3, top - .4, -1.4);
        rectangle(ex, EAVE, ez);
        contour([-rx, top, 0], [rx, top, 0]);
        for (const x of [-1, 1]) for (const z of [-1, 1]) contour([x * ex, EAVE, z * ez], [x * rx, top, 0]);
      } else { // Flachdach mit Attika, Dachterrasse und Penthouse
        box(body, VW + .3, .7, VD + .3, 0, EAVE + .35, 0);
        box(body, 5.6, 2.6, 4.8, -2.4, EAVE + 1.3, -1.4);
        box(body, 6.3, .18, 5.5, -2.4, EAVE + 2.69, -1.4);
        plane(lit, 4.6, 1.5, -2.4, EAVE + 1.35, 1.03);
        rectangle(hw + .17, EAVE + .7, hd + .17);
        const pc = [[-5.55, -4.15], [.75, -4.15], [.75, 1.35], [-5.55, 1.35]];
        for (let k = 0; k < 4; k++) contour([pc[k][0], EAVE + 2.79, pc[k][1]], [pc[(k + 1) % 4][0], EAVE + 2.79, pc[(k + 1) % 4][1]]);
      }

      moveParts(body, shell, site.matrix);
      moveParts(lit, litWindows, site.matrix);
      moveParts(dark, darkWindows, site.matrix);
      moveParts(fittings, brass, site.matrix);
      moveParts(entrance, doors, site.matrix);
      moveParts(lights, bulbs, site.matrix);
      const outline = [];
      moveParts(lines, outline, site.matrix);
      addMesh(outline, new THREE.MeshBasicMaterial({ color: accent, toneMapped: false }), { target: false });
      const [lampX, lampZ] = site.at(DOOR_X, hd + 1);
      const halo = new THREE.Sprite(haloMaterial);
      halo.position.set(lampX, 2.6, lampZ);
      halo.scale.setScalar(2.2);
      scene.add(halo);

      // Hindernisse: Hauswände, Vordachstützen und die Infosäule vor dem Bildschirm
      const corners = [[-hw - .12, -hd - .12], [hw + .12, -hd - .12], [hw + .12, hd + .12], [-hw - .12, hd + .12]].map(([x, z]) => site.at(x, z));
      for (let k = 0; k < 4; k++) block(...corners[k], ...corners[(k + 1) % 4], .2);
      for (const side of [-1, 1]) {
        const [x, z] = site.at(DOOR_X + side * 1.15, hd + 1.85);
        block(x, z, x, z, .2);
      }
      const [px, pz] = site.at(SX + 3.4, hd + .02 + 1.2);
      block(px, pz, px, pz, .55);
    }
    sites.forEach((site, i) => buildVilla(site, i, new THREE.Color(EXHIBITS[i].accent || '#6ee7ff')));

    const doorTex = canvasTex(160, 288, (g, w, h) => {
      const wood = g.createLinearGradient(0, 0, w, 0);
      wood.addColorStop(0, '#22130a'); wood.addColorStop(.5, '#331c0f'); wood.addColorStop(1, '#21120a');
      g.fillStyle = wood; g.fillRect(0, 0, w, h);
      g.fillStyle = '#b77a3c'; g.fillRect(14, 12, w - 28, 34); // Oberlicht mit warmem Schein
      g.fillStyle = '#05070a'; g.fillRect(w / 2 - 2, 12, 4, 34);
      g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 5;
      for (const [x, y, rw, rh] of [[16, 60, 56, 92], [w - 72, 60, 56, 92], [16, 168, 56, 100], [w - 72, 168, 56, 100]]) g.strokeRect(x, y, rw, rh);
      g.fillStyle = '#a8773f'; g.beginPath(); g.arc(w - 24, 160, 6, 0, 7); g.fill();
      g.fillStyle = '#05070a'; g.fillRect(0, 0, w, 6); g.fillRect(0, 0, 6, h); g.fillRect(w - 6, 0, 6, h);
    });

    /* ---------- Dorfplatz: Brunnen, Laternen und Titel ---------- */
    const basin = new THREE.CylinderGeometry(2.6, 2.75, .62, 40, 1, true).translate(0, .31, 0).toNonIndexed();
    shell.push({ geometry: basin, matrix: place(PLAZA.x, 0, PLAZA.z) });
    shell.push({ geometry: basin, matrix: place(PLAZA.x, 0, PLAZA.z, .9, 1, .9) });
    shell.push({ geometry: new THREE.RingGeometry(2.34, 2.6, 40).toNonIndexed(), matrix: place(PLAZA.x, .62, PLAZA.z, 1, 1, 1, 0, flat) });
    strips.push({ geometry: thinRing, matrix: place(PLAZA.x, .64, PLAZA.z, 2.66, 2.66, 2.66) });
    shell.push({ geometry: shaftGeometry, matrix: place(PLAZA.x, .3, PLAZA.z, .3, 1.75, .3) });
    shell.push({ geometry: new THREE.CylinderGeometry(1.05, .3, .38, 28).toNonIndexed(), matrix: place(PLAZA.x, 2.2, PLAZA.z) });
    brass.push({ geometry: thinRing, matrix: place(PLAZA.x, 2.39, PLAZA.z, 1.05, 1.05, 1.05) });
    brass.push({ geometry: unitSphere, matrix: place(PLAZA.x, 2.62, PLAZA.z, .2, .26, .2) });
    addMesh([{ geometry: new THREE.CircleGeometry(2.36, 40).toNonIndexed(), matrix: place(PLAZA.x, .42, PLAZA.z, 1, 1, 1, 0, flat) }],
      revealMaterial({ color: 0x06141e }, .2));
    block(PLAZA.x, PLAZA.z, PLAZA.x, PLAZA.z, 2.8);

    for (const [lx, lz] of [[-7.6, 5.2], [7.6, 5.2], [-7.6, -5.2], [7.6, -5.2]]) {
      const x = PLAZA.x + lx;
      const z = PLAZA.z + lz;
      box(shell, .14, 3.3, .14, x, 1.65, z);
      box(shell, .3, .1, .3, x, 3.3, z);
      box(brass, .38, .05, .38, x, 3.82, z);
      for (const [dx, dz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(brass, .025, .5, .025, x + dx * .15, 3.57, z + dz * .15);
      bulbs.push({ geometry: unitSphere, matrix: place(x, 3.55, z, .1, .15, .1) });
      const halo = new THREE.Sprite(haloMaterial);
      halo.position.set(x, 3.55, z);
      halo.scale.setScalar(2.6);
      scene.add(halo);
      block(x, z, x, z, .2);
    }

    // Stele mit dem Titel, vom Tor aus über den Brunnen hinweg zu sehen
    const steleZ = PLAZA.z - 7;
    const titleY = 4.55;
    box(shell, 8.4, 6.6, .7, PLAZA.x, 3.3, steleZ);
    box(shell, 9, .35, 1.1, PLAZA.x, .175, steleZ);
    box(shell, 8.8, .22, .9, PLAZA.x, 6.71, steleZ);
    for (const [a, b] of [[[-3.9, titleY - 1.52], [3.9, titleY - 1.52]], [[-3.9, titleY + 1.52], [3.9, titleY + 1.52]],
      [[-3.9, titleY - 1.52], [-3.9, titleY + 1.52]], [[3.9, titleY - 1.52], [3.9, titleY + 1.52]]]) {
      rod(brass, v3(PLAZA.x + a[0], a[1], steleZ + .37), v3(PLAZA.x + b[0], b[1], steleZ + .37), .07, .03);
    }
    block(PLAZA.x - 4.2, steleZ, PLAZA.x + 4.2, steleZ, .5);
    // Titel auf der Stele
    const titleTex = canvasTex(2048, 768, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0f1626'); gr.addColorStop(1, '#1a1030');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
      g.fillStyle = '#6ee7ff'; g.font = '600 64px Segoe UI, sans-serif'; g.textAlign = 'center';
      g.fillText('github.com/' + GALLERY.owner, w / 2, 250);
      g.fillStyle = '#ffffff'; g.font = '800 170px Segoe UI, sans-serif';
      g.fillText('Projektgalerie', w / 2, 450);
      g.fillStyle = '#9aa4b8'; g.font = '400 54px Segoe UI, sans-serif';
      g.fillText(EXHIBITS.length + ' Projekt-Villen · zum Ausprobieren an die Bildschirme treten', w / 2, 580);
    });
    const titleSign = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 2.85), new THREE.MeshBasicMaterial({ map: titleTex }));
    titleSign.position.set(PLAZA.x, titleY, steleZ + .36);
    scene.add(titleSign);

    /* ---------- Bäume, Hecken und Gebüsch ----------
       Nachgebaut nach den Fotos: hohe, kahle Bäume mit schlanken Stämmen,
       Buchenhecken mit trockenem Laub und dichte Büsche. Alles bleibt dunkel,
       bis die Shooting Matrix es trifft. */
    const limbCache = new Map();
    function limbGeometry(segments, taper) {
      const key = segments + ':' + taper;
      if (!limbCache.has(key)) {
        limbCache.set(key, new THREE.CylinderGeometry(taper, 1, 1, segments, 1, true).translate(0, .5, 0).toNonIndexed());
      }
      return limbCache.get(key);
    }
    function limb(parts, start, dir, length, radius, taper) {
      const segments = radius > .12 ? 8 : radius > .04 ? 5 : 3;
      parts.push({
        geometry: limbGeometry(segments, taper),
        matrix: new THREE.Matrix4().compose(start, new THREE.Quaternion().setFromUnitVectors(UP, dir), v3(radius, length, radius)),
      });
      return start.clone().addScaledVector(dir, length);
    }
    function bend(dir, angle, roll) {
      const side = Math.abs(dir.x) > .9 ? v3(0, 0, 1) : v3(1, 0, 0);
      const axis = side.cross(dir).normalize().applyAxisAngle(dir, roll);
      return dir.clone().applyAxisAngle(axis, angle).normalize();
    }
    function keepInside(from, dir, length, bounds) {
      const x = from.x + dir.x * length;
      const z = from.z + dir.z * length;
      if (x < bounds.x0) dir.x = Math.abs(dir.x); else if (x > bounds.x1) dir.x = -Math.abs(dir.x);
      if (z < bounds.z0) dir.z = Math.abs(dir.z); else if (z > bounds.z1) dir.z = -Math.abs(dir.z);
      if (dir.y < .15) dir.y = .15;
      return dir.normalize();
    }
    function leaf(parts, rnd, at, size) {
      parts.push({
        geometry: unitPlane,
        matrix: new THREE.Matrix4().compose(at,
          new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3)), v3(size, size * .62, 1)),
      });
    }
    function leafCluster(parts, rnd, at, count, size, spread = .12) {
      for (let i = 0; i < count; i++) {
        leaf(parts, rnd, at.clone().add(v3((rnd() - .5) * spread * 2, (rnd() - .7) * spread * 1.6, (rnd() - .5) * spread * 2)), size * (.75 + rnd() * .5));
      }
    }
    function grow(parts, rnd, start, dir, length, radius, depth, bounds) {
      const taper = depth > 2 ? .8 : .68;
      const end = limb(parts, start, dir, length, radius, taper);
      const tip = Math.max(radius * taper, .008);
      if (depth > 0 && depth <= 2 && rnd() < .85) { // Seitentriebe verdichten die Krone
        const from = start.clone().lerp(end, .35 + rnd() * .5);
        limb(parts, from, keepInside(from, bend(dir, .7 + rnd() * .5, rnd() * 6.3), length * .4, bounds), length * .4, tip * .6, .6);
      }
      if (depth === 0) return;
      const count = 2 + (rnd() < (depth >= 4 ? .5 : .25) ? 1 : 0);
      for (let k = 0; k < count; k++) {
        const main = k === 0;
        const d = bend(dir, main ? .08 + rnd() * .16 : .32 + rnd() * .38, k / count * Math.PI * 2 + rnd() * 1.4);
        d.y += .24;
        d.normalize();
        const len = length * (main ? .8 + rnd() * .12 : .62 + rnd() * .16);
        grow(parts, rnd, end, keepInside(end, d, len, bounds), len, Math.max(tip * (main ? .88 : .66), .008), depth - 1, bounds);
      }
    }
    function treeGeometry(seed, height, radius, stems, bounds, depth = 5) {
      const rnd = random(seed);
      const parts = [];
      const fork = height * (.3 + rnd() * .12);
      for (let s = 0; s < stems; s++) {
        const roll = s / stems * Math.PI * 2 + rnd();
        const lean = stems > 1 ? .16 : .04;
        let pos = v3(stems > 1 ? Math.cos(roll) * .12 : 0, -.1, stems > 1 ? Math.sin(roll) * .12 : 0);
        let dir = v3(Math.cos(roll) * lean, 1, Math.sin(roll) * lean).normalize();
        let rad = radius * (stems > 1 ? .72 : 1);
        for (let k = 0; k < 4; k++) {
          const start = pos;
          pos = limb(parts, pos, dir, fork / 4 + .05, rad, .94);
          rad *= .94;
          if (k > 0 && rnd() < .6) { // kurze Triebe am Stamm wie auf den Fotos
            const from = start.clone().lerp(pos, rnd());
            grow(parts, rnd, from, keepInside(from, bend(dir, 1 + rnd() * .4, rnd() * 6.3), 1, bounds), .5 + rnd() * .5, .02, 1, bounds);
          }
          dir = bend(dir, (rnd() - .5) * .14, rnd() * 6.3);
        }
        const leaders = 2 + Math.floor(rnd() * 2);
        for (let l = 0; l < leaders; l++) {
          const d = keepInside(pos, bend(dir, .2 + rnd() * .3, l / leaders * Math.PI * 2 + rnd()), 2, bounds);
          grow(parts, rnd, pos, d, (height - fork) * (.24 + rnd() * .06), rad * .8, depth, bounds);
        }
      }
      return mergeParts(parts);
    }
    function hedgeGeometry(seed, [ax, az, bx, bz], trunks) {
      const rnd = random(seed);
      const parts = [];
      const length = Math.hypot(bx - ax, bz - az);
      const along = v3((bx - ax) / length, 0, (bz - az) / length);
      const across = v3(-along.z, 0, along.x);
      const count = Math.round(length / .24);
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const base = v3(ax + (bx - ax) * t, 0, az + (bz - az) * t).addScaledVector(across, (rnd() - .5) * .26);
        if (trunks.some(([x, z]) => Math.hypot(base.x - x, base.z - z) < .45)) continue;
        const height = .95 + rnd() * .65;
        let dir = v3((rnd() - .5) * .25, 1, (rnd() - .5) * .25).normalize();
        let pos = base;
        let rad = .014 + rnd() * .008;
        for (let k = 0; k < 3; k++) {
          const start = pos;
          pos = limb(parts, pos, dir, height / 3, rad, .78);
          rad *= .78;
          if (k > 0 || rnd() < .5) {
            const shoot = across.clone().multiplyScalar((rnd() < .5 ? -1 : 1) * (.6 + rnd() * .5))
              .addScaledVector(along, (rnd() - .5) * .8).add(v3(0, .8 + rnd() * .6, 0)).normalize();
            const tip = limb(parts, start.clone().lerp(pos, .4 + rnd() * .5), shoot, .22 + rnd() * .3, rad * .55, .6);
            leafCluster(parts, rnd, tip, 2 + Math.floor(rnd() * 4), .09);
          }
          dir = bend(dir, (rnd() - .5) * .3, rnd() * 6.3);
        }
        leafCluster(parts, rnd, pos, 2 + Math.floor(rnd() * 3), .09);
      }
      return mergeParts(parts);
    }
    function bushGeometry(seed, radius) {
      const rnd = random(seed);
      const parts = [];
      const height = radius * (1.35 + rnd() * .25);
      const stems = 11 + Math.floor(rnd() * 6);
      for (let s = 0; s < stems; s++) {
        const a = rnd() * Math.PI * 2;
        const lean = .35 + rnd() * .5;
        let pos = v3(Math.cos(a) * .12, 0, Math.sin(a) * .12);
        let dir = v3(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize();
        const len = height / 3 * (.85 + rnd() * .3);
        let rad = .028;
        for (let k = 0; k < 3; k++) {
          const start = pos;
          pos = limb(parts, pos, dir, len, rad, .75);
          rad *= .75;
          for (let t = 0; t < 2; t++) {
            const tip = limb(parts, start.clone().lerp(pos, .3 + rnd() * .6), bend(dir, .5 + rnd() * .5, rnd() * 6.3), len * .55, rad * .6, .6);
            leafCluster(parts, rnd, tip, 3, .14, .16);
          }
          dir = bend(dir, .15 + rnd() * .2, rnd() * 6.3);
        }
      }
      for (let i = 0; i < 460; i++) { // dichtes Laub in einer Kuppel
        const theta = rnd() * Math.PI * 2;
        const phi = rnd() * Math.PI * .6;
        const f = .5 + Math.sqrt(rnd()) * .5;
        leaf(parts, rnd, v3(Math.sin(phi) * Math.cos(theta) * radius * f, height * .4 + Math.cos(phi) * height * .6 * f,
          Math.sin(phi) * Math.sin(theta) * radius * f), .1 + rnd() * .07);
      }
      return mergeParts(parts);
    }
    function addPlant(geometry, x, z) {
      const mesh = new THREE.Mesh(geometry, revealMaterial({ color: 0x03060b, side: THREE.DoubleSide }, .35));
      mesh.position.set(x, 0, z);
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorld.copy(mesh.matrix);
      mesh.userData.bitPillar = mesh;
      scene.add(mesh);
      bitTargets.push(mesh);
      return mesh;
    }
    // Unsichtbare Trefferkörper: Zwischen dünnen Zweigen fliegt sonst jeder Schuss hindurch.
    const proxyGeometry = { box: new THREE.BoxGeometry(1, 1, 1), sphere: new THREE.SphereGeometry(1, 16, 12) };
    const proxyMaterial = new THREE.MeshBasicMaterial();
    function hitProxy(shape, plant, matrix) {
      const proxy = new THREE.Mesh(proxyGeometry[shape], proxyMaterial);
      proxy.matrixAutoUpdate = false;
      proxy.matrix.copy(matrix);
      proxy.matrixWorld.copy(matrix);
      proxy.userData.bitPillar = plant;
      bitTargets.push(proxy);
    }

    /* ---------- Zufällig verteilte Mauern und Pflanzen ----------
       Ein fester Startwert verteilt sie ohne Raster, aber bei jedem Besuch gleich.
       Ein Wegeraster prüft jedes neue Hindernis: Tor, Platz und alle Villen bleiben
       erreichbar, und es entstehen keine eingeschlossenen Flächen. */
    const CELL = .5;
    const CLEAR = .35 + .3;                 // Spielerradius und etwas Luft
    const GX = Math.round(2 * VX / CELL);
    const GZ = Math.round((Z_FRONT - VZ) / CELL);
    let walkGrid = new Uint8Array(GX * GZ);
    const seen = new Uint8Array(GX * GZ);
    const queue = new Int32Array(GX * GZ);
    const cellAt = (x, z) => Math.floor((z - VZ) / CELL) * GX + Math.floor((x + VX) / CELL);
    function rasterize(grid, c) {
      const R = c.r + CLEAR;
      const i0 = Math.max(0, Math.floor((Math.min(c.ax, c.bx) - R + VX) / CELL));
      const i1 = Math.min(GX - 1, Math.floor((Math.max(c.ax, c.bx) + R + VX) / CELL));
      const j0 = Math.max(0, Math.floor((Math.min(c.az, c.bz) - R - VZ) / CELL));
      const j1 = Math.min(GZ - 1, Math.floor((Math.max(c.az, c.bz) + R - VZ) / CELL));
      let added = 0;
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const k = j * GX + i;
          if (!grid[k] && segmentDistance(-VX + (i + .5) * CELL, VZ + (j + .5) * CELL, c) < R) {
            grid[k] = 1;
            added++;
          }
        }
      }
      return added;
    }
    const walkStart = cellAt(0, Z_FRONT - 2);
    const walkGoals = [cellAt(PLAZA.x, PLAZA.z + 4.5), cellAt(0, Z_FRONT - 5.5),
      ...sites.map(site => cellAt(...site.at(SX, VD / 2 + 4.4)))];
    function reachable(grid) {
      seen.fill(0);
      let head = 0;
      let tail = 0;
      const visit = n => {
        if (!grid[n] && !seen[n]) { seen[n] = 1; queue[tail++] = n; }
      };
      visit(walkStart);
      while (head < tail) {
        const k = queue[head++];
        const i = k % GX;
        if (i > 0) visit(k - 1);
        if (i < GX - 1) visit(k + 1);
        if (k >= GX) visit(k - GX);
        if (k < grid.length - GX) visit(k + GX);
      }
      return walkGoals.every(k => seen[k]) ? tail : -1;
    }
    for (const c of colliders) rasterize(walkGrid, c);
    let walkable = reachable(walkGrid);
    if (walkable < 0) console.warn('Dorf: Nicht alle Villen sind erreichbar.');
    function tryBlock(list) {
      const grid = walkGrid.slice();
      let added = 0;
      for (const c of list) added += rasterize(grid, c);
      const count = reachable(grid);
      if (count < 0 || count < walkable - added - 6) return false;
      walkGrid = grid;
      walkable = count;
      return true;
    }

    const placed = [];  // Hindernisse, für Abstände untereinander
    const scatter = random(4242);
    const anywhere = () => [(scatter() * 2 - 1) * VX, VZ + scatter() * (Z_FRONT - VZ)];
    function freeSpot(x, z, pad, villaPad = pad) {
      if (x < -VX + 2 + pad || x > VX - 2 - pad || z < VZ + 2 + pad || z > Z_FRONT - 2 - pad) return false;
      if (Math.hypot(x - PLAZA.x, z - PLAZA.z) < PLAZA.r + 1.5 + pad) return false;  // Der Platz bleibt frei.
      if (Math.abs(x) < 7 + pad && z > -4 - pad) return false;                       // Tor und Blick aufs Torhaus
      return !sites.some(site => onLot(site, x, z, villaPad + 1));
    }
    function freeLine(c, pad) {
      const steps = Math.ceil(Math.hypot(c.bx - c.ax, c.bz - c.az) / .5);
      for (let k = 0; k <= steps; k++) {
        if (!freeSpot(c.ax + (c.bx - c.ax) * k / steps, c.az + (c.bz - c.az) * k / steps, pad)) return false;
      }
      return true;
    }
    const spaced = (c, gap) => placed.every(o => segmentGap(c, o) > gap + c.r + o.r);
    function splitAt(c, o) {
      const length = Math.hypot(c.bx - c.ax, c.bz - c.az);
      const at = u => [c.ax + (c.bx - c.ax) * (u / length + .5), c.az + (c.bz - c.az) * (u / length + .5)];
      return [[-length / 2, o.cx - o.w / 2], [o.cx + o.w / 2, length / 2]].map(([u0, u1]) => {
        const [ax, az] = at(u0);
        const [bx, bz] = at(u1);
        return { ax, az, bx, bz, r: c.r };
      });
    }

    // Mauern: gerade, L-förmig oder mit Torbogen, kreuz und quer
    let wallCount = 0;
    for (let tries = 0; wallCount < 24 && tries < 600; tries++) {
      const [x, z] = anywhere();
      const length = 3 + scatter() * 6;
      const angle = scatter() * Math.PI;
      const thick = .42 + scatter() * .14;
      let height = 1.3 + scatter() * 1.9;
      const shape = scatter();
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      const legs = [{ ax: x - dx * length / 2, az: z - dz * length / 2, bx: x + dx * length / 2, bz: z + dz * length / 2, r: thick / 2 }];
      let opening = null;
      if (shape < .3) {
        const turn = angle + (scatter() < .5 ? 1 : -1) * (Math.PI / 2 + (scatter() - .5) * .6);
        const extra = 2.5 + scatter() * 3.5;
        legs.push({ ax: legs[0].bx, az: legs[0].bz, bx: legs[0].bx + Math.cos(turn) * extra, bz: legs[0].bz + Math.sin(turn) * extra, r: thick / 2 });
      } else if (shape < .52 && length > 5) {
        opening = { cx: (scatter() - .5) * (length - 3.6), w: 1.6 + scatter() * .5, h: 2.4 + scatter() * .35 };
        height = Math.max(height, opening.h + .7);
      }
      if (!legs.every(leg => freeLine(leg, thick / 2 + .4) && spaced(leg, 2.2))) continue;
      const solid = opening ? splitAt(legs[0], opening) : legs;
      if (!tryBlock(solid)) continue;
      wallCount++;
      placed.push(...legs);
      for (const c of solid) {
        block(c.ax, c.az, c.bx, c.bz, c.r);
        chartWall(c.ax, c.az, c.bx, c.bz, c.r, height);
      }
      if (opening) {
        const ry = Math.atan2(-dz, dx);
        shell.push({ geometry: openingWall(-length / 2, length / 2, [opening], thick, height), matrix: place(x, 0, z, 1, 1, 1, ry) });
        box(shell, length + .1, WALL_CAP, thick + .14, x, height + WALL_CAP / 2, z, ry);
      } else {
        for (const c of legs) wallPiece(shell, c.ax, c.az, c.bx, c.bz, height, thick);
      }
    }

    // Bäume mit Abstand zu den Villen, damit die Kronen nicht in die Dächer wachsen
    const trees = [];
    for (let tries = 0; trees.length < 13 && tries < 600; tries++) {
      const [x, z] = anywhere();
      const c = { ax: x, az: z, bx: x, bz: z, r: .6, tree: true };
      if (!freeSpot(x, z, 1.5, 5)) continue;
      if (!placed.every(o => segmentGap(c, o) > (o.tree ? 7.5 : 2.2 + o.r + c.r))) continue;
      if (!tryBlock([c])) continue;
      placed.push(c);
      trees.push(c);
    }
    trees.forEach((c, i) => {
      const rnd = random(900 + i * 7);
      const height = 11.5 + rnd() * 3.5;
      const radius = .19 + rnd() * .08;
      const stems = rnd() < .7 ? 1 : rnd() < .6 ? 2 : 3;
      const reach = 4.4;
      const tree = addPlant(treeGeometry(101 + i * 17, height, radius, stems, { x0: -reach, x1: reach, z0: -reach, z1: reach }), c.ax, c.az);
      const crown = new THREE.Box3().setFromBufferAttribute(tree.geometry.attributes.position);
      const top = crown.max.y;
      // Krone als Ellipsoid, damit auch ein Schuss in die Silhouette am Himmel den Baum zeigt.
      hitProxy('sphere', tree, place(c.ax + (crown.min.x + crown.max.x) / 2, top * .64, c.az + (crown.min.z + crown.max.z) / 2,
        (crown.max.x - crown.min.x) * .36, top * .3, (crown.max.z - crown.min.z) * .36));
      block(c.ax, c.az, c.ax, c.az, radius + (stems > 1 ? .32 : .12));
      mapItems.push({ kind: 'tree', ax: c.ax, az: c.az, bx: c.ax, bz: c.az, r: radius + .2, h: top, mesh: tree, found: false });
    });

    // Hecken
    const hedges = [];
    for (let tries = 0; hedges.length < 6 && tries < 400; tries++) {
      const [x, z] = anywhere();
      const length = 3.5 + scatter() * 4;
      const angle = scatter() * Math.PI;
      const c = { ax: x - Math.cos(angle) * length / 2, az: z - Math.sin(angle) * length / 2,
        bx: x + Math.cos(angle) * length / 2, bz: z + Math.sin(angle) * length / 2, r: .34 };
      if (!freeLine(c, .8) || !spaced(c, 2.2)) continue;
      if (!tryBlock([c])) continue;
      placed.push(c);
      hedges.push(c);
    }
    hedges.forEach((c, i) => {
      const hedge = addPlant(hedgeGeometry(301 + i * 13, [c.ax, c.az, c.bx, c.bz], []), 0, 0);
      hitProxy('box', hedge, place((c.ax + c.bx) / 2, .66, (c.az + c.bz) / 2,
        Math.hypot(c.bx - c.ax, c.bz - c.az) + .3, 1.32, .42, Math.atan2(-(c.bz - c.az), c.bx - c.ax)));
      block(c.ax, c.az, c.bx, c.bz, c.r);
      mapItems.push({ kind: 'hedge', ax: c.ax, az: c.az, bx: c.bx, bz: c.bz, r: c.r, h: 1.7, mesh: hedge, found: false });
    });

    // Büsche
    const bushes = [];
    for (let tries = 0; bushes.length < 10 && tries < 400; tries++) {
      const [x, z] = anywhere();
      const radius = .9 + scatter() * .4;
      const c = { ax: x, az: z, bx: x, bz: z, r: radius * .85 };
      if (!freeSpot(x, z, radius + .5) || !spaced(c, 2)) continue;
      if (!tryBlock([c])) continue;
      placed.push(c);
      bushes.push(c);
    }
    bushes.forEach((c, i) => {
      const radius = c.r / .85;
      const bush = addPlant(bushGeometry(501 + i * 11, radius), c.ax, c.az);
      const size = new THREE.Box3().setFromBufferAttribute(bush.geometry.attributes.position);
      hitProxy('sphere', bush, place(c.ax, (size.min.y + size.max.y) / 2, c.az,
        (size.max.x - size.min.x) * .42, (size.max.y - size.min.y) * .48, (size.max.z - size.min.z) * .42));
      block(c.ax, c.az, c.ax, c.az, c.r);
      mapItems.push({ kind: 'bush', ax: c.ax, az: c.az, bx: c.ax, bz: c.az, r: radius, h: size.max.y, mesh: bush, found: false });
    });

    /* ---------- Waldrand hinter der Dorfmauer ----------
       Nur Silhouetten gegen den Himmel: drei Baumformen, vielfach aufgestellt. */
    const outerTrees = [0, 1, 2].map(k => ({
      geometry: treeGeometry(700 + k * 31, 13, .24, k === 2 ? 2 : 1, { x0: -5, x1: 5, z0: -5, z1: 5 }, 4),
      matrices: [],
    }));
    const edge = random(61);
    for (const [ax, az, bx, bz, nx, nz] of [
      [-VX, Z_FRONT, -VX, VZ, -1, 0], [-VX, VZ, VX, VZ, 0, -1], [VX, VZ, VX, Z_FRONT, 1, 0],
      [-VX, Z_FRONT, VX, Z_FRONT, 0, 1],
    ]) {
      const length = Math.hypot(bx - ax, bz - az);
      for (let d = 2; d < length; d += 6 + edge() * 4) {
        const out = 4 + edge() * 9;
        const x = ax + (bx - ax) * d / length + nx * out;
        const z = az + (bz - az) * d / length + nz * out;
        if (nz > 0 && Math.abs(x) < 15) continue; // Platz fürs Torhaus
        const scale = .85 + edge() * .35;
        outerTrees[Math.floor(edge() * 3)].matrices.push(place(x, 0, z, scale, scale, scale, edge() * 6.3));
      }
    }
    const outerMaterial = new THREE.MeshBasicMaterial({ color: 0x03060b, side: THREE.DoubleSide });
    for (const { geometry, matrices } of outerTrees) {
      const forest = new THREE.InstancedMesh(geometry, outerMaterial, matrices.length);
      matrices.forEach((matrix, i) => forest.setMatrixAt(i, matrix));
      forest.frustumCulled = false;
      scene.add(forest);
    }

    addMesh(shell, shellMaterial);
    addMesh(brass, brassMat, { target: false });
    addMesh(strips, stripMat, { target: false });
    addMesh(bulbs, new THREE.MeshBasicMaterial({ color: 0xffe6b8, toneMapped: false }), { target: false });
    addMesh(litWindows, new THREE.MeshBasicMaterial({ map: windowTexture(true), toneMapped: false }), { target: false });
    addMesh(darkWindows, new THREE.MeshBasicMaterial({ map: windowTexture(false), toneMapped: false }), { target: false });
    addMesh(doors, new THREE.MeshBasicMaterial({ map: doorTex, toneMapped: false }), { target: false });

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

    const exhibits = [];  // Projekte und Dokumente in einem Dorf
    const pedestalGeometry = new THREE.CylinderGeometry(0.28, 0.32, 1.1, 32);


    EXHIBITS.forEach((ex, i) => {
      const site = sites[i];
      if (!site) return;
      const acc = new THREE.Color(ex.accent || '#6ee7ff');
      // Der Bildschirm hängt an der Fassade der Villa, rechts neben der Haustür.
      const [x, z] = site.at(SX, VD / 2 + .02);
      const group = new THREE.Group(); group.position.set(x, 0, z); group.rotation.y = site.theta; scene.add(group);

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
      ring.rotation.x = -Math.PI / 2; ring.position.set(0, 0.015, 4.4); group.add(ring);

      // Infosäule mit Nummer – als Hindernis leuchtet sie beim Treffer ganz auf.
      const ped = new THREE.Mesh(pedestalGeometry, revealMaterial({ color: 0x03060b }));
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
      // Hausnummer über der Tür
      const plate = new THREE.Mesh(new THREE.CircleGeometry(.34, 48), new THREE.MeshBasicMaterial({ map: numTex, toneMapped: false }));
      plate.position.set(DOOR_X - SX, 3.6, .02); group.add(plate);

      group.updateMatrixWorld(true);
      const front = new THREE.Vector3(0, EYE, 4.4).applyMatrix4(group.matrixWorld);
      const screenCenter = new THREE.Vector3(0, 2.45, 0).applyMatrix4(group.matrixWorld);
      exhibits.push({ data: ex, front, screenCenter, ring, index: i });
    });

    /* ---------- Dokumentenwand ---------- */
    const documentSurfaces = [];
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
    const hitSpriteMaterial = new THREE.SpriteMaterial({ map: bitTexture, toneMapped: false, depthWrite: false });
    const bitEffects = bitShared.bitHits.value.map(hit => {
      const sprite = new THREE.Sprite(hitSpriteMaterial);
      sprite.scale.setScalar(.52);
      sprite.visible = false;
      scene.add(sprite);
      return { sprite, hit, whole: null, origin: new THREE.Vector3(), point: new THREE.Vector3(), started: -Infinity, flight: 0 };
    });
    const wholeUniforms = new Set();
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
      effect.whole = hit.object.userData.bitPillar?.material.userData.whole || null;
      if (effect.whole) wholeUniforms.add(effect.whole);
      effect.point.copy(hit.point);
      effect.origin.set(.12, -.11, -.45).applyMatrix4(camera.matrixWorld);
      effect.started = clock.elapsedTime;
      effect.flight = reduceMotion.matches ? 0 : THREE.MathUtils.clamp(hit.distance / 38, .06, .55);
      effect.sprite.position.copy(effect.origin);
      effect.sprite.visible = effect.flight > 0;
      discover(hit.point, hit.object.userData.bitPillar);
    }

    function updateBits(time, inRoom) {
      for (const whole of wholeUniforms) whole.value = 0;
      bitEffects.forEach((effect, i) => {
        const elapsed = time - effect.started;
        const reveal = elapsed - effect.flight;
        effect.sprite.visible = inRoom && elapsed < effect.flight;
        if (effect.sprite.visible) effect.sprite.position.lerpVectors(effect.origin, effect.point, elapsed / effect.flight);
        const active = inRoom && reveal >= 0 && reveal < revealSeconds;
        const alpha = active ? Math.min(1, (revealSeconds - reveal) / .75) : 0;
        const radius = reduceMotion.matches ? 3.2 : .8 + 2.4 * Math.min(Math.max(reveal, 0) / .3, 1);
        effect.hit.set(effect.point.x, effect.point.y, effect.point.z, radius);
        bitShared.bitAlpha.value[i] = alpha;
        if (effect.whole && alpha > effect.whole.value) effect.whole.value = alpha;
      });
    }

    /* ---------- Spieler ---------- */
    const player = { x: 0, z: documentWallZ - 2.5, yaw: 0, pitch: 0, r: 0.35 };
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
      // Schmale Hochformate brauchen mehr Abstand: dann vom Dorf aus durchs Tor.
      player.z = Math.max(Z_FRONT - 5.5, documentWallZ - distance);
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
      nx = Math.max(-VX + m, Math.min(VX - m, nx));
      nz = Math.max(VZ + m, Math.min(documentWallZ - m, nz));
      // Mehrere Durchläufe, damit Ecken aus Mauern und Stämmen sauber auflösen.
      for (let pass = 0; pass < 3; pass++) {
        for (const c of colliders) {
          const ex = c.bx - c.ax, ez = c.bz - c.az, length2 = ex * ex + ez * ez;
          const t = length2 ? Math.max(0, Math.min(1, ((nx - c.ax) * ex + (nz - c.az) * ez) / length2)) : 0;
          const px = c.ax + ex * t, pz = c.az + ez * t;
          const dx = nx - px, dz = nz - pz, d = Math.hypot(dx, dz), min = c.r + player.r;
          if (d < min && d > 1e-4) { nx = px + dx / d * min; nz = pz + dz / d * min; }
        }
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

    /* ---------- Minikarte ----------
       Oben links: Torhaus, Dorfplatz und Villen sind von Anfang an eingezeichnet.
       Mauern, Bäume, Hecken und Büsche erscheinen, sobald die Shooting Matrix sie trifft. */
    const minimap = document.getElementById('minimap');
    const toolbar = document.querySelector('.room-toolbar');
    const MAP = { x0: -VX - 1.5, x1: VX + 1.5, z0: VZ - 1.5, z1: documentWallZ + 1 };
    const mapBase = document.createElement('canvas');
    const mapFound = document.createElement('canvas');
    let mapRatio = 1;
    let mapScale = 1;
    let mapReady = false;
    let mapDirty = true;
    const mapDrawn = { x: NaN, z: NaN, yaw: NaN };
    const mx = x => (x - MAP.x0) * mapScale;
    const my = z => (z - MAP.z0) * mapScale;

    function drawMapBase() {
      const g = mapBase.getContext('2d');
      const r = mapRatio;
      g.clearRect(0, 0, mapBase.width, mapBase.height);
      g.fillStyle = 'rgba(2,6,10,.6)';
      g.fillRect(mx(-VX), my(VZ), 2 * VX * mapScale, (Z_FRONT - VZ) * mapScale);
      g.strokeStyle = 'rgba(150,175,190,.32)';
      g.lineWidth = r;
      g.strokeRect(mx(-VX), my(VZ), 2 * VX * mapScale, (Z_FRONT - VZ) * mapScale);
      // Torhaus mit Dokumentenwand und Tor
      g.fillStyle = 'rgba(255,194,131,.12)';
      g.fillRect(mx(-FOYER_X), my(Z_FRONT), 2 * FOYER_X * mapScale, (documentWallZ - Z_FRONT) * mapScale);
      g.strokeStyle = '#ffc283';
      g.lineWidth = 1.2 * r;
      g.strokeRect(mx(-FOYER_X), my(Z_FRONT), 2 * FOYER_X * mapScale, (documentWallZ - Z_FRONT) * mapScale);
      g.fillStyle = '#ffc283';
      g.fillRect(mx(-6), my(documentWallZ) - 2.5 * r, 12 * mapScale, 2.5 * r);
      g.clearRect(mx(-2.2), my(Z_FRONT) - 1.5 * r, 4.4 * mapScale, 3 * r);
      // Dorfplatz mit Brunnen und Stele
      g.strokeStyle = 'rgba(97,223,255,.35)';
      g.beginPath(); g.arc(mx(PLAZA.x), my(PLAZA.z), PLAZA.r * mapScale, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#61dfff';
      g.beginPath(); g.arc(mx(PLAZA.x), my(PLAZA.z), 2.7 * mapScale, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#a8773f';
      g.fillRect(mx(PLAZA.x - 4.2), my(PLAZA.z - 7) - r, 8.4 * mapScale, 2 * r);
      // Villen in ihrer Projektfarbe, die Front mit dem Bildschirm hell
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `800 ${Math.round(8.5 * r)}px system-ui, sans-serif`;
      sites.forEach((site, i) => {
        g.save();
        g.translate(mx(site.x), my(site.z));
        g.rotate(-site.theta);
        g.fillStyle = EXHIBITS[i].accent || '#6ee7ff';
        g.globalAlpha = .85;
        g.fillRect(-VW / 2 * mapScale, -VD / 2 * mapScale, VW * mapScale, VD * mapScale);
        g.globalAlpha = 1;
        g.fillStyle = '#f2fbff';
        g.fillRect((SX - 2.7) * mapScale, VD / 2 * mapScale - .5 * r, 5.4 * mapScale, 1.8 * r);
        g.restore();
        g.fillStyle = '#05121a';
        g.fillText(String(i + 1), mx(site.x), my(site.z) + .5 * r);
      });
    }

    function drawFound(item) {
      const g = mapFound.getContext('2d');
      g.strokeStyle = g.fillStyle = item.kind === 'wall' ? '#54db83' : '#2fbf5f';
      if (item.kind === 'wall' || item.kind === 'hedge') {
        g.lineCap = 'round';
        g.lineWidth = Math.max(1.6 * mapRatio, item.r * 2 * mapScale);
        g.beginPath(); g.moveTo(mx(item.ax), my(item.az)); g.lineTo(mx(item.bx), my(item.bz)); g.stroke();
      } else if (item.kind === 'tree') {
        g.globalAlpha = .25;
        g.beginPath(); g.arc(mx(item.ax), my(item.az), 2.4 * mapScale, 0, Math.PI * 2); g.fill();
        g.globalAlpha = 1;
        g.beginPath(); g.arc(mx(item.ax), my(item.az), Math.max(1.4 * mapRatio, item.r * mapScale), 0, Math.PI * 2); g.fill();
      } else {
        g.beginPath(); g.arc(mx(item.ax), my(item.az), Math.max(1.6 * mapRatio, item.r * mapScale), 0, Math.PI * 2); g.fill();
      }
    }

    function layoutMap() {
      const width = minimap.clientWidth;
      if (!width) return;
      const height = Math.round(width * (MAP.z1 - MAP.z0) / (MAP.x1 - MAP.x0));
      const top = Math.round(toolbar.getBoundingClientRect().bottom + 10);
      minimap.style.top = top + 'px';
      minimap.style.height = height + minimap.offsetHeight - minimap.clientHeight + 'px';
      document.documentElement.style.setProperty('--minimap-bottom', top + minimap.offsetHeight + 'px');
      mapRatio = Math.min(devicePixelRatio || 1, 2);
      mapScale = width / (MAP.x1 - MAP.x0) * mapRatio;
      for (const c of [minimap, mapBase, mapFound]) {
        c.width = Math.round(width * mapRatio);
        c.height = Math.round(height * mapRatio);
      }
      drawMapBase();
      for (const item of mapItems) if (item.found) drawFound(item);
      mapReady = true;
      mapDirty = true;
    }

    // Was die Shooting Matrix sichtbar macht, kommt auf die Karte.
    function discover(point, pillar) {
      for (const item of mapItems) {
        if (item.found) continue;
        const distance = Math.max(segmentDistance(point.x, point.z, item) - item.r, 0);
        if ((pillar && item.mesh === pillar) || Math.hypot(distance, Math.max(point.y - item.h, 0)) < 3.2) {
          item.found = true;
          if (mapReady) drawFound(item);
          mapDirty = true;
        }
      }
    }

    function drawMap() {
      if (!mapReady) return;
      if (!mapDirty && mapDrawn.x === player.x && mapDrawn.z === player.z && mapDrawn.yaw === player.yaw) return;
      Object.assign(mapDrawn, { x: player.x, z: player.z, yaw: player.yaw });
      mapDirty = false;
      const g = minimap.getContext('2d');
      const r = mapRatio;
      g.clearRect(0, 0, minimap.width, minimap.height);
      g.drawImage(mapBase, 0, 0);
      g.drawImage(mapFound, 0, 0);
      // Blickfeld und Pfeil für den Spieler
      const px = mx(player.x);
      const py = my(player.z);
      const heading = Math.atan2(-Math.cos(player.yaw), -Math.sin(player.yaw));
      const half = Math.atan(Math.tan(camera.fov * Math.PI / 360) * camera.aspect);
      const reach = 15 * mapScale;
      const cone = g.createRadialGradient(px, py, 0, px, py, reach);
      cone.addColorStop(0, 'rgba(110,231,255,.5)');
      cone.addColorStop(1, 'rgba(110,231,255,0)');
      g.fillStyle = cone;
      g.beginPath(); g.moveTo(px, py); g.arc(px, py, reach, heading - half, heading + half); g.closePath(); g.fill();
      g.save();
      g.translate(px, py);
      g.rotate(heading);
      g.fillStyle = '#eafcff';
      g.strokeStyle = '#03121a';
      g.lineWidth = 1.2 * r;
      g.beginPath(); g.moveTo(6.5 * r, 0); g.lineTo(-4.5 * r, 4.5 * r); g.lineTo(-2 * r, 0); g.lineTo(-4.5 * r, -4.5 * r); g.closePath();
      g.stroke(); g.fill();
      g.restore();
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
        layoutMap();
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
      sky.position.set(player.x, 0, player.z);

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
      drawMap();
    }


    window.addEventListener('resize', () => {
      roomDirty = true;
      heroDirty = true;
    });
    new ResizeObserver(() => { heroDirty = true; }).observe(heroScene);
    ui.registerScene({
      enter(destination) {
        if (destination === 'projects') {
          Object.assign(player, { x: 0, z: documentWallZ - 2.5, yaw: 0, pitch: 0 });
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

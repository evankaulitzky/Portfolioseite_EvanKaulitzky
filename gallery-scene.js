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

    /* ---------- Grundriss der Villa ----------
       Foyer mit Dokumentenwand → Portal → Innenhof mit Bäumen, Hecke und Gebüsch,
       links und rechts die Galerieflügel hinter Säulengängen, am Ende der Salon. */
    const SPACING = 8;                                       // Abstand der Stände je Flügel
    const perSide = Math.max(2, Math.ceil(EXHIBITS.length / 2));
    const H = 6;                                             // Geschosshöhe
    const X_OUT = 16;                                        // Außenwände der Galerieflügel
    const X_COL = 9;                                         // Säulengang zum Innenhof
    const FOYER_X = 8;                                       // halbe Breite des Foyers
    const documentWallZ = 23;                                // Dokumentenwand im Foyer
    const Z_FRONT = documentWallZ - 13;                      // Wand zwischen Foyer und Innenhof
    const zStart = Z_FRONT - 4.5;                            // erster Stand
    const Z_COURT = zStart - (perSide - 1) * SPACING - 4.5;  // Säulengang zum Salon
    const Z_END = Z_COURT - 8;                               // Rückwand des Salons
    const ROOF = 14;                                         // Traufe der Hoffassaden
    const FACE = X_COL - .25;                                // Hoffassaden über den Säulengängen
    const COURT = { x0: -FACE + .65, x1: FACE - .65, z0: Z_COURT + .9, z1: Z_FRONT - .9 };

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
    const columnRing = new THREE.TorusGeometry(1, .09, 6, 32).rotateX(Math.PI / 2).toNonIndexed();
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
    const shell = [];   // Wände, Decken, Säulen, Dächer
    const brass = [];   // Messingleisten an Bögen, Säulen und Gesimsen
    const strips = [];  // Lichtbänder

    /* ---------- Böden ---------- */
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
    const flat = -Math.PI / 2;
    plane(floorParts, FOYER_X * 2, documentWallZ - Z_FRONT, 0, 0, (documentWallZ + Z_FRONT) / 2, 0, flat);
    for (const side of [-1, 1]) {
      plane(floorParts, X_OUT - X_COL, Z_FRONT - Z_COURT, side * (X_OUT + X_COL) / 2, 0, (Z_FRONT + Z_COURT) / 2, 0, flat);
    }
    plane(floorParts, X_OUT * 2, Z_COURT - Z_END, 0, 0, (Z_COURT + Z_END) / 2, 0, flat);
    addMesh(floorParts, revealMaterial({ map: marbleTex }), { worldUv: 6 });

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

    // Innenhof: Erde links der Hecke, Kies rechts davon – wie auf den Fotos.
    const HEDGES = [[-1.8, 6.6, .75, -5.9], [1.35, -8.5, 3.4, -19.2]]
      .filter(([ax, az, bx, bz]) => [az, bz].every(z => z > COURT.z0 && z < COURT.z1) && [ax, bx].every(x => x > COURT.x0 && x < COURT.x1));
    const courtL = Z_FRONT - Z_COURT;
    const groundTex = canvasTex(512, 1024, (g, w, h) => {
      const at = (x, z) => [(x + X_COL) / (2 * X_COL) * w, (z - Z_COURT) / courtL * h];
      const grain = random(11);
      g.fillStyle = '#0d0f11'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 9000; i++) {
        g.fillStyle = grain() < .5 ? 'rgba(170,170,160,.06)' : 'rgba(0,0,0,.3)';
        g.fillRect(grain() * w, grain() * h, 2, 2);
      }
      g.beginPath();
      g.moveTo(...at(-X_COL, Z_FRONT));
      g.lineTo(...at(-2.3, Z_FRONT));
      for (const [ax, az, bx, bz] of HEDGES) { g.lineTo(...at(ax, az)); g.lineTo(...at(bx, bz)); }
      g.lineTo(...at(3.9, Z_COURT));
      g.lineTo(...at(-X_COL, Z_COURT));
      g.closePath();
      g.fillStyle = '#0a0705';
      g.fill();
      g.save(); g.clip();
      for (let i = 0; i < 70; i++) {
        const [x, y] = [grain() * w, grain() * h];
        const mud = g.createRadialGradient(x, y, 0, x, y, 20 + grain() * 50);
        mud.addColorStop(0, 'rgba(0,0,0,.45)'); mud.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = mud; g.fillRect(x - 70, y - 70, 140, 140);
      }
      g.restore();
      // Herabgefallenes Buchenlaub entlang der Hecke
      for (const [ax, az, bx, bz] of HEDGES) {
        for (let i = 0; i < 500; i++) {
          const t = grain();
          const [x, y] = at(ax + (bx - ax) * t + (grain() - .5) * 2.4, az + (bz - az) * t + (grain() - .5) * 1.2);
          g.fillStyle = grain() < .5 ? '#1c1007' : '#140b05';
          g.fillRect(x, y, 3 + grain() * 3, 2 + grain() * 2);
        }
      }
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * X_COL, courtL), revealMaterial({ map: groundTex }));
    ground.rotation.x = flat;
    ground.position.set(0, 0, (Z_FRONT + Z_COURT) / 2);
    scene.add(ground);
    bitTargets.push(ground);

    /* ---------- Wände, Decken, Bögen ---------- */
    // Wand mit Rundbogen-Öffnungen, als Körper extrudiert (von beiden Seiten sichtbar).
    function openingWall(x0, x1, openings, depth = .4) {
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
      shape.lineTo(x1, H);
      shape.lineTo(x0, H);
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
    // Portal und zwei Seitentüren vom Foyer in den Innenhof
    wallWithArches(-X_OUT, X_OUT, Z_FRONT, [
      { cx: -5.4, w: 1.6, h: 3.4 },
      { cx: 0, w: 4.4, h: 5.6 },
      { cx: 5.4, w: 1.6, h: 3.4 },
    ]);
    // Bögen von den Galerieflügeln in den Salon
    wallWithArches(-X_OUT, -X_COL, Z_COURT, [{ cx: -(X_OUT + X_COL) / 2, w: 3.4, h: 4.7 }]);
    wallWithArches(X_COL, X_OUT, Z_COURT, [{ cx: (X_OUT + X_COL) / 2, w: 3.4, h: 4.7 }]);

    // Außenwände
    const wingMid = (Z_FRONT + Z_END) / 2;
    plane(shell, Z_FRONT - Z_END, H, -X_OUT, H / 2, wingMid, Math.PI / 2);
    plane(shell, Z_FRONT - Z_END, H, X_OUT, H / 2, wingMid, -Math.PI / 2);
    plane(shell, 2 * X_OUT, H, 0, H / 2, Z_END);
    plane(shell, documentWallZ - Z_FRONT, H, -FOYER_X, H / 2, (documentWallZ + Z_FRONT) / 2, Math.PI / 2);
    plane(shell, documentWallZ - Z_FRONT, H, FOYER_X, H / 2, (documentWallZ + Z_FRONT) / 2, -Math.PI / 2);
    plane(shell, 2 * FOYER_X, H, 0, H / 2, documentWallZ, Math.PI);
    block(-X_OUT, Z_END, -X_OUT, Z_FRONT);
    block(X_OUT, Z_END, X_OUT, Z_FRONT);
    block(-X_OUT, Z_END, X_OUT, Z_END);
    block(-FOYER_X, Z_FRONT, -FOYER_X, documentWallZ);
    block(FOYER_X, Z_FRONT, FOYER_X, documentWallZ);
    block(-FOYER_X, documentWallZ, FOYER_X, documentWallZ);

    // Decken über Foyer, Galerieflügeln und Salon – der Innenhof bleibt offen.
    plane(shell, 2 * FOYER_X, documentWallZ - Z_FRONT, 0, H, (documentWallZ + Z_FRONT) / 2, 0, Math.PI / 2);
    for (const side of [-1, 1]) {
      plane(shell, X_OUT - X_COL, Z_FRONT - Z_COURT, side * (X_OUT + X_COL) / 2, H, (Z_FRONT + Z_COURT) / 2, 0, Math.PI / 2);
    }
    plane(shell, 2 * X_OUT, Z_COURT - Z_END, 0, H, (Z_COURT + Z_END) / 2, 0, Math.PI / 2);

    /* ---------- Säulengänge um den Innenhof ---------- */
    const columns = [];
    for (let z = Z_FRONT - 2.5; z > Z_COURT + 1.5; z -= 4) columns.push([-X_COL, z], [X_COL, z]);
    for (const x of [-5.4, -1.8, 1.8, 5.4]) columns.push([x, Z_COURT]);
    for (const [x, z] of columns) {
      box(shell, .74, .2, .74, x, .1, z);
      box(shell, .6, .12, .6, x, .26, z);
      shell.push({ geometry: shaftGeometry, matrix: place(x, .32, z, .25, 4.72, .25) });
      box(shell, .6, .12, .6, x, 5.1, z);
      box(shell, .78, .14, .78, x, 5.23, z);
      brass.push({ geometry: columnRing, matrix: place(x, .42, z, .265, .265, .265) });
      brass.push({ geometry: columnRing, matrix: place(x, 4.98, z, .245, .245, .245) });
      block(x, z, x, z, .42);
    }
    for (const x of [-X_COL, X_COL]) {
      box(shell, .8, H - .7, .8, x, (H - .7) / 2, Z_COURT);
      block(x, Z_COURT, x, Z_COURT, .5);
    }
    // Gebälk über den Säulen
    for (const side of [-1, 1]) {
      box(shell, .5, .7, Z_FRONT - Z_COURT, side * X_COL, H - .35, (Z_FRONT + Z_COURT) / 2);
      for (const edge of [-.26, .26]) {
        rod(brass, v3(side * X_COL + edge, H - .7, Z_FRONT), v3(side * X_COL + edge, H - .7, Z_COURT), .045, .03);
      }
    }
    box(shell, 2 * X_COL + .5, .7, .5, 0, H - .35, Z_COURT);
    for (const edge of [-.26, .26]) rod(brass, v3(-X_COL, H - .7, Z_COURT + edge), v3(X_COL, H - .7, Z_COURT + edge), .045, .03);

    /* ---------- Hoffassaden, Dächer, Himmel ---------- */
    const facadeH = ROOF - H;
    const courtFront = Z_FRONT - .2;
    const courtBack = Z_COURT + .25;
    plane(shell, courtFront - courtBack, facadeH, -FACE, H + facadeH / 2, (courtFront + courtBack) / 2, Math.PI / 2);
    plane(shell, courtFront - courtBack, facadeH, FACE, H + facadeH / 2, (courtFront + courtBack) / 2, -Math.PI / 2);
    plane(shell, 2 * FACE, facadeH, 0, H + facadeH / 2, courtFront, Math.PI);
    plane(shell, 2 * FACE, facadeH, 0, H + facadeH / 2, courtBack);
    const corners = [v3(-FACE, 0, courtFront), v3(FACE, 0, courtFront), v3(FACE, 0, courtBack), v3(-FACE, 0, courtBack)];
    for (const y of [H + .03, ROOF - .05]) {
      for (let k = 0; k < 4; k++) {
        const a = corners[k].clone().setY(y);
        const b = corners[(k + 1) % 4].clone().setY(y);
        const inward = v3(-Math.sign(a.x + b.x) * .04, 0, -Math.sign(a.z + b.z - (courtFront + courtBack)) * .04);
        rod(brass, a.add(inward), b.add(inward), y > H + 1 ? .09 : .05, .05);
      }
    }
    // Satteldächer, die von unten als Silhouette gegen den Himmel stehen
    const rise = 3.5;
    const reach = 6;
    quad(shell, [-FACE, ROOF, courtFront + reach], [-FACE, ROOF, courtBack - reach],
      [-FACE - reach, ROOF + rise, courtBack - reach], [-FACE - reach, ROOF + rise, courtFront + reach]);
    quad(shell, [FACE, ROOF, courtFront + reach], [FACE, ROOF, courtBack - reach],
      [FACE + reach, ROOF + rise, courtBack - reach], [FACE + reach, ROOF + rise, courtFront + reach]);
    quad(shell, [-FACE - reach, ROOF, courtFront], [FACE + reach, ROOF, courtFront],
      [FACE + reach, ROOF + rise, courtFront + reach], [-FACE - reach, ROOF + rise, courtFront + reach]);
    quad(shell, [-FACE - reach, ROOF, courtBack], [FACE + reach, ROOF, courtBack],
      [FACE + reach, ROOF + rise, courtBack - reach], [-FACE - reach, ROOF + rise, courtBack - reach]);

    // Fenster der oberen Stockwerke, einige davon erleuchtet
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
    const litWindows = [];
    const darkWindows = [];
    const windowRandom = random(23);
    function facadeWindows(x0, z0, x1, z1, ry, nx, nz) {
      const count = Math.floor(Math.hypot(x1 - x0, z1 - z0) / 3);
      for (let i = 0; i < count; i++) {
        const t = (i + .5) / count;
        for (const y of [7.4, 10.2, 12.9]) {
          plane(windowRandom() < .22 ? litWindows : darkWindows, 1.15, 1.6,
            x0 + (x1 - x0) * t + nx * .03, y, z0 + (z1 - z0) * t + nz * .03, ry);
        }
      }
    }
    facadeWindows(-FACE, courtFront, -FACE, courtBack, Math.PI / 2, 1, 0);
    facadeWindows(FACE, courtFront, FACE, courtBack, -Math.PI / 2, -1, 0);
    facadeWindows(-FACE, courtFront, FACE, courtFront, Math.PI, 0, -1);
    facadeWindows(-FACE, courtBack, FACE, courtBack, 0, 0, 1);
    addMesh(litWindows, new THREE.MeshBasicMaterial({ map: windowTexture(true), toneMapped: false }), { target: false });
    addMesh(darkWindows, new THREE.MeshBasicMaterial({ map: windowTexture(false), toneMapped: false }), { target: false });

    // Bedeckter Nachthimmel über dem Innenhof
    const skyTex = canvasTex(1024, 1024, (g, w, h) => {
      const base = g.createRadialGradient(w * .5, h * .5, 20, w * .5, h * .5, w * .6);
      base.addColorStop(0, '#1c2737'); base.addColorStop(.45, '#121b27'); base.addColorStop(1, '#06090e');
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      const cloud = random(31);
      for (let i = 0; i < 150; i++) {
        const x = cloud() * w;
        const y = cloud() * h;
        const r = 30 + cloud() * 130;
        const puff = g.createRadialGradient(x, y, 0, x, y, r);
        puff.addColorStop(0, `rgba(150,170,200,${.03 + cloud() * .04})`); puff.addColorStop(1, 'rgba(150,170,200,0)');
        g.fillStyle = puff;
        g.beginPath(); g.ellipse(x, y, r, r * (.35 + cloud() * .4), cloud() * 3, 0, Math.PI * 2); g.fill();
      }
      const moon = g.createRadialGradient(w * .57, h * .43, 0, w * .57, h * .43, 110);
      moon.addColorStop(0, 'rgba(225,232,255,.55)'); moon.addColorStop(.12, 'rgba(200,215,245,.22)'); moon.addColorStop(1, 'rgba(200,215,245,0)');
      g.fillStyle = moon; g.fillRect(0, 0, w, h);
    });
    const sky = new THREE.Mesh(new THREE.PlaneGeometry(240, 240),
      new THREE.MeshBasicMaterial({ map: skyTex, fog: false, toneMapped: false, depthWrite: false }));
    sky.rotation.x = Math.PI / 2;
    sky.position.set(0, 48, (Z_FRONT + Z_COURT) / 2);
    sky.renderOrder = -1;
    scene.add(sky);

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
    const tallWindow = (x, z, ry) => plane(tallWindows, 1.5, 3.75, x, 2.75, z, ry);
    for (let k = 0; k < perSide - 1; k++) {
      const z = zStart - (k + .5) * SPACING;
      tallWindow(-X_OUT + .03, z, Math.PI / 2);
      tallWindow(X_OUT - .03, z, -Math.PI / 2);
    }
    tallWindow(-X_OUT + .03, (Z_COURT + Z_END) / 2, Math.PI / 2);
    tallWindow(X_OUT - .03, (Z_COURT + Z_END) / 2, -Math.PI / 2);
    tallWindow(-10.5, Z_END + .03, 0);
    tallWindow(10.5, Z_END + .03, 0);
    tallWindow(-FOYER_X + .03, Z_FRONT + 5.4, Math.PI / 2);
    tallWindow(FOYER_X - .03, Z_FRONT + 5.4, -Math.PI / 2);
    addMesh(tallWindows, new THREE.MeshBasicMaterial({ map: tallWindowTex, alphaTest: .5, toneMapped: false }), { target: false });

    /* ---------- Lichtbänder und Leisten ---------- */
    for (const x of [-4.2, 4.2]) box(strips, .065, .025, documentWallZ - 1.75 - (Z_FRONT + .5), x, H - .18, (documentWallZ - 1.75 + Z_FRONT + .5) / 2);
    for (const side of [-1, 1]) box(strips, .065, .025, Z_FRONT - Z_COURT - 2, side * (X_OUT + X_COL) / 2, H - .18, (Z_FRONT + Z_COURT) / 2);
    for (const side of [-1, 1]) {
      for (const height of [.21, H - .35]) {
        box(strips, .035, .035, documentWallZ - Z_FRONT - .25, side * (FOYER_X - .025), height, (documentWallZ + Z_FRONT) / 2);
        box(strips, .035, .035, Z_FRONT - Z_END - .25, side * (X_OUT - .025), height, wingMid);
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
    chandelier(-7, Z_END + 4);
    chandelier(7, Z_END + 4);
    addMesh(bulbs, new THREE.MeshBasicMaterial({ color: 0xffe6b8, toneMapped: false }), { target: false });

    /* ---------- Kamin und Titel im Salon ---------- */
    const breastZ = Z_END + .5;
    box(shell, 4.4, H, .5, 0, H / 2, Z_END + .25);
    for (const side of [-1, 1]) box(shell, .55, 1.45, .65, side * 1.55, .725, breastZ + .32);
    box(shell, 4, .16, .82, 0, 1.53, breastZ + .36);
    box(shell, 3.8, .06, 1.2, 0, .03, breastZ + .6);
    for (const y of [1.44, 1.62]) rod(brass, v3(-2, y, breastZ + .78), v3(2, y, breastZ + .78), .03);
    for (const side of [-1, 1]) rod(brass, v3(side * 1.28, .06, breastZ + .66), v3(side * 1.28, 1.44, breastZ + .66), .03);
    block(-2.1, Z_END + 1.1, 2.1, Z_END + 1.1, .45);
    const fireMaterial = new THREE.MeshBasicMaterial({
      map: canvasTex(256, 128, (g, w, h) => {
        g.fillStyle = '#0d0403'; g.fillRect(0, 0, w, h);
        const ember = g.createRadialGradient(w / 2, h, 4, w / 2, h, w * .55);
        ember.addColorStop(0, 'rgba(255,150,60,.95)'); ember.addColorStop(.4, 'rgba(200,70,20,.55)'); ember.addColorStop(1, 'rgba(120,30,10,0)');
        g.fillStyle = ember; g.fillRect(0, 0, w, h);
        const flame = random(51);
        for (let i = 0; i < 9; i++) {
          const x = w * (.22 + flame() * .56);
          const top = h * (.25 + flame() * .35);
          g.fillStyle = `rgba(255,${170 + Math.floor(flame() * 60)},90,.55)`;
          g.beginPath(); g.moveTo(x - 14, h - 22);
          g.quadraticCurveTo(x - 10, top + 30, x + (flame() - .5) * 16, top);
          g.quadraticCurveTo(x + 10, top + 30, x + 14, h - 22); g.fill();
        }
        g.fillStyle = '#1a0a05';
        g.fillRect(w * .2, h - 24, w * .6, 10); g.fillRect(w * .28, h - 16, w * .48, 9);
      }),
      toneMapped: false,
    });
    const fire = new THREE.Mesh(new THREE.PlaneGeometry(2.55, 1.25), fireMaterial);
    fire.position.set(0, .68, breastZ + .02);
    scene.add(fire);

    /* ---------- Titel über dem Kamin ---------- */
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
    const titleSign = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 2.85), new THREE.MeshBasicMaterial({ map: titleTex }));
    titleSign.position.set(0, 3.95, breastZ + .02); scene.add(titleSign);

    /* ---------- Innenhof: Bäume, Hecke und Gebüsch ----------
       Nachgebaut nach den Fotos: hohe, kahle Bäume mit schlanken Stämmen,
       eine Buchenhecke mit trockenem Laub und dichte Büsche. Alles bleibt dunkel,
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
    function treeGeometry(seed, height, radius, stems, bounds) {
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
          grow(parts, rnd, pos, d, (height - fork) * (.24 + rnd() * .06), rad * .8, 5, bounds);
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
    const inCourt = (x, z) => x > COURT.x0 && x < COURT.x1 && z > COURT.z0 && z < COURT.z1;
    // [x, z, Höhe, Stammradius, Stämme]
    const TREES = [
      [-1.1, 3.4, 15, .25, 1],
      [2.3, -12.6, 14, .23, 1],
      [-5.6, 6.2, 12.5, .26, 2],
      [-6, -4, 13.5, .21, 1],
      [-4, -15.8, 14.5, .24, 1],
      [5.3, 2.6, 13, .21, 1],
      [6, -9.2, 12.5, .25, 3],
      [6.2, -18.2, 13.5, .22, 1],
    ].filter(([x, z]) => inCourt(x, z));
    TREES.forEach(([x, z, height, radius, stems], i) => {
      const bounds = { x0: COURT.x0 - x, x1: COURT.x1 - x, z0: COURT.z0 - z, z1: COURT.z1 - z };
      const tree = addPlant(treeGeometry(101 + i * 17, height, radius, stems, bounds), x, z);
      const crown = new THREE.Box3().setFromBufferAttribute(tree.geometry.attributes.position);
      const top = crown.max.y;
      // Krone als Ellipsoid, damit auch ein Schuss in die Silhouette am Himmel den Baum zeigt.
      hitProxy('sphere', tree, place(x + (crown.min.x + crown.max.x) / 2, top * .64, z + (crown.min.z + crown.max.z) / 2,
        (crown.max.x - crown.min.x) * .36, top * .3, (crown.max.z - crown.min.z) * .36));
      block(x, z, x, z, radius + (stems > 1 ? .32 : .12));
    });
    HEDGES.forEach((line, i) => {
      const hedge = addPlant(hedgeGeometry(301 + i * 13, line, TREES), 0, 0);
      const [ax, az, bx, bz] = line;
      hitProxy('box', hedge, place((ax + bx) / 2, .66, (az + bz) / 2, Math.hypot(bx - ax, bz - az) + .3, 1.32, .42, Math.atan2(-(bz - az), bx - ax)));
      block(ax, az, bx, bz, .34);
    });
    // [x, z, Radius]
    [[-7.2, -10.6, 1.25], [7.2, 6.6, 1.05], [-2.4, -19.6, 1.15], [3.4, -2, .95]]
      .filter(([x, z]) => inCourt(x, z))
      .forEach(([x, z, radius], i) => {
        const bush = addPlant(bushGeometry(501 + i * 11, radius), x, z);
        const size = new THREE.Box3().setFromBufferAttribute(bush.geometry.attributes.position);
        hitProxy('sphere', bush, place(x, (size.min.y + size.max.y) / 2, z,
          (size.max.x - size.min.x) * .42, (size.max.y - size.min.y) * .48, (size.max.z - size.min.z) * .42));
        block(x, z, x, z, radius * .85);
      });

    addMesh(shell, shellMaterial);
    addMesh(brass, brassMat, { target: false });
    addMesh(strips, stripMat, { target: false });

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

    const exhibits = [];  // Projekte und Dokumente in derselben Villa
    const pedestalGeometry = new THREE.CylinderGeometry(0.28, 0.32, 1.1, 32);

    EXHIBITS.forEach((ex, i) => {
      const side = i % 2 === 0 ? -1 : 1;         // -1 linker Flügel, +1 rechter Flügel
      const z = zStart - Math.floor(i / 2) * SPACING;
      const x = side * (X_OUT - 0.06);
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

      group.updateMatrixWorld(true);
      const pedWorld = new THREE.Vector3(3.4, 0, 1.2).applyMatrix4(group.matrixWorld);
      block(pedWorld.x, pedWorld.z, pedWorld.x, pedWorld.z, 0.55);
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
      // Schmale Hochformate brauchen mehr Abstand: dann durchs Portal aus dem Innenhof.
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
      nx = Math.max(-X_OUT + m, Math.min(X_OUT - m, nx));
      nz = Math.max(Z_END + m, Math.min(documentWallZ - m, nz));
      // Mehrere Durchläufe, damit Ecken aus Wand und Säule sauber auflösen.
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

      if (!reduceMotion.matches) fireMaterial.color.setScalar(.84 + Math.sin(t * 7.3) * .09 + Math.sin(t * 17.9) * .05);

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

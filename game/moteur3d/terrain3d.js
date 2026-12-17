/* ============================================================
   PixelGod — Terrain 3D
   Transforme la grille de tiles en terrain basse-polygone :
     - altitude réelle issue de la carte (relief vallonné,
       montagnes qui dominent, fosses océaniques) ;
     - couleurs par biome avec variations de teinte (comme en 2D) ;
     - découpage en tronçons (chunks) pour le frustum culling :
       seuls les tronçons visibles sont dessinés ;
     - remises à jour partielles : seules les tuiles "sales" de la
       simulation repeignent leurs sommets (budgétisé par frame) ;
     - eau : plan animé par shader (vagues sinusoïdales, reflet
       de teinte selon l'angle de vue, transparence).
   ============================================================ */
window.PG = window.PG || {};

PG.Terrain3D = {
  chunks: [],            /* maillages du sol (un par tronçon) */
  eau: null,             /* plan d'eau animé */
  pas: 1,                /* échantillonnage : 1 sommet tous les `pas` tiles */
  tailleChunk: 64,       /* tiles par tronçon (côté) */
  _mat: null,

  /* ---------- Hauteur du monde en unités 3D (1 tile = 1 unité) ---------- */
  hauteurCarte: null, l: 0, h: 0, niveauMer: 0.42,

  /* Hauteur interpolée bilinéairement — lissée pour un relief doux.
     Fonction pure : utilisée aussi par la caméra et les unités. */
  hauteur(x, y) {
    if (!this.hauteurCarte) return 0;
    const H = this.hauteurCarte, l = this.l;
    const xi = Math.floor(x), yi = Math.floor(y);
    const x0 = PG.clamp(xi, 0, l - 1), y0 = PG.clamp(yi, 0, this.h - 1);
    const x1 = PG.clamp(x0 + 1, 0, l - 1), y1 = PG.clamp(y0 + 1, 0, this.h - 1);
    const fx = x - x0, fy = y - y0;
    const h00 = H[y0 * l + x0], h10 = H[y0 * l + x1], h01 = H[y1 * l + x0], h11 = H[y1 * l + x1];
    return (h00 * (1 - fx) + h10 * fx) * (1 - fy) + (h01 * (1 - fx) + h11 * fx) * fy;
  },

  /* Construit le tableau des hauteurs (Float32) une fois pour toutes */
  calculerHauteurs(carte) {
    const l = carte.l, h = carte.h;
    this.l = l; this.h = h; this.niveauMer = carte.niveauMer ?? 0.42;
    this.carteRef = carte; /* référence pour couleurSommet (utilisable hors écran) */
    const H = new Float32Array(l * h);
    const AMPL = 26;                 /* amplitude du relief en unités */
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < l; x++) {
        const i = y * l + x;
        const alt = carte.altitude[i] / 255;
        const t = carte.terrain[i];
        let z = (alt - this.niveauMer) * AMPL;
        /* montagnes plus verticales, lave en creux, plages plates */
        if (t === PG.T.montagne) z += 2.2;
        if (t === PG.T.volcan) z += 3.5;
        if (t === PG.T.lave) z -= 0.8;
        if (alt > this.niveauMer && alt < this.niveauMer + 0.03) z *= 0.4; /* côte douce */
        H[i] = z;
      }
    }
    /* lissage : moyenne 3×3 (une seule passe) pour des pentes naturelles */
    const S = new Float32Array(l * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < l; x++) {
        let s = 0, n = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < l && ny < h) { s += H[ny * l + nx]; n++; }
        }
        S[y * l + x] = s / n;
      }
    }
    this.hauteurCarte = S;
  },

  /* ---------- Couleur d'un sommet (biome + variations + neige) ---------- */
  couleurSommet(x, y, sortie) {
    const carte = this.carteRef || (PG.monde && PG.monde.carte);
    const xi = PG.clamp(x | 0, 0, this.l - 1), yi = PG.clamp(y | 0, 0, this.h - 1);
    const i = yi * this.l + xi;
    const t = PG.TERRAINS[carte.terrain[i]];
    /* variation pseudo-aléatoire identique au rendu 2D */
    const v = ((xi * 73856093) ^ (yi * 19349663)) & 0xffff;
    const d = ((v & 31) - 16) * 0.012;
    const base = (v & 16) ? t.rgb1 : t.rgb2;
    let r = base[0] / 255 + d, g = base[1] / 255 + d, b = base[2] / 255 + d;
    /* neige sur les hauts sommets */
    const alt = carte.altitude[i] / 255;
    if (!t.eau && alt > 0.82) {
      const k = Math.min(1, (alt - 0.82) / 0.12);
      r += (0.92 - r) * k; g += (0.94 - g) * k; b += (0.97 - b) * k;
    }
    /* terre craquelée si le sol est mort */
    if (!t.eau && carte.fert && carte.fert[i] < 70 && t.fertile > 0.3) {
      r *= 0.78; g *= 0.7; b *= 0.55;
    }
    sortie[0] = PG.clamp(r, 0, 1); sortie[1] = PG.clamp(g, 0, 1); sortie[2] = PG.clamp(b, 0, 1);
  },

  /* ---------- Construction des tronçons ---------- */
  construire(scene, carte) {
    this.dispose();
    this.calculerHauteurs(carte);
    /* plafonne la densité du maillage : max ~512×512 sommets au total */
    this.pas = Math.max(1, Math.ceil(carte.l / 512));
    const T = this.tailleChunk;
    const cols = Math.ceil(carte.l / T), rows = Math.ceil(carte.h / T);
    this._mat = new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, roughness: 1, metalness: 0
    });
    const coul = [0, 0, 0];
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        const x0 = cx * T, y0 = cy * T;
        const nx = Math.min(T, carte.l - x0), ny = Math.min(T, carte.h - y0);
        const qx = Math.ceil(nx / this.pas), qy = Math.ceil(ny / this.pas);
        /* grille de (qx+1)×(qy+1) sommets, 2 triangles par carré */
        const nSommets = (qx + 1) * (qy + 1);
        const positions = new Float32Array(nSommets * 3);
        const couleurs = new Float32Array(nSommets * 3);
        const indices = [];
        let s = 0;
        for (let j = 0; j <= qy; j++) {
          for (let i2 = 0; i2 <= qx; i2++) {
            const wx = x0 + i2 * this.pas, wy = y0 + j * this.pas;
            positions[s * 3] = wx;
            positions[s * 3 + 1] = this.hauteur(wx, wy);
            positions[s * 3 + 2] = wy;
            this.couleurSommet(wx, wy, coul);
            couleurs[s * 3] = coul[0]; couleurs[s * 3 + 1] = coul[1]; couleurs[s * 3 + 2] = coul[2];
            s++;
          }
        }
        const stride = qx + 1;
        for (let j = 0; j < qy; j++) {
          for (let i2 = 0; i2 < qx; i2++) {
            const a = j * stride + i2, b = a + 1, c = a + stride, d2 = c + 1;
            indices.push(a, c, b, b, c, d2);
          }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(couleurs, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, this._mat);
        mesh.receiveShadow = true;
        mesh.castShadow = false;
        mesh.frustumCulled = true;      /* culling par tronçon */
        mesh.userData.origine = { x: x0, y: y0, qx, qy };
        scene.add(mesh);
        this.chunks.push(mesh);
      }
    }
    this.construireEau(scene, carte);
  },

  /* ---------- Eau : plan unique animé par shader ---------- */
  construireEau(scene, carte) {
    const geo = new THREE.PlaneGeometry(carte.l + 40, carte.h + 40, 64, 64);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: {
        temps: { value: 0 },
        vagues: { value: 1 },
        eauClaire: { value: new THREE.Color(0x49b3d8) },
        eauFoncee: { value: new THREE.Color(0x123c6e) },
        ciel: { value: new THREE.Color(0x9fd4f0) }
      },
      vertexShader: `
        uniform float temps; uniform float vagues;
        varying vec3 vPos; varying vec3 vNorm;
        void main() {
          vec3 p = position;
          float v = vagues * 0.22;
          p.y += sin(p.x * 0.35 + temps * 1.4) * v + cos(p.z * 0.28 + temps * 1.1) * v;
          vNorm = normalize(normalMatrix * vec3(
            cos(p.x * 0.35 + temps * 1.4) * 0.35, 1.0,
            -sin(p.z * 0.28 + temps * 1.1) * 0.35));
          vPos = (modelMatrix * vec4(p, 1.0)).xyz;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 eauClaire; uniform vec3 eauFoncee; uniform vec3 ciel;
        varying vec3 vPos; varying vec3 vNorm;
        void main() {
          /* teinte par profondeur : plus la tuile est basse, plus c'est foncé */
          vec3 vue = normalize(cameraPosition - vPos);
          float fresnel = pow(1.0 - max(dot(vue, vNorm), 0.0), 2.2);
          float scintille = max(dot(reflect(-vue, vNorm), normalize(vec3(0.4, 0.8, 0.3))), 0.0);
          vec3 col = mix(eauFoncee, eauClaire, clamp(fresnel * 1.6, 0.0, 1.0));
          col = mix(col, ciel, fresnel * 0.45);
          col += vec3(1.0) * pow(scintille, 24.0) * 0.55;
          gl_FragColor = vec4(col, 0.86);
        }`
    });
    const eau = new THREE.Mesh(geo, mat);
    eau.position.set(carte.l / 2, 0.35, carte.h / 2);
    eau.renderOrder = 1;
    scene.add(eau);
    this.eau = eau;
  },

  majEau(t, vagues) {
    if (!this.eau) return;
    this.eau.material.uniforms.temps.value = t;
    this.eau.material.uniforms.vagues.value = (vagues ?? 1) * 0.9 + 0.35;
  },

  /* ---------- Tuiles sales → sommets repeints (budgétisé) ---------- */
  majVentes(carte) {
    if (!carte.sales.size) return;
    const coul = [0, 0, 0];
    let budget = 3000; /* sommets repeints max par frame */
    for (const i of carte.sales) {
      const tx = i % carte.l, ty = (i / carte.l) | 0;
      for (const chunk of this.chunks) {
        const o = chunk.userData.origine;
        if (tx < o.x - 1 || ty < o.y - 1 || tx >= o.x + o.qx * this.pas + 1 || ty >= o.y + o.qy * this.pas + 1) continue;
        const pos = chunk.geometry.attributes.position;
        const col = chunk.geometry.attributes.color;
        const x0 = o.x, y0 = o.y;
        /* repeint les sommets proches de la tuile (rayon 1) */
        const i0 = Math.max(0, Math.floor((tx - 1 - x0) / this.pas));
        const i1 = Math.min(o.qx, Math.ceil((tx + 1 - x0) / this.pas));
        const j0 = Math.max(0, Math.floor((ty - 1 - y0) / this.pas));
        const j1 = Math.min(o.qy, Math.ceil((ty + 1 - y0) / this.pas));
        for (let j = j0; j <= j1 && budget > 0; j++) {
          for (let i2 = i0; i2 <= i1 && budget > 0; i2++) {
            const s = j * (o.qx + 1) + i2;
            const wx = x0 + i2 * this.pas, wy = y0 + j * this.pas;
            pos.setY(s, this.hauteur(wx, wy));
            this.couleurSommet(wx, wy, coul);
            col.setXYZ(s, coul[0], coul[1], coul[2]);
            budget--;
          }
        }
        pos.needsUpdate = true; col.needsUpdate = true;
        chunk.geometry.computeVertexNormals();
      }
      carte.sales.delete(i);
      if (budget <= 0) break;
    }
  },

  dispose() {
    for (const c of this.chunks) {
      c.geometry.dispose();
      if (c.parent) c.parent.remove(c);
    }
    this.chunks = [];
    if (this.eau) {
      this.eau.geometry.dispose(); this.eau.material.dispose();
      if (this.eau.parent) this.eau.parent.remove(this.eau);
      this.eau = null;
    }
  }
};

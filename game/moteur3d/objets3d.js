/* ============================================================
   PixelGod — Objets 3D instanciés : arbres, rochers, bâtiments.
   Chaque type est UN InstancedMesh (1 draw call) rempli depuis le
   monde : pool à capacité fixe, remplicage complet à intervalle
   régulier (les arbres changent rarement). Les bâtiments en
   construction montent progressivement (échelle verticale).
   ============================================================ */
window.PG = window.PG || {};

/* Fusionne des géométries simples en une seule (avec couleurs par
   sommet) : nécessaire pour dessiner un objet multi-parties en un
   seul InstancedMesh. */
PG.fusionnerGeos = function (parties) {
  let total = 0;
  const pretes = parties.map(p => {
    const g = p.geo.toNonIndexed ? p.geo.toNonIndexed() : p.geo;
    if (p.matrice) g.applyMatrix4(p.matrice);
    const n = g.attributes.position.count;
    total += n;
    return { g, n, c: p.couleur };
  });
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  const c3 = new THREE.Color();
  for (const p of pretes) {
    pos.set(p.g.attributes.position.array, o * 3);
    c3.set(p.c);
    for (let i = 0; i < p.n; i++) { col[(o + i) * 3] = c3.r; col[(o + i) * 3 + 1] = c3.g; col[(o + i) * 3 + 2] = c3.b; }
    o += p.n;
    p.g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return geo;
};

const M4 = () => new THREE.Matrix4();

PG.Objets3D = {
  scene: null,
  pools: new Map(),      /* type → InstancedMesh */
  arbres: [],            /* {x, z, echelle, rot, type} */
  rochers: [],
  batiments: [],         /* {x, z, type, echelle, avancement, rot} */
  _dernierSyncArbres: -9,
  _mat: null,

  init(scene) {
    this.scene = scene;
    this._mat = new THREE.MeshStandardMaterial({
      vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0
    });
    this._construireGeos();
    this._densifier();
    this._dernierSyncArbres = -9;
  },

  /* ---------- Géométries des types ---------- */
  _geos: {},
  _construireGeos() {
    const F = PG.fusionnerGeos;
    const tronc = (h, r) => new THREE.CylinderGeometry(r * 0.7, r, h, 5);
    const feuille = (r) => new THREE.IcosahedronGeometry(r, 0);

    /* Arbres : feuillu, résineux, palmier, mort */
    this._geos.arbre = F([
      { geo: tronc(1.1, 0.14), matrice: M4().makeTranslation(0, 0.55, 0), couleur: 0x6b4a2b },
      { geo: feuille(0.75), matrice: M4().makeTranslation(0, 1.7, 0), couleur: 0x3f8f36 },
      { geo: feuille(0.5), matrice: M4().makeTranslation(0.25, 2.15, 0.1), couleur: 0x4da33f }
    ]);
    this._geos.sapin = F([
      { geo: tronc(0.8, 0.13), matrice: M4().makeTranslation(0, 0.4, 0), couleur: 0x5d4025 },
      { geo: new THREE.ConeGeometry(0.75, 1.1, 6), matrice: M4().makeTranslation(0, 1.2, 0), couleur: 0x2e6b34 },
      { geo: new THREE.ConeGeometry(0.55, 0.9, 6), matrice: M4().makeTranslation(0, 1.9, 0), couleur: 0x387a3c }
    ]);
    this._geos.palmier = F([
      { geo: new THREE.CylinderGeometry(0.09, 0.16, 2.2, 5), matrice: M4().makeRotationZ(0.12).setPosition(0.12, 1.1, 0), couleur: 0x8a6a3a },
      { geo: new THREE.BoxGeometry(1.4, 0.06, 0.28), matrice: M4().makeTranslation(0.35, 2.25, 0), couleur: 0x4da33f },
      { geo: new THREE.BoxGeometry(0.28, 0.06, 1.4), matrice: M4().makeTranslation(0.35, 2.25, 0), couleur: 0x3f8f36 }
    ]);
    this._geos.arbre_mort = F([
      { geo: tronc(1.5, 0.13), matrice: M4().makeTranslation(0, 0.75, 0), couleur: 0x7a6a55 },
      { geo: tronc(0.6, 0.07), matrice: M4().makeRotationZ(0.7).setPosition(0.35, 1.35, 0), couleur: 0x6f6050 }
    ]);
    this._geos.rocher = F([
      { geo: new THREE.DodecahedronGeometry(0.55, 0), matrice: M4().makeScale(1.2, 0.8, 1).setPosition(0, 0.3, 0), couleur: 0x8d8d8d }
    ]);

    /* Bâtiments : feu de camp → tente → cabane → maison bois → ferme
       → maison pierre → tour → mur → château */
    this._geos.feu_camp = F([
      { geo: new THREE.ConeGeometry(0.42, 0.3, 6), matrice: M4().makeTranslation(0, 0.12, 0), couleur: 0x5d4025 },
      { geo: new THREE.ConeGeometry(0.16, 0.4, 5), matrice: M4().makeTranslation(0, 0.35, 0), couleur: 0xff8a30 }
    ]);
    this._geos.tente = F([
      { geo: new THREE.ConeGeometry(0.7, 1.0, 4), matrice: M4().makeRotationY(Math.PI / 4).setPosition(0, 0.5, 0), couleur: 0xb08d5a }
    ]);
    this._geos.cabane = F([
      { geo: new THREE.BoxGeometry(1.1, 0.75, 1.0), matrice: M4().makeTranslation(0, 0.38, 0), couleur: 0x9a7648 },
      { geo: new THREE.ConeGeometry(0.9, 0.55, 4), matrice: M4().makeRotationY(Math.PI / 4).setPosition(0, 1.0, 0), couleur: 0x6b4a2b }
    ]);
    this._geos.maison_bois = F([
      { geo: new THREE.BoxGeometry(1.4, 0.95, 1.2), matrice: M4().makeTranslation(0, 0.48, 0), couleur: 0xb08d5a },
      { geo: new THREE.ConeGeometry(1.15, 0.7, 4), matrice: M4().makeRotationY(Math.PI / 4).setPosition(0, 1.3, 0), couleur: 0x8a4a34 }
    ]);
    this._geos.ferme = F([
      { geo: new THREE.BoxGeometry(2.2, 0.06, 1.8), matrice: M4().makeTranslation(0, 0.04, 0), couleur: 0xc8a850 },
      { geo: new THREE.BoxGeometry(0.9, 0.6, 0.8), matrice: M4().makeTranslation(-0.6, 0.32, -0.45), couleur: 0x9a7648 },
      { geo: new THREE.ConeGeometry(0.72, 0.5, 4), matrice: M4().makeRotationY(Math.PI / 4).setPosition(-0.6, 0.87, -0.45), couleur: 0x8a4a34 }
    ]);
    this._geos.maison_pierre = F([
      { geo: new THREE.BoxGeometry(1.5, 1.1, 1.3), matrice: M4().makeTranslation(0, 0.55, 0), couleur: 0xa8a49c },
      { geo: new THREE.ConeGeometry(1.2, 0.7, 4), matrice: M4().makeRotationY(Math.PI / 4).setPosition(0, 1.45, 0), couleur: 0x6e5a4a }
    ]);
    this._geos.tour = F([
      { geo: new THREE.CylinderGeometry(0.45, 0.55, 2.6, 6), matrice: M4().makeTranslation(0, 1.3, 0), couleur: 0x9d998f },
      { geo: new THREE.ConeGeometry(0.65, 0.9, 6), matrice: M4().makeTranslation(0, 3.0, 0), couleur: 0x7a3a34 }
    ]);
    this._geos.mur = F([
      { geo: new THREE.BoxGeometry(1.0, 0.9, 0.35), matrice: M4().makeTranslation(0, 0.45, 0), couleur: 0xa09c94 }
    ]);
    this._geos.chateau = F([
      { geo: new THREE.BoxGeometry(2.6, 1.8, 2.2), matrice: M4().makeTranslation(0, 0.9, 0), couleur: 0x9d998f },
      { geo: new THREE.CylinderGeometry(0.35, 0.4, 2.8, 6), matrice: M4().makeTranslation(-1.1, 1.4, -0.85), couleur: 0x8d897f },
      { geo: new THREE.CylinderGeometry(0.35, 0.4, 2.8, 6), matrice: M4().makeTranslation(1.1, 1.4, -0.85), couleur: 0x8d897f },
      { geo: new THREE.ConeGeometry(0.5, 0.9, 6), matrice: M4().makeTranslation(-1.1, 3.2, -0.85), couleur: 0x6a3a8a },
      { geo: new THREE.ConeGeometry(0.5, 0.9, 6), matrice: M4().makeTranslation(1.1, 3.2, -0.85), couleur: 0x6a3a8a },
      { geo: new THREE.ConeGeometry(0.9, 1.2, 4), matrice: M4().makeRotationY(Math.PI / 4).setPosition(0, 2.4, 0), couleur: 0x6a3a8a }
    ]);
  },

  /* ---------- Types de bâtiment : capacité en habitants ---------- */
  CAPACITE: { feu_camp: 2, tente: 3, cabane: 4, maison_bois: 6, ferme: 0, maison_pierre: 8, tour: 0, mur: 0, chateau: 12 },

  /* ---------- Peuplement végétal (déterministe, par tuile) ---------- */
  _densifier() {
    const carte = PG.monde.carte;
    const l = carte.l, h = carte.h;
    /* pas d'échantillonnage : plafonne le nombre total d'arbres */
    const stride = Math.max(1, Math.ceil(l / 300));
    this.arbres = []; this.rochers = [];
    for (let y = 0; y < h; y += stride) {
      for (let x = 0; x < l; x += stride) {
        const i = y * l + x;
        const t = carte.terrain[i];
        const v = ((x * 73856093) ^ (y * 19349663)) & 0xffff;
        const r = (v & 255) / 255;
        const jx = ((v >> 4) & 7) / 7 * stride - stride / 2;   /* petit décalage */
        const jz = ((v >> 8) & 7) / 7 * stride - stride / 2;
        let type = null, proba = 0;
        if (t === PG.T.foret) { type = r < 0.6 ? 'sapin' : 'arbre'; proba = 0.85; }
        else if (t === PG.T.bouleau) { type = 'arbre'; proba = 0.7; }
        else if (t === PG.T.jungle) { type = r < 0.5 ? 'palmier' : 'arbre'; proba = 0.95; }
        else if (t === PG.T.savane) { type = 'arbre'; proba = 0.12; }
        else if (t === PG.T.plaine) { type = 'arbre'; proba = 0.07; }
        else if (t === PG.T.marais) { type = 'arbre_mort'; proba = 0.3; }
        else if (t === PG.T.toundra) { type = 'sapin'; proba = 0.18; }
        else if (t === PG.T.montagne || t === PG.T.colline) { type = 'rocher'; proba = 0.35; }
        else if (t === PG.T.desert) { type = 'rocher'; proba = 0.06; }
        if (!type || !PG.rng.chance(proba)) continue;
        const wx = x + 0.5 + jx, wz = y + 0.5 + jz;
        const echelle = 0.75 + ((v >> 12) & 15) / 15 * 0.7;
        const objet = { x: wx, z: wz, echelle, rot: (v & 63) / 63 * Math.PI * 2, type };
        if (type === 'rocher') this.rochers.push(objet); else this.arbres.push(objet);
      }
    }
  },

  /* ---------- Pools d'instances ---------- */
  _pool(type, capacite) {
    if (this.pools.has(type)) return this.pools.get(type);
    const geo = this._geos[type];
    if (!geo) return null;
    const mesh = new THREE.InstancedMesh(geo, this._mat.clone(), capacite);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.frustumCulled = true;
    this.scene.add(mesh);
    const pool = { mesh, capacite, liste: [] };
    this.pools.set(type, pool);
    return pool;
  },

  _remplir(type, liste, echelleY = 1) {
    const pool = this.pools.get(type);
    if (!pool) return;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const axe = new THREE.Vector3(0, 1, 0);
    const n = Math.min(liste.length, pool.capacite);
    for (let i = 0; i < n; i++) {
      const o = liste[i];
      q.setFromAxisAngle(axe, o.rot || 0);
      const sy = (o.echelle || 1) * (o.avancement !== undefined ? Math.max(0.12, o.avancement) : 1) * echelleY;
      m.compose(
        new THREE.Vector3(o.x, PG.Terrain3D.hauteur(o.x, o.z), o.z),
        q,
        new THREE.Vector3(o.echelle || 1, sy, o.echelle || 1)
      );
      pool.mesh.setMatrixAt(i, m);
    }
    pool.mesh.count = n;
    pool.mesh.instanceMatrix.needsUpdate = true;
  },

  /* ---------- Synchronisation (throttlée) ---------- */
  sync(t) {
    const carte = PG.monde.carte;
    /* villages → bâtiments (avec avancement de chantier) */
    const bats = [];
    for (const v of PG.monde.villages) {
      for (const b of v.batiments) {
        bats.push({
          x: b.x + 0.5, z: b.y + 0.5, type: b.type,
          echelle: 1, rot: ((b.x * 31 + b.y * 17) & 7) / 7 * Math.PI / 2,
          avancement: b.avancement === undefined ? 1 : b.avancement
        });
      }
      /* un feu de camp central si le village n'en a plus */
      if (!v.batiments.some(b => b.type === 'feu_camp'))
        bats.push({ x: v.x + 0.5, z: v.y + 0.5, type: 'feu_camp', echelle: 1, rot: 0, avancement: 1 });
    }
    /* reconstruit les pools seulement si quelque chose a changé */
    const cle = bats.length + '|' + PG.monde.tick;
    if (cle !== this._cleBat) {
      this._cleBat = cle;
      const parType = {};
      for (const b of bats) (parType[b.type] = parType[b.type] || []).push(b);
      for (const type in parType) {
        const capacite = Math.max(64, parType[type].length * 2);
        if (!this.pools.has(type) || this.pools.get(type).capacite < parType[type].length)
          this._pool(type, capacite);
        this._remplir(type, parType[type]);
      }
      /* retire les pools de bâtiments vides (jamais les arbres) */
      for (const [type, pool] of this.pools) {
        if (PG.Objets3D.CAPACITE[type] !== undefined && !parType[type] && pool.mesh.count !== 0) {
          pool.mesh.count = 0; pool.mesh.instanceMatrix.needsUpdate = true;
        }
      }
    }
    /* arbres et rochers : re-densifiés toutes les 2 s (biomes qui bougent) */
    if (t - this._dernierSyncArbres > 2) {
      this._dernierSyncArbres = t;
      this._densifier();
      const capaciteArbres = 45000;
      if (!this.pools.has('arbre') || this.pools.get('arbre').capacite < capaciteArbres) {
        for (const type of ['arbre', 'sapin', 'palmier', 'arbre_mort', 'rocher']) this._pool(type, capaciteArbres);
      }
      /* répartit chaque liste d'arbres dans son pool ; si un type
         déborde, le surplus est dessiné avec la géo d'arbre de base */
      const parType = { arbre: [], sapin: [], palmier: [], arbre_mort: [], rocher: [] };
      for (const a of this.arbres) parType[a.type === 'rocher' ? 'rocher' : a.type].push(a);
      for (const a of this.rochers) parType.rocher.push(a);
      for (const type in parType) this._remplir(type, parType[type]);
    }
  }
};

/* ============================================================
   PixelGod — Unités 3D instanciées
   Chaque gabarit d'espèce (humanoïde, quadrupède, dragon…) est un
   InstancedMesh unique : des milliers de créatures en quelques
   draw calls. Par instance :
     - position sur le relief (hauteur du terrain) ;
     - orientation vers sa direction de déplacement ;
     - animation de marche (balancement vertical + tangage) ;
     - couleur de l'espèce (vêtement = couleur du royaume impossible
       en instance → la teinte du corps domine, héros doré) ;
     - vol au-dessus du sol pour les oiseaux et dragons, nage sous
       la surface pour les poissons.
   ============================================================ */
window.PG = window.PG || {};

PG.Unites3D = {
  scene: null,
  pools: new Map(),        /* gabarit → InstancedMesh */
  _mat: null,
  _frame: 0,

  init(scene) {
    this.scene = scene;
    this._mat = new THREE.MeshStandardMaterial({
      flatShading: true, roughness: 0.85, metalness: 0.05
    });
    this._geos = {};
    this._construireGeos();
  },

  _construireGeos() {
    const F = PG.fusionnerGeos;
    const M = () => new THREE.Matrix4();
    const peau = 0xffffff; /* couleur imposée par instance */

    /* Humanoïde : jambes, torse, tête, bras (style low-poly net) */
    this._geos.humanoide = F([
      { geo: new THREE.BoxGeometry(0.12, 0.3, 0.12), matrice: M().makeTranslation(-0.09, 0.15, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.12, 0.3, 0.12), matrice: M().makeTranslation(0.09, 0.15, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.26, 0.34, 0.16), matrice: M().makeTranslation(0, 0.47, 0), couleur: peau },
      { geo: new THREE.SphereGeometry(0.13, 8, 6), matrice: M().makeTranslation(0, 0.75, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.09, 0.3, 0.09), matrice: M().makeTranslation(-0.18, 0.5, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.09, 0.3, 0.09), matrice: M().makeTranslation(0.18, 0.5, 0), couleur: peau }
    ]);
    /* Quadrupède : corps horizontal, tête, 4 pattes */
    this._geos.quadrupede = F([
      { geo: new THREE.BoxGeometry(0.62, 0.26, 0.3), matrice: M().makeTranslation(0, 0.34, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.22, 0.2, 0.2), matrice: M().makeTranslation(0.38, 0.46, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.08, 0.22, 0.08), matrice: M().makeTranslation(-0.22, 0.11, 0.1), couleur: peau },
      { geo: new THREE.BoxGeometry(0.08, 0.22, 0.08), matrice: M().makeTranslation(-0.22, 0.11, -0.1), couleur: peau },
      { geo: new THREE.BoxGeometry(0.08, 0.22, 0.08), matrice: M().makeTranslation(0.2, 0.11, 0.1), couleur: peau },
      { geo: new THREE.BoxGeometry(0.08, 0.22, 0.08), matrice: M().makeTranslation(0.2, 0.11, -0.1), couleur: peau }
    ]);
    /* Oiseau : corps, ailes déployées, queue */
    this._geos.oiseau = F([
      { geo: new THREE.ConeGeometry(0.14, 0.5, 5), matrice: M().makeRotationX(Math.PI / 2).setPosition(0, 0.15, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.55, 0.03, 0.18), matrice: M().makeTranslation(0, 0.18, 0), couleur: peau },
      { geo: new THREE.ConeGeometry(0.09, 0.3, 4), matrice: M().makeRotationX(-Math.PI / 2).setPosition(-0.32, 0.15, 0), couleur: peau }
    ]);
    /* Poisson : fuseau + queue */
    this._geos.poisson = F([
      { geo: new THREE.ConeGeometry(0.18, 0.7, 6), matrice: M().makeRotationX(Math.PI / 2).setPosition(0, 0, 0), couleur: peau },
      { geo: new THREE.ConeGeometry(0.14, 0.3, 4), matrice: M().makeRotationX(-Math.PI / 2).setPosition(-0.42, 0, 0), couleur: peau }
    ]);
    /* Serpent : segments */
    const seg = [];
    for (let i = 0; i < 5; i++)
      seg.push({ geo: new THREE.SphereGeometry(0.09 - i * 0.012, 6, 5), matrice: M().makeTranslation(-i * 0.13, 0.06, Math.sin(i * 1.2) * 0.06), couleur: peau });
    this._geos.serpent = F(seg);
    /* Blob : sphère molle */
    this._geos.blob = F([
      { geo: new THREE.SphereGeometry(0.3, 8, 6), matrice: M().makeScale(1.2, 0.8, 1.2).setPosition(0, 0.22, 0), couleur: peau }
    ]);
    /* Golem : blocs massifs */
    this._geos.golem = F([
      { geo: new THREE.BoxGeometry(0.5, 0.55, 0.35), matrice: M().makeTranslation(0, 0.55, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.3, 0.28, 0.28), matrice: M().makeTranslation(0, 1.0, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.16, 0.55, 0.16), matrice: M().makeTranslation(-0.36, 0.5, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.16, 0.55, 0.16), matrice: M().makeTranslation(0.36, 0.5, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.18, 0.35, 0.18), matrice: M().makeTranslation(-0.14, 0.17, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.18, 0.35, 0.18), matrice: M().makeTranslation(0.14, 0.17, 0), couleur: peau }
    ]);
    /* Dragon : corps, cou, tête, ailes, queue */
    this._geos.dragon = F([
      { geo: new THREE.CapsuleGeometry ? new THREE.CapsuleGeometry(0.3, 1.2, 4, 8) : new THREE.CylinderGeometry(0.3, 0.3, 1.4, 8), matrice: M().makeRotationZ(Math.PI / 2).setPosition(0, 0.65, 0), couleur: peau },
      { geo: new THREE.CylinderGeometry(0.14, 0.22, 0.7, 6), matrice: M().makeRotationZ(-0.7).setPosition(0.85, 1.0, 0), couleur: peau },
      { geo: new THREE.ConeGeometry(0.18, 0.5, 6), matrice: M().makeRotationZ(-Math.PI / 2).setPosition(1.25, 1.2, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(1.3, 0.05, 0.5), matrice: M().makeRotationZ(0.25).setPosition(-0.1, 1.1, 0), couleur: peau },
      { geo: new THREE.ConeGeometry(0.16, 1.1, 5), matrice: M().makeRotationZ(Math.PI / 2 + 0.35).setPosition(-1.05, 0.75, 0), couleur: peau }
    ]);
    /* Insecte : petit corps segmenté + pattes */
    this._geos.insecte = F([
      { geo: new THREE.SphereGeometry(0.14, 6, 5), matrice: M().makeScale(1.6, 0.8, 1).setPosition(0, 0.1, 0), couleur: peau },
      { geo: new THREE.SphereGeometry(0.09, 6, 5), matrice: M().makeTranslation(0.2, 0.1, 0), couleur: peau },
      { geo: new THREE.BoxGeometry(0.3, 0.02, 0.2), matrice: M().makeTranslation(-0.05, 0.18, 0), couleur: peau }
    ]);
    /* Fantôme : cône flottant translucide (rendu avec opacité globale) */
    this._geos.fantome = F([
      { geo: new THREE.ConeGeometry(0.22, 0.7, 7), matrice: M().makeTranslation(0, 0.45, 0), couleur: peau },
      { geo: new THREE.SphereGeometry(0.13, 7, 6), matrice: M().makeTranslation(0, 0.82, 0), couleur: peau }
    ]);
    /* Crabe : corps plat, pinces, pattes */
    this._geos.crabe = F([
      { geo: new THREE.BoxGeometry(0.5, 0.18, 0.4), matrice: M().makeTranslation(0, 0.15, 0), couleur: peau },
      { geo: new THREE.SphereGeometry(0.1, 6, 5), matrice: M().makeTranslation(0.3, 0.2, 0.14), couleur: peau },
      { geo: new THREE.SphereGeometry(0.1, 6, 5), matrice: M().makeTranslation(0.3, 0.2, -0.14), couleur: peau },
      { geo: new THREE.BoxGeometry(0.06, 0.12, 0.06), matrice: M().makeTranslation(0, 0.06, 0.18), couleur: peau },
      { geo: new THREE.BoxGeometry(0.06, 0.12, 0.06), matrice: M().makeTranslation(0, 0.06, -0.18), couleur: peau }
    ]);
  },

  /* Les fantômes ont besoin de transparence : matériau dédié */
  _matPour(gabarit) {
    if (gabarit === 'fantome') {
      if (!this._matFantome) this._matFantome = new THREE.MeshStandardMaterial({
        flatShading: true, transparent: true, opacity: 0.55, roughness: 0.7
      });
      return this._matFantome;
    }
    return this._mat;
  },

  _pool(gabarit, capacite) {
    let pool = this.pools.get(gabarit);
    if (pool) return pool;
    const geo = this._geos[gabarit];
    if (!geo) return null;
    const mesh = new THREE.InstancedMesh(geo, this._matPour(gabarit), capacite);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = gabarit !== 'fantome';
    mesh.count = 0;
    mesh.frustumCulled = true;
    this.scene.add(mesh);
    pool = { mesh, capacite, couleur: new THREE.Color() };
    this.pools.set(gabarit, pool);
    return pool;
  },

  /* ---------- Synchronisation à chaque frame (ou une sur deux) ---------- */
  sync(t) {
    this._frame++;
    if (this._frame % 2 === 0 && PG.parametres.qualite === 'faible') return; /* 30 Hz en qualité faible */
    const monde = PG.monde;
    const listes = {};
    for (const c of monde.creatures) {
      const esp = PG.especeParId(c.esp);
      if (!esp) continue;
      const gab = esp.template || 'humanoide';
      (listes[gab] = listes[gab] || []).push(c);
    }
    for (const gab in listes) {
      const liste = listes[gab];
      let pool = this.pools.get(gab);
      if (!pool || pool.capacite < liste.length) {
        if (pool) { this.scene.remove(pool.mesh); pool.mesh.dispose(); this.pools.delete(gab); }
        pool = this._pool(gab, Math.max(256, liste.length * 2));
      }
      if (!pool) continue;
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const axe = new THREE.Vector3(0, 1, 0);
      const echelleV = new THREE.Vector3();
      const posV = new THREE.Vector3();
      const n = Math.min(liste.length, pool.capacite);
      for (let i = 0; i < n; i++) {
        const c = liste[i];
        const esp = PG.especeParId(c.esp);
        if (!esp) continue;
        const f = PG.facteurTaille(c) * 0.85;
        const aquatique = espAquatique(c);
        const volant = gab === 'oiseau' || gab === 'dragon';
        const hSol = PG.Terrain3D.hauteur(c.x, c.y);
        /* animation de marche : oscillation selon la vitesse */
        const mobilite = (c.etat === 'errance' || c.etat === 'combat' || c.etat === 'chasse' || c.etat === 'travail' || c.etat === 'retour' || c.etat === 'guerre') ? 1 : 0;
        const phase = t * (5 + c.vit * 2) + c.id * 1.7;
        const bob = Math.abs(Math.sin(phase)) * 0.06 * mobilite * f;
        let y = hSol + bob;
        if (aquatique) y = 0.1 + Math.sin(t * 1.5 + c.id) * 0.05;   /* nage sous la surface */
        else if (volant) y = hSol + 2.2 + Math.sin(t * 2 + c.id) * 0.35; /* vol */
        if (gab === 'fantome') y = hSol + 0.5 + Math.sin(t * 1.8 + c.id) * 0.15;
        /* orientation vers la direction de déplacement */
        const dir = Math.atan2(-(c.dirY || 0), (c.dirX || 1));
        q.setFromAxisAngle(axe, dir + Math.PI / 2);
        /* héros : pulsation dorée ; blessé : légèrement aplati */
        const puls = c.hero ? 1 + Math.sin(t * 6) * 0.06 : 1;
        echelleV.set(f * puls, f * puls * (c.pv < c.pvMax * 0.4 ? 0.85 : 1), f * puls);
        posV.set(c.x, y, c.y);
        m.compose(posV, q, echelleV);
        pool.mesh.setMatrixAt(i, m);
        /* couleur : corps de l'espèce, dorée si héros, verdâtre si malade */
        if (c.hero) pool.couleur.setHex(0xffc832);
        else if (c.malade) pool.couleur.set('#7aa850');
        else pool.couleur.set(esp.couleur || '#c8b49a');
        pool.mesh.setColorAt(i, pool.couleur);
      }
      pool.mesh.count = n;
      pool.mesh.instanceMatrix.needsUpdate = true;
      if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
    }
    /* gabarits sans créature ce frame : cachés */
    for (const [gab, pool] of this.pools) {
      if (!listes[gab] && pool.mesh.count !== 0) { pool.mesh.count = 0; pool.mesh.instanceMatrix.needsUpdate = true; }
    }
  }
};

/* Les poissons et le kraken vivent dans l'eau */
function espAquatique(c) {
  const esp = PG.especeParId(c.esp);
  if (!esp) return false;
  return esp.habitats && esp.habitats.length === 1 && esp.habitats[0] === 'ocean';
}

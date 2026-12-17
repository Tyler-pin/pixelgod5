/* ============================================================
   PixelGod — Vue 3D (Three.js, embarqué dans game/lib)
   Rendu net et performant :
     - antialias + devicePixelRatio (jusqu'à 2) : aucun flou ;
     - AUCUN flou de mouvement, AUCUNE profondeur de champ :
       pas de post-traitement du tout, l'image est brute et nette ;
     - ombres douces (PCFSoft) portées par un soleil directionnel
       qui suit la caméra (carte d'ombre resserrée = ombres nettes) ;
     - tout ce qui se répète (arbres, rochers, bâtiments, unités)
       est dessiné par InstancedMesh (1 draw call par type).
   La simulation reste inchangée : cette vue lit le monde 2D
   (grille de tiles) et l'habille en 3D.
   ============================================================ */
window.PG = window.PG || {};

PG.Vue3D = {
  actif: false,
  pret: false,
  canvas: null,
  renderer: null,
  scene: null,
  soleil: null,          /* lumière directionnelle avec ombres */
  hemisphere: null,
  ambient: null,
  raycaster: null,
  effets: [],            /* effets éphémères (explosions, éclairs) */
  dernierT: 0,
  _accSync: 0,           /* throttle des synchronisations d'objets */

  /* Surface de jeu active (canvas 2D ou 3D) — utilisée par les entrées */
  surface() { return this.actif ? this.canvas : document.getElementById('jeu'); },

  init() {
    if (this.pret) return;
    if (typeof THREE === 'undefined') { console.warn('Three.js absent : vue 3D indisponible'); return; }
    const carte = PG.monde && PG.monde.carte;
    if (!carte) return;

    /* --- Rendu WebGL : net, haute résolution, ombres douces --- */
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, PG.parametres.dprMax || 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = PG.parametres.ombres !== 'off';
    r.shadowMap.type = THREE.PCFSoftShadowMap;      /* ombres douces, pas de crénelage */
    r.outputEncoding = THREE.sRGBEncoding;           /* couleurs fidèles */
    r.toneMapping = THREE.NoToneMapping;             /* aucun flou d'exposition */
    r.domElement.id = 'jeu3d';
    r.domElement.style.cssText = 'position:fixed;inset:0;z-index:0;display:none';
    document.body.appendChild(r.domElement);
    this.renderer = r;
    this.canvas = r.domElement;

    /* --- Scène : ciel clair, brouillard volontairement absent ( netteté) --- */
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x9fd4f0);

    this.hemisphere = new THREE.HemisphereLight(0xbfd9ff, 0x6a5a40, 0.55);
    this.scene.add(this.hemisphere);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.25);
    this.scene.add(this.ambient);

    /* Soleil : direction unique, ombres sur une zone resserrée autour
       de la caméra pour rester nettes même en vue orbitale */
    const soleil = new THREE.DirectionalLight(0xfff2d8, 1.35);
    soleil.position.set(120, 220, 80);
    soleil.castShadow = PG.parametres.ombres !== 'off';
    const tailleOmbre = PG.parametres.ombres === 'haute' ? 2048 : 1024;
    soleil.shadow.mapSize.set(tailleOmbre, tailleOmbre);
    soleil.shadow.bias = -0.0006;
    soleil.shadow.normalBias = 0.6;
    const cam = soleil.shadow.camera;
    cam.left = -140; cam.right = 140; cam.top = 140; cam.bottom = -140;
    cam.near = 10; cam.far = 900;
    this.scene.add(soleil);
    this.scene.add(soleil.target);
    this.soleil = soleil;

    this.raycaster = new THREE.Raycaster();

    /* Modules 3D */
    PG.Terrain3D.construire(this.scene, carte);
    PG.Objets3D.init(this.scene);
    PG.Unites3D.init(this.scene);
    PG.Meteo3D.init(this.scene);
    if (!PG.camera3D) PG.camera3D = new PG.Camera3D();
    PG.camera3D.limiter(carte);

    window.addEventListener('resize', () => this.redimensionner());
    this.pret = true;
  },

  redimensionner() {
    if (!this.pret) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, PG.parametres.dprMax || 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  },

  /* Change d'application d'ombres en direct (paramètres) */
  appliquerQualite() {
    if (!this.pret) return;
    const ombres = PG.parametres.ombres !== 'off';
    this.renderer.shadowMap.enabled = ombres;
    this.soleil.castShadow = ombres;
    const t = PG.parametres.ombres === 'haute' ? 2048 : 1024;
    if (this.soleil.shadow.mapSize.x !== t) {
      this.soleil.shadow.mapSize.set(t, t);
      if (this.soleil.shadow.map) { this.soleil.shadow.map.dispose(); this.soleil.shadow.map = null; }
    }
    this.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
  },

  activer() {
    if (!this.pret) this.init();
    if (!this.pret) return false;
    this.actif = true;
    this.canvas.style.display = 'block';
    document.getElementById('jeu').style.display = 'none';
    /* place la caméra 3D sur le même point que la caméra 2D */
    if (PG.monde && PG.monde.carte) {
      PG.camera3D.limiter(PG.monde.carte);
      if (!this._dejaPlace) {
        PG.camera3D.cibler(PG.camera.x, PG.camera.y);
        this._dejaPlace = true;
      }
    }
    this.redimensionner();
    return true;
  },

  desactiver() {
    this.actif = false;
    if (this.canvas) this.canvas.style.display = 'none';
    document.getElementById('jeu').style.display = 'block';
    /* recadre la caméra 2D sur le point visé en 3D */
    if (PG.monde && PG.monde.carte && PG.camera3D) {
      PG.camera.x = PG.camera3D.tx; PG.camera.y = PG.camera3D.tz;
      PG.camera.clamp(PG.monde.carte);
    }
  },

  basculer() {
    if (this.actif) this.desactiver();
    else if (!this.activer()) { PG.notifier('Vue 3D indisponible sur ce navigateur.'); return; }
    if (PG.majBoutons) PG.majBoutons();
  },

  /* Reconstruit le terrain 3D après création / chargement /
     agrandissement d'un monde. */
  reconstruire() {
    if (!this.pret || !PG.monde || !PG.monde.carte) return;
    PG.Terrain3D.dispose();
    PG.Terrain3D.construire(this.scene, PG.monde.carte);
    PG.Objets3D._dernierSyncArbres = -9;
    PG.Objets3D._cleBat = null;
    for (const [type, pool] of PG.Objets3D.pools) {
      if (PG.Objets3D._geos[type]) { pool.mesh.count = 0; }
    }
    PG.camera3D.limiter(PG.monde.carte);
    this._dejaPlace = false;
  },

  /* Raycast écran → point du terrain (ou de l'eau) → tuile du monde */
  ecranVersTuile(sx, sy) {
    if (!this.pret) return null;
    const carte = PG.monde.carte;
    const n = {
      x: (sx / this.canvas.clientWidth) * 2 - 1,
      y: -(sy / this.canvas.clientHeight) * 2 + 1
    };
    this.raycaster.setFromCamera(n, PG.camera3D.camera);
    /* le plan de l'eau est un bon repli (clic en pleine mer) */
    const cibles = [...PG.Terrain3D.chunks, PG.Terrain3D.eau].filter(Boolean);
    const hits = this.raycaster.intersectObjects(cibles, false);
    if (!hits.length) return null;
    const p = hits[0].point;
    return {
      x: Math.floor(p.x),
      y: Math.floor(p.z),
      point: p,
      surEau: hits[0].object === PG.Terrain3D.eau
    };
  },

  /* petit effet visuel : sphère qui gonfle puis disparaît (explosion) */
  effetExplosion(x, y, rayon = 4, couleur = 0xffa030) {
    if (!this.pret) return;
    const geo = new THREE.SphereGeometry(1, 12, 10);
    const mat = new THREE.MeshBasicMaterial({ color: couleur, transparent: true, opacity: 0.9 });
    const mesh = new THREE.Mesh(geo, mat);
    const h = PG.Terrain3D.hauteur(x + 0.5, y + 0.5);
    mesh.position.set(x + 0.5, h + 1, y + 0.5);
    this.scene.add(mesh);
    this.effets.push({ mesh, vie: 0.6, rayon });
  },

  /* coup de tonnerre visuel : éclair vertical lumineux */
  effetEclair(x, y) {
    if (!this.pret) return;
    const h = PG.Terrain3D.hauteur(x + 0.5, y + 0.5);
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(x + 0.5, h + 90, y + 0.5),
      new THREE.Vector3(x + 0.3, h + 55, y + 0.2),
      new THREE.Vector3(x + 0.6, h + 25, y + 0.7),
      new THREE.Vector3(x + 0.5, h, y + 0.5)
    ]);
    const ligne = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xeef2ff }));
    this.scene.add(ligne);
    this.effets.push({ mesh: ligne, vie: 0.18, eclair: true });
    this._flash = 0.5;
  },

  /* ---------- Rendu d'une frame ---------- */
  rendre(dt = 0.016) {
    if (!this.pret || !this.actif || !PG.monde) return;
    const carte = PG.monde.carte;
    const t = performance.now() / 1000;

    PG.camera3D.miseAJour(dt, carte);
    PG.Terrain3D.majEau(t, PG.parametres.vagues);
    PG.Terrain3D.majVentes(carte);      /* tiles sales → couleurs/hauteurs */
    PG.Objets3D.sync(this._accSync);
    PG.Unites3D.sync(t);
    PG.Meteo3D.maj(dt, t);

    /* soleil : suit la cible de la caméra (ombres nettes), cycle jour/nuit */
    const c = PG.camera3D;
    let intensite = 1.35, teinteCiel = 0x9fd4f0;
    if (PG.parametres.jourNuit && PG.Physique) {
      const jour = PG.heureDuMonde(PG.monde);        /* 0..1, 0.5 = midi */
      const nuit = Math.max(0, Math.cos(jour * Math.PI * 2) * -1); /* 1 à minuit */
      const lum = PG.clamp(1 - nuit * 1.25, 0.22, 1);
      intensite = 1.35 * lum;
      teinteCiel = nuit > 0.55 ? 0x0a1226 : (nuit > 0.2 ? 0xd98a5a : 0x9fd4f0);
      this.ambient.intensity = 0.25 * lum + 0.08;
      /* l'ombre tourne avec le soleil */
      const ang = jour * Math.PI * 2;
      this.soleil.position.set(c.tx + Math.cos(ang) * 200, 220, c.tz + Math.sin(ang) * 200);
    } else {
      this.soleil.position.set(c.tx + 120, 220, c.tz + 80);
    }
    if (PG.monde.meteo === 'pluie') intensite *= 0.75;
    if (PG.monde.meteo === 'orage') intensite *= 0.5;
    if (this._flash > 0) { this._flash -= dt * 3; intensite += this._flash * 4; }
    this.soleil.intensity = intensite;
    this.scene.background.setHex(teinteCiel);
    const d = Math.max(60, Math.min(420, c.dist * 1.4));
    const sc = this.soleil.shadow.camera;
    sc.left = -d; sc.right = d; sc.top = d; sc.bottom = -d;
    sc.updateProjectionMatrix();
    this.soleil.target.position.set(c.tx, 0, c.tz);

    /* effets éphémères */
    for (let i = this.effets.length - 1; i >= 0; i--) {
      const e = this.effets[i];
      e.vie -= dt;
      if (e.rayon) {
        const k = 1 + (1 - Math.max(0, e.vie) / 0.6) * e.rayon;
        e.mesh.scale.set(k, k * 0.7, k);
        e.mesh.material.opacity = Math.max(0, e.vie / 0.6) * 0.9;
      }
      if (e.vie <= 0) {
        this.scene.remove(e.mesh);
        if (e.mesh.geometry) e.mesh.geometry.dispose();
        if (e.mesh.material) e.mesh.material.dispose();
        this.effets.splice(i, 1);
      }
    }

    this._accSync += dt;
    this.renderer.render(this.scene, PG.camera3D.camera);
  }
};

/* Aide globale : reconstruire la vue 3D si elle existe */
PG.reconstruire3D = function () { if (PG.Vue3D && PG.Vue3D.pret) PG.Vue3D.reconstruire(); };

/* ============================================================
   PixelGod — Caméra RTS 3D
   Orbite autour d'une cible posée sur le terrain :
     - clic droit glissé : rotation 360° ;
     - clic milieu (ou ZQSD/WASD/flèches) : déplacement ;
     - molette : zoom continu, de la vue orbitale jusqu'au niveau
       de la rue (5 unités) ;
     - amortissement doux de tous les mouvements (fluide, pas sec).
   ============================================================ */
window.PG = window.PG || {};

PG.Camera3D = class {
  constructor() {
    this.tx = 0; this.tz = 0;        /* cible (tuiles du monde) */
    this.cTx = 0; this.cTz = 0;      /* cible amortie */
    this.yaw = Math.PI / 4; this.pitch = 0.9;   /* angles visés */
    this.cYaw = this.yaw; this.cPitch = this.pitch;
    this.dist = 120; this.cDist = 120;
    this.distMin = 5; this.distMax = 700;
    this.touches = {};               /* ZQSD / WASD / flèches */
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.5, 4000);
    this._redim();
    window.addEventListener('resize', () => this._redim());
  }
  _redim() {
    if (!this.camera) return;
    this.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.updateProjectionMatrix();
  }
  limiter(carte) {
    this.carte = carte;
    this.tx = PG.clamp(this.tx, 0, carte.l - 1);
    this.tz = PG.clamp(this.tz, 0, carte.h - 1);
  }
  cibler(x, y) {
    if (this.carte) { this.tx = PG.clamp(x, 0, this.carte.l - 1); this.tz = PG.clamp(y, 0, this.carte.h - 1); }
    else { this.tx = x; this.tz = y; }
  }
  tourner(dYaw, dPitch = 0) {
    this.yaw -= dYaw;
    this.pitch = PG.clamp(this.pitch + dPitch, 0.15, 1.5);
  }
  /* déplacement écran (dx, dy en pixels) projeté au sol */
  glisser(dx, dy) {
    const k = this.cDist * 0.0016;
    const sin = Math.sin(this.cYaw), cos = Math.cos(this.cYaw);
    /* avant de la caméra projeté au sol, et sa droite */
    this.tx += (-dy * cos + dx * sin) * k;
    this.tz += (-dy * sin - dx * cos) * k;
    if (this.carte) this.limiter(this.carte);
  }
  zoomer(facteur) {
    this.dist = PG.clamp(this.dist * facteur, this.distMin, this.distMax);
  }
  miseAJour(dt, carte) {
    /* clavier : ZQSD / WASD / flèches */
    const v = this.cDist * 0.9 * dt;
    let mx = 0, mz = 0;
    if (this.touches.haut) mz -= 1;
    if (this.touches.bas) mz += 1;
    if (this.touches.gauche) mx -= 1;
    if (this.touches.droite) mx += 1;
    if (mx || mz) {
      const sin = Math.sin(this.cYaw), cos = Math.cos(this.cYaw);
      this.tx += (mz * -cos + mx * sin) * v;
      this.tz += (mz * -sin - mx * cos) * v;
      this.limiter(carte);
    }
    /* amortissement exponentiel : doux et sans à-coups */
    const k = 1 - Math.pow(0.0001, dt);
    this.cTx += (this.tx - this.cTx) * k;
    this.cTz += (this.tz - this.cTz) * k;
    this.cYaw += (this.yaw - this.cYaw) * k;
    this.cPitch += (this.pitch - this.cPitch) * k;
    this.cDist += (this.dist - this.cDist) * k;

    /* la cible épouse le relief : au sol en vue rue, au-dessus en orbite */
    const hSol = PG.Terrain3D ? PG.Terrain3D.hauteur(this.cTx, this.cTz) : 0;
    const h = hSol * PG.clamp(1 - this.cDist / 200, 0, 1);

    const cp = Math.cos(this.cPitch), sp = Math.sin(this.cPitch);
    this.camera.position.set(
      this.cTx + Math.sin(this.cYaw) * cp * this.cDist,
      h + sp * this.cDist + 2,
      this.cTz + Math.cos(this.cYaw) * cp * this.cDist
    );
    this.camera.lookAt(this.cTx, h + 1.5, this.cTz);
  }
};

/* ============================================================
   PixelGod — Météo et effets 3D
   - pluie : rideau de gouttes (Points en pool) qui suit la caméra
     quand monde.meteo vaut 'pluie' ou 'orage' ;
   - incendies : particules de flammes au-dessus des tuiles en feu
     (monde.feu), plafonnées pour rester à 60 FPS ;
   - les éclairs (monde.eclairs) sont dessinés par Vue3D.effetEclair.
   ============================================================ */
window.PG = window.PG || {};

PG.Meteo3D = {
  scene: null,
  pluie: null,          /* THREE.Points des gouttes */
  flammes: null,        /* THREE.Points des incendies */
  N_PLUIE: 1600,
  N_FLAMMES: 260,

  init(scene) {
    this.scene = scene;
    const geoPluie = new THREE.BufferGeometry();
    geoPluie.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N_PLUIE * 3), 3));
    this.pluie = new THREE.Points(geoPluie, new THREE.PointsMaterial({
      color: 0xa8c8e8, size: 0.14, transparent: true, opacity: 0.65, sizeAttenuation: true
    }));
    this.pluie.frustumCulled = false;
    this.pluie.visible = false;
    scene.add(this.pluie);

    const geoFlammes = new THREE.BufferGeometry();
    geoFlammes.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.N_FLAMMES * 3), 3));
    const couleurs = new Float32Array(this.N_FLAMMES * 3);
    const c1 = new THREE.Color(0xff9a30), c2 = new THREE.Color(0xffe080);
    for (let i = 0; i < this.N_FLAMMES; i++) {
      const c = c1.clone().lerp(c2, Math.random());
      couleurs[i * 3] = c.r; couleurs[i * 3 + 1] = c.g; couleurs[i * 3 + 2] = c.b;
    }
    geoFlammes.setAttribute('color', new THREE.BufferAttribute(couleurs, 3));
    this.flammes = new THREE.Points(geoFlammes, new THREE.PointsMaterial({
      size: 0.55, vertexColors: true, transparent: true, opacity: 0.9, sizeAttenuation: true
    }));
    this.flammes.frustumCulled = false;
    this.flammes.visible = false;
    scene.add(this.flammes);
  },

  maj(dt, t) {
    const monde = PG.monde;
    if (!monde || !monde.carte) return;
    const cam = PG.camera3D;

    /* ---------- Pluie ---------- */
    const pleut = PG.parametres.pluie3D !== false && (monde.meteo === 'pluie' || monde.meteo === 'orage');
    this.pluie.visible = pleut;
    if (pleut) {
      const pos = this.pluie.geometry.attributes.position;
      const R = Math.min(60, cam.dist * 0.9 + 15);
      for (let i = 0; i < this.N_PLUIE; i++) {
        let y = pos.getY(i) - dt * 34;
        /* recyclage du haut vers le bas autour de la cible caméra */
        if (y < 0 || pos.getX(i) === 0) {
          const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R;
          pos.setX(i, cam.cTx + Math.cos(a) * r);
          pos.setZ(i, cam.cTz + Math.sin(a) * r);
          y = 26 + Math.random() * 14;
        }
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }

    /* ---------- Flammes des incendies ---------- */
    const nbFeux = Math.min(monde.feu.size, this.N_FLAMMES);
    this.flammes.visible = nbFeux > 0;
    if (nbFeux > 0) {
      const pos = this.flammes.geometry.attributes.position;
      let i = 0;
      for (const idx of monde.feu.keys()) {
        if (i >= nbFeux) break;
        const x = (idx % monde.carte.l) + 0.5, y = ((idx / monde.carte.l) | 0) + 0.5;
        const h = PG.Terrain3D.hauteur(x, y);
        pos.setXYZ(i, x + Math.sin(t * 7 + i) * 0.12, h + 0.5 + Math.abs(Math.sin(t * 9 + i * 2.3)) * 0.5, y + Math.cos(t * 6 + i) * 0.12);
        i++;
      }
      pos.needsUpdate = true;
    }

    /* ---------- Éclairs de la simulation → effets visuels ---------- */
    if (monde.eclairs && monde.eclairs.length) {
      for (const e of monde.eclairs) {
        if (!e.vu3d) { e.vu3d = true; PG.Vue3D.effetEclair(e.x, e.y); }
      }
    }
  }
};

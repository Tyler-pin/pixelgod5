/* ============================================================
   PixelGod — Entrées : souris et clavier, unifiées 2D / 3D.
   Vue 3D : clic droit glissé = rotation 360°, clic milieu (ou
   Maj+gauche) = déplacement, molette = zoom (orbite → niveau rue),
   ZQSD / WASD / flèches = déplacement.
   Vue 2D (plan) : clic droit / milieu / Maj = déplacer la vue.
   L'outil actif (PG.outilActif) est fourni par la barre d'outils.
   ============================================================ */
window.PG = window.PG || {};

PG.entrees = {
  init() {
    this.glisse = false; this.rotation = false;
    this.dernierX = 0; this.dernierY = 0;
    this.peint = false;

    /* les événements souris sont écoutés au niveau du document :
       on ne garde que ceux qui touchent la surface de jeu active
       (canvas 2D ou canvas 3D), jamais l'interface */
    document.addEventListener('mousedown', (e) => this.sourisBas(e));
    document.addEventListener('mouseup', (e) => this.sourisHaut(e));
    document.addEventListener('mousemove', (e) => this.sourisBouge(e));
    document.addEventListener('wheel', (e) => this.molette(e), { passive: false });
    document.addEventListener('contextmenu', (e) => {
      if (e.target === PG.Vue3D.surface()) e.preventDefault();
    });
    window.addEventListener('keydown', (e) => this.clavier(e));
    window.addEventListener('keyup', (e) => this.clavierHaut(e));
  },

  /* la souris est-elle sur la surface de jeu (et pas l'interface) ? */
  surJeu(e) {
    const cible = e.target;
    if (cible === PG.Vue3D.surface()) return true;
    if (cible && cible.closest && cible.closest('#barre-haut,#barre-bas,#panneau-stats,#inspecteur,#minimap,.modale')) return false;
    return cible && cible.tagName === 'CANVAS';
  },

  pos(e) {
    const canvas = PG.Vue3D.surface();
    const r = canvas.getBoundingClientRect();
    return {
      sx: (e.clientX - r.left) * (canvas.width / Math.max(1, r.width)),
      sy: (e.clientY - r.top) * (canvas.height / Math.max(1, r.height)),
      vx: e.clientX - r.left,
      vy: e.clientY - r.top
    };
  },

  /* tuile visée selon la vue active */
  tuileEcran(sx, sy) {
    if (PG.Vue3D.actif && PG.Vue3D.pret) return PG.Vue3D.ecranVersTuile(sx, sy);
    const monde = PG.camera.ecranVersMonde(sx, sy);
    return { x: monde.x, y: monde.y };
  },

  sourisBas(e) {
    if (!this.surJeu(e) || !PG.monde || !PG.monde.carte) return;
    const p = this.pos(e);
    /* rotation 3D : clic droit ; déplacement : milieu ou Maj+gauche */
    if (e.button === 2) {
      if (PG.Vue3D.actif) this.rotation = true;
      else this.glisse = true;
      this.dernierX = e.clientX; this.dernierY = e.clientY;
      return;
    }
    if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
      this.glisse = true; this.dernierX = e.clientX; this.dernierY = e.clientY;
      e.preventDefault();
      return;
    }
    if (e.button !== 0) return;
    /* téléportation en cours : le clic déplace la créature sélectionnée */
    if (PG.teleportEnCours) {
      const tuile = this.tuileEcran(p.sx, p.sy);
      const c = PG.teleportEnCours;
      if (tuile && PG.monde.creatures.includes(c)) {
        c.x = tuile.x; c.y = tuile.y;
        PG.notifier(`${c.nom} a été téléporté.`);
      }
      PG.teleportEnCours = null;
      return;
    }
    if (!PG.outilActif || PG.modeInspecteur) {
      const tuile = this.tuileEcran(p.sx, p.sy);
      if (tuile) PG.inspecter(Math.floor(tuile.x), Math.floor(tuile.y));
      return;
    }
    /* Clic direct sur un personnage : sa fiche s'ouvre, même avec un
       outil actif (peindre juste à côté pour viser le sol) */
    const tuileC = this.tuileEcran(p.sx, p.sy);
    const crea = tuileC && PG.creaturePres(tuileC.x, tuileC.y, PG.Vue3D.actif ? 2 : 0.9);
    if (crea) { PG.inspecterCreature(crea); return; }
    this.peint = true;
    this.clicCarteEcran(p);
  },

  sourisHaut() { this.glisse = false; this.rotation = false; this.peint = false; },

  sourisBouge(e) {
    if (!PG.monde || !PG.monde.carte) return;
    const surJeu = this.surJeu(e);
    if (this.glisse || this.rotation) {
      const dx = e.clientX - this.dernierX, dy = e.clientY - this.dernierY;
      if (this.rotation && PG.Vue3D.actif) {
        /* orbite : gauche/droite tourne, haut/bas incline */
        PG.camera3D.tourner(dx / 400, dy / 400);
      } else if (PG.Vue3D.actif) {
        PG.camera3D.glisser(-dx, -dy);
      } else {
        PG.camera.x -= dx / PG.camera.zoom;
        PG.camera.y -= dy / PG.camera.zoom;
        PG.camera.clamp(PG.monde.carte);
      }
      this.dernierX = e.clientX; this.dernierY = e.clientY;
      return;
    }
    if (!surJeu) { if (PG.souris) PG.souris.dans = false; return; }
    const p = this.pos(e);
    const tuile = this.tuileEcran(p.sx, p.sy);
    PG.souris = tuile ? { x: tuile.x, y: tuile.y, dans: true } : { dans: false };
    if (this.peint && PG.outilActif) this.clicCarteEcran(p);
  },

  /* Clic/glisser de peinture : zone de désastre dessinée, outil en
     mode Plan ou en vue 3D (raycast vers le terrain) */
  clicCarteEcran(p) {
    const tuile = this.tuileEcran(p.sx, p.sy);
    if (tuile) this.clicCarte(Math.floor(tuile.x), Math.floor(tuile.y));
  },

  clicCarte(x, y) {
    if (PG.zoneDesastre) { PG.appliquerZoneDesastre(x, y); return; }
    PG.appliquerOutil(x, y);
  },

  molette(e) {
    if (!this.surJeu(e) || !PG.monde || !PG.monde.carte) return;
    e.preventDefault();
    if (PG.Vue3D.actif) {
      PG.camera3D.zoomer(e.deltaY < 0 ? 0.88 : 1 / 0.88);
      return;
    }
    const p = this.pos(e);
    PG.camera.zoomer(e.deltaY < 0 ? 1.15 : 1 / 1.15, p.sx, p.sy);
    PG.camera.clamp(PG.monde.carte);
  },

  clavier(e) {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    /* caméra 3D : ZQSD / WASD / flèches = déplacement */
    if (PG.Vue3D.actif) {
      const k = e.key.toLowerCase();
      const zqsd = {
        z: 'haut', w: 'haut', arrowup: 'haut',
        s: 'bas', arrowdown: 'bas',
        q: 'gauche', a: 'gauche', arrowleft: 'gauche',
        d: 'droite', arrowright: 'droite'
      }[k];
      if (zqsd) { PG.camera3D.touches[zqsd] = true; if (e.key.startsWith('Arrow')) e.preventDefault(); return; }
    } else if (e.key.startsWith('Arrow')) {
      /* plan : les flèches déplacent la vue */
      const pas = 12 / PG.camera.zoom;
      if (e.key === 'ArrowLeft') PG.camera.x -= pas;
      if (e.key === 'ArrowRight') PG.camera.x += pas;
      if (e.key === 'ArrowUp') PG.camera.y -= pas;
      if (e.key === 'ArrowDown') PG.camera.y += pas;
      PG.camera.clamp(PG.monde.carte);
      e.preventDefault();
      return;
    }
    switch (e.key) {
      case ' ': e.preventDefault(); PG.basculerPause(); break;
      case 'v': case 'V': case 'g': case 'G': PG.Vue3D.basculer(); break;
      case 'i': case 'I': PG.modeInspecteur = !PG.modeInspecteur; PG.majBoutons(); break;
      case '+': case '=': PG.parametres.vitesse = PG.vitesseSuivante(1); PG.majBoutons(); break;
      case '-': PG.parametres.vitesse = PG.vitesseSuivante(-1); PG.majBoutons(); break;
    }
  },

  clavierHaut(e) {
    const k = e.key.toLowerCase();
    const zqsd = {
      z: 'haut', w: 'haut', arrowup: 'haut',
      s: 'bas', arrowdown: 'bas',
      q: 'gauche', a: 'gauche', arrowleft: 'gauche',
      d: 'droite', arrowright: 'droite'
    }[k];
    if (zqsd && PG.camera3D) PG.camera3D.touches[zqsd] = false;
  }
};

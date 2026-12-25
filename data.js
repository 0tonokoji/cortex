// Couche de données de Cørtex. Générée depuis les connecteurs Construct 3.
// "source":"reel" = donnée réelle extraite via MCP, "demo" = exemple à remplacer.
window.CORTEX_DATA = {
  generatedAt: "2026-12-25T15:45:00+01:00",
  gamedev: {
    projects: [
      { id: "middle-perfect", name: "Middle - Perfect", status: "actif" },
      { id: "thanatos", name: "Thanatos", status: "actif" },
      { id: "karma", name: "Karma", status: "à venir" }
    ]
  },
  middlePerfect: {
    construct: {
      source: "reel", // extrait via MCP construct3 (get_project_summary)
      projectName: "ZablotPilot",
      version: "1.0.0.0",
      viewport: "7000 × 200",
      stats: { objets: 1264, feuillesEvenements: 133, layouts: 153, familles: 5, plugins: 19, comportements: 16, effets: 32 },
      premierLayout: "INTRO",
      exemplesLayouts: ["Scène 1", "Entité_Supérieure", "Mission 1 - Normal", "Mission 3 - Normal", "LA VACA SATURNO SATURNO - Miroire", "ACPM1"]
    },
    temps: {
      source: "demo",
      totalHeures: 86,
      semaine: [
        { jour: "Lun", h: 2.5 }, { jour: "Mar", h: 1.0 }, { jour: "Mer", h: 3.5 },
        { jour: "Jeu", h: 0 }, { jour: "Ven", h: 2.0 }, { jour: "Sam", h: 4.5 }, { jour: "Dim", h: 1.5 }
      ]
    },
    ameliorations: {
      source: "demo",
      items: [
        { date: "2026-12-21", titre: "Exemple : ajustement de l'équilibrage de la Mission 3", tag: "gameplay" },
        { date: "2026-12-19", titre: "Exemple : nouveaux effets de particules", tag: "visuel" },
        { date: "2026-12-17", titre: "Exemple : nettoyage des feuilles d'évènements", tag: "technique" }
      ]
    },
    taches: {
      source: "demo",
      items: [
        { titre: "Exemple : finaliser la Mission 4", priorite: "haute", statut: "à faire" },
        { titre: "Exemple : écran de la galerie", priorite: "moyenne", statut: "en cours" },
        { titre: "Exemple : passe d'audio", priorite: "basse", statut: "à faire" }
      ]
    },
    conseils: [
      "Ton projet continue de grandir (153 layouts, 133 feuilles d'évènements, 5 familles). Continuer à regrouper par familles simplifiera la maintenance.",
      "Tes sessions les plus longues ont lieu le week-end. Réserve un créneau court en semaine pour garder le rythme.",
      "Priorise les tâches « haute » avant d'ouvrir de nouvelles scènes."
    ]
  },
  thanatos: {
    construct: {
      source: "reel", // extrait via MCP construct3-thanatos (get_project_summary)
      projectName: "THANATOS",
      version: "1.0.0.0",
      viewport: "320 × 180",
      stats: { objets: 104, feuillesEvenements: 7, layouts: 9, familles: 0, plugins: 8, comportements: 11, effets: 3 },
      premierLayout: "Non défini",
      layouts: ["Spawn", "Salle 2", "Salle 3", "Salle 4", "Salle 5", "Salle 6", "Fight", "TESTING", "Epilogue"],
      eventSheets: ["Feuille d'Evènements 1", "Feuille d'Evènements 2", "Feuille d'Evènements 3", "Feuille d'Evènements 4", "Feuille d'Evènements 5", "Feuille d'Evènements 6", "FIGHT"]
    },
    temps: {
      source: "demo",
      totalHeures: 14,
      semaine: [
        { jour: "Lun", h: 1.0 }, { jour: "Mar", h: 0.5 }, { jour: "Mer", h: 2.0 },
        { jour: "Jeu", h: 1.5 }, { jour: "Ven", h: 0 }, { jour: "Sam", h: 2.0 }, { jour: "Dim", h: 1.0 }
      ]
    },
    ameliorations: {
      source: "demo",
      items: [
        { date: "2026-12-25", titre: "Liaison Construct 3 ↔ Gemini activée (MCP construct3-thanatos)", tag: "système" },
        { date: "2026-12-24", titre: "Structure des salles (Spawn, Salles 2 à 6, Fight, Epilogue)", tag: "level-design" }
      ]
    },
    taches: {
      source: "demo",
      items: [
        { titre: "Définir le premier layout de démarrage (actuellement null)", priorite: "haute", statut: "à faire" },
        { titre: "Créer des familles d'objets pour structurer les collisions / ennemis", priorite: "moyenne", statut: "à faire" },
        { titre: "Finaliser la boucle de combat (FIGHT)", priorite: "haute", statut: "en cours" }
      ]
    },
    conseils: [
      "Le projet est encore propre et compact (9 layouts, 7 feuilles, 320×180). C'est le meilleur moment pour définir un premier layout (« Spawn ») et créer tes premières familles.",
      "Pense à nommer tes feuilles d'évènements 1 à 6 selon leurs salles pour t'y retrouver plus vite qu'avec des numéros."
    ]
  }
};

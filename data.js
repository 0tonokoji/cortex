// Couche de données de Cørtex. Ce fichier sera généré automatiquement par les connecteurs
// (Construct 3, Notion, suivi du temps). "source":"reel" = donnée réelle, "demo" = exemple à remplacer.
window.CORTEX_DATA = {
  generatedAt: "2026-12-22T12:00:00+01:00",
  gamedev: {
    projects: [
      { id: "middle-perfect", name: "Middle - Perfect", status: "actif" },
      { id: "thanatos", name: "Thanatos", status: "à venir" },
      { id: "karma", name: "Karma", status: "à venir" }
    ]
  },
  middlePerfect: {
    construct: {
      source: "reel", // extrait via le MCP Construct 3 (get_project_summary)
      projectName: "ZablotPilot",
      version: "1.0.0.0",
      stats: { objets: 1259, feuillesEvenements: 132, layouts: 152, plugins: 19, comportements: 16, effets: 32 },
      premierLayout: "INTRO",
      exemplesLayouts: ["Scène 1", "Entité_Supérieure", "Mission 1 - Normal", "Mission 3 - Normal", "LA VACA SATURNO SATURNO - Miroire", "ACPM1"]
    },
    temps: {
      source: "demo", // à brancher : suivi automatique des sessions Antigravity / Construct
      totalHeures: 86,
      semaine: [
        { jour: "Lun", h: 2.5 }, { jour: "Mar", h: 1.0 }, { jour: "Mer", h: 3.5 },
        { jour: "Jeu", h: 0 }, { jour: "Ven", h: 2.0 }, { jour: "Sam", h: 4.5 }, { jour: "Dim", h: 1.5 }
      ]
    },
    ameliorations: {
      source: "demo", // à brancher : journal des modifications faites par Gemini dans Antigravity
      items: [
        { date: "2026-12-21", titre: "Exemple : ajustement de l'équilibrage de la Mission 3", tag: "gameplay" },
        { date: "2026-12-19", titre: "Exemple : nouveaux effets de particules", tag: "visuel" },
        { date: "2026-12-17", titre: "Exemple : nettoyage des feuilles d'évènements", tag: "technique" }
      ]
    },
    taches: {
      source: "demo", // à brancher : base de tâches Notion (connexion Notion à reconnecter)
      items: [
        { titre: "Exemple : finaliser la Mission 4", priorite: "haute", statut: "à faire" },
        { titre: "Exemple : écran de la galerie", priorite: "moyenne", statut: "en cours" },
        { titre: "Exemple : passe d'audio", priorite: "basse", statut: "à faire" }
      ]
    },
    conseils: [
      "Ton projet est volumineux (152 layouts, 132 feuilles d'évènements). Regrouper les feuilles par famille ou par include limitera les erreurs.",
      "Tes sessions les plus longues ont lieu le week-end. Réserve un créneau court en semaine pour garder le rythme.",
      "Priorise les tâches « haute » avant d'ouvrir de nouvelles scènes."
    ]
  }
};

/**
 * Plain-language details for domains Data Saver can explain.
 *
 * One entry describes one domain. The intervention detail page uses a matching
 * entry to fill the "Where this is coming from" and "Recommended approach"
 * cards, the issue title and summary, the steps, and the footer note. Live
 * values (volume, rate, app state, status, actions) still come from the native
 * service. A domain with no entry keeps the native copy and a generic fallback.
 *
 * Writing rules: short sentences, common words, active voice. Steps say what
 * the person should do, one action per step. Do not mention metered
 * connections or data plans.
 */
export const DOMAIN_ISSUES = [
  {
    id: "vscode-app-update",
    app: "Visual Studio Code",
    domain: "update.code.visualstudio.com",
    icon: "package",
    title: "Visual Studio Code update",
    summary: "VS Code is checking for or downloading an editor update.",
    whereItComesFrom:
      "This address belongs to the VS Code update service. VS Code uses it to find and download new versions of the editor.",
    recommendedApproach:
      "Stop VS Code from downloading editor updates on its own. Turn off automatic updates, then update VS Code only when you choose.",
    steps: [
      "Open Visual Studio Code.",
      "Press Ctrl+, to open Settings.",
      "Type Update: Mode in the search box.",
      "Set Update: Mode to none. VS Code will not download updates on its own.",
      "To update later, select Help → Check for Updates.",
    ],
    note: "Data Saver does not change VS Code settings or block this domain.",
  },
  {
    id: "vscode-extension-updates",
    app: "Visual Studio Code",
    domain: "marketplace.visualstudio.com",
    icon: "blocks",
    title: "Extension updates and installs",
    summary: "VS Code is downloading extensions or extension updates.",
    whereItComesFrom:
      "This address belongs to the VS Code Marketplace. VS Code uses it to install extensions and download extension updates.",
    recommendedApproach:
      "Stop VS Code from updating extensions on its own. Turn off automatic extension updates, then update extensions only when you choose.",
    steps: [
      "Open Visual Studio Code.",
      "Press Ctrl+, to open Settings.",
      "Type Extensions: Auto Update in the search box.",
      "Clear the Extensions: Auto Update check box. VS Code will not download extension updates on its own.",
      "To update later, open the Extensions view with Ctrl+Shift+X and update the extension yourself.",
    ],
    note: "Data Saver does not change VS Code settings or block this domain.",
  },
];

const BY_DOMAIN = new Map(
  DOMAIN_ISSUES.map((entry) => [entry.domain.toLowerCase(), entry]),
);

/** Finds the library entry for a domain, or null when it is not covered yet. */
export function domainIssueFor(domain) {
  const key = typeof domain === "string" ? domain.trim().toLowerCase() : "";
  if (!key) return null;
  return BY_DOMAIN.get(key) || null;
}

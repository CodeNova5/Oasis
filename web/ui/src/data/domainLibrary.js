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
    whyItMatters:
      "These update checks run regularly and use data in the background, even when you are not updating the editor.",
    steps: [
      {
        title: "Open VS Code settings",
        detail: "Press Ctrl+, to open the application settings.",
      },
      {
        title: "Turn off automatic updates",
        detail:
          "Type Update: Mode in the search box and set it to none. To update later, select Help → Check for Updates.",
      },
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
    whyItMatters:
      "Large extension packs can download frequent updates in the background without asking you first.",
    steps: [
      {
        title: "Open Extensions view",
        detail: "Press Ctrl+Shift+X to review the installed extensions.",
      },
      {
        title: "Disable auto-update",
        detail:
          "Press Ctrl+, to open Settings, type Extensions: Auto Update in the search box, and clear the check box.",
      },
    ],
    note: "Data Saver does not change VS Code settings or block this domain.",
  },
  {
    id: "youtube-media-streaming",
    app: "YouTube",
    domain: "googlevideo.com",
    matchSubdomains: true,
    icon: "play",
    title: "YouTube video streaming or downloads",
    summary: "YouTube is streaming or downloading video and audio media.",
    whereItComesFrom:
      "This address is a YouTube media delivery host. YouTube uses these hosts to deliver playable video, audio, previews, and downloaded offline videos.",
    recommendedApproach:
      "Use a lower playback quality and turn off automatic or background downloads. In the YouTube app, review Downloads and Storage settings before reconnecting to a limited network.",
    whyItMatters:
      "Video can consume much more traffic than normal web pages, especially at high quality or in the background.",
    steps: [
      {
        title: "Reduce YouTube playback quality",
        detail:
          "Open the YouTube player, select Settings, then Quality, and choose a lower resolution for the current video.",
      },
      {
        title: "Review offline downloads",
        detail:
          "In the YouTube app, open Settings, Downloads, and remove saved videos or disable Smart Downloads and automatic downloads.",
      },
    ],
    note: "Data Saver does not change YouTube quality or remove downloaded videos.",
  },
  {
    id: "vscode-extension-downloads",
    app: "Visual Studio Code",
    domain: "gallerycdn.vsassets.io",
    matchSubdomains: true,
    icon: "blocks",
    title: "Extension updates and installs",
    summary: "VS Code is downloading an extension or extension update.",
    whereItComesFrom:
      "This address belongs to the VS Code extension download network. VS Code uses these CDN hosts to download extension packages.",
    recommendedApproach:
      "Stop VS Code from updating extensions on its own. Turn off automatic extension updates, then update extensions only when you choose.",
    whyItMatters:
      "Extension packages can be large, and automatic updates may download them in the background.",
    steps: [
      {
        title: "Open Extensions view",
        detail: "Press Ctrl+Shift+X to review the installed extensions.",
      },
      {
        title: "Disable auto-update",
        detail:
          "Press Ctrl+, to open Settings, type Extensions: Auto Update in the search box, and clear the check box.",
      },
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
  const exactMatch = BY_DOMAIN.get(key);
  if (exactMatch) return exactMatch;
  return (
    DOMAIN_ISSUES.find(
      (entry) =>
        entry.matchSubdomains &&
        (key === entry.domain || key.endsWith(`.${entry.domain}`)),
    ) || null
  );
}

/**
 * Development-only sample state for the Data Saver page.
 *
 * A plain browser has no native Data Saver service, so this fixture shapes the
 * page for design review: status, the live interventions on the Interventions
 * page, and the overview's current-intervention summary. It is never loaded in
 * a packaged build: the page imports it dynamically under `import.meta.env.DEV`,
 * which Vite replaces with `false` for production, so neither this module nor
 * its strings reach the shipped bundle. Live surfaces never render a value
 * from here.
 */
export const PREVIEW_STATUS = {
  schemaVersion: 1,
  allowOnceTtlMinutes: 60,
  servicesAvailable: true,
  mode: { token: "enforce", label: "enforce", value: 2 },
  enforcing: true,
  throttledExecutables: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Users\\Public\\Downloads\\GameSetup.exe",
  ],
  // DS-016: bytes measured since each active limit began.
  throttleUsage: [
    {
      path: "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      bytesSinceLimit: 194 * 1024 * 1024,
    },
    {
      path: "C:\\Users\\Public\\Downloads\\GameSetup.exe",
      bytesSinceLimit: 286 * 1024 * 1024,
    },
  ],
  auditEvents: 128,
  capture: { running: true, adapter: "Wi-Fi" },
  // Mirrors the native `decisions` rows: one committed record per notable
  // Activity event, with its evidence and the real enforcement result.
  decisions: [
    {
      timestamp: "2026-11-29T09:41:12Z",
      decisionId: "dec_51c0a9e2",
      observationId: "obs_9f82a1c4",
      flowId: "flow_3ab19d0e",
      origin: "profile",
      tier: 3,
      action: "throttle",
      scope: "executable",
      direction: "download",
      rateBitsPerSecond: 409600,
      until: "next_notable_event",
      confidence: 0.94,
      targetExecutable: "code.exe",
      identityId: "id_code",
      domain: "update.code.visualstudio.com",
      matchedRuleId: "profile:app_update+deferrable",
      reason: "Background updater reported by the Activity detector.",
      activity: { category: "background", eventId: "evt_2f19c7a4" },
      evidence: {
        foregroundState: "foreground_idle",
        uxProfile: "deferrable",
        domainConfidence: "strong_inference",
        multiplexed: false,
        shared: false,
      },
      enforcement: {
        status: "applied",
        changed: true,
        policyId: "dsauto_0123456789ab",
        channels: "WinDivert download",
        message: "Receive rate cap active",
      },
      nextSteps: [
        "Open VS Code Settings with Ctrl+,",
        "Set Update: Mode to none to stop automatic editor updates.",
      ],
    },
    {
      timestamp: "2026-11-29T09:38:04Z",
      decisionId: "dec_7b21f0d3",
      observationId: "obs_1c4e77aa",
      flowId: "flow_8d2f11b0",
      origin: "pinned",
      tier: 1,
      action: "allow",
      scope: "domain",
      direction: "both",
      rateBitsPerSecond: 0,
      until: "next_notable_event",
      confidence: 1,
      targetExecutable: "chrome.exe",
      identityId: "id_chrome",
      domain: "meet.google.com",
      matchedRuleId: "pin_1111111111111111",
      reason: "A pinned allow rule covers this destination.",
      activity: { category: "high-bandwidth", eventId: "evt_71aa02dd" },
      evidence: {
        foregroundState: "foreground_active",
        uxProfile: "interactive",
        domainConfidence: "confirmed",
        multiplexed: false,
        shared: false,
      },
      enforcement: {
        status: "not_applied",
        changed: false,
        policyId: "",
        channels: "",
        message: "",
      },
      nextSteps: ["No action needed; the pinned rule stays in effect."],
    },
    {
      timestamp: "2026-11-29T09:31:47Z",
      decisionId: "dec_c0de4a19",
      observationId: "obs_58b2d001",
      flowId: "flow_44c9af02",
      origin: "fallback",
      tier: 5,
      action: "notify",
      scope: "executable",
      direction: "upload",
      rateBitsPerSecond: 0,
      until: "foreground_change",
      confidence: 0,
      targetExecutable: "backup-agent.exe",
      identityId: "id_backup",
      domain: "",
      matchedRuleId: "",
      reason: "Unknown background activity passed the safety checks.",
      activity: { category: "background", eventId: "evt_5c0b9e31" },
      evidence: {
        foregroundState: "background",
        uxProfile: "unclassified",
        domainConfidence: "unknown",
        multiplexed: false,
        shared: false,
      },
      enforcement: {
        status: "not_applied",
        changed: false,
        policyId: "",
        channels: "",
        message: "",
      },
      nextSteps: [
        "Allow it once to finish this upload without a limit.",
        "Always allow it if this backup should never be shaped.",
      ],
    },
  ],
};

const MB = 1024 * 1024;

/**
 * Live interventions for the design preview. Inspect is omitted because it
 * needs native application detail; every other action resolves locally so the
 * preview can show the pending and result states without a bridge.
 */
export const PREVIEW_INTERVENTIONS = {
  notices: [
    {
      key: "preview:spike:code.exe",
      title: "Data Saver limited code.exe",
      message:
        "Data Saver limited code.exe to 50 KiB/s for download.\nTrigger: Spike (18.4 MiB)",
      priority: "warning",
      actions: ["allow_once", "always_allow"],
      allowOnceTtlMinutes: 60,
      suppressedCount: 2,
      identityId: "preview_id_code",
      policyId: "preview_dsauto_01",
    },
    {
      key: "preview:extensions:code.exe",
      title: "Data Saver limited code.exe",
      message:
        "Data Saver limited code.exe to 50 KiB/s for download.\nTrigger: Background Usage (42.3 MiB)",
      priority: "warning",
      actions: ["allow_once", "always_allow"],
      allowOnceTtlMinutes: 60,
      suppressedCount: 0,
      identityId: "preview_id_code",
      policyId: "preview_dsauto_02",
    },
    {
      key: "preview:background:backup-agent.exe",
      title: "Data Saver notice: backup-agent.exe",
      message:
        "Data Saver noticed a background upload from backup-agent.exe and asked before limiting it.\nTrigger: Background Usage (34.2 MiB)",
      priority: "info",
      actions: ["allow_once", "always_allow"],
      allowOnceTtlMinutes: 60,
      suppressedCount: 0,
      identityId: "preview_id_backup",
      policyId: "",
    },
    {
      key: "preview:high-bandwidth:chrome.exe",
      title: "Data Saver notice: chrome.exe",
      message:
        "Data Saver noticed a sustained transfer from chrome.exe.\nTrigger: High Bandwidth (194 MiB)",
      priority: "info",
      actions: ["allow_once", "always_allow"],
      allowOnceTtlMinutes: 60,
      suppressedCount: 0,
      identityId: "preview_id_chrome",
      policyId: "",
    },
  ],
  evidenceByKey: {
    "preview:spike:code.exe": {
      executable: "code.exe",
      domain: "update.code.visualstudio.com",
      activityCategory: "spike",
      activityEventId: "preview_evt_spike",
      activityVolumeBytes: Math.round(18.4 * MB),
      activityPeakBytesPerSecond: Math.round(1.8 * MB),
      action: "throttle",
      direction: "download",
      rateBitsPerSecond: 409600,
      reason: "A short burst stood out from this application's recent rate.",
      status: "applied",
      enforcementMessage: "Receive rate cap active",
      enforcementChannels: "WinDivert download",
      policyId: "preview_dsauto_01",
      identityId: "preview_id_code",
      decisionId: "preview_dec_spike",
      observationId: "preview_obs_spike",
      flowId: "preview_flow_spike",
      nextSteps: [
        "Open VS Code Settings with Ctrl+,",
        "Set Update: Mode to none to stop automatic editor updates.",
      ],
    },
    "preview:extensions:code.exe": {
      executable: "code.exe",
      domain: "marketplace.visualstudio.com",
      activityCategory: "background",
      activityEventId: "preview_evt_extensions",
      activityVolumeBytes: Math.round(42.3 * MB),
      activityPeakBytesPerSecond: Math.round(2.6 * MB),
      action: "throttle",
      direction: "download",
      rateBitsPerSecond: 409600,
      reason: "Extension downloads ran in the background.",
      status: "applied",
      enforcementMessage: "Receive rate cap active",
      enforcementChannels: "WinDivert download",
      policyId: "preview_dsauto_02",
      identityId: "preview_id_code",
      decisionId: "preview_dec_extensions",
      observationId: "preview_obs_extensions",
      flowId: "preview_flow_extensions",
      nextSteps: [
        "Open VS Code Settings with Ctrl+,",
        "Clear Extensions: Auto Update to stop automatic extension updates.",
      ],
    },
    "preview:background:backup-agent.exe": {
      executable: "backup-agent.exe",
      activityCategory: "background",
      activityEventId: "preview_evt_background",
      activityVolumeBytes: Math.round(34.2 * MB),
      activityPeakBytesPerSecond: Math.round(1.1 * MB),
      action: "notify",
      direction: "upload",
      rateBitsPerSecond: 0,
      reason: "A background upload matched the Data Saver profile.",
      status: "not_applied",
      identityId: "preview_id_backup",
      decisionId: "preview_dec_background",
      observationId: "preview_obs_background",
      flowId: "preview_flow_background",
      nextSteps: [
        "Allow it once to finish this upload without a limit.",
        "Always allow it if this backup should never be shaped.",
      ],
    },
    "preview:high-bandwidth:chrome.exe": {
      executable: "chrome.exe",
      domain: "meet.google.com",
      activityCategory: "high-bandwidth",
      activityEventId: "preview_evt_high_bandwidth",
      activityVolumeBytes: Math.round(194 * MB),
      activityPeakBytesPerSecond: Math.round(6.4 * MB),
      action: "notify",
      direction: "both",
      rateBitsPerSecond: 0,
      reason: "Sustained throughput stayed above the high-bandwidth floor.",
      status: "not_applied",
      identityId: "preview_id_chrome",
      decisionId: "preview_dec_high_bandwidth",
      observationId: "preview_obs_high_bandwidth",
      flowId: "preview_flow_high_bandwidth",
      nextSteps: ["Allow it once for this call, or keep monitoring."],
    },
  },
  resolutions: {
    "preview:high-bandwidth:chrome.exe": {
      phase: "resolved",
      action: "allow_once",
      // Lets the preview show the allowance row with a running countdown.
      decidedAt: Date.now() - 12 * 60 * 1000,
      ttlMinutes: 60,
      label: "chrome.exe",
      message:
        "Allowed for 60 minutes. This flow is paused; other transfers are still checked.",
    },
  },
};

function scenarioEvidence({ id, category, volumeMib, peakMib, action, direction, rate, status, reason, enforcementMessage = "", enforcementChannels = "", nextSteps }) {
  return {
    executable: "code.exe",
    domain: "update.code.visualstudio.com",
    identityId: "preview_id_code",
    decisionId: `preview_dec_${id}`,
    observationId: `preview_obs_${id}`,
    flowId: `preview_flow_${id}`,
    activityEventId: `preview_evt_${id}`,
    activityCategory: category,
    activityVolumeBytes: Math.round(volumeMib * MB),
    activityPeakBytesPerSecond: Math.round(peakMib * MB),
    action,
    direction,
    rateBitsPerSecond: rate,
    reason,
    status,
    enforcementMessage,
    enforcementChannels,
    nextSteps,
  };
}

/**
 * The four Activity categories at one application, so the single-application
 * intervention page can be reviewed without waiting for each event to occur.
 * This is the only source of the preview scenario picker and is never shipped.
 */
export const PREVIEW_SCENARIOS = {
  spike: {
    label: "Spike",
    message:
      "Data Saver limited code.exe to 50 KiB/s for download.\nTrigger: Spike (18.4 MiB)",
    evidence: scenarioEvidence({
      id: "spike",
      category: "spike",
      volumeMib: 18.4,
      peakMib: 1.8,
      action: "throttle",
      direction: "download",
      rate: 409600,
      status: "applied",
      reason: "A short burst stood out from this application's recent rate.",
      enforcementMessage: "Receive rate cap active",
      enforcementChannels: "WinDivert download",
      nextSteps: [
        "Open VS Code Settings with Ctrl+,",
        "Set Update: Mode to none to stop automatic editor updates.",
      ],
    }),
  },
  highBandwidth: {
    label: "High Bandwidth",
    message:
      "Data Saver noticed a sustained transfer from code.exe.\nTrigger: High Bandwidth (194 MiB)",
    evidence: scenarioEvidence({
      id: "high_bandwidth",
      category: "high-bandwidth",
      volumeMib: 194,
      peakMib: 6.4,
      action: "notify",
      direction: "both",
      rate: 0,
      status: "not_applied",
      reason: "Sustained throughput stayed above the high-bandwidth floor.",
      nextSteps: [
        "Check for a large update or extension download.",
        "Allow it once if the transfer should continue unrestricted.",
      ],
    }),
  },
  background: {
    label: "Background Usage",
    message:
      "Data Saver noticed a background transfer from code.exe and asked before limiting it.\nTrigger: Background Usage (34.2 MiB)",
    evidence: scenarioEvidence({
      id: "background",
      category: "background",
      volumeMib: 34.2,
      peakMib: 1.1,
      action: "notify",
      direction: "upload",
      rate: 0,
      status: "not_applied",
      reason: "A background transfer matched the Data Saver profile.",
      nextSteps: [
        "Allow it once to finish this upload without a limit.",
        "Always allow it if this transfer should never be shaped.",
      ],
    }),
  },
  consumption: {
    label: "Data Consumption",
    message:
      "Data Saver limited code.exe to 50 KiB/s for download.\nTrigger: Data Consumption (54.8 MiB)",
    evidence: scenarioEvidence({
      id: "consumption",
      category: "consumption",
      volumeMib: 54.8,
      peakMib: 1.4,
      action: "throttle",
      direction: "download",
      rate: 409600,
      status: "applied",
      reason: "The application crossed a data-volume threshold within the rolling window.",
      enforcementMessage: "Receive rate cap active",
      enforcementChannels: "WinDivert download",
      nextSteps: [
        "Review what this application is downloading.",
        "Allow it for an hour if the transfer is expected.",
      ],
    }),
  },
};

/**
 * Pure model for the read-only Rules page.
 *
 * The native `rules.status` feed already sends the canonical app-path policy
 * rows and a summary. This module only normalizes values for display, filters
 * and sorts the rows, and falls back to counting the rows when a summary is
 * missing. It never invents rules or upgrades an unknown state to Verified.
 */

export const RULE_ACTIONS = ["allow", "block", "throttle"];
export const RULE_VERIFICATIONS = ["verified", "unresolved", "failed", "inactive"];

const ACTION_LABELS = {
  allow: "Allow",
  block: "Block",
  throttle: "Throttle",
};

const VERIFICATION_LABELS = {
  verified: "Verified",
  unresolved: "Unresolved",
  failed: "Failed",
  inactive: "Inactive",
};

const ACTIVATION_LABELS = {
  active: "Active",
  expired: "Expired",
  disabled: "Disabled",
};

const VERIFICATION_NOTES = {
  verified: "Every channel this rule needs is present and attributed to it.",
  unresolved: "The rule cannot be enforced as stored. Check its path, action, or conflicts with other active rules.",
  failed: "A channel this rule needs is missing, disabled, or reports a different state.",
  inactive: "This rule is disabled or expired, so it is not expected to be enforced.",
};

export function actionLabel(action, fallback = "") {
  return fallback || ACTION_LABELS[action] || "Unknown";
}

export function verificationLabel(verification, fallback = "") {
  return fallback || VERIFICATION_LABELS[verification] || "Unresolved";
}

export function verificationNote(verification) {
  return VERIFICATION_NOTES[verification] || VERIFICATION_NOTES.unresolved;
}

export function activationLabel(activation, fallback = "") {
  return fallback || ACTIVATION_LABELS[activation] || "Unknown";
}

export function normalizeRule(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = String(raw.id || "").trim();
  const targetId = String(raw.targetId || "").trim();
  if (!id && !targetId) return null;

  const action = RULE_ACTIONS.includes(raw.action) ? raw.action : "";
  const verification = RULE_VERIFICATIONS.includes(raw.verification)
    ? raw.verification
    : "unresolved";
  const activation = ["active", "expired", "disabled"].includes(raw.activation)
    ? raw.activation
    : raw.enabled === false
      ? "disabled"
      : "active";
  const enabled = typeof raw.enabled === "boolean" ? raw.enabled : activation !== "disabled";
  const executable = String(raw.executable || "").trim()
    || targetId.split(/[\\/]/).pop()
    || "Application";
  const displayName = String(raw.displayName || "").trim() || executable;
  const rateBitsPerSecond = Number(raw.rateBitsPerSecond) || 0;
  const actionValue = action || "unknown";
  const actionText = actionLabel(actionValue, String(raw.actionLabel || "").trim());
  const effectSummary = String(raw.effectSummary || "").trim()
    || (action === "allow"
      ? "Allow all traffic"
      : action === "block"
        ? "Block all traffic"
        : action === "throttle"
          ? `Throttle${String(raw.rateText || "").trim() ? ` to ${String(raw.rateText).trim()}` : ""}`
          : actionText);

  return {
    id,
    targetId,
    executable,
    displayName,
    action: actionValue,
    actionLabel: actionText,
    effectSummary,
    rateBitsPerSecond,
    rateText: String(raw.rateText || "").trim(),
    expiration: String(raw.expiration || "").trim(),
    expirationSummary: String(raw.expirationSummary || "").trim() || "No expiration",
    enabled,
    activation,
    activationLabel: activationLabel(activation, String(raw.activationLabel || "").trim()),
    verification,
    verificationLabel: verificationLabel(verification, String(raw.verificationLabel || "").trim()),
    reason: String(raw.reason || "").trim(),
    description: String(raw.description || "").trim(),
    source: String(raw.source || "").trim(),
  };
}

export function buildRuleSummary(rules) {
  const summary = {
    total: rules.length,
    allow: 0,
    block: 0,
    throttle: 0,
    enabled: 0,
    verified: 0,
    unresolved: 0,
    failed: 0,
    inactive: 0,
    applications: 0,
  };
  const paths = new Set();
  for (const rule of rules) {
    if (rule.action === "allow") summary.allow += 1;
    if (rule.action === "block") summary.block += 1;
    if (rule.action === "throttle") summary.throttle += 1;
    if (rule.enabled) summary.enabled += 1;
    if (Object.hasOwn(summary, rule.verification)) summary[rule.verification] += 1;
    if (rule.targetId) paths.add(rule.targetId.toLocaleLowerCase());
  }
  summary.applications = paths.size;
  return summary;
}

function mergeSummary(raw, rules) {
  const fallback = buildRuleSummary(rules);
  if (!raw || typeof raw !== "object") return fallback;
  const result = { ...fallback };
  for (const key of Object.keys(fallback)) {
    const value = Number(raw[key]);
    if (Number.isFinite(value) && value >= 0) result[key] = Math.floor(value);
  }
  return result;
}

export function normalizeRulesPayload(payload) {
  const rawRules = Array.isArray(payload?.rules) ? payload.rules : [];
  const rules = rawRules.map(normalizeRule).filter(Boolean);
  return {
    readOnly: true,
    firewallAvailable: payload?.firewallAvailable !== false,
    generatedAt: String(payload?.generatedAt || ""),
    rules,
    summary: mergeSummary(payload?.summary, rules),
  };
}

export function filterRules(rules, filters = {}) {
  const query = String(filters.query || "").trim().toLocaleLowerCase();
  const action = filters.action || "all";
  const status = filters.status || "all";
  const verification = filters.verification || "all";

  return rules
    .filter((rule) => {
      const matchesQuery = !query || [
        rule.displayName,
        rule.executable,
        rule.targetId,
        rule.actionLabel,
        rule.effectSummary,
        rule.description,
      ].some((value) => String(value || "").toLocaleLowerCase().includes(query));
      const matchesAction = action === "all" || rule.action === action;
      const matchesStatus = status === "all"
        || (status === "enabled" && rule.enabled)
        || (status === "disabled" && !rule.enabled);
      const matchesVerification = verification === "all" || rule.verification === verification;
      return matchesQuery && matchesAction && matchesStatus && matchesVerification;
    })
    .sort((left, right) => {
      const byName = left.displayName.localeCompare(right.displayName, undefined, { sensitivity: "base" });
      if (byName !== 0) return byName;
      const byExecutable = left.executable.localeCompare(right.executable, undefined, { sensitivity: "base" });
      if (byExecutable !== 0) return byExecutable;
      return left.id.localeCompare(right.id);
    });
}

export function statusLabel(rule) {
  return rule.enabled ? "Enabled" : "Disabled";
}

export function hasActiveFilters(filters = {}) {
  return Boolean(
    String(filters.query || "").trim()
    || (filters.action && filters.action !== "all")
    || (filters.status && filters.status !== "all")
    || (filters.verification && filters.verification !== "all"),
  );
}

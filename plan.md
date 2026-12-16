## Plan: App-Centered Rules Page

Build the React Rules page as a read-only, app-centered view of durable network policies. Keep Data Saver separate. The underlying policy experience should be simplified across the product so users only encounter rules attached to one application; remove PID, publisher, service, group, and schedule concepts rather than merely hiding them in React.

**Steps**
1. Define the canonical policy shape around one application target (executable path), action (Allow, Block, Throttle), throttle rate when applicable, enabled state, one-time expiration, and enforcement/verification status. Every rule covers both inbound and outbound traffic; remove direction as a user-selectable/model distinction.
2. Inventory every writer, reader, scheduler, and enforcement path that currently supports PID/publisher/service scopes, groups, or schedules. Remove those concepts consistently from the native editor, React-facing contract, validation, and enforcement path.
3. Preserve legacy records internally without exposing or enforcing them through the simplified model. Ensure migration/persistence handling never silently broadens legacy PID/publisher/service/group/scheduled rules into app-wide rules or deletes them.
4. Use `web/ui/docs/netguard_rules_dashboard.html` as the visual mockup/reference when building the React Rules page. Implement it as a read-only app list/detail view, preserving the mockup's intended layout while grounding displayed data and states in the real policy contract. Show app identity, path, action, throttle rate where relevant, expiration, enabled/effective state, and verified/unresolved/error state. Make it clear that this page cannot edit or apply rules.
5. Keep Data Saver decisions and automation on its separate page; do not conflate Data Saver precedence/profile rules with durable network policies or legacy JSON firewall bundles.
6. Update policy docs and UI copy to match implemented behavior and limitations; remove claims about removed target types and schedules.

**Relevant files**
- `web/ui/src/navigation.js` — Rules navigation entry.
- `web/ui/src/react/App.jsx` and `web/ui/src/react/components/StagePlaceholder.jsx` — route registration and current fallback behavior.
- `web/ui/docs/netguard_rules_dashboard.html` — existing visual mockup to use as the design reference for the React Rules page.
- `src/network/policy.h` — canonical `NetworkPolicy` fields and `PolicyStore` persistence.
- `src/network/policyscope.h` and `src/network/policyscope.cpp` — scope support, enforcement notes, and impact summaries.
- `src/network/policyschedule.h` and associated scheduler implementation — schedule parsing and activation, to remove if confirmed globally.
- `src/network/policyreconcileplan.cpp` and `src/network/enforcementrestore.cpp` — target resolution and enforcement channel planning.
- `src/network/networkwidgetpolicies.cpp` and `src/network/policylistdialog.h` — native editor/list behavior to simplify consistently.
- `web/ui/src/react/components/ApplicationsPage.jsx` — existing app identity/status presentation and currently disabled rule controls.
- `docs/PRD.md`, `docs/THREAT_MODEL.md`, `docs/DATA_SAVER_AUTOMATION_PRD.md`, and `docs/DATA_SAVER_CONTRACT.md` — product intent, limitations, and terminology to reconcile.

**Verification**
1. Add/update policy tests proving app-path Allow/Block/Throttle behavior and direction/rate handling; prove removed scope/group/schedule forms cannot be newly created or accidentally treated as app-wide.
2. Add migration/persistence tests proving legacy unsupported policies remain inactive and are not silently re-targeted or deleted.
3. Run focused C++ policy tests and the React UI test/build checks for the Rules route.
4. Manually verify the page shows truthful enforcement states for active, disabled, unresolved, and failed policies, and exposes no editing/apply controls.
5. Confirm Data Saver tests and behavior remain unchanged.

**Decisions**
- Surface: React Rules page.
- Initial interaction: read-only inspection, not policy authoring or management.
- Policy target: one application, based on executable path; app-wide means all traffic from that app, not all apps on the device.
- Exclude PID, publisher, service, application groups, and schedules across the product/model.
- Keep Data Saver separate.
- Every app policy covers both inbound and outbound traffic; direction is not selectable.
- Keep one-time expiration, but remove recurring schedules.
- Preserve legacy records internally without displaying or enforcing them through the simplified system.

**Further Considerations**
1. During implementation, verify every policy consumer honors the legacy-record boundary and never converts old rules into broader app-wide enforcement.

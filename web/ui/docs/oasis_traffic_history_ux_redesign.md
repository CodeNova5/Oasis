# Oasis Traffic History: UX Redesign & Diagnostic Experience

We can elevate Oasis's Traffic History from a standard network-usage dashboard to something much more useful: **a diagnostic experience that helps users understand their data consumption without having to investigate everything themselves.**

The biggest UX opportunity is reducing the effort between seeing a spike and understanding what caused it. Below is a comprehensive approach across design, interaction, prioritization, and implementation rules.

---

## 1. Improve the Information Hierarchy
The user should understand the state of their network usage within the first few seconds. Instead of giving every section equal visual weight, establish a clear hierarchy.

> **Illustrative Layout (Synthetic Values)**
> * **Header:** Traffic history · Native history
> * **History Period:** Last 24 hours (`Dec 5 – Dec 6`)
> * **Headline Metrics:**
>   * **Received:** `2.84 GB` (Downloaded)
>   * **Sent:** `426 MB` (Uploaded)
>   * **Total Transferred:** `3.27 GB` (Combined receive and send)
> * **Primary Focus:** Usage timeline (`Receive / Send` · `Hourly activity` from `12 AM` to `6 PM`)

**Recommendation:** Keep the headline metrics compact. Give the timeline the most visual prominence because it is the primary investigative tool.

---

## 2. Make the Timeline Genuinely Interactive
This is the single most important UX improvement. Do not make the chart a static visualization.

Users should be able to:
- **Hover** over a point to see exact received and sent bytes.
- **Drag** across the chart to select a specific time window.
- **Click** a spike to investigate it directly.
- **Toggle** Download and Upload series independently.
- **Zoom** between hourly and daily granularity where supported.
- **View event markers** overlaid directly on the timeline.
- **Reset** the selection easily.

**Key Interaction Rule:** Selecting a time period on the chart must update the **Application Breakdown** and **Notable Activity** feed simultaneously. This creates a connected investigative experience instead of three unrelated widgets.

---

## 3. Introduce Intelligent Usage Explanations
This is where Oasis can truly differentiate itself. Instead of simply listing raw numbers:

| Application | Usage |
| :--- | :--- |
| Chrome | 1.2 GB |
| Windows Update | 850 MB |
| OneDrive | 400 MB |

Provide contextual explanations based on actual recorded evidence:

> **Usage Investigation Example (Illustrative)**
> * **High Activity:** Windows Update (`Background activity · System service`) — **850 MB**
> * **What happened?** Significant background data consumption was recorded during the selected period.
> * **Supporting Evidence:**
>   * Activity occurred while the application was not foregrounded.
>   * A corresponding background-transfer event was recorded.
>   * Application attribution is associated with the system service.
> * **Attribution Confidence:** Moderate

### Explanation Classifications
Introduce three strict confidence tiers:
1. **Confirmed:** Directly supported by reliable recorded evidence.
2. **Likely:** Evidence supports the explanation, but attribution isn't conclusive.
3. **Unresolved:** Oasis knows data was transferred but cannot confidently identify its cause.

*Rule: Never let AI or heuristics turn an educated guess into a confirmed explanation.*

---

## 4. Make the Application Breakdown More Informative
The application breakdown should be more than a simple ranked table. Use a rich ranked list displaying:
- Application icon and name
- Downloaded and uploaded data
- Combined usage & percentage of total traffic
- Visual usage bar
- Background/foreground classification (where available)
- Attribution status

> **Top Data Consumers (Illustrative)**
> 1. **Google Chrome** — `1.24 GB`
> 2. **Windows Update** — `850 MB`
> 3. **OneDrive** — `420 MB`
> 4. **Unknown / unattributed** — `320 MB`
> 5. **Discord** — `180 MB`

**Important Details:**
- Actual application totals must reconcile against the native history source.
- **Unknown traffic should never be buried at the bottom or excluded from the total.**
- Each application row should be clickable, opening the existing Application Detail page.

---

## 5. Make Notable Events Contextual, Not Overwhelming
We shouldn't turn Traffic History into another noisy security-event log. Only display events that help explain usage.

> **Notable Activity Feed (Illustrative)**
> * **Unusual background transfer** · `10:42 AM · Windows Update`
>   * *A significant increase in received data was observed.* (`Likely` · `850 MB associated`)
> * **Large upload activity** · `12:18 PM · OneDrive`
>   * *An upload-related activity was recorded.* (`Evidence available`)

### The Evidence Inspector
Clicking an event should open a contextual **right-side panel** rather than navigating away from the current view. The inspector should detail:
- What was observed
- When it happened
- Associated application and destination (if available)
- Attribution confidence
- Foreground/background state (if recorded)
- Related policy decisions
- **What Oasis cannot determine** (explicit transparency)

---

## 6. Add Excellent Filtering and Navigation
Make it easy to narrow down information without overwhelming the user using a compact filter toolbar.

> **Filter Toolbar Concept**
> * **Time Period:** `1H` | `24H` | `7D` | `35D`
> * **Traffic Direction:** `Both` | `Received` | `Sent`
> * **Activity Type:** `All applications and services` | `Background activity` | `Foreground activity` | `Unknown / unattributed`
> * **Active State:** `Selected: 24h · both · all`

**Additional Navigation Controls:**
- Search applications by name
- Sort by total, received, sent, or percentage
- Filter notable events by severity and category
- Quick access to the last 24 hours & a clear-filters action
- Exact start and end timestamps

*Constraint: Do not offer filters for metadata the underlying native system doesn't actually record.*

---

## 7. Polish the Details That Make Software Feel Premium
Make Oasis feel like a serious, native Windows application:

- **A. Fluent 2 Visual Consistency:** Use restrained surfaces, subtle borders, consistent corner radii, Segoe UI Variable, and native Windows-style controls. Avoid excessive glassmorphism and neon accents.
- **B. Excellent Micro-Interactions:** Smooth chart selection, crisp hover tooltips, responsive row highlighting, subtle transitions, and clear focus states. Avoid unnecessary animations.
- **C. Thoughtful Empty States:** Clearly distinguish between *no traffic recorded*, *history not yet available*, *native bridge unavailable*, and *preview mode*. Never display an empty chart that looks like zero usage when data is actually unavailable.
- **D. Accessibility:** Full keyboard navigation, visible focus indicators, accessible chart descriptions, color-independent direction labels, scalable text, and reduced-motion support.
- **E. Responsive Desktop Layouts:** Gracefully handle narrow windows, maximized windows, and varying DPI scaling settings. Ensure the chart and inspector remain usable when the navigation sidebar is expanded.

---

## 8. Add Meaningful Comparisons
Users shouldn't only know how much data they consumed—they should know whether consumption is increasing or decreasing via **period-over-period comparisons**.

> **Usage Comparison (Illustrative)**
> * **Last 24 hours vs previous 24 hours**
> * **Current period:** `3.27 GB` (**+28%**)
> * **Previous period:** `2.55 GB`
> * *Your data consumption increased compared with the previous period.*

**Future Comparison Additions:**
- Highest-consumption day & average daily consumption
- Most data-intensive application
- Background vs. foreground usage ratio
- Daily usage trendlines

---

## 9. Proposed Final Page Architecture
Organize the page top-to-bottom in the following order:

1. **Header & Status:** Title (*"Understand where your network data goes"*), history availability status, last updated timestamp (`20:32`), and exact selected date/time interval.
2. **Compact Summary Strip:** Received (`2.84 GB`), Sent (`426 MB`), Total (`3.27 GB`).
3. **Interactive Traffic Timeline:** Spacious chart with Download/Upload toggles, granularity controls (`Hourly`), peak indicators, and event markers.
4. **Application Breakdown:** Ranked list with visual bars, usage metrics, and a *View all* option.
5. **Notable Activity:** Curated list of usage-explaining events (`2 events`) that trigger the **right-side Evidence Inspector** when clicked.

---

## 10. Implementation Prioritization
Avoid overengineering the first release by sequencing features by impact:

| Priority | Feature | Importance |
| :--- | :--- | :--- |
| **P0** | Clear usage hierarchy | Essential |
| **P0** | Interactive historical chart | Essential |
| **P0** | Accurate app breakdown | Essential |
| **P0** | Unknown traffic visibility | Essential |
| **P0** | Evidence inspector | Essential |
| **P0** | Loading, empty, and unavailable states | Essential |
| **P1** | Period comparison | High |
| **P1** | Advanced filters and search | High |
| **P1** | Chart zoom and selection | High |
| **P1** | Background/foreground distinction | High |
| **P2** | Usage insights and recommendations | Later |
| **P2** | Advanced analytics and trends | Later |

---

## 11. Design Guardrails & Final Recommendation

### Design Rules for Oasis
- **No** unnecessary card nesting.
- **No** giant decorative statistics.
- **No** excessive gradients or glowing borders.
- **No** displaying the same information in multiple places.
- **No** pretending estimated attribution is certain.
- **No** navigating away from the current investigation when a side inspector can do the job.
- **No** chart interactions that fail to update the rest of the page.
- **No** fake real-time indicators on historical data.

**Design Tokens:** Stick to Fluent 2 foundations—`4px` spacing grid, `8px` card radius, restrained surfaces, `Segoe UI Variable`, semantic status colors, and subtle transitions.

### The "Killer Experience" Workflow
Make Traffic History feel like a blend of **Windows Resource Monitor**, a **polished analytics dashboard**, and a **lightweight diagnostic tool**. If we make these five steps effortless, we will have built something far more valuable than another bandwidth graph:

1. **Notice:** *"I notice my laptop consumed 3 GB."*
2. **Locate:** *"I see when the consumption happened."*
3. **Identify:** *"I identify the application responsible."*
4. **Inspect:** *"I inspect the evidence explaining the activity."*
5. **Act:** *"I understand whether I can do something about it."*
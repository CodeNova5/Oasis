---
name: unslop
description: Remove generic AI patterns ("slop") from both written text and UI/frontend code while preserving core meaning, functionality, and intent. Use when asked to "unslop", humanize copy, clean up vibecoded UI, or remove AI tells.
---

# Unslop Skill

Remove generic AI defaults from prose and frontend interfaces. Apply the **Writing Rules** when editing text, docs, or copy, and the **UI Rules** when auditing or refactoring components and pages.

---

## 1. Writing & Copy Unslop

When rewriting or reviewing text, strip out predictable LLM phrasing and structural habits without losing information or voice.

### Eliminate AI Vocabulary & Cliches
Replace or delete overused AI buzzwords and filler phrases:
- **Verbs:** *delve, embark, foster, harness, leverage, navigate, orchestrate, elevate, supercharge, unlock, streamline, underscore, spearhead.*
- **Adjectives:** *crucial, pivotal, paramount, vibrant, bustling, seamless, intricate, meticulous, groundbreaking, transformative, holistic, robust.*
- **Nouns & Phrases:** *tapestry, testament, landscape, realm, symphony, beacon, game-changer, in today's fast-paced world, it's important to note, at the end of the day, not just X, it's Y.*

### Fix Structural & Punctuation Tells
- **Cut em-dash overuse:** Replace excessive `—` interruptions with periods, commas, or parentheses.
- **Stop the rule-of-three habit:** Do not force every description into triplets of adjectives or examples.
- **Kill throat-clearing intros and wrap-ups:** Start directly with the point. Remove summary paragraphs that start with *"In conclusion"* or *"Overall"*.
- **Vary sentence rhythm:** Mix short, punchy sentences with longer ones. Avoid uniform 18–22 word declarative sentences.
- **Use concrete specifics:** Replace vague abstractions (*"drive impactful results"*) with plain facts, numbers, or direct actions (*"cut load time by 40%"*).
- **Keep punctuation plain:** Avoid unnecessary bolding inside body sentences, rhetorical question hooks (*"Ever wondered why...?"*), and decorative emojis in professional prose.

### Writing Workflow
1. Identify the target audience and tone (casual, technical, executive, etc.).
2. Delete filler openings, sign-offs, and hedging phrases.
3. Replace buzzwords with simple, everyday verbs and nouns.
4. Read aloud mentally to ensure natural cadence and direct clarity.

---

## 2. UI & Frontend Unslop

When auditing or refactoring "vibecoded" interfaces, replace default template aesthetics with intentional, product-specific design.

### Strip Generic AI Visual Defaults
- **Color clichés:** Remove unprompted purple/indigo-to-cyan gradients, neon glows on dark backgrounds, and generic glassmorphism cards (`backdrop-blur` + thin white borders everywhere).
- **Decorative noise:** Remove ornamental sparkles (`✨`), rocket emojis (`🚀`), floating abstract blobs, and placeholder stock avatars unless functionally required.
- **Layout monotony:** Break out of identical 3-column feature grids with centered icons above bold titles and muted subtitles.
- **Generic typography:** Avoid defaulting everything to unstyled Inter/Roboto with identical weights; establish clear typographic hierarchy using scale, weight, and spacing.

### Enforce Craft & Restraint
- **Intentional palette:** Use a cohesive, restrained color system—one primary neutral ramp, one clear brand accent, and semantic status colors only where needed.
- **Consistent spacing & radius:** Stick to a strict spacing scale (e.g., 4px/8px increments) and uniform border radii rather than mixing `rounded-sm`, `rounded-xl`, and `rounded-full` randomly.
- **Purposeful motion:** Remove bouncy or slow entrance animations on every element. Keep transitions fast (`150ms–200ms`) and tied to user interaction.
- **Real content & states:** Replace *"Lorem ipsum"* and fake metrics (*"99.99% uptime"*, *"10,000+ happy users"*) with realistic copy, plus proper empty, loading, and error states.

### UI Refactoring Workflow
1. **Audit:** Scan the component or screen for visual clichés, inconsistent spacing, and decorative clutter.
2. **Define direction:** Pick a clear visual tone suited to the actual product (e.g., dense utility tool, crisp editorial, calm consumer app).
3. **Pass 1 — Structure & Layout:** Simplify grids, fix alignment, and standardize spacing tokens.
4. **Pass 2 — Color, Type & Polish:** Refine contrast, borders, typography hierarchy, and interactive states while keeping existing logic and props intact.

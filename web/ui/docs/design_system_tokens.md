# Windows 11 & Fluent 2 Design System Tokens

A reference specification of the core design tokens powering the Windows 11 (WinUI 3) and Microsoft Fluent 2 design system across Light and Dark themes.

---

## 1. Color System

Windows 11 separates colors into **Semantic WinUI 3 Theme Resources** (for native Windows surfaces) and **Fluent 2 Alias Tokens** (for cross-platform components).

### Surface & Layer Backgrounds
| WinUI 3 Resource Key | Fluent 2 Alias Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `SolidBackgroundFillColorBase` | `colorNeutralBackground3` | `#F3F3F3` | `#202020` | Base window background (solid fallback) |
| `SolidBackgroundFillColorSecondary` | `colorNeutralBackground4` | `#EEEEEE` | `#1C1C1C` | Recessed containers and navigation panes |
| `SolidBackgroundFillColorTertiary` | `colorNeutralBackground2` | `#F9F9F9` | `#282828` | Elevated workspace surfaces |
| `LayerFillColorDefault` | `colorNeutralBackground1` | `rgba(255, 255, 255, 0.70)` | `rgba(58, 58, 58, 0.30)` | Primary content cards and sections |
| `LayerFillColorAlt` | `colorSubtleBackground` | `rgba(255, 255, 255, 0.50)` | `rgba(255, 255, 255, 0.05)` | Nested alternating layers |
| `CardBackgroundFillColorDefault` | `colorNeutralBackground1` | `rgba(255, 255, 255, 0.70)` | `rgba(255, 255, 255, 0.05)` | Default card surface fill |
| `CardBackgroundFillColorSecondary` | `colorNeutralBackground2` | `rgba(246, 246, 246, 0.50)` | `rgba(255, 255, 255, 0.03)` | Secondary/nested card fill |

### Text & Foreground Colors
| WinUI 3 Resource Key | Fluent 2 Alias Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `TextFillColorPrimary` | `colorNeutralForeground1` | `rgba(0, 0, 0, 0.90)` | `#FFFFFF` | Primary headings and body copy |
| `TextFillColorSecondary` | `colorNeutralForeground2` | `rgba(0, 0, 0, 0.61)` | `rgba(255, 255, 255, 0.79)` | Supporting text, descriptions, and labels |
| `TextFillColorTertiary` | `colorNeutralForeground3` | `rgba(0, 0, 0, 0.45)` | `rgba(255, 255, 255, 0.54)` | Placeholders and captions |
| `TextFillColorDisabled` | `colorNeutralForegroundDisabled` | `rgba(0, 0, 0, 0.36)` | `rgba(255, 255, 255, 0.36)` | Disabled controls and inactive text |
| `TextFillColorInverse` | `colorNeutralForegroundInverted` | `#FFFFFF` | `rgba(0, 0, 0, 0.90)` | Text on solid accent/dark surfaces |

### Brand & Accent Colors (Default Windows Blue)
| WinUI 3 Resource Key | Fluent 2 Alias Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `AccentFillColorDefault` | `colorBrandBackground` | `#005FB8` | `#60CDFF` | Primary buttons, active indicators, toggles |
| `AccentFillColorSecondary` | `colorBrandBackgroundHover` | `rgba(0, 95, 184, 0.90)` | `rgba(96, 205, 255, 0.90)` | Hover state for primary accent fills |
| `AccentFillColorTertiary` | `colorBrandBackgroundPressed` | `rgba(0, 95, 184, 0.80)` | `rgba(96, 205, 255, 0.80)` | Pressed state for primary accent fills |
| `AccentTextFillColorPrimary` | `colorBrandForeground1` | `#003E92` | `#99EBFF` | Interactive links and primary accent text |
| `AccentTextFillColorSecondary` | `colorBrandForeground2` | `#001A68` | `#99EBFF` | Hover state for accent text |
| `TextOnAccentFillColorPrimary` | `colorNeutralForegroundOnBrand` | `#FFFFFF` | `#000000` | Text/icons inside accent-filled buttons |

### Control Fills & Strokes
| WinUI 3 Resource Key | Fluent 2 Alias Token | Light Mode | Dark Mode | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `ControlFillColorDefault` | `colorNeutralBackground1` | `rgba(255, 255, 255, 0.70)` | `rgba(255, 255, 255, 0.06)` | Default button and input surface |
| `ControlFillColorSecondary` | `colorNeutralBackground1Hover` | `rgba(249, 249, 249, 0.50)` | `rgba(255, 255, 255, 0.08)` | Control hover fill |
| `ControlFillColorTertiary` | `colorNeutralBackground1Pressed` | `rgba(249, 249, 249, 0.30)` | `rgba(255, 255, 255, 0.03)` | Control pressed fill |
| `ControlStrokeColorDefault` | `colorNeutralStroke1` | `rgba(0, 0, 0, 0.06)` | `rgba(255, 255, 255, 0.07)` | Standard 1px control border |
| `CardStrokeColorDefault` | `colorNeutralStroke2` | `rgba(0, 0, 0, 0.06)` | `rgba(0, 0, 0, 0.10)` | Card and surface outline border |
| `DividerStrokeColorDefault` | `colorNeutralStroke2` | `rgba(0, 0, 0, 0.06)` | `rgba(255, 255, 255, 0.08)` | Horizontal and vertical hairlines |
| `FocusStrokeColorOuter` | `colorStrokeFocus2` | `rgba(0, 0, 0, 0.90)` | `#FFFFFF` | Keyboard focus ring outer border |

### Semantic Status Colors
| Status | WinUI 3 Background Key | Light Background | Dark Background | Light Foreground | Dark Foreground |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Success** | `SystemFillColorSuccessBackground` | `#DFF6DD` | `#393D1B` | `#0F7B0F` | `#6CCB5F` |
| **Caution / Warning** | `SystemFillColorCautionBackground` | `#FFF4CE` | `#433519` | `#9D5D00` | `#FCE100` |
| **Critical / Error** | `SystemFillColorCriticalBackground` | `#FDE7E9` | `#442726` | `#C42B1C` | `#FF99A4` |
| **Attention / Info** | `SystemFillColorAttentionBackground` | `rgba(246, 246, 246, 0.50)` | `rgba(255, 255, 255, 0.03)` | `#005FB8` | `#60CDFF` |

---

## 2. Typography Tokens

Windows 11 uses **Segoe UI Variable** (with optical sizing across Small, Text, and Display variants) and **Cascadia Code / Consolas** for monospace text.

### Font Families
* **Primary UI Font:** `"Segoe UI Variable", "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif`
* **Monospace Font:** `"Cascadia Code", "Cascadia Mono", Consolas, monospace`

### Type Ramp
| WinUI 3 Style | Fluent 2 Token | Size | Line Height | Weight | Optical Variant | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `CaptionTextBlockStyle` | `fontSizeBase200` | `12px` | `16px` | `400` (Regular) | Text | Captions, timestamps, footnotes |
| `BodyTextBlockStyle` | `fontSizeBase300` | `14px` | `20px` | `400` (Regular) | Text | Default body copy and control labels |
| `BodyStrongTextBlockStyle` | `fontSizeBase300` | `14px` | `20px` | `600` (SemiBold) | Text | Emphasized body text and list headers |
| `SubtitleTextBlockStyle` | `fontSizeBase500` | `20px` | `28px` | `600` (SemiBold) | Display | Section headers and card titles |
| `TitleTextBlockStyle` | `fontSizeBase600` | `28px` | `36px` | `600` (SemiBold) | Display | Page titles and top-level headers |
| `TitleLargeTextBlockStyle` | `fontSizeHero800` | `40px` | `52px` | `600` (SemiBold) | Display | Hero headings and feature callouts |
| `DisplayTextBlockStyle` | `fontSizeHero1000` | `68px` | `92px` | `600` (SemiBold) | Display | Large numerical/hero displays |

---

## 3. Spacing, Layout & Geometry

Windows 11 follows a **4px base grid** with selective 2px/6px micro-adjustments.

### Spacing Scale
| Token Name | Value | Common Usage |
| :--- | :--- | :--- |
| `spacingNone` | `0px` | Flush or docked elements |
| `spacingXXS` | `2px` | Tight icon-to-label micro-gaps |
| `spacingXS` | `4px` | Base grid unit, compact control gaps |
| `spacingSNudge` | `6px` | Inline badge/pill padding |
| `spacingS` | `8px` | Standard gap between sibling controls |
| `spacingMNudge` | `10px` | Compact container padding |
| `spacingM` | `12px` | Default internal card/list item spacing |
| `spacingL` | `16px` | Standard gutter between cards and sections |
| `spacingXL` | `20px` | Dialog content padding |
| `spacingXXL` | `24px` | Page margins and major section breaks |
| `spacingXXXL` | `32px` | Large layout dividers |

### Corner Radius & Stroke Width
| WinUI 3 Resource | Fluent 2 Token | Value | Usage |
| :--- | :--- | :--- | :--- |
| — | `borderRadiusNone` | `0px` | Maximized windows, flush split-button seams |
| — | `borderRadiusSmall` | `2px` | Small badges, progress bars, focus indicators |
| `ControlCornerRadius` | `borderRadiusMedium` | `4px` | Buttons, text inputs, checkboxes, list items |
| — | `borderRadiusLarge` | `6px` | Medium cards, compact tooltips |
| `OverlayCornerRadius` | `borderRadiusXLarge` | `8px` | App windows, flyouts, menus, dialogs, cards |
| — | `borderRadiusCircular` | `9999px` | Avatars, toggle tracks, slider thumbs, pills |
| `ControlBorderThickness` | `strokeWidthThin` | `1px` | Standard inputs, buttons, cards, dividers |
| `FocusStrokeThicknessOuter` | `strokeWidthThick` | `2px` | Keyboard focus rings, active selection tabs |

---

## 4. Materials & Elevation (Shadows)

### Translucent Materials (CSS Fallbacks for Web Prototyping)
* **Mica (`MicaBackdrop`):** Samples the desktop wallpaper once to tint base window backgrounds.
  * *Light Fallback:* `background: rgba(243, 243, 243, 0.85); backdrop-filter: blur(60px) saturate(125%);`
  * *Dark Fallback:* `background: rgba(32, 32, 32, 0.85); backdrop-filter: blur(60px) saturate(125%);`
* **Acrylic (`DesktopAcrylicBackdrop`):** Real-time background blur with subtle luminosity and noise texture for transient overlays (menus, tooltips, flyouts).
  * *Light Fallback:* `background: rgba(252, 252, 252, 0.70); backdrop-filter: blur(30px) saturate(125%);`
  * *Dark Fallback:* `background: rgba(44, 44, 44, 0.70); backdrop-filter: blur(30px) saturate(125%);`

### Elevation Shadows
| Elevation Level | Fluent 2 Token | Light Mode CSS Shadow | Dark Mode CSS Shadow | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Rest / Card** | `shadow2` | `0 1px 2px rgba(0, 0, 0, 0.14), 0 0 2px rgba(0, 0, 0, 0.12)` | `0 1px 2px rgba(0, 0, 0, 0.28), 0 0 2px rgba(0, 0, 0, 0.24)` | Elevated cards on canvas |
| **Tooltip / Hover** | `shadow8` | `0 4px 8px rgba(0, 0, 0, 0.14), 0 0 2px rgba(0, 0, 0, 0.12)` | `0 4px 8px rgba(0, 0, 0, 0.28), 0 0 2px rgba(0, 0, 0, 0.24)` | Tooltips and hovered cards |
| **Flyout / Menu** | `shadow16` | `0 8px 16px rgba(0, 0, 0, 0.14), 0 0 2px rgba(0, 0, 0, 0.12)` | `0 8px 16px rgba(0, 0, 0, 0.28), 0 0 2px rgba(0, 0, 0, 0.24)` | Context menus, dropdowns, teaching tips |
| **Dialog / Window** | `shadow64` | `0 32px 64px rgba(0, 0, 0, 0.18), 0 2px 21px rgba(0, 0, 0, 0.14)` | `0 32px 64px rgba(0, 0, 0, 0.37), 0 2px 21px rgba(0, 0, 0, 0.30)` | Modal dialogs (`ContentDialog`) and floating windows |

---

## 5. Motion & Animation Tokens

### Durations
| Fluent 2 Token | Duration | Usage |
| :--- | :--- | :--- |
| `durationUltraFast` | `50ms` | Micro-interactions, button press feedback |
| `durationFaster` | `100ms` | Hover states, tooltip fade-in |
| `durationFast` | `150ms` | Checkboxes, toggles, menu items |
| `durationNormal` | `200ms` | Flyouts, dropdown expansion |
| `durationGentle` | `250ms` | Dialog entrance, panel transitions |
| `durationSlow` | `300ms` | Page navigation transitions |

### Easing Curves
| Fluent 2 Token | Cubic Bezier | Usage |
| :--- | :--- | :--- |
| `curveDecelerateMax` | `cubic-bezier(0.1, 0.9, 0.2, 1.0)` | Elements entering the screen (fast start, soft landing) |
| `curveAccelerateMax` | `cubic-bezier(0.9, 0.1, 1.0, 0.2)` | Elements exiting the screen |
| `curveEasyEase` | `cubic-bezier(0.33, 0.0, 0.67, 1.0)` | State changes and on-screen movement |
| `curveLinear` | `linear` | Opacity fades and continuous progress indicators |

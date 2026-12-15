export interface SitePreferencesState {
  secondaryScores: boolean;
  reputation: boolean;
}

export interface SitePreferencesController {
  update(state: SitePreferencesState): void;
  refresh(): void;
  destroy(): void;
}

const PREFERENCES_STYLE_ID = "asymptote-site-preferences-style";
const PREFERENCE_ROW_ATTRIBUTE = "data-asymptote-preference-row";
const HIDDEN_SECONDARY_ATTRIBUTE = "data-asymptote-secondary-hidden";
const HIDDEN_REPUTATION_ATTRIBUTE = "data-asymptote-reputation-hidden";
const PRIMARY_SCORE_TILE_ATTRIBUTE = "data-asymptote-primary-score";
const PRIMARY_SCORE_VALUE_ATTRIBUTE = "data-asymptote-primary-score-value";
const PRIMARY_SCORE_DENOMINATOR_ATTRIBUTE = "data-asymptote-primary-score-denominator";
const AVERAGE_SCORE_GRID_ATTRIBUTE = "data-asymptote-average-score-grid";
const SCORE_SUMMARY_BACKGROUND_ATTRIBUTE = "data-asymptote-score-summary-background";
const SCORE_SUMMARY_BACKGROUND_EXTRA_WIDTH = "1rem";
const PRIMARY_SCORE_NUMBER_FONT_SIZE = "1.75rem";
const PRIMARY_SCORE_DENOMINATOR_FONT_SIZE = "1.3125rem";
const PRIMARY_SCORE_LABEL_ATTRIBUTE = "data-asymptote-primary-score-label-hidden";
const USER_PROFILE_PATH = /^\/user\/[^/]+(?:\/(?:reviews|posts|playlists|videos))?\/?$/;
const LEVEL_PAGE_PATH = /^\/level\/[^/]+(?:\/(?:reviews|tags|replays|videos))?\/?$/;
const HEADER_PREFERENCES_ATTRIBUTE = "data-asymptote-header-preferences";
const HEADER_FOLLOWING_ATTRIBUTE = "data-asymptote-header-following";
const SEARCH_BAR_ATTRIBUTE = "data-asymptote-search-with-preferences";
const MENU_PREFERENCES_HIDDEN_ATTRIBUTE = "data-asymptote-menu-preferences-hidden";
const SECONDARY_DIMENSIONS = new Set(["visuals", "gameplay"]);

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

function createPreferenceIcon(
  viewBox: string,
  pathAttributes: Record<string, string>,
): SVGSVGElement {
  const svg = document.createElementNS(SVG_NAMESPACE, "svg");
  svg.setAttribute("class", "size-5");
  svg.setAttribute("viewBox", viewBox);
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");

  const path = document.createElementNS(SVG_NAMESPACE, "path");
  for (const [name, value] of Object.entries(pathAttributes)) {
    path.setAttribute(name, value);
  }
  svg.append(path);
  return svg;
}

function createWrenchIcon(): SVGSVGElement {
  return createPreferenceIcon("0 0 20 20", {
    fill: "currentColor",
    "fill-rule": "evenodd",
    d: "M19 5.5a4.5 4.5 0 0 1-4.791 4.49c-.873-.055-1.808.128-2.368.8l-6.024 7.23a2.724 2.724 0 1 1-3.837-3.837L9.21 8.16c.672-.56.855-1.495.8-2.368a4.5 4.5 0 0 1 5.873-4.575c.324.105.39.51.15.752L13.34 4.66a.455.455 0 0 0-.11.494a3 3 0 0 0 1.617 1.617c.17.07.363.02.493-.111l2.692-2.692c.241-.241.647-.174.752.15c.14.435.216.9.216 1.382M4 17a1 1 0 1 0 0-2a1 1 0 0 0 0 2",
    "clip-rule": "evenodd",
  });
}

function createCheckIcon(): SVGSVGElement {
  return createPreferenceIcon("0 0 16 16", {
    fill: "currentColor",
    "fill-rule": "evenodd",
    "clip-rule": "evenodd",
    d: "M12.416 3.376a.75.75 0 0 1 .208 1.04l-5 7.5a.75.75 0 0 1-1.154.114l-3-3a.75.75 0 0 1 1.06-1.06l2.353 2.353l4.493-6.74a.75.75 0 0 1 1.04-.207",
  });
}

function createCloseIcon(): SVGSVGElement {
  return createPreferenceIcon("0 0 16 16", {
    fill: "currentColor",
    d: "M5.28 4.22a.75.75 0 0 0-1.06 1.06L6.94 8l-2.72 2.72a.75.75 0 1 0 1.06 1.06L8 9.06l2.72 2.72a.75.75 0 1 0 1.06-1.06L9.06 8l2.72-2.72a.75.75 0 0 0-1.06-1.06L8 6.94z",
  });
}

const PREFERENCE_DEFINITIONS = [
  {
    key: "secondaryScores",
    title: "Secondary Scores",
    description: "Shows visuals and gameplay score for all levels as separate scores from the main one.",
  },
  {
    key: "reputation",
    title: "Reputation",
    description: "Shows the reputation system site-wide.",
  },
] as const;

type PreferenceKey = (typeof PREFERENCE_DEFINITIONS)[number]["key"];

function normalizeText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

function getPreferencesPane(): HTMLElement | null {
  for (const pane of document.querySelectorAll<HTMLElement>(".pane")) {
    const heading = Array.from(pane.querySelectorAll<HTMLElement>("h2"))
      .find((element) => normalizeText(element.textContent) === "preferences");
    if (heading) return pane;
  }
  return null;
}

function ensureStyle(): void {
  if (document.getElementById(PREFERENCES_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = PREFERENCES_STYLE_ID;
  style.textContent = `
    [${HIDDEN_SECONDARY_ATTRIBUTE}="true"],
    [${HIDDEN_REPUTATION_ATTRIBUTE}="true"] {
      display: none !important;
    }
    [${MENU_PREFERENCES_HIDDEN_ATTRIBUTE}="true"] {
      display: none !important;
    }
    button[${HEADER_PREFERENCES_ATTRIBUTE}] {
      display: flex;
      align-items: center;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      cursor: pointer;
      transition: opacity 0.15s;
    }
    button[${HEADER_PREFERENCES_ATTRIBUTE}]:hover {
      opacity: 0.7;
    }
    button[${HEADER_PREFERENCES_ATTRIBUTE}] svg {
      display: block;
      width: 1.25rem;
      height: 1.25rem;
    }
    a[${HEADER_FOLLOWING_ATTRIBUTE}] svg {
      display: block;
      width: 1.25rem;
      height: 1.45rem;
    }
    a[${HEADER_FOLLOWING_ATTRIBUTE}] {
      display: flex;
      align-items: center;
      padding: 0;
      color: inherit;
      text-decoration: none;
      cursor: pointer;
      transition: opacity 0.15s;
    }
    a[${HEADER_FOLLOWING_ATTRIBUTE}]:hover {
      opacity: 0.7;
    }
    [${PRIMARY_SCORE_LABEL_ATTRIBUTE}="true"] {
      display: none !important;
    }
    [${PRIMARY_SCORE_TILE_ATTRIBUTE}="true"] {
      min-width: 5.2rem !important;
      flex-shrink: 0 !important;
      box-sizing: border-box !important;
    }
    [${AVERAGE_SCORE_GRID_ATTRIBUTE}="true"] {
      grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
    }
    [${SCORE_SUMMARY_BACKGROUND_ATTRIBUTE}="true"] {
      left: 0 !important;
      right: auto !important;
      width: 100% !important;
      max-width: 100% !important;
      box-sizing: border-box !important;
    }
    @media (min-width: 768px) {
      [${SCORE_SUMMARY_BACKGROUND_ATTRIBUTE}="true"] {
        left: 0 !important;
        right: -${SCORE_SUMMARY_BACKGROUND_EXTRA_WIDTH} !important;
        width: auto !important;
        max-width: none !important;
      }
    }
    [${PRIMARY_SCORE_TILE_ATTRIBUTE}="true"] [${PRIMARY_SCORE_VALUE_ATTRIBUTE}="true"] {
      font-size: ${PRIMARY_SCORE_NUMBER_FONT_SIZE} !important;
      line-height: 1 !important;
    }
    [${PRIMARY_SCORE_TILE_ATTRIBUTE}="true"] [${PRIMARY_SCORE_DENOMINATOR_ATTRIBUTE}="true"] {
      font-size: ${PRIMARY_SCORE_DENOMINATOR_FONT_SIZE} !important;
      line-height: 1 !important;
    }
  `;
  (document.head ?? document.documentElement).append(style);
}

function setHidden(element: HTMLElement, attribute: string, hidden: boolean): void {
  if (hidden) {
    if (element.getAttribute(attribute) !== "true") element.setAttribute(attribute, "true");
  } else if (element.hasAttribute(attribute)) {
    element.removeAttribute(attribute);
  }
}

function setTextNodeIfChanged(node: Text, value: string): void {
  if (node.data !== value) node.data = value;
}

function createToggle(
  key: PreferenceKey,
  initialValue: boolean,
  onChange: (key: PreferenceKey, value: boolean) => void,
): { element: HTMLElement; update(value: boolean): void } {
  const control = document.createElement("div");
  control.className = "relative cursor-pointer";
  control.title = key === "secondaryScores" ? "secondary_scores" : "reputation";
  control.setAttribute("role", "switch");
  control.setAttribute("tabindex", "0");
  control.setAttribute("aria-label", key === "secondaryScores" ? "Secondary Scores" : "Reputation");

  const label = document.createElement("label");
  const input = document.createElement("input");
  input.type = "checkbox";
  input.className = "sr-only";
  label.append(input);

  const track = document.createElement("div");
  track.className = "rounded-full p-1 transition-colors";
  const thumb = document.createElement("div");
  thumb.className = "shadow size-5 rounded-full transition-[margin] bg-white";
  const check = document.createElement("div");
  check.append(createCheckIcon());
  const close = document.createElement("div");
  close.append(createCloseIcon());
  thumb.append(check, close);
  track.append(thumb);
  control.append(label, track);

  let value = initialValue;
  const render = () => {
    input.checked = value;
    control.setAttribute("aria-checked", String(value));
    control.setAttribute("aria-pressed", String(value));
    track.classList.toggle("bg-green-500", value);
    track.classList.toggle("text-green-500", value);
    track.classList.toggle("bg-ui-600", !value);
    track.classList.toggle("text-ui-600", !value);
    thumb.classList.toggle("ml-5", value);
    thumb.classList.toggle("mr-5", !value);
    check.style.display = value ? "block" : "none";
    close.style.display = value ? "none" : "block";
  };
  const toggle = () => {
    value = !value;
    render();
    onChange(key, value);
  };

  control.addEventListener("click", toggle);
  control.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggle();
  });
  render();

  return {
    element: control,
    update(nextValue) {
      value = nextValue;
      render();
    },
  };
}

function findScoresPanels(): HTMLElement[] {
  const panels: HTMLElement[] = [];
  for (const heading of document.querySelectorAll<HTMLElement>("h1, h2, h3, h4")) {
    if (normalizeText(heading.textContent) !== "scores") continue;
    const panel = heading.closest<HTMLElement>(".pane") ?? heading.parentElement;
    if (panel && !panels.includes(panel)) panels.push(panel);
  }
  return panels;
}

function findDimensionNames(element: HTMLElement): Set<string> {
  const names = new Set<string>();
  const candidates = [element, ...Array.from(element.querySelectorAll<HTMLElement>("span, label, p, button, div"))];
  for (const candidate of candidates) {
    const value = normalizeText(candidate.textContent);
    if (value === "overall" || value === "visuals" || value === "gameplay") {
      names.add(value);
    }
  }
  return names;
}

function findDimensionControlGroup(
  label: HTMLElement,
  panel: HTMLElement,
  dimension: string,
): HTMLElement {
  let best: HTMLElement = label.closest<HTMLElement>("label, button, [role='checkbox']") ?? label;
  let current: HTMLElement | null = best;

  while (current && current !== panel) {
    const dimensions = findDimensionNames(current);
    const containsControls = Boolean(current.querySelector("input, button, [role='checkbox'], [role='button']"));
    if (dimensions.size > 1 && !dimensions.has(dimension)) break;
    if (dimensions.size === 1 && dimensions.has(dimension) && containsControls) best = current;
    current = current.parentElement;
  }
  return best;
}

function setControlDisabled(control: HTMLElement, disabled: boolean): void {
  const disableable = control as HTMLElement & { disabled?: boolean; checked?: boolean };
  if (disabled) {
    if (control.dataset.asymptoteOriginalDisabled === undefined) {
      control.dataset.asymptoteOriginalDisabled = String(Boolean(disableable.disabled));
    }
    if ("checked" in disableable && disableable.checked) {
      disableable.checked = false;
      control.dispatchEvent(new Event("input", { bubbles: true }));
      control.dispatchEvent(new Event("change", { bubbles: true }));
    }
    disableable.disabled = true;
    control.setAttribute("aria-disabled", "true");
    control.setAttribute("data-asymptote-score-control", "true");
  } else if (control.dataset.asymptoteOriginalDisabled !== undefined) {
    disableable.disabled = control.dataset.asymptoteOriginalDisabled === "true";
    control.removeAttribute("aria-disabled");
    delete control.dataset.asymptoteOriginalDisabled;
    delete control.dataset.asymptoteScoreControl;
  }
}

function updateScoreCardPresentation(disabled: boolean): void {
  const chips = document.querySelectorAll<HTMLElement>(
    ".y.items-end.justify-center.bg-ui-950, [data-score-dimension]",
  );

  for (const chip of chips) {
    const label = normalizeText(chip.dataset.scoreDimension)
      || Array.from(chip.children)
        .map((child) => normalizeText(child.textContent))
        .find((text) => text === "overall" || text === "rating" || SECONDARY_DIMENSIONS.has(text))
      || "";

    if (disabled && SECONDARY_DIMENSIONS.has(label)) {
      setHidden(chip, HIDDEN_SECONDARY_ATTRIBUTE, true);
      continue;
    }

    setHidden(chip, HIDDEN_SECONDARY_ATTRIBUTE, false);
    const isPrimaryTile = label === "overall" || label === "rating"
      || chip.hasAttribute(PRIMARY_SCORE_TILE_ATTRIBUTE);

    if (!disabled || !isPrimaryTile) {
      chip.removeAttribute(PRIMARY_SCORE_TILE_ATTRIBUTE);
      chip.querySelectorAll<HTMLElement>(
        `[${PRIMARY_SCORE_VALUE_ATTRIBUTE}], [${PRIMARY_SCORE_DENOMINATOR_ATTRIBUTE}]`,
      ).forEach((element) => {
        element.removeAttribute(PRIMARY_SCORE_VALUE_ATTRIBUTE);
        element.removeAttribute(PRIMARY_SCORE_DENOMINATOR_ATTRIBUTE);
      });
      chip.querySelectorAll<HTMLElement>(`[${PRIMARY_SCORE_LABEL_ATTRIBUTE}]`).forEach((element) => {
        element.removeAttribute(PRIMARY_SCORE_LABEL_ATTRIBUTE);
      });
      continue;
    }

    chip.setAttribute(PRIMARY_SCORE_TILE_ATTRIBUTE, "true");
    const labelElement = Array.from(chip.children)
      .find((child) => ["overall", "rating"].includes(normalizeText(child.textContent))) as HTMLElement | undefined;
    labelElement?.setAttribute(PRIMARY_SCORE_LABEL_ATTRIBUTE, "true");

    const scoreValue = chip.querySelector<HTMLElement>("span.font-bold.text-2xl");
    if (!scoreValue) continue;
    scoreValue.setAttribute(PRIMARY_SCORE_VALUE_ATTRIBUTE, "true");

    const denominator = Array.from(scoreValue.querySelectorAll<HTMLElement>("span"))
      .find((element) => element.textContent?.trim() === "/10");
    denominator?.setAttribute(PRIMARY_SCORE_DENOMINATOR_ATTRIBUTE, "true");
  }
}

function getLevelScoreGridLabels(cell: HTMLElement): Map<string, HTMLElement> {
  const labels = new Map<string, HTMLElement>();
  for (const label of cell.querySelectorAll<HTMLElement>("span, label, p")) {
    if (label.children.length > 0) continue;
    const value = normalizeText(label.textContent);
    if (["reviews", "overall", "rating", "average", "gameplay", "visuals"].includes(value)) {
      labels.set(value, label);
    }
  }
  return labels;
}

function updateLevelScoreGridPresentation(
  disabled: boolean,
  renamed: Map<Text, string>,
): void {
  const grids = document.querySelectorAll<HTMLElement>(
    `.grid-cols-4, [${AVERAGE_SCORE_GRID_ATTRIBUTE}="true"]`,
  );

  for (const grid of grids) {
    const cells = Array.from(grid.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement,
    );
    const cellData = cells.map((cell) => ({ cell, labels: getLevelScoreGridLabels(cell) }));
    const primary = cellData.find(({ labels }) =>
      labels.has("overall") || labels.has("rating") || labels.has("average"),
    );
    const secondary = cellData.filter(({ labels }) => labels.has("gameplay") || labels.has("visuals"));
    const hasReviewsColumn = cellData.some(({ labels }) => labels.has("reviews"));

    if (!primary || secondary.length === 0 || !hasReviewsColumn) {
      if (!disabled && grid.hasAttribute(AVERAGE_SCORE_GRID_ATTRIBUTE)) {
        grid.removeAttribute(AVERAGE_SCORE_GRID_ATTRIBUTE);
      }
      continue;
    }

    const wrapper = grid.parentElement;
    const background = wrapper
      ? Array.from(wrapper.children).find((child): child is HTMLElement =>
          child instanceof HTMLElement
          && child.classList.contains("absolute")
          && child.classList.contains("z-0")
          && child.classList.contains("inset-0"),
        )
      : undefined;

    if (!disabled) {
      if (grid.hasAttribute(AVERAGE_SCORE_GRID_ATTRIBUTE)) {
        grid.removeAttribute(AVERAGE_SCORE_GRID_ATTRIBUTE);
      }
      if (background?.hasAttribute(SCORE_SUMMARY_BACKGROUND_ATTRIBUTE)) {
        background.removeAttribute(SCORE_SUMMARY_BACKGROUND_ATTRIBUTE);
      }
      for (const { cell } of cellData) setHidden(cell, HIDDEN_SECONDARY_ATTRIBUTE, false);
      continue;
    }

    if (!grid.hasAttribute(AVERAGE_SCORE_GRID_ATTRIBUTE)) {
      grid.setAttribute(AVERAGE_SCORE_GRID_ATTRIBUTE, "true");
    }
    if (background && !background.hasAttribute(SCORE_SUMMARY_BACKGROUND_ATTRIBUTE)) {
      background.setAttribute(SCORE_SUMMARY_BACKGROUND_ATTRIBUTE, "true");
    }
    for (const { cell } of secondary) setHidden(cell, HIDDEN_SECONDARY_ATTRIBUTE, true);

    const label = primary.labels.get("overall")
      ?? primary.labels.get("rating")
      ?? primary.labels.get("average");
    if (!label) continue;
    const textNode = Array.from(label.childNodes).find(
      (node): node is Text => node.nodeType === Node.TEXT_NODE
        && ["overall", "rating", "average"].includes(normalizeText(node.textContent)),
    );
    if (!textNode) continue;

    if (!renamed.has(textNode)) renamed.set(textNode, textNode.data);
    const original = textNode.data;
    const replacement = original === original.toUpperCase() ? "RATING" : "Rating";
    setTextNodeIfChanged(textNode, replacement);
  }
}

function hideRatingCurveSelector(hidden: boolean): void {
  for (const heading of document.querySelectorAll<HTMLElement>("h1, h2, h3, h4")) {
    if (normalizeText(heading.textContent) !== "rating curve") continue;

    const header = heading.parentElement;
    const selector = header?.querySelector<HTMLElement>(
      ":scope > .relative.select-none.cursor-pointer",
    );
    if (selector) {
      setHidden(selector, HIDDEN_SECONDARY_ATTRIBUTE, hidden);
    }
  }
}

function updateLevelPageHeroScorePresentation(
  disabled: boolean,
  renamed: Map<Text, string>,
): void {
  if (!LEVEL_PAGE_PATH.test(location.pathname)) return;

  for (const pane of document.querySelectorAll<HTMLElement>(".x.pane.justify-between.space-x-8")) {
    const entries = Array.from(pane.children)
      .filter((child): child is HTMLElement => child instanceof HTMLElement)
      .map((column) => {
        const label = column.querySelector<HTMLElement>(":scope > span.text-xs.uppercase");
        return { column, label, name: normalizeText(label?.textContent) };
      });

    if (!["overall", "gameplay", "visuals"].every((name) =>
      entries.some((entry) => entry.name === name),
    )) continue;

    for (const entry of entries) {
      if (entry.name === "gameplay" || entry.name === "visuals") {
        setHidden(entry.column, HIDDEN_SECONDARY_ATTRIBUTE, disabled);
        continue;
      }
      if (!disabled || entry.name !== "overall" || !entry.label) continue;

      const textNode = Array.from(entry.label.childNodes).find(
        (node): node is Text => node.nodeType === Node.TEXT_NODE
          && normalizeText(node.textContent) === "overall",
      );
      if (!textNode) continue;

      if (!renamed.has(textNode)) renamed.set(textNode, textNode.data);
      const replacement = textNode.data === textNode.data.toUpperCase() ? "AVERAGE" : "Average";
      setTextNodeIfChanged(textNode, replacement);
    }
  }
}

function getDropdownMenus(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(
    ".dropdown, .y.bg-ui-800.overflow-hidden",
  ));
}

function hideDimensionOptions(): void {
  for (const menu of getDropdownMenus()) {
    const leaves = menu.querySelectorAll<HTMLElement>("span, div, button, [role='option']");
    for (const leaf of leaves) {
      if (leaf.children.length > 0) continue;
      const value = normalizeText(leaf.textContent);
      if (!SECONDARY_DIMENSIONS.has(value)
        && value !== "rating visuals"
        && value !== "rating gameplay") continue;

      let option = leaf;
      let parent = option.parentElement;
      while (parent && parent !== menu && normalizeText(parent.textContent) === value) {
        option = parent;
        parent = parent.parentElement;
      }
      setHidden(option, HIDDEN_SECONDARY_ATTRIBUTE, true);
    }
  }
}

function forceSecondaryDropdownsToOverall(): void {
  const selectOverall = (dropdown: HTMLElement): boolean => {
    const menu = dropdown.querySelector<HTMLElement>(".y.bg-ui-800.overflow-hidden, .dropdown");
    if (!menu) return false;
    const candidates = Array.from(menu.querySelectorAll<HTMLElement>("span, div, button, [role='option']"))
      .filter((option) => normalizeText(option.textContent) === "overall")
      .sort((a, b) => (a.textContent?.length ?? 0) - (b.textContent?.length ?? 0));
    const option = candidates[0];
    if (!option) return false;
    option.click();
    return true;
  };

  for (const dropdown of document.querySelectorAll<HTMLElement>(
    ".relative.select-none.cursor-pointer",
  )) {
    const selected = dropdown.querySelector<HTMLElement>(":scope > div .capitalize, :scope > .capitalize");
    const selectedText = normalizeText(selected?.textContent);
    if (!SECONDARY_DIMENSIONS.has(selectedText)
      && selectedText !== "rating visuals"
      && selectedText !== "rating gameplay") continue;

    if (selectOverall(dropdown) || dropdown.dataset.asymptoteForcePending === "true") continue;

    dropdown.dataset.asymptoteForcePending = "true";
    dropdown.click();
    window.requestAnimationFrame(() => {
      selectOverall(dropdown);
      delete dropdown.dataset.asymptoteForcePending;
    });
  }
}

function hideSecondaryEditorControls(enabled: boolean): void {
  for (const panel of findScoresPanels()) {
    for (const label of panel.querySelectorAll<HTMLElement>("label, span, p, button, div")) {
      const dimension = normalizeText(label.textContent);
      if (!SECONDARY_DIMENSIONS.has(dimension)) continue;
      if (Array.from(label.children).some((child) => normalizeText(child.textContent) === dimension)) continue;
      const group = findDimensionControlGroup(label, panel, dimension);
      setHidden(group, HIDDEN_SECONDARY_ATTRIBUTE, !enabled);
      for (const control of group.querySelectorAll<HTMLElement>("input, button, [role='checkbox'], [role='button']")) {
        setControlDisabled(control, !enabled);
      }
    }

    for (const control of panel.querySelectorAll<HTMLElement>("input, button, [role='checkbox'], [role='button']")) {
      const descriptor = [
        control.getAttribute("name"),
        control.id,
        control.getAttribute("aria-label"),
        control.getAttribute("data-score"),
        control.getAttribute("value"),
      ].join(" ").toLowerCase();
      if (!/visuals|gameplay/.test(descriptor)) continue;
      setControlDisabled(control, !enabled);
      const wrapper = control.closest<HTMLElement>("label, button, [role='checkbox']") ?? control.parentElement;
      if (wrapper && wrapper !== panel) setHidden(wrapper, HIDDEN_SECONDARY_ATTRIBUTE, !enabled);
    }
  }
}

function renameOverallLabels(enabled: boolean, renamed: Map<Text, string>): void {
  if (!enabled) {
    for (const [node, original] of renamed) {
      if (node.isConnected) node.textContent = original;
    }
    renamed.clear();
    return;
  }

  const panels = findScoresPanels();
  const curvePanes = Array.from(document.querySelectorAll<HTMLElement>(".pane"))
    .filter((pane) => Array.from(pane.querySelectorAll<HTMLElement>("h1, h2, h3"))
      .some((heading) => normalizeText(heading.textContent) === "rating curve"));

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    if (!(node instanceof Text)) continue;
    const value = node.textContent?.trim() ?? "";
    if (!value) continue;
    const parent = node.parentElement;
    if (!parent) continue;

    const chip = parent.closest<HTMLElement>(".y.items-end.justify-center.bg-ui-950");
    const isSubmissionScorePanel = panels.some((panel) => panel.contains(parent)
      && Boolean(panel.querySelector('input[type="checkbox"], input[type="range"]')));
    const isAverageGrid = Boolean(parent.closest(`[${AVERAGE_SCORE_GRID_ATTRIBUTE}="true"]`));
    const inScorePanel = panels.some((panel) => panel.contains(parent));
    const inCurve = curvePanes.some((pane) => pane.contains(parent));
    const inDropdown = Boolean(parent.closest(".dropdown"));
    let replacement: string | null = null;

    if (isSubmissionScorePanel || isAverageGrid) continue;

    if (/^(?:rating\s+overall|overall\s+rating)$/i.test(value)) replacement = "Rating";
    else if (/^(?:overall|rating)$/i.test(value) && chip) {
      if (location.pathname === "/") {
        replacement = value === value.toUpperCase()
          ? "RATING"
          : value[0] === value[0]?.toUpperCase() ? "Rating" : "rating";
      } else {
        replacement = "";
      }
    } else if (/^overall$/i.test(value) && (inScorePanel || inCurve || inDropdown)) {
      replacement = value === "OVERALL" ? "RATING" : value === "Overall" ? "Rating" : "rating";
    }

    if (replacement !== null && replacement !== value) {
      if (!renamed.has(node)) renamed.set(node, value);
      setTextNodeIfChanged(node, replacement);
    }
  }
}

function updateScoreEditorPresentation(
  disabled: boolean,
  renamed: Map<Text, string>,
): void {
  for (const panel of findScoresPanels()) {
    if (!panel.querySelector('input[type="checkbox"], input[type="range"]')) continue;

    for (const heading of panel.querySelectorAll<HTMLElement>("h1, h2, h3, h4")) {
      if (normalizeText(heading.textContent) === "scores") {
        setHidden(heading, HIDDEN_SECONDARY_ATTRIBUTE, disabled);
      }
    }

    if (!disabled) continue;
    for (const label of panel.querySelectorAll<HTMLElement>("span, label, p")) {
      if (label.children.length > 0 || normalizeText(label.textContent) !== "overall") continue;
      const textNode = Array.from(label.childNodes).find(
        (node): node is Text => node.nodeType === Node.TEXT_NODE
          && normalizeText(node.textContent) === "overall",
      );
      if (!textNode) continue;
      if (!renamed.has(textNode)) renamed.set(textNode, textNode.data);
      const original = renamed.get(textNode) ?? textNode.data;
      const replacement = original === original.toUpperCase()
        ? "RATING"
        : original[0] === original[0]?.toUpperCase() ? "Rating" : "rating";
      setTextNodeIfChanged(textNode, replacement);
    }
  }
}

function updateSecondaryScores(enabled: boolean, renamed: Map<Text, string>): void {
  if (!enabled) {
    forceSecondaryDropdownsToOverall();
    updateScoreCardPresentation(true);
    updateLevelScoreGridPresentation(true, renamed);
    updateLevelPageHeroScorePresentation(true, renamed);
    hideDimensionOptions();
    hideRatingCurveSelector(true);
    hideSecondaryEditorControls(false);
    updateScoreEditorPresentation(true, renamed);
  } else {
    hideSecondaryEditorControls(true);
    updateScoreEditorPresentation(false, renamed);
    hideRatingCurveSelector(false);
    updateScoreCardPresentation(false);
    updateLevelScoreGridPresentation(false, renamed);
    updateLevelPageHeroScorePresentation(false, renamed);
    for (const element of document.querySelectorAll<HTMLElement>(`[${HIDDEN_SECONDARY_ATTRIBUTE}="true"]`)) {
      setHidden(element, HIDDEN_SECONDARY_ATTRIBUTE, false);
    }
  }
  renameOverallLabels(!enabled, renamed);
}

function isReputationLabel(element: Element | null | undefined): boolean {
  return normalizeText(element?.textContent).replace(/:$/, "") === "reputation";
}

function findPostReputationRow(link: HTMLAnchorElement): HTMLElement | null {
  const row = link.parentElement;
  if (!row || row.children.length !== 2) return null;
  const label = row.firstElementChild;
  if (!label || label === link || label.tagName !== "SPAN" || !isReputationLabel(label)) return null;
  return row;
}

function updateReputation(enabled: boolean): void {
  const isUserProfile = USER_PROFILE_PATH.test(location.pathname);
  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[href*="/reputation"]')) {
    let path = "";
    try {
      path = new URL(link.href, location.origin).pathname;
    } catch {
      continue;
    }
    if (!/^\/user\/[^/]+\/reputation\/?$/.test(path)) continue;

    const profileRow = link.closest<HTMLElement>(".x.justify-between.p-2");
    if (profileRow && isReputationLabel(profileRow.querySelector("span.capitalize"))) {
      setHidden(profileRow, HIDDEN_REPUTATION_ATTRIBUTE, isUserProfile && !enabled);
      continue;
    }

    const postRow = findPostReputationRow(link);
    if (postRow) setHidden(postRow, HIDDEN_REPUTATION_ATTRIBUTE, !enabled);
  }

  for (const chip of findReputationStatChips()) {
    setHidden(chip, HIDDEN_REPUTATION_ATTRIBUTE, !enabled);
  }

  for (const option of findReputationSortOptions()) {
    setHidden(option, HIDDEN_REPUTATION_ATTRIBUTE, !enabled);
  }
}

function findReputationStatChips(): HTMLElement[] {
  const chips = new Set<HTMLElement>();
  for (const label of document.querySelectorAll<HTMLElement>("span.select-none.whitespace-nowrap")) {
    if (label.childElementCount !== 0 || !isReputationLabel(label)) continue;
    const chip = label.closest<HTMLElement>('[class~="group/tooltip"]');
    if (chip && chip.querySelector("svg") && chip.querySelector("span.text-sm")) chips.add(chip);
  }
  return Array.from(chips);
}

function findReputationSortOptions(): HTMLElement[] {
  if (!/^\/users\/?$/.test(location.pathname)) return [];
  const options: HTMLElement[] = [];
  for (const dropdown of document.querySelectorAll<HTMLElement>(".dropdown")) {
    const entries = Array.from(dropdown.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement,
    );
    const texts = entries.map((entry) => normalizeText(entry.textContent));
    if (!texts.includes("reputation") || !texts.includes("credits")) continue;
    options.push(...entries.filter((_entry, index) => texts[index] === "reputation"));
  }
  return options;
}

function openSitePreferences(): void {
  const footerButton = Array.from(document.querySelectorAll<HTMLElement>("button"))
    .find((button) => !button.hasAttribute(HEADER_PREFERENCES_ATTRIBUTE)
      && normalizeText(button.textContent) === "preferences");
  if (footerButton) {
    footerButton.click();
    return;
  }
  findProfileMenuPreferencesItems()[0]?.click();
}

function findProfileMenuPreferencesItems(): HTMLElement[] {
  const items: HTMLElement[] = [];
  for (const menu of document.querySelectorAll<HTMLElement>(".dropdown")) {
    const entries = Array.from(menu.children).filter(
      (child): child is HTMLElement => child instanceof HTMLElement,
    );
    if (!entries.some((entry) => /\/settings\/?$/.test(entry.getAttribute("href") ?? ""))) continue;
    for (const entry of entries) {
      if (normalizeText(entry.textContent) === "preferences") items.push(entry);
    }
  }
  return items;
}

const SEARCH_BAR_LAYOUT: Array<[string, string]> = [
  ["display", "flex"],
  ["flex-direction", "row"],
  ["flex-wrap", "nowrap"],
  ["align-items", "center"],
  ["gap", "0.75rem"],
];
const WRENCH_BUTTON_LAYOUT: Array<[string, string]> = [
  ["display", "flex"],
  ["flex", "none"],
  ["width", "auto"],
  ["margin", "0"],
  ["align-items", "center"],
  ["justify-content", "center"],
];

function applyInlineStyles(element: HTMLElement, styles: Array<[string, string]>): void {
  for (const [property, value] of styles) {
    if (element.style.getPropertyValue(property) !== value
      || element.style.getPropertyPriority(property) !== "important") {
      element.style.setProperty(property, value, "important");
    }
  }
}

function clearInlineStyles(element: HTMLElement, styles: Array<[string, string]>): void {
  for (const [property] of styles) element.style.removeProperty(property);
}

function createHeaderPreferencesButton(): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.title = "Preferences";
  button.setAttribute("aria-label", "Preferences");
  button.setAttribute(HEADER_PREFERENCES_ATTRIBUTE, "true");
  button.append(createWrenchIcon());
  applyInlineStyles(button, WRENCH_BUTTON_LAYOUT);
  button.addEventListener("click", (event) => {
    event.preventDefault();
    openSitePreferences();
  });
  return button;
}

function createHeaderFollowingLink(): HTMLAnchorElement {
  const link = document.createElement("a");
  link.href = `${location.origin}/users?perPage=12&asymptoteSort=following`;
  link.title = "Following";
  link.setAttribute("aria-label", "View followed users");
  link.setAttribute(HEADER_FOLLOWING_ATTRIBUTE, "true");
  const icon = createPreferenceIcon("0 0 20 22", {
    fill: "none",
  });
  const heart = document.createElementNS(SVG_NAMESPACE, "g");
  heart.setAttribute("fill", "currentColor");
  heart.setAttribute("transform", "translate(0 -0.6) scale(1 1.08)");
  const heartPath = document.createElementNS(SVG_NAMESPACE, "path");
  heartPath.setAttribute(
    "d",
    "m9.653 16.915l-.005-.003l-.019-.01l-.067-.035l-.243-.135a22 22 0 0 1-3.434-2.412C4.045 12.733 2 10.352 2 7.5a4.5 4.5 0 0 1 8-2.828A4.5 4.5 0 0 1 18 7.5c0 2.852-2.044 5.233-3.885 6.82a22 22 0 0 1-3.744 2.582l-.019.01l-.005.003h-.002a.74.74 0 0 1-.69.001z",
  );
  heart.append(heartPath);
  icon.append(heart);
  const person = document.createElementNS(SVG_NAMESPACE, "g");
  person.setAttribute("fill", "currentColor");
  person.setAttribute("stroke", "rgb(var(--color-ui-900))");
  person.setAttribute("stroke-width", "1.3");
  person.setAttribute("stroke-linecap", "round");
  person.setAttribute("stroke-linejoin", "round");
  person.setAttribute("transform", "translate(0 3.6)");
  for (const d of [
    "M10 9a3 3 0 1 0 0-6a3 3 0 0 0 0 6",
    "M5.304 16.19a.84.84 0 0 1-.277-.71a5 5 0 0 1 9.947 0a.84.84 0 0 1-.277.71A6.98 6.98 0 0 1 10 18a6.97 6.97 0 0 1-4.696-1.81",
  ]) {
    const personPart = document.createElementNS(SVG_NAMESPACE, "path");
    personPart.setAttribute("d", d);
    person.append(personPart);
  }
  icon.append(person);
  link.append(icon);
  applyInlineStyles(link, WRENCH_BUTTON_LAYOUT);
  return link;
}

function syncHeaderPreferences(): void {
  for (const item of findProfileMenuPreferencesItems()) {
    setHidden(item, MENU_PREFERENCES_HIDDEN_ATTRIBUTE, true);
  }

  const searchBar = document.getElementById("globalSearchBar");
  if (!searchBar) return;
  if (searchBar.getAttribute(SEARCH_BAR_ATTRIBUTE) !== "true") {
    searchBar.setAttribute(SEARCH_BAR_ATTRIBUTE, "true");
  }
  applyInlineStyles(searchBar, SEARCH_BAR_LAYOUT);

  let preferencesButton = searchBar.querySelector<HTMLElement>(`button[${HEADER_PREFERENCES_ATTRIBUTE}]`);
  if (!preferencesButton) {
    const searchIcon = searchBar.firstElementChild;
    preferencesButton = createHeaderPreferencesButton();
    if (searchIcon) searchIcon.after(preferencesButton);
    else searchBar.append(preferencesButton);
  }
  applyInlineStyles(preferencesButton, WRENCH_BUTTON_LAYOUT);

  let followingLink = searchBar.querySelector<HTMLAnchorElement>(`a[${HEADER_FOLLOWING_ATTRIBUTE}]`);
  if (!followingLink) {
    followingLink = createHeaderFollowingLink();
    preferencesButton.after(followingLink);
  }
  applyInlineStyles(followingLink, WRENCH_BUTTON_LAYOUT);
  if (followingLink.previousElementSibling !== preferencesButton) {
    preferencesButton.after(followingLink);
  }
}

function removeHeaderPreferences(): void {
  for (const button of document.querySelectorAll(`button[${HEADER_PREFERENCES_ATTRIBUTE}]`)) {
    button.remove();
  }
  for (const link of document.querySelectorAll(`a[${HEADER_FOLLOWING_ATTRIBUTE}]`)) {
    link.remove();
  }
  const searchBar = document.getElementById("globalSearchBar");
  if (searchBar) {
    searchBar.removeAttribute(SEARCH_BAR_ATTRIBUTE);
    clearInlineStyles(searchBar, SEARCH_BAR_LAYOUT);
  }
  for (const item of document.querySelectorAll(`[${MENU_PREFERENCES_HIDDEN_ATTRIBUTE}]`)) {
    item.removeAttribute(MENU_PREFERENCES_HIDDEN_ATTRIBUTE);
  }
}

function applyPagePreferences(
  state: SitePreferencesState,
  renamed: Map<Text, string>,
): void {
  ensureStyle();
  updateSecondaryScores(state.secondaryScores, renamed);
  updateReputation(state.reputation);
  syncHeaderPreferences();
}

function createPreferenceRow(
  key: PreferenceKey,
  value: boolean,
  onChange: (key: PreferenceKey, value: boolean) => void,
): { row: HTMLElement; update(value: boolean): void } {
  const definition = PREFERENCE_DEFINITIONS.find((entry) => entry.key === key)!;
  const row = document.createElement("div");
  row.className = "flex gap-2 bg-ui-950 pl-3 pr-2 py-2 rounded-lg";
  row.setAttribute(PREFERENCE_ROW_ATTRIBUTE, key);

  const copy = document.createElement("div");
  copy.className = "grow";
  const title = document.createElement("h2");
  title.textContent = definition.title;
  const description = document.createElement("p");
  description.className = "text-sm text-ui-500";
  description.textContent = definition.description;
  copy.append(title, description);

  const toggle = createToggle(key, value, onChange);
  row.append(copy, toggle.element);
  return { row, update: toggle.update };
}

export function mountSitePreferences(
  initialState: SitePreferencesState,
  onChange: (key: PreferenceKey, value: boolean) => void | Promise<void>,
): SitePreferencesController {
  let state = { ...initialState };
  const renamedTextNodes = new Map<Text, string>();
  let currentPane: HTMLElement | null = null;
  let footer: HTMLElement | null = null;
  const rows = new Map<PreferenceKey, { row: HTMLElement; update(value: boolean): void }>();

  const renderRows = () => {
    const pane = getPreferencesPane();
    if (pane !== currentPane) {
      for (const entry of rows.values()) entry.row.remove();
      rows.clear();
      currentPane = pane;
      footer = null;
    }
    if (!pane) return;

    footer = Array.from(pane.querySelectorAll<HTMLElement>("p, span"))
      .find((element) => /^(?:HYPE|ASYM)::PREFS\s+v1$/i.test(element.textContent?.trim() ?? "")) ?? footer;
    if (!footer || !pane.contains(footer)) {
      footer = document.createElement("p");
      footer.className = "font-mono text-xs text-ui-600 text-right";
      pane.append(footer);
    }
    footer.className = "font-mono text-xs text-ui-600 text-right";
    if (footer.textContent?.trim() !== "ASYM::PREFS v1") {
      footer.textContent = "ASYM::PREFS v1";
    }

    for (const definition of PREFERENCE_DEFINITIONS) {
      let entry = rows.get(definition.key);
      if (!entry || !entry.row.isConnected || !pane.contains(entry.row)) {
        entry = createPreferenceRow(definition.key, state[definition.key], (key, value) => {
          state = { ...state, [key]: value };
          entry?.update(value);
          applyPagePreferences(state, renamedTextNodes);
          try {
            const result = onChange(key, value);
            if (result instanceof Promise) {
              void result.catch((error) => {
                console.error(`[Asymptote] Could not save ${key} preference.`, error);
              });
            }
          } catch (error) {
            console.error(`[Asymptote] Could not save ${key} preference.`, error);
          }
        });
        rows.set(definition.key, entry);
      }
      entry.update(state[definition.key]);
      if (!entry.row.isConnected) pane.insertBefore(entry.row, footer);
    }
  };

  const apply = () => {
    renderRows();
    applyPagePreferences(state, renamedTextNodes);
  };

  apply();

  return {
    refresh() {
      apply();
    },
    update(nextState) {
      state = {
        secondaryScores: Boolean(nextState.secondaryScores),
        reputation: Boolean(nextState.reputation),
      };
      for (const [key, entry] of rows) entry.update(state[key]);
      apply();
    },
    destroy() {
      for (const entry of rows.values()) entry.row.remove();
      rows.clear();
      for (const [node, original] of renamedTextNodes) {
        if (node.isConnected) node.textContent = original;
      }
      renamedTextNodes.clear();
      removeHeaderPreferences();
      document.getElementById(PREFERENCES_STYLE_ID)?.remove();
    },
  };
}

const MINIMUM_LABEL_PATTERN = /^Minimum:\s*\d+\s*chars\s*\(including formatting\)$/i;
const REVIEW_SUBMIT_SELECTOR = ".review-submit button";
const REVIEW_EDITOR_SELECTOR = ".tiptap.ProseMirror[contenteditable='true']";
const CONFIRMATION_HIDDEN_ATTRIBUTE = "data-asymptote-confirmation-hidden";
const CONFIRMATION_STYLE_ID = "asymptote-review-confirmation-style";
const REQUIRED_CONFIRMATIONS = [
  "this is my own honest rating and my written review is not spam",
  "i understand threats harassment and hateful personal attacks are prohibited and can get my account banned",
] as const;

export interface ReviewSubmissionEnhancementController {
  destroy(): void;
}

function removeMinimumLabel(span: HTMLElement | null): void {
  if (span && MINIMUM_LABEL_PATTERN.test(span.textContent?.trim() ?? "")) {
    span.remove();
  }
}

function removeMinimumLabels(root: ParentNode): void {
  if (root instanceof HTMLElement && root.matches("span")) {
    removeMinimumLabel(root);
  }
  for (const span of root.querySelectorAll<HTMLElement>("span")) {
    removeMinimumLabel(span);
  }
}

function normalizeConfirmationText(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[.,!?;:]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function isCheckboxSelected(checkbox: HTMLInputElement): boolean {
  return checkbox.checked ||
    checkbox.getAttribute("modelvalue")?.toLowerCase() === "true" ||
    checkbox.getAttribute("aria-checked") === "true";
}

function checkConfirmation(checkbox: HTMLInputElement): void {
  if (isCheckboxSelected(checkbox)) return;

  checkbox.click();
  if (isCheckboxSelected(checkbox)) return;

  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "checked",
  )?.set;
  setter?.call(checkbox, true);
  checkbox.dispatchEvent(new Event("input", { bubbles: true }));
  checkbox.dispatchEvent(new Event("change", { bubbles: true }));
}

function ensureConfirmationStyle(): void {
  if (document.getElementById(CONFIRMATION_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = CONFIRMATION_STYLE_ID;
  style.textContent = `[${CONFIRMATION_HIDDEN_ATTRIBUTE}="true"] { display: none !important; }`;
  (document.head ?? document.documentElement).append(style);
}

function hideRequiredConfirmation(phrase: string, scope: ParentNode): void {
  const selectors = ["label", "[role='checkbox']", "p", "span"];
  const candidates = new Set<HTMLElement>();

  for (const selector of selectors) {
    if (scope instanceof HTMLElement && scope.matches(selector) &&
      normalizeConfirmationText(scope.textContent).includes(phrase)) {
      candidates.add(scope);
    }
    for (const element of scope.querySelectorAll<HTMLElement>(selector)) {
      if (normalizeConfirmationText(element.textContent).includes(phrase)) {
        candidates.add(element);
      }
    }
  }

  if (candidates.size === 0) {
    if (scope instanceof HTMLElement && scope.matches("div") &&
      normalizeConfirmationText(scope.textContent).includes(phrase)) {
      candidates.add(scope);
    }
    for (const element of scope.querySelectorAll<HTMLElement>("div")) {
      if (normalizeConfirmationText(element.textContent).includes(phrase)) {
        candidates.add(element);
      }
    }
  }

  const textElement = Array.from(candidates)
    .sort((a, b) => (a.textContent?.length ?? 0) - (b.textContent?.length ?? 0))[0];
  if (!textElement) return;

  let row = textElement.closest<HTMLElement>("label, [role='checkbox']");
  let checkbox = row?.querySelector<HTMLInputElement>("input[type='checkbox']") ?? null;

  if (!checkbox) {
    let current: HTMLElement | null = textElement.parentElement;
    while (current && current !== document.body) {
      const checkboxes = current.querySelectorAll<HTMLInputElement>("input[type='checkbox']");
      if (checkboxes.length === 1 && normalizeConfirmationText(current.textContent).includes(phrase)) {
        row = current;
        checkbox = checkboxes[0] ?? null;
        break;
      }
      current = current.parentElement;
    }
  }

  if (!row) row = textElement;
  if (row.getAttribute(CONFIRMATION_HIDDEN_ATTRIBUTE) === "true") return;

  if (checkbox) {
    checkConfirmation(checkbox);
  } else if (row.getAttribute("aria-checked") === "false") {
    row.click();
  }

  ensureConfirmationStyle();
  row.setAttribute(CONFIRMATION_HIDDEN_ATTRIBUTE, "true");
}

function autoCheckAndHideConfirmations(root: ParentNode): void {
  for (const phrase of REQUIRED_CONFIRMATIONS) {
    hideRequiredConfirmation(phrase, root);
  }
}

function getFormRoot(button: HTMLButtonElement): HTMLElement {
  return button.closest<HTMLElement>(".y.space-y-4.w-full") ?? document.body;
}

function hasReviewContent(editor: HTMLElement): boolean {
  const text = (editor.textContent ?? "").replace(/[\u200B\uFEFF]/g, "");
  return text.length > 0 || Boolean(editor.querySelector("img, video, audio, table, hr"));
}

function removeLegacyPaddingFromEmptyEditor(editor: HTMLElement): boolean {
  if (hasReviewContent(editor)) return false;

  const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    textNodes.push(current as Text);
    current = walker.nextNode();
  }

  let removed = false;
  for (const node of textNodes) {
    const original = node.data;
    const cleaned = original.replace(/[\u200B\uFEFF]/g, "");
    if (cleaned !== original) {
      node.data = cleaned;
      removed = true;
    }
  }

  if (removed) {
    editor.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      inputType: "deleteContentBackward",
    }));
  }
  return removed;
}

export function installReviewSubmissionEnhancement(): ReviewSubmissionEnhancementController {
  const pendingSyntheticClicks = new WeakSet<HTMLButtonElement>();
  let activeFormRoot: HTMLElement | null = null;
  let formObserver: MutationObserver | null = null;

  const onClickCapture = (event: MouseEvent): void => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const button = target.closest<HTMLButtonElement>(REVIEW_SUBMIT_SELECTOR);
    if (!button) return;

    if (!event.isTrusted && pendingSyntheticClicks.has(button)) {
      pendingSyntheticClicks.delete(button);
      return;
    }

    const root = getFormRoot(button);
    const editor = root.querySelector<HTMLElement>(REVIEW_EDITOR_SELECTOR);
    if (!editor) return;

    const cleanedLegacyPadding = removeLegacyPaddingFromEmptyEditor(editor);
    if (!hasReviewContent(editor)) {
      if (cleanedLegacyPadding) {
        event.preventDefault();
        event.stopImmediatePropagation();
        window.requestAnimationFrame(() => {
          if (!button.isConnected) return;
          pendingSyntheticClicks.add(button);
          button.click();
        });
      }
      return;
    }

  };

  const attachFormObserver = (root: HTMLElement): void => {
    if (activeFormRoot === root && formObserver) return;

    formObserver?.disconnect();
    activeFormRoot = root;

    removeMinimumLabels(root);
    autoCheckAndHideConfirmations(root);

    formObserver = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "characterData") {
          const parent = record.target.parentElement;
          removeMinimumLabel(parent?.closest("span") ?? null);
          if (parent) {
            const text = normalizeConfirmationText(parent.textContent);
            for (const phrase of REQUIRED_CONFIRMATIONS) {
              if (text.includes(phrase)) hideRequiredConfirmation(phrase, parent);
            }
          }
          continue;
        }

        for (const node of record.addedNodes) {
          if (node instanceof HTMLElement) {
            removeMinimumLabels(node);
            const text = normalizeConfirmationText(node.textContent);
            for (const phrase of REQUIRED_CONFIRMATIONS) {
              if (text.includes(phrase)) hideRequiredConfirmation(phrase, node);
            }
          } else if (node instanceof Text) {
            const parent = node.parentElement;
            removeMinimumLabel(parent?.closest("span") ?? null);
            if (parent) {
              const text = normalizeConfirmationText(parent.textContent);
              for (const phrase of REQUIRED_CONFIRMATIONS) {
                if (text.includes(phrase)) hideRequiredConfirmation(phrase, parent);
              }
            }
          }
        }
      }
    });

    formObserver.observe(root, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  };

  const attachIfRatingFormExists = (): void => {
    const button = document.querySelector<HTMLButtonElement>(REVIEW_SUBMIT_SELECTOR);
    if (!button) return;
    const root = getFormRoot(button);
    if (!root.querySelector(REVIEW_EDITOR_SELECTOR)) return;
    attachFormObserver(root);
  };

  attachIfRatingFormExists();

  const mountObserver = new MutationObserver((records) => {
    if (activeFormRoot?.isConnected && formObserver) return;

    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue;
        const containsSubmit = node.matches(REVIEW_SUBMIT_SELECTOR) ||
          Boolean(node.querySelector(REVIEW_SUBMIT_SELECTOR));
        const containsEditor = node.matches(REVIEW_EDITOR_SELECTOR) ||
          Boolean(node.querySelector(REVIEW_EDITOR_SELECTOR));
        if (containsSubmit || containsEditor) {
          attachIfRatingFormExists();
          if (activeFormRoot?.isConnected && formObserver) return;
        }
      }
    }
  });

  if (document.documentElement) {
    mountObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });
  }

  document.addEventListener("click", onClickCapture, true);

  return {
    destroy() {
      mountObserver.disconnect();
      formObserver?.disconnect();
      formObserver = null;
      activeFormRoot = null;
      document.removeEventListener("click", onClickCapture, true);
    },
  };
}

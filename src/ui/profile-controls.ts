function normalizeText(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

export interface ProfileControlsState {
  userId: string;
  following: boolean;
  muted: boolean;
}

export interface ProfileControlsCallbacks {
  onFollowToggle(userId: string): void | Promise<void>;
  onMuteToggle(userId: string): void | Promise<void>;
}

export interface ProfileControlsController {
  update(state: ProfileControlsState): void;
  isMounted(): boolean;
  destroy(): void;
}

function getProfileIdentityRow(userId: string): HTMLElement | null {
  const expectedPath = `/user/${encodeURIComponent(userId)}`;
  const rows = Array.from(document.querySelectorAll<HTMLElement>(".x.items-end"));

  return rows.find((row) => {
    const nameBlock = row.querySelector<HTMLElement>(":scope > .leading-none.text-ui-200");
    if (!nameBlock) return false;

    const profileLink = nameBlock.querySelector<HTMLAnchorElement>('a[href*="/user/"]');
    if (!profileLink) return false;

    try {
      return new URL(profileLink.href, location.origin).pathname === expectedPath;
    } catch {
      return false;
    }
  }) ?? null;
}

function getProfileDetailsSection(identityRow: HTMLElement): HTMLElement | null {
  const hero = identityRow.closest<HTMLElement>(".y.w-full.items-center.bg-center.bg-cover");
  const statusSection = hero?.nextElementSibling;
  if (!(statusSection instanceof HTMLElement)) return null;

  const containsTimeSpent = Array.from(statusSection.querySelectorAll<HTMLElement>(".y"))
    .some((element) => normalizeText(element.textContent).includes("time spent online"));
  return containsTimeSpent ? statusSection : null;
}

export function mountProfileControls(
  initialState: ProfileControlsState,
  callbacks: ProfileControlsCallbacks,
): ProfileControlsController {
  const row = getProfileIdentityRow(initialState.userId);
  if (!row) {
    throw new Error("Could not find the profile identity row for inline Follow/Mute buttons.");
  }

  const previousWidth = row.style.width;
  row.style.width = "100%";

  document.querySelectorAll<HTMLElement>("[data-asymptote-profile-actions]").forEach((element) => {
    if (element.parentElement === row) element.remove();
  });

  const actions = document.createElement("div");
  actions.dataset.asymptoteProfileActions = "true";
  actions.style.flexShrink = "0";

  const mobileLayout = window.matchMedia("(max-width: 767px)");
  let mobileStatusSection: HTMLElement | null = null;
  let previousStatusFlexDirection = "";
  const restoreStatusSectionLayout = () => {
    if (!mobileStatusSection) return;
    mobileStatusSection.style.flexDirection = previousStatusFlexDirection;
    mobileStatusSection = null;
    previousStatusFlexDirection = "";
  };

  const syncActionPlacement = () => {
    const statusSection = mobileLayout.matches ? getProfileDetailsSection(row) : null;
    if (statusSection) {
      if (mobileStatusSection !== statusSection) {
        restoreStatusSectionLayout();
        mobileStatusSection = statusSection;
        previousStatusFlexDirection = statusSection.style.flexDirection;
        statusSection.style.flexDirection = "column";
      }
      statusSection.append(actions);
      actions.className = "x items-center justify-center space-x-2 w-full mt-2";
      actions.style.marginLeft = "0";
      actions.style.alignSelf = "stretch";
      actions.style.marginBottom = "0";
      actions.style.width = "100%";
      actions.style.justifyContent = "center";
      actions.style.marginTop = "0.5rem";
    } else {
      restoreStatusSectionLayout();
      row.append(actions);
      actions.className = "x items-center space-x-2 ml-auto";
      actions.style.marginLeft = "auto";
      actions.style.alignSelf = "flex-end";
      actions.style.marginBottom = "0.15rem";
      actions.style.width = "";
      actions.style.justifyContent = "";
      actions.style.marginTop = "";
    }
  };

  const followButton = document.createElement("button");
  followButton.type = "button";
  followButton.className = "button";
  followButton.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void callbacks.onFollowToggle(initialState.userId);
  });

  const muteButton = document.createElement("button");
  muteButton.type = "button";
  muteButton.className = "button";
  muteButton.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    void callbacks.onMuteToggle(initialState.userId);
  });

  actions.append(followButton, muteButton);
  syncActionPlacement();
  mobileLayout.addEventListener("change", syncActionPlacement);

  let currentState = { ...initialState };

  const update = (state: ProfileControlsState) => {
    currentState = { ...state };
    followButton.textContent = currentState.following ? "Unfollow" : "Follow";
    muteButton.textContent = currentState.muted ? "Unmute" : "Mute";
    followButton.setAttribute("aria-pressed", String(currentState.following));
    muteButton.setAttribute("aria-pressed", String(currentState.muted));
    followButton.title = currentState.following ? "Unfollow this user" : "Follow this user";
    muteButton.title = currentState.muted ? "Unmute this user" : "Mute this user";
  };

  update(initialState);

  return {
    update,
    isMounted() {
      if (!row.isConnected || !actions.isConnected) return false;
      const profileLink = row.querySelector<HTMLAnchorElement>(
        ':scope > .leading-none.text-ui-200 a[href*="/user/"]',
      );
      if (!profileLink) return false;
      try {
        return new URL(profileLink.href, location.origin).pathname === `/user/${encodeURIComponent(currentState.userId)}`;
      } catch {
        return false;
      }
    },
    destroy() {
      mobileLayout.removeEventListener("change", syncActionPlacement);
      actions.remove();
      restoreStatusSectionLayout();
      if (row.isConnected) row.style.width = previousWidth;
    },
  };
}

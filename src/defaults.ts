import type { ExtensionSettings } from "./shared-types";

export const DEFAULT_SETTINGS: ExtensionSettings = {
  feedMode: "exclude-muted",
  levelFeedMode: "exclude-muted",
  followed: [],
  muted: [],
  secondaryScores: false,
  reputation: false,
};

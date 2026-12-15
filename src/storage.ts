import { browser } from "wxt/browser";
import { DEFAULT_SETTINGS } from "./defaults";
import type { ExtensionSettings, FeedMode, LevelFeedMode } from "./shared-types";
import { MAX_FOLLOWING } from "./config/site";

export const SETTINGS_STORAGE_KEY = "websiteLocalTools.settings.v1";

function normalizeSettings(value: unknown): ExtensionSettings {
  if (!value || typeof value !== "object") {
    return structuredClone(DEFAULT_SETTINGS);
  }

  const candidate = value as Partial<ExtensionSettings>;
  const storedMode = (candidate as { feedMode?: unknown }).feedMode;
  const normalizedMode = storedMode === "ignore-muted" ? "exclude-muted" : storedMode;
  const validModes: FeedMode[] = ["all", "exclude-muted", "following-only"];
  const followed = Array.isArray(candidate.followed)
    ? [...new Set(candidate.followed.map(String).filter(Boolean))].slice(0, MAX_FOLLOWING)
    : [];
  const muted = Array.isArray(candidate.muted)
    ? [...new Set(candidate.muted.map(String).filter(Boolean))]
    : [];

  return {
    feedMode: validModes.includes(normalizedMode as FeedMode)
      ? (normalizedMode as FeedMode)
      : DEFAULT_SETTINGS.feedMode,
    levelFeedMode: candidate.levelFeedMode === "all" ? "all" : "exclude-muted",
    followed,
    muted,
    secondaryScores: candidate.secondaryScores === undefined
      ? DEFAULT_SETTINGS.secondaryScores
      : Boolean(candidate.secondaryScores),
    reputation: candidate.reputation === undefined
      ? DEFAULT_SETTINGS.reputation
      : Boolean(candidate.reputation),
  };
}

export async function getSettings(): Promise<ExtensionSettings> {
  const stored = await browser.storage.local.get(SETTINGS_STORAGE_KEY);
  return normalizeSettings(stored[SETTINGS_STORAGE_KEY]);
}

export async function saveSettings(
  settings: ExtensionSettings,
): Promise<ExtensionSettings> {
  const normalized = normalizeSettings(settings);
  await browser.storage.local.set({ [SETTINGS_STORAGE_KEY]: normalized });
  return normalized;
}

export async function updateSettings(
  updater: (current: ExtensionSettings) => ExtensionSettings,
): Promise<ExtensionSettings> {
  const current = await getSettings();
  return saveSettings(updater(current));
}

export async function setLevelFeedMode(levelFeedMode: LevelFeedMode): Promise<ExtensionSettings> {
  return updateSettings((current) => ({ ...current, levelFeedMode }));
}

export async function addFollowing(userId: string): Promise<ExtensionSettings> {
  return updateSettings((current) => {
    if (current.followed.includes(userId)) return current;
    if (current.followed.length >= MAX_FOLLOWING) {
      throw new Error(`You can follow at most ${MAX_FOLLOWING} users.`);
    }
    return { ...current, followed: [...current.followed, userId] };
  });
}

export async function removeFollowing(userId: string): Promise<ExtensionSettings> {
  return updateSettings((current) => ({
    ...current,
    followed: current.followed.filter((id) => id !== userId),
  }));
}

export async function addMuted(userId: string): Promise<ExtensionSettings> {
  return updateSettings((current) => ({
    ...current,
    muted: current.muted.includes(userId)
      ? current.muted
      : [...current.muted, userId],
  }));
}

export async function removeMuted(userId: string): Promise<ExtensionSettings> {
  return updateSettings((current) => ({
    ...current,
    muted: current.muted.filter((id) => id !== userId),
  }));
}

export function watchSettings(
  callback: (settings: ExtensionSettings) => void,
): () => void {
  const listener = (
    changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== "local" || !changes[SETTINGS_STORAGE_KEY]) return;
    callback(normalizeSettings(changes[SETTINGS_STORAGE_KEY].newValue));
  };

  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

const SAVED_PROMOTIONS_KEY = "senviet_saved_promotions";

function readSavedPromotions(): Record<string, string[]> {
  try {
    return JSON.parse(
      localStorage.getItem(SAVED_PROMOTIONS_KEY) || "{}",
    ) as Record<string, string[]>;
  } catch {
    return {};
  }
}

function writeSavedPromotions(saved: Record<string, string[]>) {
  localStorage.setItem(SAVED_PROMOTIONS_KEY, JSON.stringify(saved));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("senviet_saved_promotions_changed"));
  }
}

export function getSavedPromotionCodes(email?: string): string[] {
  const saved = readSavedPromotions();
  const account = (email || "").toLowerCase().trim();
  const userCodes = account ? saved[account] || [] : [];
  const guestCodes = saved["guest"] || [];
  return Array.from(new Set([...userCodes, ...guestCodes])).filter(Boolean);
}

export function toggleSavedPromotion(email: string | undefined, code: string): string[] {
  const saved = readSavedPromotions();
  const account = (email || "guest").toLowerCase().trim();
  const upperCode = code.trim().toUpperCase();
  const current = saved[account] || [];

  const isCurrentlySaved = current.includes(upperCode);
  saved[account] = isCurrentlySaved
    ? current.filter((item) => item !== upperCode)
    : [...current, upperCode];

  writeSavedPromotions(saved);
  return saved[account];
}

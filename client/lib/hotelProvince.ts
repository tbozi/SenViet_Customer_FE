/**
 * Resolve the canonical province/city name for a backend hotel record.
 * Falls back to matching against public provinces or extracting the last segment of address
 * when `provinceName` is omitted by the API.
 */
export function resolveHotelProvince(
  hotel: { provinceName?: string | null; address?: string | null; name?: string | null },
  provinces: Array<{ name?: string | null }> = [],
): string {
  const explicit = (hotel.provinceName || "").trim();
  if (explicit && explicit.toLowerCase() !== "việt nam" && explicit.toLowerCase() !== "vietnam") {
    return explicit;
  }

  const haystack = `${hotel.address || ""} ${hotel.name || ""}`.toLowerCase();
  const matched = provinces.find((p) => {
    const pName = (p.name || "").trim();
    return pName.length > 0 && haystack.includes(pName.toLowerCase());
  });
  if (matched?.name) {
    return matched.name.trim();
  }

  const address = (hotel.address || "").trim();
  if (address) {
    const parts = address
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1];
    }
  }

  return "Việt Nam";
}

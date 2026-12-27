// The API can append a level cap to the same option stored in older tables.
export function parseLevelPotential(line) {
  if (typeof line !== "string" || !line.includes("9")) return null;
  const compact = line.normalize("NFC").replace(/\s+/gu, "");
  if (!compact.includes("9레벨당")) return null;
  const name = compact.replace(/\(최대300레벨\)$/u, "");
  const match = name.match(/^(?:캐릭터기준)?9레벨당(STR|DEX|INT|LUK)\+(\d+(?:\.\d+)?)$/u)
    ?? name.match(/^(STR|DEX|INT|LUK)\+(\d+(?:\.\d+)?)\(캐릭터기준9레벨당\)$/u);
  return match ? { stat: match[1], amount: Number(match[2]) } : null;
}

export function levelPotentialGroups(level) {
  return Math.floor(Math.min(300, Math.max(0, level)) / 9);
}

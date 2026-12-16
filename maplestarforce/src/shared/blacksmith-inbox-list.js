import { expandKoreanConsonants, koreanSyllableInitial } from "./korean-search.js";
import { checkServiceItems, rateGroups } from "./blacksmith-inbox-schema.js";

export const canApply = room => room.accepting && !room.full;

// A null item list leaves the public directory unfiltered by equipment.
export function directoryRoomsForView(rooms, world, items = null) {
  return rooms.filter(room => {
    if (world && !rateGroups(room).some(group =>
      world === "?" ? !group.worlds.length : group.worlds.includes(world))) return false;
    if (items === null) return true;
    if (!items.length || !canApply(room)) return false;
    try {
      checkServiceItems(room, items);
      return true;
    } catch {
      return false;
    }
  });
}

// Waiting and working share the same queue position. Completion moves an
// application below that queue; older applications sit lower in the history.
function matchesNickname(nickname, query, expandedQuery) {
  const normalized = nickname.normalize("NFKC").toLowerCase();
  if (normalized.includes(query)) return true;
  const name = [...normalized];
  return name.some((_, start) => expandedQuery.every((letter, index) => {
    const character = name[start + index];
    return letter === character || letter === koreanSyllableInitial(character);
  }));
}
/**
 * @template {{ id: string, nickname: string, status: string, createdAt: number }} T
 * @param {T[]} requests
 * @param {string | null} status
 * @param {string} search
 * @returns {T[]}
 */
export function inboxRequestsForView(requests, status = null, search = "") {
  const query = search.normalize("NFKC").trim().toLowerCase();
  const expandedQuery = [...expandKoreanConsonants(query)];
  return requests.filter(item => (status === null || item.status === status || item.status === "blocked")
    && (!query || matchesNickname(item.nickname, query, expandedQuery))).sort((left, right) => {
    const rank = item => item.status === "blocked" ? 2 : item.status === "done" ? 1 : 0;
    const group = rank(left) - rank(right);
    if (group) return group;
    const byDate = rank(left) ? right.createdAt - left.createdAt : left.createdAt - right.createdAt;
    return byDate || left.id.localeCompare(right.id);
  });
}

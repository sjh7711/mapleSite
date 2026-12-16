export const koreanInitials = "ᄀᄁᄂᄃᄄᄅᄆᄇᄈᄉᄊᄋᄌᄍᄎᄏᄐᄑᄒ";
const compoundInitials = new Map([
  ["ㄳ", "ㄱㅅ"],
  ["ㄵ", "ㄴㅈ"],
  ["ㄶ", "ㄴㅎ"],
  ["ㄺ", "ㄹㄱ"],
  ["ㄻ", "ㄹㅁ"],
  ["ㄼ", "ㄹㅂ"],
  ["ㄽ", "ㄹㅅ"],
  ["ㄾ", "ㄹㅌ"],
  ["ㄿ", "ㄹㅍ"],
  ["ㅀ", "ㄹㅎ"],
  ["ㅄ", "ㅂㅅ"],
  // ㅀ·ㅄ은 NFKC에서 초성 자모로 바뀌므로 종성 자모도 등록한다.
  ["\u11b6", "ㄹㅎ"],
  ["\u11b9", "ㅂㅅ"],
].map(([combined, separated]) => [combined.normalize("NFKC"), separated.normalize("NFKC")]));

const compactText = value => String(value ?? "").normalize("NFKC").toLowerCase().replace(/\s+/gu, "");

// 한 번 일치한 글자는 다시 사용하지 않는다. 검색어는 목록마다 한 번만 정규화한다.
export function orderedTextMatcher(query) {
  const needle = compactText(query);
  return value => {
    const name = compactText(value);
    let from = 0;
    for (const char of needle) {
      const at = name.indexOf(char, from);
      if (at < 0) return false;
      from = at + char.length;
    }
    return true;
  };
}

export function expandKoreanConsonants(value) {
  return [...value].map((letter) => compoundInitials.get(letter) ?? letter).join("");
}

export function koreanSyllableInitial(letter) {
  const syllable = (letter?.codePointAt(0) ?? 0) - 0xac00;
  return syllable >= 0 && syllable < 11172 ? koreanInitials[Math.floor(syllable / 588)] : null;
}

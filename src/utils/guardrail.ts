export const DEVANAGARI_REGEX = /[\u0900-\u097F]/g;

export interface GuardrailResult {
  cleanText: string;
  paragraphs: string[];
  hadDevanagari: boolean;
  strippedCount: number;
}

export function hasDevanagariScript(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

export function splitIntoBalancedParagraphs(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const blocks = normalized
    .split(/\n\s*\n+/)
    .map((block) => block.replace(/\s*\n\s*/g, ' ').replace(/[ \t]{2,}/g, ' ').trim())
    .filter(Boolean);

  return blocks;
}

export function inspectAndSanitizeScript(rawText: string): GuardrailResult {
  const matches = rawText.match(DEVANAGARI_REGEX);
  const strippedCount = matches ? matches.length : 0;
  const hadDevanagari = strippedCount > 0;

  const cleanText = hadDevanagari
    ? rawText.replace(DEVANAGARI_REGEX, '').replace(/[ \t]{2,}/g, ' ').trim()
    : rawText.trim();

  const paragraphs = splitIntoBalancedParagraphs(cleanText);

  return {
    cleanText,
    paragraphs,
    hadDevanagari,
    strippedCount,
  };
}

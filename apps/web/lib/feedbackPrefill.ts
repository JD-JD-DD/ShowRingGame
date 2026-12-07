/** Context contains only the public profile path, never genetic data. */
export function feedbackPrefill(dog: unknown, mode: unknown): string {
  if (typeof dog !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(dog)) return "";
  const profile = `Dog profile: /dogs/${dog}`;
  if (mode === "color-name") return `Color Name Suggestion\n${profile}\nSuggested color name: \nOptional information or references: `;
  if (mode === "color-concern") return `Color Concern\n${profile}\nDescription of concern: \nExpected color or outcome: \nOptional information or references: `;
  return `${profile}\n\n`;
}

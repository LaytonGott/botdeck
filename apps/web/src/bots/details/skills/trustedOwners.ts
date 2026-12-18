/** GitHub owners whose skills may keep their scripts, when "Include scripts" is ticked. */
export const TRUSTED_SKILL_OWNERS: readonly string[] = ["anthropics", "LaytonGott"];

export function isTrustedSkillOwner(owner: string): boolean {
  const lower = owner.toLowerCase();
  return TRUSTED_SKILL_OWNERS.some((trusted) => trusted.toLowerCase() === lower);
}

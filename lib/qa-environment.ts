// This flag is embedded by next.config.mjs from Vercel's exact preview branch.
// No production environment or user-supplied request can enable QA routing.
export function isAuditQA(): boolean {
  return process.env.NEXT_PUBLIC_EQHO_AUDIT_QA === '1'
}
export const QA_ORIGIN = 'https://v0-eqho-git-fix-audit-hardenin-cbc1c4-eqhoplayer-9848s-projects.vercel.app'

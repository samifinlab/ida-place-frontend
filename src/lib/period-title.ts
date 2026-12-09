/**
 * Retour client 28/11 (« wording ») : plus de tiret cadratin entre un titre et sa période
 * (« Cycle mensuel — novembre 2026 » → « Cycle mensuel de novembre 2026 »). Le gabarit traduit
 * porte `{period}` ; en français, « de {period} » s'élide devant une voyelle (« d’octobre 2026 »,
 * « d’avril 2026 », « d’août 2026 »). Les gabarits arabe et anglais ne contiennent pas « de ».
 */
export function titleWithPeriod(template: string, period: string): string {
  const elided = /^[aeiouàâäéèêëîïôöùûü]/i.test(period.trim());
  return template.replace(/\bde \{period\}/, elided ? `d’${period}` : `de ${period}`).replace('{period}', period);
}

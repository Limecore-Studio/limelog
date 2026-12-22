/** The first day of the week for a locale, 0 = Sunday (as Date.getDay()).
 *  Intl's week info where the engine has it, as in Nexus Command Center
 *  (limelog#352); Monday otherwise, except the regions that start on Sunday or
 *  Saturday. */
export function weekStartFor(locale: string): number {
  try {
    const loc = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => { firstDay: number }; weekInfo?: { firstDay: number } };
    const info = loc.getWeekInfo?.() ?? loc.weekInfo;
    if (info?.firstDay) return info.firstDay % 7;
    const region = loc.maximize().region ?? '';
    if (['US', 'CA', 'MX', 'BR', 'JP', 'IN', 'IL', 'PH', 'ID', 'ZA', 'KR', 'TW', 'HK'].includes(region)) return 0;
    if (['EG', 'SA', 'AE', 'IQ', 'JO', 'KW', 'QA', 'SY', 'OM', 'BH', 'DZ', 'LY', 'SD'].includes(region)) return 6;
  } catch { /* an odd locale tag: Monday */ }
  return 1;
}

/** eXe packages use both BCP 47 tags and gettext locale names. */
export function legacyLanguage(code?: string | null): string {
    const locale = (code || '').trim().toLowerCase().replace(/_/g, '-');
    if (/^ca(?:-es)?(?:@|-)valencia$/.test(locale)) return 'va';
    return locale.split(/[-.@]/)[0];
}

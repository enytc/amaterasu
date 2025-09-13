export interface IInternationalization {
  setLocale(locale: string): void;
  getLocale(): string;
  getLocales(): Array<string>;
  translate(key: string, params?: Record<string, string>): string;
  pluralize(key: string, count: number): string;
}

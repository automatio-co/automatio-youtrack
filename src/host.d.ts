interface Host {
  alert(message: string, type?: string): void;
  fetchApp<T>(path: string, params: {method: 'POST'; scope: true; body?: unknown}): Promise<T>;
}
declare const YTApp: {register(): Promise<Host>};

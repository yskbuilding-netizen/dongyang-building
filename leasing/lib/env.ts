import 'server-only';

// 서버 전용 설정. 비밀값은 절대 NEXT_PUBLIC_ 접두사로 노출하지 않는다.
function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`환경변수 ${name} 가 설정되지 않았습니다.`);
  return v;
}

export type AppEnv = 'development' | 'staging' | 'production';

export const env = {
  get appEnv(): AppEnv {
    const v = process.env.APP_ENV ?? 'development';
    return v === 'production' || v === 'staging' ? v : 'development';
  },
  get baseUrl(): string {
    return (process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, '');
  },
  get databaseUrl(): string { return req('DATABASE_URL'); },
  get appSecret(): string {
    const s = req('APP_SECRET');
    if (s.length < 32) throw new Error('APP_SECRET 은 32자 이상이어야 합니다.');
    return s;
  },
  get storageDriver(): 'local' | 's3' { return process.env.STORAGE_DRIVER === 's3' ? 's3' : 'local'; },
  get notifyDriver(): 'log' | 'webhook' { return process.env.NOTIFY_DRIVER === 'webhook' ? 'webhook' : 'log'; },
  get cronSecret(): string | undefined { return process.env.CRON_SECRET || undefined; },
  get secureCookies(): boolean { return this.baseUrl.startsWith('https://'); },
  /** 운영 환경에서만 true. 검수 환경은 검색 제외 + 배너 표시. */
  get isProduction(): boolean { return this.appEnv === 'production'; },
};

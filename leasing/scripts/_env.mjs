// 스크립트 공용: .env.local / .env 를 읽는다 (Next 와 같은 우선순위의 단순 구현)
import fs from 'node:fs';
import path from 'node:path';

export function loadEnv() {
  for (const f of ['.env.local', '.env']) {
    const p = path.resolve(process.cwd(), f);
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m || process.env[m[1]] !== undefined) continue;
      process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
    }
  }
}

export function requireEnv(name) {
  const v = process.env[name];
  if (!v) {
    console.error(`환경변수 ${name} 가 필요합니다. .env.example 을 참고하세요.`);
    process.exit(1);
  }
  return v;
}

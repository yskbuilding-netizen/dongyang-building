import 'server-only';
import fs from 'node:fs/promises';
import path from 'node:path';

// 파일 저장소 추상화
//  - local: 서버 디스크 (개발·단일 서버용. Vercel 같은 서버리스에서는 영구 저장되지 않음)
//  - s3   : S3 호환 저장소 (AWS S3, Supabase Storage S3 프로토콜, Cloudflare R2 등). 버킷은 비공개로 두고
//           파일은 항상 앱 경로(/media/…)를 통해 권한 확인 후 전달한다.
// 키 규칙: originals/<건물ID>/<uuid>.<ext> (원본·항상 비공개), public/<건물ID>/<uuid>.webp (공개용 변환본)
export interface Storage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: Buffer; contentType: string } | null>;
  remove(key: string): Promise<void>;
}

const MIME_BY_EXT: Record<string, string> = {
  '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.pdf': 'application/pdf', '.svg': 'image/svg+xml',
};

function safeKey(key: string) {
  if (!/^[A-Za-z0-9/_\-.]+$/.test(key) || key.includes('..')) throw new Error('잘못된 저장소 키');
  return key;
}

class LocalStorage implements Storage {
  root = path.resolve(/*turbopackIgnore: true*/ process.env.STORAGE_LOCAL_DIR ?? './.storage');
  async put(key: string, body: Buffer) {
    const p = path.join(this.root, safeKey(key));
    await fs.mkdir(path.dirname(p), { recursive: true });
    await fs.writeFile(p, body);
  }
  async get(key: string) {
    try {
      const p = path.join(this.root, safeKey(key));
      return { body: await fs.readFile(p), contentType: MIME_BY_EXT[path.extname(p).toLowerCase()] ?? 'application/octet-stream' };
    } catch { return null; }
  }
  async remove(key: string) { await fs.rm(path.join(this.root, safeKey(key)), { force: true }); }
}

class S3Storage implements Storage {
  private clientP = (async () => {
    const { S3Client } = await import('@aws-sdk/client-s3');
    return new S3Client({
      region: process.env.S3_REGION ?? 'ap-northeast-2',
      endpoint: process.env.S3_ENDPOINT || undefined,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
      credentials: { accessKeyId: process.env.S3_ACCESS_KEY_ID!, secretAccessKey: process.env.S3_SECRET_ACCESS_KEY! },
    });
  })();
  bucket = process.env.S3_BUCKET!;
  async put(key: string, body: Buffer, contentType: string) {
    const { PutObjectCommand } = await import('@aws-sdk/client-s3');
    await (await this.clientP).send(new PutObjectCommand({ Bucket: this.bucket, Key: safeKey(key), Body: body, ContentType: contentType }));
  }
  async get(key: string) {
    const { GetObjectCommand } = await import('@aws-sdk/client-s3');
    try {
      const r = await (await this.clientP).send(new GetObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }));
      return { body: Buffer.from(await r.Body!.transformToByteArray()), contentType: r.ContentType ?? 'application/octet-stream' };
    } catch { return null; }
  }
  async remove(key: string) {
    const { DeleteObjectCommand } = await import('@aws-sdk/client-s3');
    await (await this.clientP).send(new DeleteObjectCommand({ Bucket: this.bucket, Key: safeKey(key) }));
  }
}

let instance: Storage | null = null;
export function storage(): Storage {
  if (!instance) instance = process.env.STORAGE_DRIVER === 's3' ? new S3Storage() : new LocalStorage();
  return instance;
}

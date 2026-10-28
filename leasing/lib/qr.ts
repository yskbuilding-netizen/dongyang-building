import 'server-only';
import QRCode from 'qrcode';
import { env } from './env';

// 인쇄용: 오류 정정 M, 여백(quiet zone) 4모듈, 검정/흰색 최대 대비
const OPTS = { errorCorrectionLevel: 'M' as const, margin: 4, color: { dark: '#000000', light: '#ffffff' } };

export const qrUrl = (code: string) => `${env.baseUrl}/q/${code}`;
export const qrSvg = (code: string) => QRCode.toString(qrUrl(code), { ...OPTS, type: 'svg' });
export const qrPng = (code: string, width = 1200) => QRCode.toBuffer(qrUrl(code), { ...OPTS, type: 'png', width });

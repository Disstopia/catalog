// 손님 입장 확인: 카탈로그 비밀번호 쿠키 + 비바톤 성인인증 쿠키
import crypto from 'crypto';
import { sessionToken } from './store.js';
import { parseCookies } from './http.js';

export const ADULT_DAYS = 30; // 성인인증 한 번 하면 이 기간 동안 다시 안 물어봐요

// 비바톤 환경변수가 다 있으면 성인인증을 켜요
export const bbatonOn = () => !!(process.env.BBATON_CLIENT_ID && process.env.BBATON_CLIENT_SECRET);

const key = (s) => 'dcat-sess:' + s.salt + ':' + (process.env.SESSION_SECRET || '');
export const sign = (s, text) => crypto.createHmac('sha256', key(s)).update(text).digest('hex').slice(0, 40);

function same(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// 비바톤이 연결돼 있으면 기본으로 비밀번호를 안 받아요 (관리자 설정에서 켤 수 있어요).
// 비바톤이 꺼져 있으면 예전처럼 비밀번호로 막아요.
export function passwordOk(req, s) {
  if (bbatonOn() && s.passwordRequired !== true) return true;
  return parseCookies(req).dis_auth === sessionToken(s);
}

export function adultOk(req, s) {
  if (!bbatonOn()) return true;
  const v = parseCookies(req).dis_adult || '';
  const [exp, sig] = v.split('.');
  if (!exp || !sig || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  return same(sig, sign(s, 'adult:' + exp));
}

export function adultCookie(s) {
  const exp = Date.now() + ADULT_DAYS * 86400_000;
  return `dis_adult=${exp}.${sign(s, 'adult:' + exp)}; Path=/; Max-Age=${ADULT_DAYS * 86400}; HttpOnly; Secure; SameSite=Lax`;
}

export const canEnter = (req, s) => passwordOk(req, s) && adultOk(req, s);

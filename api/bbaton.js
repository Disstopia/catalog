// 비바톤 익명 성인인증 (OAuth 2.0)
// 1) /api/bbaton            → 비바톤 로그인 화면으로 보내요
// 2) /api/bbaton?code=...   → 비바톤이 돌려보내면 성인 여부를 확인하고 쿠키를 줘요
import crypto from 'crypto';
import { getSettings } from '../lib/store.js';
import { parseCookies } from '../lib/http.js';
import { adultCookie, bbatonOn } from '../lib/session.js';

const AUTH = 'https://bauth.bbaton.com/oauth/authorize';
const TOKEN = 'https://bauth.bbaton.com/oauth/token';
const ME = 'https://bapi.bbaton.com/v2/user/me';

function redirectUri(req) {
  if (process.env.BBATON_REDIRECT_URI) return process.env.BBATON_REDIRECT_URI;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  return `https://${host}/api/bbaton`;
}

function go(res, location, cookies = []) {
  res.statusCode = 302;
  if (cookies.length) res.setHeader('Set-Cookie', cookies);
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}
const clearState = 'dis_bbs=; Path=/api/bbaton; Max-Age=0; HttpOnly; Secure; SameSite=Lax';

// 비바톤 응답의 성인 여부 값은 'Y' 형태로 와요. 다른 표기도 받아줘요.
export const isAdultFlag = (v) => v === true || ['Y', 'y', 'true', '1', 'TRUE'].includes(String(v));

export default async function handler(req, res) {
  if (!bbatonOn()) return go(res, '/');
  const q = new URL(req.url, 'http://x').searchParams;
  const code = q.get('code');

  // 1) 시작: 비바톤 로그인 화면으로
  if (!code && !q.get('error')) {
    const state = crypto.randomBytes(16).toString('hex');
    const url = `${AUTH}?client_id=${encodeURIComponent(process.env.BBATON_CLIENT_ID)}`
      + `&redirect_uri=${encodeURIComponent(redirectUri(req))}`
      + `&response_type=code&scope=read_profile&state=${state}`;
    return go(res, url, [`dis_bbs=${state}; Path=/api/bbaton; Max-Age=600; HttpOnly; Secure; SameSite=Lax`]);
  }

  // 2) 돌아옴
  if (q.get('error')) return go(res, '/?adult=cancel', [clearState]);
  const saved = parseCookies(req).dis_bbs;
  if (!saved || saved !== q.get('state')) return go(res, '/?adult=expired', [clearState]);

  try {
    const basic = Buffer.from(`${process.env.BBATON_CLIENT_ID}:${process.env.BBATON_CLIENT_SECRET}`).toString('base64');
    const tr = await fetch(TOKEN, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + basic, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', redirect_uri: redirectUri(req), code }).toString(),
    });
    const tok = await tr.json().catch(() => ({}));
    if (!tr.ok || !tok.access_token) throw new Error('토큰 발급 실패 ' + tr.status + ' ' + JSON.stringify(tok).slice(0, 200));

    const ur = await fetch(ME, { headers: { Authorization: `${tok.token_type || 'Bearer'} ${tok.access_token}` } });
    const me = await ur.json().catch(() => ({}));
    if (!ur.ok) throw new Error('사용자 정보 조회 실패 ' + ur.status);

    if (!isAdultFlag(me.adult_flag)) {
      console.log('비바톤: 성인 아님 또는 알 수 없는 값', JSON.stringify({ adult_flag: me.adult_flag }));
      return go(res, '/?adult=no', [clearState]);
    }
    const s = await getSettings();
    return go(res, '/', [clearState, adultCookie(s)]);
  } catch (e) {
    console.error('비바톤 오류', e.message);
    return go(res, '/?adult=error', [clearState]);
  }
}

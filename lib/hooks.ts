'use client';

import { useCallback, useEffect, useState } from 'react';
import { todayStr } from './srs';

export type View = 'home' | 'words' | 'test' | 'paraphrase' | 'backup' | 'settings' | 'study';
const VIEWS: View[] = ['home', 'words', 'test', 'paraphrase', 'backup', 'settings', 'study'];

export interface Route {
  view: View;
  /** 화면에 딸린 값 (단어장 화면·암기 모드의 단어장 id, 패러프레이징 세트 id). 없으면 null */
  param: string | null;
}

const readRoute = (): Route => {
  const [name, ...rest] = window.location.hash.replace(/^#\/?/, '').split('/');
  const view = (VIEWS as string[]).includes(name) ? (name as View) : 'home';
  let param: string | null = null;
  try { param = rest.length ? decodeURIComponent(rest.join('/')) || null : null; } catch { param = null; }
  return { view, param };
};

const routeHash = (view: View, param: string | null) => `/${view}${param ? `/${encodeURIComponent(param)}` : ''}`;

export type Navigate = (view: View, param?: string | null) => void;

/** 주소의 #/words/<단어장 id> 같은 해시로 화면을 고른다. 새로고침·뒤로 가기에도 화면이 유지된다. */
export function useHashView(): [Route, Navigate] {
  const [route, setRoute] = useState<Route>(readRoute);
  useEffect(() => {
    const onChange = () => setRoute(readRoute());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const navigate = useCallback<Navigate>((view, param = null) => {
    const hash = routeHash(view, param);
    if (window.location.hash.replace(/^#/, '') === hash) { setRoute({ view, param }); return; }
    window.location.hash = hash;
  }, []);
  return [route, navigate];
}

/** 오늘 날짜(YYYY-MM-DD). 자정이 지나면 바뀐다. */
export function useToday(): string {
  const [today, setToday] = useState(todayStr);
  useEffect(() => {
    const timer = window.setInterval(() => setToday(todayStr()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return today;
}

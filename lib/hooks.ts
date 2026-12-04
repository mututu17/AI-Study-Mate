'use client';

import { useCallback, useEffect, useState } from 'react';
import { todayStr } from './srs';

export type View = 'home' | 'words' | 'test' | 'backup' | 'settings';
const VIEWS: View[] = ['home', 'words', 'test', 'backup', 'settings'];

const readHash = (): View => {
  const name = window.location.hash.replace(/^#\/?/, '');
  return (VIEWS as string[]).includes(name) ? (name as View) : 'home';
};

/** 주소의 #/words 같은 해시로 화면을 고른다. 새로고침·뒤로 가기에도 화면이 유지된다. */
export function useHashView(): [View, (view: View) => void] {
  const [view, setView] = useState<View>(readHash);
  useEffect(() => {
    const onChange = () => setView(readHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  const navigate = useCallback((next: View) => {
    if (next === readHash()) { setView(next); return; }
    window.location.hash = `/${next}`;
  }, []);
  return [view, navigate];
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

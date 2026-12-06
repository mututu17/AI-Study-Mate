'use client';

import { createContext, useContext } from 'react';
import type { Navigate } from '@/lib/hooks';

export type TestMode = 'normal' | 'review';

export interface Nav {
  /** param: 단어장 화면·암기 모드에서 열 단어장 id */
  navigate: Navigate;
  /** 테스트 화면으로 이동해 바로 회차를 시작한다. review는 오늘 복습할 단어만 출제 */
  startTest: (mode: TestMode) => void;
}

export const NavContext = createContext<Nav>({ navigate: () => {}, startTest: () => {} });

export const useNav = () => useContext(NavContext);

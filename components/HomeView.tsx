'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { House } from 'lucide-react';
import { db } from '@/storage/db';
import { Card, Heading } from './ui';

export default function HomeView() {
  const count = useLiveQuery(() => db.words.count(), [], 0);
  return <>
    <Heading icon={<House size={19} />} title="오늘도 단어 한 걸음" subtitle="모든 데이터는 이 브라우저(IndexedDB)에만 저장돼요." />
    <Card><p className="text-sm">저장된 단어 {count}개</p></Card>
  </>;
}

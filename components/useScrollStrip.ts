'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';

/** 휠·버튼으로 넘길 때 목표까지 남은 거리의 이 비율만큼 매 프레임 다가간다(감속). */
const EASE = 0.16;
/** 마우스로 끌다 놓았을 때 관성 속도가 16ms마다 줄어드는 비율 */
const FRICTION = 0.94;
/** 이만큼(px) 넘게 움직여야 클릭이 아니라 끌기로 본다 */
const DRAG_THRESHOLD = 6;

const prefersReducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * 가로로 넘기는 카드 줄.
 * - 세로 마우스 휠을 가로 이동으로 바꾸고, 목표 위치까지 부드럽게 감속하며 움직인다.
 * - 데스크톱에서는 마우스로 끌어 넘기고, 놓으면 관성으로 조금 더 미끄러진다(끈 뒤의 클릭은 무시).
 * - 터치는 브라우저 기본 스크롤(스냅 포함)을 그대로 쓴다.
 * - 동작 줄이기 설정이면 애니메이션 없이 바로 이동한다.
 */
export function useScrollStrip<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const [grabbing, setGrabbing] = useState(false);
  const frame = useRef<number | null>(null);
  const glide = useRef<{ pos: number; target: number } | null>(null);
  const drag = useRef<{ id: number; x: number; left: number; samples: { x: number; t: number }[]; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  const maxScroll = (el: T) => Math.max(0, el.scrollWidth - el.clientWidth);

  const updateEdges = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft < maxScroll(el) - 2;
    setEdges(prev => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    glide.current = null;
  }, []);

  /** 목표 위치(scrollLeft)까지 부드럽게 이동. 이미 움직이는 중이면 목표만 바꾼다. */
  const glideTo = useCallback((target: number) => {
    const el = ref.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(maxScroll(el), target));
    if (prefersReducedMotion()) { stop(); el.scrollLeft = clamped; return; }
    if (glide.current) { glide.current.target = clamped; return; }
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    glide.current = { pos: el.scrollLeft, target: clamped };
    const step = () => {
      const state = glide.current;
      if (!state || !ref.current) return;
      const diff = state.target - state.pos;
      if (Math.abs(diff) < 0.5) { el.scrollLeft = state.target; stop(); return; }
      state.pos += diff * EASE;
      el.scrollLeft = state.pos;
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, [stop]);

  /** 놓은 순간의 속도(px/ms)로 미끄러지다 멈춘다. */
  const coast = useCallback((velocity: number) => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || Math.abs(velocity) < 0.05) return;
    let v = velocity;
    let pos = el.scrollLeft;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(32, now - last);
      last = now;
      pos = Math.max(0, Math.min(maxScroll(el), pos + v * dt));
      el.scrollLeft = pos;
      v *= Math.pow(FRICTION, dt / 16);
      if (Math.abs(v) < 0.02 || pos <= 0 || pos >= maxScroll(el)) { frame.current = null; return; }
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }, []);

  /** 한 화면 정도씩 넘긴다(◀ ▶ 버튼). */
  const page = useCallback((direction: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    glideTo((glide.current?.target ?? el.scrollLeft) + direction * el.clientWidth * 0.8);
  }, [glideTo]);

  /** 자식 요소가 양 끝의 흐림 영역(margin)까지 피해 완전히 보이도록 넘긴다. */
  const reveal = useCallback((child: HTMLElement | null, margin = 40) => {
    const el = ref.current;
    if (!el || !child) return;
    const box = el.getBoundingClientRect();
    const item = child.getBoundingClientRect();
    const start = item.left - box.left + el.scrollLeft;
    const end = start + item.width;
    if (start < el.scrollLeft + margin) glideTo(start - margin);
    else if (end > el.scrollLeft + el.clientWidth - margin) glideTo(end - el.clientWidth + margin);
  }, [glideTo]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    updateEdges();
    const observer = new ResizeObserver(updateEdges);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    const onWheel = (event: WheelEvent) => {
      // 트랙패드의 가로 쓸기는 브라우저 기본 동작이 이미 자연스럽다.
      if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) { if (event.deltaX) stop(); return; }
      if (maxScroll(el) <= 0) return;
      const delta = event.deltaMode === 1 ? event.deltaY * 40 : event.deltaMode === 2 ? event.deltaY * el.clientWidth : event.deltaY;
      const base = glide.current?.target ?? el.scrollLeft;
      // 끝에 닿았으면 페이지가 계속 세로로 스크롤되게 둔다.
      if ((base <= 0 && delta < 0) || (base >= maxScroll(el) - 1 && delta > 0)) return;
      event.preventDefault();
      glideTo(base + delta * 1.1);
    };
    const onTouch = () => stop();
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouch, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouch);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [glideTo, stop, updateEdges]);

  const onPointerDown = (event: ReactPointerEvent<T>) => {
    if (event.pointerType !== 'mouse' || event.button !== 0 || !ref.current || maxScroll(ref.current) <= 0) return;
    stop();
    drag.current = { id: event.pointerId, x: event.clientX, left: ref.current.scrollLeft, samples: [{ x: event.clientX, t: event.timeStamp }], moved: false };
  };
  const onPointerMove = (event: ReactPointerEvent<T>) => {
    const state = drag.current;
    const el = ref.current;
    if (!state || !el || event.pointerId !== state.id) return;
    const dx = event.clientX - state.x;
    if (!state.moved) {
      if (Math.abs(dx) < DRAG_THRESHOLD) return;
      state.moved = true;
      setGrabbing(true);
      el.setPointerCapture(state.id);
    }
    el.scrollLeft = state.left - dx;
    state.samples.push({ x: event.clientX, t: event.timeStamp });
    if (state.samples.length > 6) state.samples.shift();
  };
  const endDrag = (event: ReactPointerEvent<T>, cancelled = false) => {
    const state = drag.current;
    if (!state || event.pointerId !== state.id) return;
    drag.current = null;
    if (!state.moved) return;
    setGrabbing(false);
    suppressClick.current = true;
    window.setTimeout(() => { suppressClick.current = false; }, 0);
    if (cancelled) return;
    const recent = state.samples.filter(sample => event.timeStamp - sample.t < 100);
    const first = recent[0];
    const last = recent[recent.length - 1];
    if (first && last && last.t > first.t) coast(-(last.x - first.x) / (last.t - first.t));
  };
  /** 끌어서 넘긴 직후의 클릭(카드 선택)은 무시한다. */
  const onClickCapture = (event: ReactMouseEvent<T>) => {
    if (!suppressClick.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick.current = false;
  };

  return {
    ref,
    edges,
    grabbing,
    page,
    reveal,
    onScroll: updateEdges,
    handlers: { onPointerDown, onPointerMove, onPointerUp: (event: ReactPointerEvent<T>) => endDrag(event), onPointerCancel: (event: ReactPointerEvent<T>) => endDrag(event, true), onClickCapture }
  };
}

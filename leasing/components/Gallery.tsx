'use client';
import { useRef, useState } from 'react';

export type GalleryItem = { id: string; caption: string; src: string; isSample?: boolean };

/** 사진·도면 확대 보기. "원본 크기"로 전환해 확대 후 스크롤·핀치로 확인할 수 있다. */
export function Gallery({ items, label }: { items: GalleryItem[]; label: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [idx, setIdx] = useState(0);
  const [fit, setFit] = useState(true);
  if (!items.length) return null;
  const cur = items[idx];
  return (
    <>
      <div className="thumbs" role="list" aria-label={label}>
        {items.map((m, i) => (
          <button key={m.id} type="button" role="listitem" aria-label={`${m.caption} 크게 보기`}
            onClick={() => { setIdx(i); setFit(true); ref.current?.showModal(); }}>
            <img src={m.src} alt={m.caption} loading="lazy" />
            <span className="cap">{m.isSample ? '[샘플] ' : ''}{m.caption}</span>
          </button>
        ))}
      </div>
      <dialog ref={ref} className="lightbox" aria-label={`${label} 확대`} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
        <div className="bar">
          <span>{idx + 1}/{items.length} · {cur.isSample ? '[샘플] ' : ''}{cur.caption}</span>
          <span className="row">
            <button className="btn small secondary" type="button" onClick={() => setFit(!fit)}>{fit ? '원본 크기' : '화면 맞춤'}</button>
            {items.length > 1 && <button className="btn small secondary" type="button" onClick={() => setIdx((idx + items.length - 1) % items.length)}>이전</button>}
            {items.length > 1 && <button className="btn small secondary" type="button" onClick={() => setIdx((idx + 1) % items.length)}>다음</button>}
            <button className="btn small" type="button" onClick={() => ref.current?.close()}>닫기</button>
          </span>
        </div>
        <div className="inner">
          <img src={cur.src} alt={cur.caption} className={fit ? 'fit' : ''} />
        </div>
      </dialog>
    </>
  );
}

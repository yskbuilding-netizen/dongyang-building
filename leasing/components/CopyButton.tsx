'use client';
import { useState } from 'react';

export function CopyButton({ text, label = '복사', className = 'btn ghost small' }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={className} onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500); }
      catch { window.prompt('복사할 내용', text); }
    }}>
      {done ? '복사됨' : label}
    </button>
  );
}

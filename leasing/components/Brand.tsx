// 임시 문자 로고. BSN 로고·CI 제공 시 이 파일만 교체한다.
export function Brand({ name }: { name: string }) {
  return (
    <a href="/lease" className="brand" aria-label={`${name} 홈`}>
      {name}
    </a>
  );
}

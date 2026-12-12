import Image from "next/image";

export function LoadingScreen() {
  return (
    <div className="loading-screen" role="status" aria-label="일정을 불러오는 중">
      <div className="loading-screen-content" aria-hidden="true">
        <Image
          src="/loading-calendar.webp"
          alt=""
          width={512}
          height={512}
          className="loading-illustration"
          preload
          unoptimized
        />
        <span className="loading-spinner" />
      </div>
    </div>
  );
}
